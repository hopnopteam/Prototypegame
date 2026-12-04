import * as THREE from 'three';

/**
 * Soft cloth (owner, 4 Dec: "towels, bed sheets, bedsheets by pool… they are too stiff… well done graphically", and
 * nothing may clip). Fabric used to be a box or an extrusion with hard top edges. These builders make the same pieces
 * soft: every edge rounded the way a folded or laid cloth is, a gentle puff on top, small wrinkles and a wavy hem.
 * Each piece stays inside the box it replaces (the rounding and wrinkles only take away, the hem's waves are folded
 * back inside), so no new clipping can come from it. Every wrinkle is a fixed function of the seed: no game randomness.
 */

/** A smooth wrinkle field in about [-1, 1]: a few crossing waves, fixed by the seed. */
function wrinkleField(x: number, z: number, seed: number): number {
  return (
    0.5 * Math.sin(x * 9.3 + seed * 1.7) * Math.sin(z * 6.1 + seed * 0.9) +
    0.3 * Math.sin((x * 0.6 + z) * 15.7 + seed * 3.1) +
    0.2 * Math.sin((x - z * 0.7) * 23.3 + seed * 5.3)
  );
}

export interface SoftOptions {
  /** How round the edges are (metres); at most half the thinnest side. */
  radius?: number;
  /** How high the top swells in the middle (metres). */
  puff?: number;
  /** Wrinkle depth (metres), into the cloth only. */
  wrinkle?: number;
  /** Fixes the wrinkles. */
  seed?: number;
  /** Grid spacing (metres): smaller is smoother and heavier. */
  step?: number;
  /** A shape for the top along the length (z from -d/2 to d/2, returns a height to add, ≤ 0 lowers it). */
  profile?: (z: number) => number;
}

/**
 * A soft slab w × h × d centred on the origin (like `GeoBuilder.box` and `rounded`, whose places it takes): a folded towel, a blanket on a bed, a beach towel,
 * a cushion. A subdivided box whose every edge is rounded by `radius`, then a puff on top and wrinkles pressed in.
 */
export function softSlab(w: number, h: number, d: number, opts: SoftOptions = {}): THREE.BufferGeometry {
  const radius = Math.max(0.0005, Math.min(opts.radius ?? Math.min(h / 2, 0.04), h / 2 - 1e-4, w / 2 - 1e-4, d / 2 - 1e-4));
  const step = opts.step ?? 0.045;
  const nx = Math.max(4, Math.ceil(w / step));
  const ny = Math.max(2, Math.ceil(h / Math.min(step, Math.max(h / 2, 0.01))));
  const nz = Math.max(4, Math.ceil(d / step));
  const g = new THREE.BoxGeometry(w, h, d, nx, ny, nz);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const hx = w / 2 - radius;
  const hy = h / 2 - radius;
  const hz = d / 2 - radius;
  const puff = opts.puff ?? 0;
  const wrinkle = opts.wrinkle ?? 0;
  const seed = opts.seed ?? 0;
  const profile = opts.profile;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Round every edge: each point is pushed onto a sphere of `radius` round the nearest point of the inner box.
    c.set(THREE.MathUtils.clamp(v.x, -hx, hx), THREE.MathUtils.clamp(v.y, -hy, hy), THREE.MathUtils.clamp(v.z, -hz, hz));
    const dx = v.x - c.x;
    const dy = v.y - c.y;
    const dz = v.z - c.z;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-9) v.set(c.x + (dx / len) * radius, c.y + (dy / len) * radius, c.z + (dz / len) * radius);
    // How far up the piece this point is (0 bottom, 1 top), and how far in from its edges (1 in the middle).
    const up = (v.y + h / 2) / h;
    const inX = 1 - Math.min(1, Math.abs(v.x) / (w / 2)) ** 4;
    const inZ = 1 - Math.min(1, Math.abs(v.z) / (d / 2)) ** 4;
    let lift = 0;
    // The puff and the profile only move the top half, and never below the bottom.
    if (up > 0.5) {
      const k = (up - 0.5) * 2;
      lift += puff * inX * inZ * k;
      if (profile) lift += profile(v.z) * k * inX;
      // Wrinkles press into the top (never out of the box).
      if (wrinkle > 0) lift -= wrinkle * (0.5 + 0.5 * wrinkleField(v.x, v.z, seed)) * k * (0.3 + 0.7 * inX * inZ);
    }
    // The sides ripple inward a little near the bottom (a hem that lies in soft waves).
    if (wrinkle > 0 && up < 0.6) {
      const k = (0.6 - up) / 0.6;
      const inward = wrinkle * 0.6 * (0.5 + 0.5 * Math.sin((v.x + v.z) * 21 + seed * 2.3)) * k;
      if (Math.abs(v.x) > w / 2 - radius * 1.5) v.x -= Math.sign(v.x) * inward;
      if (Math.abs(v.z) > d / 2 - radius * 1.5) v.z -= Math.sign(v.z) * inward;
    }
    // The top half never sinks below the middle of the cloth (a wrinkle pressed through would meet the floor under it).
    v.y = Math.max(up > 0.5 ? 0 : -h / 2, v.y + lift);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('uv');
  // Smooth across the seams of the box's six faces (they share positions but not vertices).
  const merged = mergeSeams(g);
  merged.computeVertexNormals();
  return merged;
}

/** Welds the box's faces where they meet, so the normals run smoothly round the rounded edges. */
function mergeSeams(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const index = g.getIndex();
  const map = new Map<string, number>();
  const remap = new Uint32Array(pos.count);
  const kept: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    let at = map.get(key);
    if (at === undefined) {
      at = kept.length / 3;
      map.set(key, at);
      kept.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    remap[i] = at;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3));
  const src = index ? Array.from(index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const tris: number[] = [];
  for (let i = 0; i < src.length; i += 3) {
    const a = remap[src[i]];
    const b = remap[src[i + 1]];
    const c = remap[src[i + 2]];
    if (a === b || b === c || a === c) continue;
    tris.push(a, b, c);
  }
  out.setIndex(tris);
  g.dispose();
  return out;
}

/**
 * A towel hung over a rail: it goes up the back, round the rail and down the front, one cloth with a thickness, its
 * front a little shorter, soft folds down its length and a wavy hem. The rail runs along x at the origin; the towel
 * hangs below it, inside z ∈ [-(gap + t), gap + t] and y ∈ [-length, gap + t].
 */
export function hangingTowel(width: number, length: number, opts: { gap?: number; thickness?: number; seed?: number; fold?: number; frontShare?: number } = {}): THREE.BufferGeometry {
  const gap = opts.gap ?? 0.02;
  const t = opts.thickness ?? 0.012;
  const seed = opts.seed ?? 0;
  const fold = opts.fold ?? 0.006;
  const front = length * (opts.frontShare ?? 0.86);
  // The centre line of the cloth in (y, z), from the back hem up, round the rail, down to the front hem.
  const path: [number, number][] = [];
  const nBack = Math.max(6, Math.ceil(length / 0.04));
  for (let i = 0; i <= nBack; i++) path.push([-length + (length * i) / nBack, -gap]);
  const nArc = 8;
  for (let i = 1; i < nArc; i++) {
    const a = Math.PI - (Math.PI * i) / nArc;
    path.push([Math.sin(a) * gap, Math.cos(a) * -gap]);
  }
  const nFront = Math.max(6, Math.ceil(front / 0.04));
  for (let i = 0; i <= nFront; i++) path.push([-(front * i) / nFront, gap]);
  // Lengthwise folds that fade toward the rail, and a hem that waves.
  const offset = (x: number, s: number, hang: number): number => {
    const down = Math.min(1, hang / Math.max(0.05, length * 0.6));
    return fold * down * (0.6 * Math.sin(x * 38 + seed * 2.1) + 0.4 * Math.sin(x * 17 - seed)) + fold * 0.5 * Math.sin(s * 9 + seed);
  };
  return sweptCloth(width, path, t, offset);
}

/**
 * A cloth swept along a path in the (y, z) plane and stretched across x: both faces, its two side edges and its two
 * ends closed. `offset(x, s, hang)` moves it along the path's normal (s along the path, hang how far below its top);
 * the offset is folded into the thickness, so the cloth never leaves the band of half its thickness plus |offset|.
 */
function sweptCloth(width: number, path: [number, number][], t: number, offset: (x: number, s: number, hang: number) => number): THREE.BufferGeometry {
  const nx = Math.max(4, Math.ceil(width / 0.03));
  const n = path.length;
  // Normals of the path (in y, z), and its length so far.
  const normals: [number, number][] = [];
  const along: number[] = [];
  let s = 0;
  const top = Math.max(...path.map((p) => p[0]));
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(n - 1, i + 1)];
    const ty = b[0] - a[0];
    const tz = b[1] - a[1];
    const l = Math.hypot(ty, tz) || 1;
    normals.push([-tz / l, ty / l]);
    if (i > 0) s += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    along.push(s);
  }
  const positions: number[] = [];
  const idx = (side: number, i: number, j: number): number => side * n * (nx + 1) + i * (nx + 1) + j;
  for (const side of [1, -1]) {
    for (let i = 0; i < n; i++) {
      const [y, z] = path[i];
      const [ny, nz] = normals[i];
      for (let j = 0; j <= nx; j++) {
        const x = -width / 2 + (width * j) / nx;
        // The side edges roll in a little, like a hemmed towel's.
        const edge = Math.min(1, (width / 2 - Math.abs(x)) / 0.015);
        const o = offset(x, along[i], top - y);
        const k = o + side * (t / 2) * (0.35 + 0.65 * edge);
        positions.push(x, y + ny * k, z + nz * k);
      }
    }
  }
  const tris: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < nx; j++) {
      const a = idx(0, i, j);
      const b = idx(0, i + 1, j);
      const c = idx(0, i + 1, j + 1);
      const d = idx(0, i, j + 1);
      tris.push(a, b, c, a, c, d);
      const a2 = idx(1, i, j);
      const b2 = idx(1, i + 1, j);
      const c2 = idx(1, i + 1, j + 1);
      const d2 = idx(1, i, j + 1);
      tris.push(a2, c2, b2, a2, d2, c2);
    }
  }
  // The side edges and the two hems close the cloth.
  for (let i = 0; i < n - 1; i++) {
    for (const j of [0, nx]) {
      const a = idx(0, i, j);
      const b = idx(0, i + 1, j);
      const c = idx(1, i + 1, j);
      const d = idx(1, i, j);
      if (j === 0) tris.push(a, d, c, a, c, b);
      else tris.push(a, b, c, a, c, d);
    }
  }
  for (const i of [0, n - 1]) {
    for (let j = 0; j < nx; j++) {
      const a = idx(0, i, j);
      const b = idx(0, i, j + 1);
      const c = idx(1, i, j + 1);
      const d = idx(1, i, j);
      if (i === 0) tris.push(a, b, c, a, c, d);
      else tris.push(a, d, c, a, c, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(tris);
  g.computeVertexNormals();
  return g;
}

/**
 * A rolled towel lying along x (a towel cart's rolls, the one at a lounger's head): a cylinder whose surface
 * spirals a little, with the loose end lying along its top.
 */
export function rolledTowel(length: number, radius: number, seed = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, length, 16, Math.max(2, Math.ceil(length / 0.05)), false);
  g.rotateZ(Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(y, z);
    if (r < 1e-6) continue;
    const a = Math.atan2(z, y);
    // The roll's layers show as a gentle spiral step and soft dents along it, always inside the radius.
    const k = 1 - 0.06 * (0.5 + 0.5 * Math.sin(a * 2 + seed)) - 0.04 * (0.5 + 0.5 * Math.sin(x * 40 + seed * 3));
    const ends = Math.min(1, (length / 2 - Math.abs(x)) / 0.02);
    const kk = k * (0.85 + 0.15 * ends);
    pos.setXYZ(i, x, (y / r) * r * kk, (z / r) * r * kk);
  }
  g.deleteAttribute('uv');
  const merged = mergeSeams(g);
  merged.computeVertexNormals();
  return merged;
}
