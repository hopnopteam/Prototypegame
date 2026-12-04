import { SAFE_MODE } from '../config/safeMode';
import * as THREE from 'three';
import { weldSteps as weldVertexSteps } from './weld';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BEVEL, NEW_LOOK } from '../config/look';
import type { Rect } from '../core/types';
import { inferSurface, SURFACES, type Surface, type SurfaceName } from './surfaces';
import { packPattern, type DetailName } from './detail';
import { modelEntry, modelGeometry, recolor, type ModelId, type Recolor } from './models/library';

const tmpColor = new THREE.Color();
const tmpColor2 = new THREE.Color();
const tmpMatrix = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpScale = new THREE.Vector3(1, 1, 1);
const tmpPos = new THREE.Vector3();

/** How a part is painted: an optional pattern (see materials.ts) and how much its base is shaded. */
export interface PartStyle {
  pattern?: number;
  color2?: string;
  /** Pattern cell size in metres. */
  scale?: number;
  /**
   * Brightness at the bottom of the part relative to its top (baked ambient occlusion). Defaults to a
   * gentle gradient on anything taller than a few centimetres, so objects sit on the floor.
   */
  shade?: number;
  /** What it is made of (physically based tiers): a preset name or explicit values; inferred when absent. */
  surface?: SurfaceName | Surface;
  /** Session 49: a photo detail layer (floor grain, wool, grass) multiplied over the part's colour (world/detail.ts). */
  detail?: DetailName;
}

const DEFAULT_SHADE = 0.8;
const FLAT_PART = 0.1;

/**
 * Collects coloured primitives and merges them into one BufferGeometry with vertex colours, so a whole
 * carriage (walls, beds, desk…) is a single draw call. Every part also carries pattern attributes, and a
 * vertical light gradient is baked into its colours: darker where it meets the floor, bright on top.
 */
export class GeoBuilder {
  private readonly parts: THREE.BufferGeometry[] = [];
  /** Each part's paint (colour, second colour, pattern), kept for the geometry audit. */
  private readonly looks: string[] = [];
  /** Named objects (a bed, a sink, a towel stack) as part ranges, kept for the clipping audit. */
  private readonly marks: { label: string; from: number; to: number }[] = [];

  /**
   * Starts a named object: every part added until the next `object` or `endObject` belongs to it. The
   * clipping audit checks that no two objects (or an object and a wall) pass through each other.
   */
  object(label: string): this {
    this.endObject();
    this.marks.push({ label, from: this.parts.length, to: -1 });
    return this;
  }

  endObject(): this {
    const open = this.marks[this.marks.length - 1];
    if (open && open.to < 0) open.to = this.parts.length;
    return this;
  }

  add(geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number, rotX = 0, rotY = 0, rotZ = 0, style: PartStyle = {}): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute('uv');
    tmpEuler.set(rotX, rotY, rotZ);
    tmpQuat.setFromEuler(tmpEuler);
    tmpPos.set(x, y, z);
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
    g.applyMatrix4(tmpMatrix);
    tmpColor.set(color);
    tmpColor2.set(style.color2 ?? color);
    const position = g.getAttribute('position');
    const count = position.count;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      const vy = position.getY(i);
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
    }
    const height = maxY - minY;
    const shade = style.shade ?? (height > FLAT_PART ? DEFAULT_SHADE : 1);
    const colors = new Float32Array(count * 3);
    const colors2 = new Float32Array(count * 3);
    const pattern = new Float32Array(count * 2);
    const surfaceAttr = new Float32Array(count * 4);
    const type = packPattern(style.pattern ?? 0, style.detail);
    const scale = style.scale ?? 0.4;
    const surface = typeof style.surface === 'string' ? SURFACES[style.surface] : style.surface ?? inferSurface(color, type);
    // Stored as (smoothness, metalness, glow, 1 - sheen): a mesh without the attribute reads (0,0,0,1), matte.
    const smooth = 1 - surface.roughness;
    const metal = surface.metalness;
    const glow = surface.glow ?? 0;
    const sheen = surface.sheen ?? 0;
    for (let i = 0; i < count; i++) {
      const t = height > 1e-6 ? (position.getY(i) - minY) / height : 1;
      const k = shade + (1 - shade) * t;
      colors[i * 3] = tmpColor.r * k;
      colors[i * 3 + 1] = tmpColor.g * k;
      colors[i * 3 + 2] = tmpColor.b * k;
      colors2[i * 3] = tmpColor2.r * k;
      colors2[i * 3 + 1] = tmpColor2.g * k;
      colors2[i * 3 + 2] = tmpColor2.b * k;
      pattern[i * 2] = type;
      pattern[i * 2 + 1] = scale;
      surfaceAttr[i * 4] = smooth;
      surfaceAttr[i * 4 + 1] = metal;
      surfaceAttr[i * 4 + 2] = glow;
      surfaceAttr[i * 4 + 3] = 1 - sheen;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('aColor2', new THREE.BufferAttribute(colors2, 3));
    g.setAttribute('aPattern', new THREE.BufferAttribute(pattern, 2));
    g.setAttribute('aSurface', new THREE.BufferAttribute(surfaceAttr, 4));
    this.parts.push(g);
    this.looks.push(`${color}|${style.color2 ?? ''}|${type}`);
    return this;
  }

  /**
   * Session 49: places a baked CC0 model (world/models) as one part: scaled by (sx, sy, sz) about its own footprint's
   * centre and floor, turned by `rotY`, its bottom at `y`, its colours its own (optionally recoloured into ours and
   * multiplied by `tone`), the usual height shading and a surface. Labelled for the clipping audit like any object.
   */
  model(id: ModelId, x: number, y: number, z: number, rotY: number, sx: number, sy: number, sz: number, opts: { recolor?: readonly Recolor[]; tone?: number; shade?: number; surface?: SurfaceName | Surface } = {}): this {
    const e = modelEntry(id);
    const src = modelGeometry(id);
    const g = src.toNonIndexed();
    const cx = (e.min[0] + e.max[0]) / 2;
    const cz = (e.min[2] + e.max[2]) / 2;
    g.translate(-cx, -e.min[1], -cz);
    g.scale(sx, sy, sz); // applyMatrix4 transforms the normals by the inverse transpose, so they stay true
    tmpEuler.set(0, rotY, 0);
    tmpQuat.setFromEuler(tmpEuler);
    tmpPos.set(x, y, z);
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
    g.applyMatrix4(tmpMatrix);
    const colorAttr = g.getAttribute('color') as THREE.BufferAttribute;
    const colors = colorAttr.array as Float32Array;
    if (opts.recolor) recolor(colors, opts.recolor);
    const tone = opts.tone ?? 1;
    const position = g.getAttribute('position');
    const count = position.count;
    const shade = opts.shade ?? 0.85;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      const vy = position.getY(i);
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
    }
    const height = maxY - minY;
    const surface = typeof opts.surface === 'string' ? SURFACES[opts.surface] : opts.surface ?? SURFACES.matte;
    const pattern = new Float32Array(count * 2);
    const surfaceAttr = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const t = height > 1e-6 ? (position.getY(i) - minY) / height : 1;
      const k = (shade + (1 - shade) * t) * tone;
      colors[i * 3] *= k;
      colors[i * 3 + 1] *= k;
      colors[i * 3 + 2] *= k;
      pattern[i * 2 + 1] = 1;
      surfaceAttr[i * 4] = 1 - surface.roughness;
      surfaceAttr[i * 4 + 1] = surface.metalness;
      surfaceAttr[i * 4 + 2] = surface.glow ?? 0;
      surfaceAttr[i * 4 + 3] = 1 - (surface.sheen ?? 0);
    }
    colorAttr.needsUpdate = true;
    g.setAttribute('aColor2', new THREE.BufferAttribute(colors.slice(), 3));
    g.setAttribute('aPattern', new THREE.BufferAttribute(pattern, 2));
    g.setAttribute('aSurface', new THREE.BufferAttribute(surfaceAttr, 4));
    this.parts.push(g);
    this.looks.push(`model:${id}`);
    return this;
  }

  /**
   * Session 32: blends the last part's colour toward `color` by `weight(x, y, z)` (0 keeps it, 1 is all `color`),
   * keeping its height shading. One mesh can then carry two colours with a clean edge between them (a head and the
   * hair grown out of it), where two meshes cutting through each other would leave a zigzag.
   */
  blendLast(color: string, weight: (x: number, y: number, z: number) => number): this {
    const g = this.parts[this.parts.length - 1];
    if (!g) return this;
    const position = g.getAttribute('position');
    const colors = g.getAttribute('color') as THREE.BufferAttribute;
    const colors2 = g.getAttribute('aColor2') as THREE.BufferAttribute;
    tmpColor.set(color);
    for (let i = 0; i < position.count; i++) {
      const w = Math.max(0, Math.min(1, weight(position.getX(i), position.getY(i), position.getZ(i))));
      if (w <= 0) continue;
      for (const attr of [colors, colors2]) {
        const r = attr.getX(i);
        const gg = attr.getY(i);
        const b = attr.getZ(i);
        // Its shade factor is kept: the brightest channel's ratio to the original colour's, near enough for skin.
        attr.setXYZ(i, r + (tmpColor.r * 0.95 - r) * w, gg + (tmpColor.g * 0.95 - gg) * w, b + (tmpColor.b * 0.95 - b) * w);
      }
    }
    return this;
  }

  /**
   * Multiplies the last part's colours by `factor(x, y, z)` at each vertex (its position as placed): crease shading in
   * cloth, the darker grooves and the sheen of hair. Both colour attributes, so the patterned shade keeps up.
   */
  /**
   * Zero clipping: raises every vertex of the last part above height `above` by `by` (the ones below stay), so a long
   * thin piece (an umbrella's pole) grows and what it holds up (the canopy) rides up whole.
   */
  liftLast(above: number, by: number): this {
    const g = this.parts[this.parts.length - 1];
    if (!g) return this;
    const position = g.getAttribute('position');
    for (let i = 0; i < position.count; i++) if (position.getY(i) > above) position.setY(i, position.getY(i) + by);
    g.boundingBox = null;
    g.boundingSphere = null;
    return this;
  }

  tintLast(factor: (x: number, y: number, z: number) => number): this {
    const g = this.parts[this.parts.length - 1];
    if (!g) return this;
    const position = g.getAttribute('position');
    const colors = g.getAttribute('color') as THREE.BufferAttribute;
    const colors2 = g.getAttribute('aColor2') as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i++) {
      const k = factor(position.getX(i), position.getY(i), position.getZ(i));
      if (k === 1) continue;
      for (const attr of [colors, colors2]) attr.setXYZ(i, Math.min(1, attr.getX(i) * k), Math.min(1, attr.getY(i) * k), Math.min(1, attr.getZ(i) * k));
    }
    return this;
  }

  /** Box by centre and size. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, rotY = 0, style?: PartStyle): this {
    // Visual overhaul: in the new look every box big enough on all sides has rounded edges (a bevel that catches the
    // light, the diorama look of the references); thin slabs, overlays and floors stay sharp so nothing new overlaps.
    const side = Math.min(w, h, d);
    const geometry = NEW_LOOK && side >= BEVEL.minSide ? new RoundedBoxGeometry(w, h, d, 1, Math.min(BEVEL.max, side * BEVEL.share)) : new THREE.BoxGeometry(w, h, d);
    return this.add(geometry, color, x, y, z, 0, rotY, 0, style);
  }

  /** Box spanning a floor rect between two heights. */
  slab(r: Rect, y0: number, y1: number, color: string, dz = 0, inset = 0, style?: PartStyle): this {
    const w = r.x1 - r.x0 - inset * 2;
    const d = r.z1 - r.z0 - inset * 2;
    if (w <= 0 || d <= 0 || y1 <= y0) return this;
    return this.box((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2 + dz, w, y1 - y0, d, color, 0, style);
  }

  /** Box with rounded vertical edges (cushions, cabinets, bodies), `radius` in metres. */
  rounded(x: number, y: number, z: number, w: number, h: number, d: number, radius: number, color: string, style?: PartStyle, rotY = 0): this {
    const r = Math.min(radius, w / 2 - 1e-3, d / 2 - 1e-3);
    const shape = new THREE.Shape();
    const hw = w / 2 - r;
    const hd = d / 2 - r;
    shape.moveTo(-hw, -d / 2);
    shape.lineTo(hw, -d / 2);
    shape.absarc(hw, -hd, r, -Math.PI / 2, 0, false);
    shape.lineTo(w / 2, hd);
    shape.absarc(hw, hd, r, 0, Math.PI / 2, false);
    shape.lineTo(-hw, d / 2);
    shape.absarc(-hw, hd, r, Math.PI / 2, Math.PI, false);
    shape.lineTo(-w / 2, -hd);
    shape.absarc(-hw, -hd, r, Math.PI, Math.PI * 1.5, false);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 4 });
    geometry.rotateX(Math.PI / 2);
    geometry.translate(0, h / 2, 0);
    return this.add(geometry, color, x, y, z, 0, rotY, 0, style);
  }

  cylinder(x: number, y: number, z: number, radiusTop: number, radiusBottom: number, height: number, color: string, segments = 10, axis: 'x' | 'y' | 'z' = 'y', style?: PartStyle): this {
    const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments);
    if (axis === 'x') return this.add(geometry, color, x, y, z, 0, 0, Math.PI / 2, style);
    if (axis === 'z') return this.add(geometry, color, x, y, z, Math.PI / 2, 0, 0, style);
    return this.add(geometry, color, x, y, z, 0, 0, 0, style);
  }

  /** Smooth sphere (or squashed ellipsoid via `sy`). */
  sphere(x: number, y: number, z: number, radius: number, color: string, detail = 1, sy = 1, style?: PartStyle): this {
    const segments = 6 + detail * 4;
    const geometry = new THREE.SphereGeometry(radius, segments, Math.max(4, Math.round(segments * 0.7)));
    if (sy !== 1) geometry.scale(1, sy, 1);
    return this.add(geometry, color, x, y, z, 0, 0, 0, style ?? { shade: 0.85 });
  }

  cone(x: number, y: number, z: number, radius: number, height: number, color: string, segments = 8, style?: PartStyle): this {
    return this.add(new THREE.ConeGeometry(radius, height, segments), color, x, y, z, 0, 0, 0, style);
  }

  /** Triangular prism roof along z, apex along the z axis. */
  prism(x: number, y: number, z: number, w: number, h: number, d: number, color: string, style?: PartStyle): this {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0);
    shape.lineTo(w / 2, 0);
    shape.lineTo(0, h);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
    geometry.translate(0, 0, -d / 2);
    return this.add(geometry, color, x, y, z, 0, 0, 0, style ?? { shade: 1 });
  }

  /** Flat disc lying on the floor (rugs, plates, clock faces). */
  disc(x: number, y: number, z: number, radius: number, color: string, segments = 20, style?: PartStyle): this {
    return this.add(new THREE.CylinderGeometry(radius, radius, 0.01, segments), color, x, y, z, 0, 0, 0, style ?? { shade: 1 });
  }

  get isEmpty(): boolean {
    return this.parts.length === 0;
  }

  /** How many parts so far (with `partStarts` after `build`, where a run of parts begins and ends in vertices). */
  get partCount(): number {
    return this.parts.length;
  }

  build(): THREE.BufferGeometry {
    if (this.parts.length === 0) return new THREE.BufferGeometry();
    const merged = mergeGeometries(this.parts, false);
    // Where each part starts (in vertices), so the geometry audit can tell parts of one mesh apart.
    const starts: number[] = [];
    let offset = 0;
    for (const part of this.parts) {
      starts.push(offset);
      offset += part.getAttribute('position').count;
    }
    merged.userData.partStarts = starts;
    merged.userData.partLooks = this.looks.slice();
    this.endObject();
    // Objects as vertex ranges [start, end).
    const marks = this.marks.filter((m) => m.to > m.from);
    merged.userData.objects = marks.map((m) => ({ label: m.label, start: starts[m.from], end: m.to < starts.length ? starts[m.to] : offset }));
    // Zero clipping: each object's box (geometry space), so effects can keep out of solid things (world/SolidField.ts).
    const box = new THREE.Box3();
    merged.userData.objectBoxes = marks.map((m) => {
      box.makeEmpty();
      for (let p = m.from; p < Math.min(m.to, this.parts.length); p++) {
        const part = this.parts[p];
        if (!part.boundingBox) part.computeBoundingBox();
        box.union(part.boundingBox as THREE.Box3);
      }
      return { label: m.label, min: box.min.toArray(), max: box.max.toArray() };
    });
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    this.looks.length = 0;
    this.marks.length = 0;
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    return merged;
  }
}

/** Joins textured planes (same material) into one geometry: one draw call for a set of signs, posters or decals. */
export function mergePlanes(planes: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vertices = 0;
  let indices = 0;
  for (const p of planes) {
    vertices += p.getAttribute('position').count;
    indices += p.getIndex()?.count ?? 0;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2);
  const index: number[] = [];
  let v = 0;
  for (const p of planes) {
    const pos = p.getAttribute('position');
    const nor = p.getAttribute('normal');
    const tex = p.getAttribute('uv');
    // Written in place (no small array per vertex).
    for (let i = 0; i < pos.count; i++) {
      const o = (v + i) * 3;
      position[o] = pos.getX(i);
      position[o + 1] = pos.getY(i);
      position[o + 2] = pos.getZ(i);
      if (nor) {
        normal[o] = nor.getX(i);
        normal[o + 1] = nor.getY(i);
        normal[o + 2] = nor.getZ(i);
      }
      uv[(v + i) * 2] = tex.getX(i);
      uv[(v + i) * 2 + 1] = tex.getY(i);
    }
    const idx = p.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) index.push(idx.getX(i) + v);
    v += pos.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  // Normals too: without them three switches to a flat-shading shader variant, compiled mid-game (session 19).
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Window panes: single vertical quads with their own uvs (the pane material paints the glow, the gradient
 * and the curtains) and a tint (the curtains' colour; white for none). A pane facing the room carries
 * uv.y in 1..2, so one material draws lamplit glass from outside and night glass from inside. No top or
 * edge faces, so nothing glows when seen from above.
 */
export class PaneBuilder {
  private readonly position: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly normal: number[] = [];

  /** A pane spanning z0..z1 and y0..y1 in the plane x = `x`, facing +x (dir 1) or −x (dir −1). */
  paneX(x: number, y0: number, y1: number, z0: number, z1: number, dir: 1 | -1, inside: boolean, tint = '#FFFFFF'): this {
    const v = inside ? 1 : 0;
    const a = [x, y0, z0, 0, v];
    const b = [x, y0, z1, 1, v];
    const c = [x, y1, z1, 1, v + 1];
    const d = [x, y1, z0, 0, v + 1];
    // Counter-clockwise seen from the side the pane faces.
    const tris = dir > 0 ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
    return this.push(tris, [dir, 0, 0], tint);
  }

  /** A pane spanning x0..x1 and y0..y1 in the plane z = `z`, facing +z (dir 1) or −z. */
  paneZ(z: number, y0: number, y1: number, x0: number, x1: number, dir: 1 | -1, inside: boolean, tint = '#FFFFFF'): this {
    const v = inside ? 1 : 0;
    const a = [x0, y0, z, 0, v];
    const b = [x1, y0, z, 1, v];
    const c = [x1, y1, z, 1, v + 1];
    const d = [x0, y1, z, 0, v + 1];
    const tris = dir > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    return this.push(tris, [0, 0, dir], tint);
  }

  private push(tris: number[][], n: number[], tint: string): this {
    tmpColor.set(tint);
    for (const t of tris) {
      this.position.push(t[0], t[1], t[2]);
      this.uv.push(t[3], t[4]);
      this.color.push(tmpColor.r, tmpColor.g, tmpColor.b);
      this.normal.push(n[0], n[1], n[2]);
    }
    return this;
  }

  get isEmpty(): boolean {
    return this.position.length === 0;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/**
 * Final audit (B04): a merged geometry cut into lengths along z, so the renderer can leave out the lengths the camera
 * does not see. A whole station's forecourt (flower beds, gardens, hedges, lamps) was one mesh of about 155,000
 * triangles, drawn in full however little of it was on screen. Each labelled object (and each unlabelled part) goes
 * whole into the length its middle falls in, so the geometry audit still finds every object, and the parts keep their
 * order; the part and object ranges are carried over. Indexed geometry, or one without part ranges, comes back as is.
 */
export function splitAlongZ(geometry: THREE.BufferGeometry, length: number): THREE.BufferGeometry[] {
  const starts = geometry.userData.partStarts as number[] | undefined;
  const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!starts || !position || geometry.getIndex() || starts.length === 0) return [geometry];
  const count = position.count;
  const looks = (geometry.userData.partLooks ?? []) as unknown[];
  const objects = (geometry.userData.objects ?? []) as { label: string; start: number; end: number }[];
  const ends = starts.map((_, i) => (i + 1 < starts.length ? starts[i + 1] : count));
  const middleZ = (a: number, b: number): number => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let v = a; v < b; v++) {
      const z = position.getZ(v);
      if (z < lo) lo = z;
      if (z > hi) hi = z;
    }
    return b > a ? (lo + hi) / 2 : 0;
  };
  // Each part's length: its object's, or its own.
  const key = new Array<number>(starts.length);
  const objectOf = new Array<number>(starts.length).fill(-1);
  objects.forEach((o, k) => {
    const z = Math.floor(middleZ(o.start, o.end) / length);
    // The first part at or after the object's start (parts are in order), then on while they lie inside it.
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] < o.start) lo = mid + 1; else hi = mid;
    }
    for (let p = lo; p < starts.length && ends[p] <= o.end; p++) { key[p] = z; objectOf[p] = k; }
  });
  for (let p = 0; p < starts.length; p++) if (objectOf[p] < 0) key[p] = Math.floor(middleZ(starts[p], ends[p]) / length);
  const keys = [...new Set(key)].sort((a, b) => a - b);
  if (keys.length <= 1) return [geometry];
  const names = Object.keys(geometry.attributes);
  return keys.map((k) => {
    const parts: number[] = [];
    let size = 0;
    for (let p = 0; p < starts.length; p++) if (key[p] === k) { parts.push(p); size += ends[p] - starts[p]; }
    const out = new THREE.BufferGeometry();
    for (const name of names) {
      const src = geometry.getAttribute(name) as THREE.BufferAttribute;
      const n = src.itemSize;
      const array = new (src.array.constructor as new (len: number) => THREE.TypedArray)(size * n);
      let o = 0;
      for (const p of parts) {
        array.set((src.array as THREE.TypedArray).subarray(starts[p] * n, ends[p] * n), o);
        o += (ends[p] - starts[p]) * n;
      }
      const Ctor = src.constructor as new (array: THREE.TypedArray, itemSize: number, normalized?: boolean) => THREE.BufferAttribute;
      out.setAttribute(name, new Ctor(array, n, src.normalized));
    }
    const newStarts: number[] = [];
    const where = new Map<number, number>();
    let at = 0;
    for (const p of parts) {
      where.set(p, at);
      newStarts.push(at);
      at += ends[p] - starts[p];
    }
    out.userData.partStarts = newStarts;
    out.userData.partLooks = parts.map((p) => looks[p]);
    const objs: { label: string; start: number; end: number }[] = [];
    const boxes: unknown[] = [];
    const objectBoxes = (geometry.userData.objectBoxes ?? []) as unknown[];
    // An object's parts are consecutive here too (they share its length and keep their order).
    let cur = -1;
    for (const p of parts) {
      const i = objectOf[p];
      if (i < 0) { cur = -1; continue; }
      const start = where.get(p) as number;
      const end = start + ends[p] - starts[p];
      if (i === cur) objs[objs.length - 1].end = end;
      else { objs.push({ label: objects[i].label, start, end }); boxes.push(objectBoxes[i]); }
      cur = i;
    }
    out.userData.objects = objs;
    if (geometry.userData.objectBoxes) out.userData.objectBoxes = boxes.filter(Boolean);
    out.computeBoundingSphere();
    out.computeBoundingBox();
    return out;
  });
}

/**
 * Final audit (B06): the static world's per-vertex data in smaller numbers. A carriage's merged mesh carried 72 bytes a
 * vertex, all 32-bit floats (1.6 million vertices for a full train, about 113 MB, held twice: in the page and on the
 * GPU). Normals become 16-bit normalised integers, colours 16-bit floats and the surface (roughness, metalness, glow,
 * sheen, all 0–1) 8-bit; positions and the pattern stay floats. 42 bytes a vertex; the shaders read the same values.
 */
const COMPACT: Record<string, { type: 'int16' | 'half' | 'uint8' }> = {
  normal: { type: 'int16' },
  // Colours reach 1.25 (a part shaded brighter than its paint): 16-bit floats, not 0–1 integers.
  color: { type: 'half' },
  aColor2: { type: 'half' },
  aSurface: { type: 'uint8' },
};

let welding = true;
/** The geometry audit reads merged meshes part by part in vertex order: it builds them unwelded. */
export function setWelding(on: boolean): void {
  welding = on;
}

/**
 * Final audit (B06): a merged mesh's shared corners welded (an index, in place), in slices. GeoBuilder repeats every
 * corner for each triangle it belongs to: welded, a carriage's meshes keep about 40% of their vertices (31.9 → 14.6 MB
 * on a full Route 1 train, the platform 27 → 10 MB) and the vertex shader runs less. The weld keeps the first copy of
 * each corner in order, so an index position is the old vertex position: draw ranges, groups and part starts read the
 * same. Only GeoBuilder's merges (`partStarts`); never a cached one, nor one something reshapes vertex by vertex.
 */
export function* weldSteps(geometry: THREE.BufferGeometry): Generator<void, void, void> {
  if (!welding || geometry.index || !geometry.userData.partStarts || geometry.userData.shared || geometry.userData.compact) return;
  const welded = yield* weldVertexSteps(geometry, 1e-4);
  if (welded === geometry || !welded.index) return;
  for (const name of Object.keys(geometry.attributes)) geometry.setAttribute(name, welded.getAttribute(name));
  geometry.setIndex(welded.index);
}

export function compactGeometry(geometry: THREE.BufferGeometry): void {
  // A cached geometry others copy from as floats (an item, a model) stays as it is.
  if (geometry.userData.compact || geometry.userData.shared) return;
  // Safe mode (config/safeMode.ts): 32-bit vertex data only, the format every WebGL 2 driver and emulator draws.
  if (SAFE_MODE) {
    geometry.userData.compact = true;
    return;
  }
  for (const [name, spec] of Object.entries(COMPACT)) {
    const attr = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!attr || (attr as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || !(attr.array instanceof Float32Array)) continue;
    const src = attr.array;
    const n = src.length;
    if (spec.type === 'half') {
      // The constructor takes the half floats' bits (it copies them into a Uint16Array), so convert first.
      const half = new Uint16Array(n);
      for (let i = 0; i < n; i++) half[i] = THREE.DataUtils.toHalfFloat(src[i]);
      geometry.setAttribute(name, new THREE.Float16BufferAttribute(half, attr.itemSize));
      continue;
    }
    let out: Int16Array | Uint8Array;
    if (spec.type === 'int16') {
      out = new Int16Array(n);
      for (let i = 0; i < n; i++) out[i] = Math.round(Math.max(-1, Math.min(1, src[i])) * 32767);
    } else {
      out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = Math.round(Math.max(0, Math.min(1, src[i])) * 255);
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(out, attr.itemSize, true));
  }
  geometry.userData.compact = true;
}

/** `compactGeometry` for every mesh under a root, one geometry a step (each a point where a frame may end). */
export function* compactSteps(root: THREE.Object3D): Generator<void, void, void> {
  const geometries = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry && !mesh.userData.keepFloat && !geometries.has(mesh.geometry)) geometries.add(mesh.geometry);
    // The opening's tarp reshapes its vertices from a copy of them every frame: never welded.
    if (mesh.isMesh && mesh.userData.tarp) mesh.geometry.userData.noWeld = true;
  });
  for (const geometry of geometries) {
    if (geometry.userData.compact) continue;
    if (!geometry.userData.noWeld) yield* weldSteps(geometry);
    compactGeometry(geometry);
    yield;
  }
}

/** Zero clipping: a geometry moved after it was built takes its objects' boxes (world/SolidField.ts) with it. */
export function shiftObjectBoxes(geometry: THREE.BufferGeometry, x: number, y: number, z: number): void {
  const boxes = geometry.userData.objectBoxes as { min: number[]; max: number[] }[] | undefined;
  if (!boxes) return;
  for (const b of boxes) {
    b.min = [b.min[0] + x, b.min[1] + y, b.min[2] + z];
    b.max = [b.max[0] + x, b.max[1] + y, b.max[2] + z];
  }
}
