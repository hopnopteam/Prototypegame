/**
 * Geometry audit (dev tool, not part of the game): builds the whole train at every refurbishment tier with
 * every exterior upgrade, the locomotive, the rear deck and a platform, then looks for overlapping faces
 * that share a plane (or sit within a few millimetres of one). Those are what flicker ("z-fight") as the
 * camera moves, worst on phones with low-precision depth buffers.
 *
 * Build: ENTRY=src/geoaudit.ts OUT=geoaudit.html node scripts/build.mjs; run: node scripts/geo-audit.mjs.
 */
import * as THREE from 'three';
import { DEFAULT_TRAIN } from './config/content';
import { maxTier } from './config/classes';
import type { CarriageType } from './core/types';
import { CarriageView, FLOOR_Y } from './world/CarriageView';
import { setWelding } from './world/geo';
import { ExteriorView } from './world/ExteriorView';
import { carriageOriginZ, getLayout, trainRearZ } from './world/layout';
import { LocomotiveView } from './world/LocomotiveView';
import { RIVALS } from './config/press';
import { BED_MESS, MESS_PIECES } from './world/Mess';
import { PlatformView } from './world/PlatformView';
import { buildRearDeck } from './world/RearDeck';

// The audit reads merged meshes part by part in vertex order: build them unwelded (the shapes are the same).
setWelding(false);

/** Faces closer than this (metres) along their normal count as coplanar. */
// The game's loading screen is not part of the audit page.
document.getElementById('loader')?.remove();
const SEPARATION = 0.003;
/** Overlap smaller than this (m²) is an edge touch, not a flicker. */
const MIN_AREA = 2e-4;
/** The camera looks down from +z at 55°: faces turned away from it cannot flicker on screen. */
const TO_CAMERA = new THREE.Vector3(0, Math.sin(THREE.MathUtils.degToRad(55)), Math.cos(THREE.MathUtils.degToRad(55)));

interface Tri {
  p: THREE.Vector3[];
  n: THREE.Vector3;
  d: number;
  part: string;
  label: string;
  /** Material and colour: two coplanar faces that render identically cannot visibly flicker. */
  look: string;
}

export interface AuditIssue {
  a: string;
  b: string;
  at: [number, number, number];
  normal: [number, number, number];
  gap: number;
  area: number;
}

function collect(root: THREE.Object3D): Tri[] {
  root.updateMatrixWorld(true);
  const tris: Tri[] = [];
  const m = new THREE.Matrix4();
  const inst = new THREE.Matrix4();
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const pos = geometry.getAttribute('position');
    if (!pos) return;
    const index = geometry.getIndex();
    const starts = (geometry.userData.partStarts as number[] | undefined) ?? [0];
    const looks = (geometry.userData.partLooks as string[] | undefined) ?? [];
    const material = Array.isArray(mesh.material) ? 'multi' : (mesh.material.name || mesh.material.type);
    const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
    const copies = instanced ? instanced.count : 1;
    const color = geometry.getAttribute('color');
    const triCount = index ? index.count / 3 : pos.count / 3;
    for (let c = 0; c < copies; c++) {
      m.copy(mesh.matrixWorld);
      if (instanced) {
        instanced.getMatrixAt(c, inst);
        m.multiply(inst);
      }
      for (let t = 0; t < triCount; t++) {
        const ids = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
        ids.forEach((id, k) => v[k].fromBufferAttribute(pos, id).applyMatrix4(m));
        const n = new THREE.Vector3().subVectors(v[1], v[0]).cross(new THREE.Vector3().subVectors(v[2], v[0]));
        const len = n.length();
        if (len < 1e-7) continue;
        n.divideScalar(len);
        if (n.dot(TO_CAMERA) < -0.1) continue;
        let part = 0;
        while (part + 1 < starts.length && starts[part + 1] <= ids[0]) part++;
        const rgb = color ? `#${new THREE.Color(color.getX(ids[0]), color.getY(ids[0]), color.getZ(ids[0])).getHexString()}` : '';
        tris.push({
          p: v.map((x) => x.clone()),
          n,
          d: n.dot(v[0]),
          part: `${mesh.uuid}:${c}:${part}`,
          look: `${Array.isArray(mesh.material) ? 'multi' : mesh.material.uuid}|${looks[part] ?? rgb}`,
          label: `${mesh.name || mesh.parent?.name || 'mesh'}/${material}${instanced ? `#${c}` : ''} part ${part} ${looks[part] ?? rgb}`,
        });
      }
    }
  });
  return tris;
}

/** Area of the overlap of two triangles in their shared plane (Sutherland–Hodgman clipping). */
function overlapArea(a: Tri, b: Tri): [number, THREE.Vector3 | null] {
  const n = a.n;
  const u = Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  u.sub(n.clone().multiplyScalar(u.dot(n))).normalize();
  const w = new THREE.Vector3().crossVectors(n, u);
  const flat = (t: Tri): [number, number][] => t.p.map((p) => [p.dot(u), p.dot(w)]);
  let poly = flat(a);
  const clip = flat(b);
  // Make the clip triangle counter-clockwise.
  const area2 = (q: [number, number][]): number => q.reduce((s, p, i) => { const r = q[(i + 1) % q.length]; return s + p[0] * r[1] - r[0] * p[1]; }, 0);
  if (area2(clip) < 0) clip.reverse();
  for (let i = 0; i < 3 && poly.length > 0; i++) {
    const [ax, ay] = clip[i];
    const [bx, by] = clip[(i + 1) % 3];
    const inside = (p: [number, number]): boolean => (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax) >= 0;
    const next: [number, number][] = [];
    for (let k = 0; k < poly.length; k++) {
      const cur = poly[k];
      const prev = poly[(k + poly.length - 1) % poly.length];
      const ci = inside(cur);
      const pi = inside(prev);
      if (ci !== pi) {
        const dx = cur[0] - prev[0];
        const dy = cur[1] - prev[1];
        const den = (bx - ax) * dy - (by - ay) * dx;
        const tt = den === 0 ? 0 : ((ax - prev[0]) * (by - ay) - (ay - prev[1]) * (bx - ax)) / -den;
        next.push([prev[0] + dx * tt, prev[1] + dy * tt]);
      }
      if (ci) next.push(cur);
    }
    poly = next;
  }
  if (poly.length < 3) return [0, null];
  const cx = poly.reduce((sum, p) => sum + p[0], 0) / poly.length;
  const cy = poly.reduce((sum, p) => sum + p[1], 0) / poly.length;
  const point = n.clone().multiplyScalar(a.d).add(u.clone().multiplyScalar(cx)).add(w.clone().multiplyScalar(cy));
  return [Math.abs(area2(poly)) / 2, point];
}

/** Can the camera see this spot? Rays toward the camera (and from either side of it) that nothing blocks. */
const raycaster = new THREE.Raycaster();
const SIGHTLINES = [TO_CAMERA.clone(), TO_CAMERA.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), 0.35), TO_CAMERA.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), -0.35)];
function visible(targets: THREE.Object3D[], point: THREE.Vector3, n: THREE.Vector3): boolean {
  const origin = point.clone().add(n.clone().multiplyScalar(0.004));
  for (const dir of SIGHTLINES) {
    if (dir.dot(n) <= 0.02) continue;
    raycaster.set(origin, dir);
    raycaster.near = 0.001;
    raycaster.far = 30;
    if (raycaster.intersectObjects(targets, false).length === 0) return true;
  }
  return false;
}

export function audit(root: THREE.Object3D): AuditIssue[] {
  const tris = collect(root);
  const buckets = new Map<string, Tri[]>();
  const key = (t: Tri, dShift: number): string => `${Math.round(t.n.x * 40)},${Math.round(t.n.y * 40)},${Math.round(t.n.z * 40)}|${Math.round(t.d / SEPARATION) + dShift}`;
  for (const t of tris) {
    const k = key(t, 0);
    const list = buckets.get(k) ?? [];
    list.push(t);
    buckets.set(k, list);
  }
  const issues = new Map<string, AuditIssue>();
  // Meshes only (sprites need a camera to be ray-tested, and never flicker against geometry).
  const targets: THREE.Object3D[] = [];
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    // A ray from inside a wall must hit the wall's inner faces too, or buried faces would read as visible.
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.side = THREE.DoubleSide;
    targets.push(o);
  });
  const hiddenTries = new Map<string, number>();
  for (const [k, list] of buckets) {
    // Compare within the bucket and with the next bucket along the normal.
    const [nk, dk] = k.split('|');
    const neighbours = buckets.get(`${nk}|${Number(dk) + 1}`) ?? [];
    const pools: [Tri[], Tri[], boolean][] = [[list, list, true], [list, neighbours, false]];
    for (const [A, B, same] of pools) {
      for (let i = 0; i < A.length; i++) {
        const a = A[i];
        for (let j = same ? i + 1 : 0; j < B.length; j++) {
          const b = B[j];
          if (a.part === b.part || a.look === b.look) continue;
          const gap = Math.abs(a.d - b.d);
          if (gap > SEPARATION || a.n.dot(b.n) < 0.999) continue;
          const [area, point] = overlapArea(a, b);
          if (area < MIN_AREA || !point) continue;
          // Nearly parallel planes can share an offset yet stand apart where they actually overlap (a gently tilted
          // triangle of the Riviera's sand over the flat deck below it): measure the gap there too.
          if (Math.abs(b.n.dot(point) - b.d) > SEPARATION && Math.abs(a.n.dot(point) - a.d) < SEPARATION) continue;
          const id = [a.label, b.label].sort().join(' × ');
          const prev = issues.get(id);
          if (prev) {
            prev.area += area;
            continue;
          }
          // The cap on ray tests is per pair of parts and per metre of floor, never per label: labels like
          // "mesh/MeshStandardMaterial part N" are shared by many meshes, and a label-wide cap once hid two real
          // overlaps behind four hidden ones elsewhere (found 4 Dec).
          const where = `${a.part < b.part ? a.part + ':' + b.part : b.part + ':' + a.part}@${Math.round(point.x)},${Math.round(point.y)},${Math.round(point.z)}`;
          const tries = hiddenTries.get(where) ?? 0;
          if (tries >= 4) continue;
          if (!visible(targets, point, a.n)) {
            hiddenTries.set(where, tries + 1);
            continue;
          }
          const c = point;
          issues.set(id, { a: a.label, b: b.label, at: [+c.x.toFixed(2), +c.y.toFixed(3), +c.z.toFixed(2)], normal: [+a.n.x.toFixed(2), +a.n.y.toFixed(2), +a.n.z.toFixed(2)], gap: +gap.toFixed(4), area });
        }
      }
    }
  }
  return [...issues.values()].sort((x, y) => y.area - x.area);
}

/** Two objects clip when they overlap by more than this along both floor axes... */
const CLIP_XZ = 0.01;
/** ...and more than this in height (resting contact, a pillow sinking into a mattress, is fine). */
const CLIP_Y = 0.03;

export interface ClipIssue {
  a: string;
  b: string;
  carriage: string;
  at: [number, number, number];
  overlap: [number, number, number];
}

interface ObjBox {
  label: string;
  box: THREE.Box3;
}

const visibleInTree = (o: THREE.Object3D | null): boolean => {
  for (let n = o; n; n = n.parent) if (!n.visible) return false;
  return true;
};

/**
 * Object clipping: every tagged object in a carriage (furniture, fixtures, stock, mess, comforts, decor)
 * as a world box, checked against every other object and every wall. Boxes are conservative for round
 * things, so a finding is either a real intersection or two things placed too tight to read cleanly.
 */
export function objectAudit(view: CarriageView): ClipIssue[] {
  const walls: ObjBox[] = view.layout.walls.map((w) => ({
    label: `wall(${w.kind} ${w.x0.toFixed(2)},${w.z0.toFixed(2)})`,
    box: new THREE.Box3(new THREE.Vector3(w.x0, FLOOR_Y, w.z0), new THREE.Vector3(w.x1, FLOOR_Y + w.height, w.z1)).applyMatrix4(view.group.matrixWorld),
  }));
  return groupAudit(view.group, walls);
}

/** The same check for any group of tagged objects (the platform, the exterior). */
export function groupAudit(group: THREE.Object3D, walls: ObjBox[] = []): ClipIssue[] {
  group.updateMatrixWorld(true);
  const objects: ObjBox[] = [];
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    // A tagged group (a character, a kiosk) is one object, whatever it is made of.
    if (typeof o.userData.object === 'string' && !(o as THREE.Mesh).isMesh) {
      // Shadows on the floor (a figure's blob and its long cast shadow) are not solid: left out of its box.
      const box = new THREE.Box3();
      o.traverse((c) => {
        const cm = c as THREE.Mesh;
        if (cm.isMesh && !cm.userData.noAudit && visibleInTree(cm)) box.union(new THREE.Box3().setFromObject(cm));
      });
      objects.push({ label: o.userData.object, box });
      return;
    }
    visit(o);
    for (const child of o.children) walk(child);
  };
  const visit = (o: THREE.Object3D): void => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !visibleInTree(mesh)) return;
    const geometry = mesh.geometry;
    const ranges = geometry.userData.objects as { label: string; start: number; end: number }[] | undefined;
    const position = geometry.getAttribute('position');
    if (ranges && position) {
      for (const r of ranges) {
        const box = new THREE.Box3();
        for (let i = r.start; i < r.end; i++) box.expandByPoint(v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
        objects.push({ label: r.label, box });
      }
    } else if (typeof mesh.userData.object === 'string') {
      objects.push({ label: mesh.userData.object, box: new THREE.Box3().setFromObject(mesh) });
    }
    const inst = o as THREE.InstancedMesh;
    if (inst.isInstancedMesh && typeof inst.userData.stock === 'string') {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, m);
        m.premultiply(inst.matrixWorld);
        objects.push({ label: `${inst.userData.stock}#${i}`, box: geometry.boundingBox!.clone().applyMatrix4(m) });
      }
    }
  };
  walk(group);
  const issues: ClipIssue[] = [];
  const check = (a: ObjBox, b: ObjBox): void => {
    const ox = Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x);
    const oy = Math.min(a.box.max.y, b.box.max.y) - Math.max(a.box.min.y, b.box.min.y);
    const oz = Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z);
    if (ox <= CLIP_XZ || oz <= CLIP_XZ || oy <= CLIP_Y) return;
    const c = new THREE.Vector3();
    a.box.getCenter(c);
    issues.push({ a: a.label, b: b.label, carriage: group.name, at: [+c.x.toFixed(2), +c.y.toFixed(2), +(c.z - group.position.z).toFixed(2)], overlap: [+ox.toFixed(3), +oy.toFixed(3), +oz.toFixed(3)] });
  };
  for (let i = 0; i < objects.length; i++) {
    if (DRAPED.has(objects[i].label)) continue;
    for (let j = i + 1; j < objects.length; j++) {
      if (DRAPED.has(objects[j].label)) continue;
      // Stock of one kind stacks by design (a towel on a towel), and a rack or shelf holds its own stock.
      if (objects[i].label.split('#')[0] === objects[j].label.split('#')[0] && objects[i].label.includes('#')) continue;
      if (holds(objects[i].label, objects[j].label) || holds(objects[j].label, objects[i].label)) continue;
      // A lamp's glowing shade is built in the lamp material but is part of the same lamp.
      if (objects[i].label.replace('~glow', '') === objects[j].label.replace('~glow', '') && objects[i].box.getCenter(v).distanceTo(objects[j].box.getCenter(new THREE.Vector3())) < 0.6) continue;
      check(objects[i], objects[j]);
    }
    if (!IN_WALL.has(objects[i].label.split('#')[0])) for (const w of walls) check(objects[i], w);
  }
  return issues;
}

/** Zero clipping: a floor-standing object floating this far over the floor, or sunk this far into it, is a finding. */
const FLOAT_MIN = 0.008;
const FLOAT_MAX = 0.09;
const SINK = 0.03;
/**
 * Floating and sunk (zero clipping, §2A): every tagged object whose bottom sits just over the floor with nothing under
 * it (it should stand on the floor), or that passes down through the floor. Things hung on walls, stood on furniture
 * or lying in a floor hole by design are above FLOAT_MAX, on another object, or listed in RESTING_ALLOW.
 */
export function restingAudit(view: CarriageView): ClipIssue[] {
  const group = view.group;
  group.updateMatrixWorld(true);
  const boxes: ObjBox[] = [];
  const v = new THREE.Vector3();
  group.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const ranges = mesh.geometry.userData.objects as { label: string; start: number; end: number }[] | undefined;
    const pos = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex();
    if (!ranges || !pos) return;
    for (const r of ranges) {
      const box = new THREE.Box3();
      for (let i = r.start; i < r.end; i++) box.expandByPoint(v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld));
      boxes.push({ label: r.label, box });
    }
  });
  const floor = FLOOR_Y + group.position.y;
  // Every low upward-facing surface (a carpet, deck boards, the sand, a raised floor), tagged or not: a piece resting on
  // one rests on the floor.
  const surfaces: number[] = [];
  const a = new THREE.Vector3(), b2 = new THREE.Vector3(), c2 = new THREE.Vector3(), n = new THREE.Vector3();
  group.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const index = mesh.geometry.getIndex();
    const count = index ? index.count : pos.count;
    // A piece is never its own support: skip every tagged object's triangles but the floor dressing's.
    const ranges = ((mesh.geometry.userData.objects ?? []) as { label: string; start: number; end: number }[]).filter((r) => !RESTING_ALLOW.some((re) => re.test(r.label.split('#')[0])));
    for (let i = 0; i + 2 < count; i += 3) {
      if (ranges.some((r) => i >= r.start && i < r.end)) continue;
      const at = (k: number, out: THREE.Vector3): THREE.Vector3 => out.fromBufferAttribute(pos, index ? index.getX(k) : k).applyMatrix4(mesh.matrixWorld);
      at(i, a); at(i + 1, b2); at(i + 2, c2);
      const y = (a.y + b2.y + c2.y) / 3;
      if (y < floor - 0.005 || y > floor + FLOAT_MAX + 0.02) continue;
      n.subVectors(b2, a).cross(c2.clone().sub(a));
      if (n.y <= 0 || n.y * n.y < 0.9 * n.lengthSq()) continue;
      surfaces.push(Math.max(a.y, b2.y, c2.y), Math.min(a.x, b2.x, c2.x), Math.max(a.x, b2.x, c2.x), Math.min(a.z, b2.z, c2.z), Math.max(a.z, b2.z, c2.z));
    }
  });
  const onSurface = (box: THREE.Box3): boolean => {
    for (let i = 0; i < surfaces.length; i += 5) {
      const y = surfaces[i];
      if (y > box.min.y + 0.02 || y < box.min.y - 0.04) continue;
      if (surfaces[i + 2] > box.min.x && surfaces[i + 1] < box.max.x && surfaces[i + 4] > box.min.z && surfaces[i + 3] < box.max.z) return true;
    }
    return false;
  };
  const issues: ClipIssue[] = [];
  for (const o of boxes) {
    const base = o.label.split('#')[0];
    if (RESTING_ALLOW.some((re) => re.test(base))) continue;
    const lift = o.box.min.y - floor;
    let bad: string | null = null;
    if (lift > FLOAT_MIN && lift < FLOAT_MAX) {
      // Resting on something else (a rug, a crate, a counter) is fine.
      const under = boxes.some((u) => u !== o && u.box.max.y <= o.box.min.y + 0.02 && u.box.max.y >= o.box.min.y - 0.04 && u.box.max.x > o.box.min.x && u.box.min.x < o.box.max.x && u.box.max.z > o.box.min.z && u.box.min.z < o.box.max.z);
      if (!under && !onSurface(o.box)) bad = 'floating';
    } else if (lift < -SINK && o.box.max.y > floor + 0.02) bad = 'sunk';
    if (!bad) continue;
    const c = o.box.getCenter(new THREE.Vector3());
    issues.push({ a: o.label, b: bad, carriage: group.name, at: [+c.x.toFixed(2), +c.y.toFixed(2), +(c.z - group.position.z).toFixed(2)], overlap: [0, +lift.toFixed(3), 0] });
  }
  return issues;
}
/** Floor dressing and pieces built to sit off the floor or below it by design (each with its reason in docs/CLIPPING_AUDIT.md). */
const RESTING_ALLOW: RegExp[] = [/^mess:/, /^wear:/, /^floor/, /^rug/, /^carpet/, /^hole/, /^debris/, /^puddle/, /^pool/, /^lagoon/, /^blind$/, /^roof$/];

/** Hung inside a wall's window opening by design (session 22: the cabins' blinds), so never checked against walls. */
const IN_WALL = new Set(['blind']);
/**
 * Draped over everything by design (session 23: the canvas sheet over the opening's covered carriage): a cloth
 * resting on the walls and hanging over the windows, so its box holds the whole carriage. Never clip-checked.
 */
const DRAPED = new Set(['roof']);

/** Containers and what they are built to hold (their stock sits inside their box on purpose). */
const HOLDS: Record<string, string[]> = {
  // De-Slop B4: the room's own bedside thing stands on the stool.
  'class:stool': ['room:book', 'room:clock', 'room:paper', 'room:mug'],
  // Phase 2: the restock cart's load lies in it; the booth's canopy stands on the ticket counter; the fruit stall holds its goods.
  'platform:restockCart': ['platform:restockGoods', 'platform:cartLoad'],
  'platform:restockGoods': ['platform:cartLoad'],
  'platform:surfRack': ['platform:surfBoards'],
  'platform:cartAwning': ['platform:restockCart', 'platform:restockGoods', 'platform:cartLoad'],
  'platform:boothPost': ['platform:ticketStand'],
  'platform:boothCanopy': ['platform:boothPost'],
  'platform:stationClock': ['platform:clockFace~glow'],
  // The coast's tiki torch (world/TropicalProps.ts) holds its flame.
  'prop:coatStand': ['prop:coatStand~glow'],
  'platform:fruitStall': ['platform:fruitStallGoods', 'character:keeper'],
  // Session 57: the booking office stands round its counter (and the parcels office round its own); a market umbrella's
  // canopy reaches over its barrow and keeper; the goods lie on their barrows; a letter lies on a bench.
  'platform:bookingOffice': ['platform:ticketStand', 'platform:till', 'platform:ticketRack', 'platform:deskLamp', 'platform:deskLamp~glow', 'platform:deskMug', 'platform:parcelsCounter', 'character:keeper-parcels', 'character:clerk', 'platform:worksCounter', 'character:painter', 'platform:worksSignPosts'],
  // The Riviera: the low ticket kiosk wraps the stand and what stands on it.
  'platform:ticketKiosk': ['platform:ticketStand', 'platform:till', 'platform:ticketRack', 'platform:deskLamp', 'platform:deskLamp~glow', 'platform:deskMug', 'character:clerk'],
  // The coast's decor: candles and string lights glow inside their own pieces; an umbrella shades its loungers; a back-bar stands at the counter's back; a parent's pouf by the ship's palm; the class's champagne on ice by the ottoman.
  'prop:spaDecor': ['prop:spaDecor~glow'],
  'prop:beachDecor': ['prop:beachDecor~glow', 'prop:lounger'],
  'class:ottoman': ['class:champagne'],
  'platform:fruitUmbrella': ['platform:fruitBarrow', 'platform:fruitBarrowGoods', 'character:keeper'],
  'platform:fruitBarrow': ['platform:fruitBarrowGoods', 'character:keeper'],
  'platform:coffeeCart': ['character:keeper-coffee'],
  'platform:flowerCart': ['character:keeper-flowers'],
  'platform:iceCream': ['character:keeper-icecream'],
  'platform:bakery': ['character:keeper-bakery'],
  'platform:parcelsCounter': ['character:keeper-parcels'],
  'platform:worksCounter': ['character:painter'],
  'platform:bench': ['platform:letter', 'character:townsfolk2', 'character:townsfolk3'],
  // Session 55: the news vendor stands under the stall's awning, behind its counter.
  'platform:newsstand': ['character:newsvendor'],
  'platform:trolley': ['platform:trolleyCases'],
  'prop:rack': ['stock:luggage'],
  'prop:luggageRack': ['stock:luggage'],
  'prop:shelfTowel': ['stock:shelfTowel'],
  'prop:shelfRoll': ['stock:shelfRoll'],
  'prop:washShelf': ['stock:towel', 'stock:roll'],
  // Session 53: a toilet cubicle stands round its loo; the shower's corner shelf holds the soaps.
  'fixture:cubicle': ['fixture:toilet'],
  'fixture:shower': ['comfort:soap@shower'],
  // The lobby cat curls up on the reception desk.
  'prop:desk': ['cat'],
  // An unmade bed is built on top of the made one, in pieces that lie on one another (session 23).
  bed: ['mess:bed-sheet', 'mess:bed-duvet', 'mess:bed-corner', 'mess:bed-pillow'],
  'mess:bed-duvet': ['mess:bed-corner', 'mess:bed-sheet'],
  'mess:bed-sheet': ['mess:bed-corner', 'mess:bed-pillow'],
  // The venues (session 20): what stands on the café counter, the bar's back-bar, the pass and the tables.
  'prop:counter': ['prop:espresso', 'prop:pastryCase', 'prop:pastries', 'prop:beans', 'prop:barDecor'],
  'prop:pastryCase': ['prop:pastries'],
  'prop:bar': ['prop:bottles', 'prop:bottles~glow'],
  // The menu tiles' pieces (world/UpgradeProps.ts): the puppet theatre dressed for a show, a cabana over its lounger.
  'prop:puppetTheatre': ['prop:puppetDressing', 'prop:puppetDressing~glow'],
  'prop:cabana': ['prop:lounger'],
  'prop:pass': ['venue:passPlate'],
  'prop:diningTable': ['venue:plates'],
  // Session 21: the cinema's popcorn machine stands on its counter.
  'prop:concession': ['prop:popcornMachine'],
  // Session 23, the platform: what stands on the ticket stand, the station house's lit windows and lanterns on its
  // face, a lamp post's lanterns.
  'platform:ticketStand': ['platform:ticketRack', 'platform:till', 'platform:ticketSignPost', 'platform:deskLamp', 'platform:deskLamp~glow', 'platform:deskMug'],
  'platform:stationHouse': ['platform:houseWindow~glow', 'platform:doorLantern~glow'],
  'platform:lampPost': ['platform:lampPost~glow'],
  'forecourt:lamp': ['forecourt:lamp~glow'],
  // The station house stands in the forecourt's grass (its plinth is set into the ground).
  'forecourt:grass': ['platform:stationHouse'],
};
const holds = (container: string, item: string): boolean => (HOLDS[container] ?? []).includes(item.split('#')[0]);

let messTurn = 0;

/** The whole train at one tier (passenger carriages up to the Royal Suite), every exterior upgrade, a platform with its marketing. */
/**
 * Zero clipping: `partial` builds a part-bought train (every other room locked, every other venue table and extra
 * bought, half the comforts), so a tile's piece is checked against its neighbours bought and not bought.
 */
function scene(tier: number, locked: boolean, views: CarriageView[] = [], extras: THREE.Object3D[] = [], partial = false): THREE.Group {
  const root = new THREE.Group();
  const types: CarriageType[] = [...DEFAULT_TRAIN];
  types.forEach((type, i) => {
    // Passenger carriages climb to the Royal Suite (5); service cars stop at Luxurious (3).
    const t = Math.min(tier, maxTier(type));
    const view = new CarriageView(getLayout(type, t), i, t);
    view.group.name = `${type}@t${t}`;
    view.group.position.z = carriageOriginZ(i);
    const layout = getLayout(type, t);
    layout.cabins.forEach((c) => {
      view.setCabinLocked(c.index, locked || (partial && c.index % 2 === 1));
      view.setDirt(c.index, [true, true, true]);
      // Every mess piece in turn (a guest leaves one, beside the bed) with the unmade bed.
      const pieces = [MESS_PIECES[messTurn % MESS_PIECES.length]];
      view.setMess(c.index, pieces, BED_MESS[messTurn % BED_MESS.length], messTurn + 1);
      messTurn++;
      // Session 22: every blind down (lights out).
      if (!locked) view.setBlind(c.index, 1);
    });
    layout.bathrooms.forEach((b) => view.setBathroomLocked(b.index, locked || (partial && b.index % 2 === 1)));
    // Session 22: the opening's covered first carriage (its roof on, every blind down).
    if (locked && i === 0) {
      view.setCarriageCovered(true);
      view.setAllBlinds(1);
    }
    // Every comfort, so their props are checked against every tier's furniture.
    if (!locked) view.setComforts(partial ? ['lamp', 'minibar', 'rail'] : ['lamp', 'flowers', 'minibar', 'soap', 'rail', 'tv']);
    // Full stock everywhere: the busiest the rooms ever look.
    layout.bathrooms.forEach((b) => view.setBathroomStock(b.index, 99, 99));
    view.setShelfStock(99, 99);
    view.setLuggageCount(99);
    view.setDoorOpen(1);
    // A venue at its fullest: every table, stool and row, every extra, plates on every table and on the pass.
    if (layout.venue) {
      for (const g of layout.venue.groups) {
        view.setVenueGroupOpen(g.index, !partial || g.index % 2 === 0);
        view.setVenueDirty(g.index, true);
      }
      view.setVenueExtras(layout.venue.extras.filter((_, k) => !partial || k % 2 === 0).map((e) => e.key));
      view.setVenuePass(3);
    }
    views.push(view);
    root.add(view.group);
  });
  const loco = new LocomotiveView();
  // Every rival's pennant up (the most the line ever carries).
  loco.setPennants(RIVALS.map((r) => ({ livery: r.livery, trim: r.trim })));
  loco.group.name = 'loco';
  root.add(loco.group);
  const deck = buildRearDeck();
  deck.name = 'deck';
  deck.position.z = trainRearZ(types.length);
  root.add(deck);
  const exterior = new ExteriorView();
  exterior.group.name = 'exterior';
  exterior.build(types, { windowboxes: true, lamps: true, lining: true, nameboards: true, redcarpet: true }, 'The Night Owl');
  exterior.setCarpet(1);
  root.add(exterior.group);
  const platform = new PlatformView();
  platform.group.name = 'platform';
  platform.build(trainRearZ(types.length), 2, 3);
  platform.setMarketing({ posters: true, band: true }, 'The Night Owl', '#5E8A6A', '#EFE6D2');
  // Phase 2: every station upgrade standing on the platform, the second gate at a door well along the train.
  platform.setUpgrades(new Set(['benches', 'booth', 'cart', 'helper', 'trolley', 'kiosk', 'clock', 'gate2', 'surfrack']), 70);
  platform.group.visible = true;
  root.add(platform.group);
  extras.push(platform.group);
  return root;
}

const results: Record<string, AuditIssue[]> = {};
const clips: Record<string, ClipIssue[]> = {};
const SCENES: [number, boolean, boolean][] = [[0, true, false], [0, false, false], [1, false, false], [2, false, false], [3, false, false], [4, false, false], [5, false, false], [1, false, true], [2, false, true], [3, false, true]];
for (const [tier, locked, partial] of SCENES) {
  const key = `tier${tier}${locked ? '-locked' : ''}${partial ? '-partial' : ''}`;
  const views: CarriageView[] = [];
  const extras: THREE.Object3D[] = [];
  results[key] = audit(scene(tier, locked, views, extras, partial));
  clips[key] = [...views.flatMap((view) => [...objectAudit(view), ...restingAudit(view)]), ...extras.flatMap((g) => groupAudit(g))];
}
(window as unknown as { geoAudit: typeof results }).geoAudit = results;
(window as unknown as { clipAudit: typeof clips }).clipAudit = clips;
document.body.dataset.done = '1';
