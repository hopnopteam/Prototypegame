import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const welds = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * Session 32: a geometry's triangles with their shared corners welded (an indexed copy, cached). GeoBuilder's parts
 * come apart into three corners a triangle; welded, a smooth head or sleeve runs the vertex shader 4–5 times less and
 * takes about a third of the memory. Indexed geometry comes back as it is.
 */
export function welded(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geometry.getIndex()) return geometry;
  let w = welds.get(geometry);
  if (!w) {
    w = weldVertices(geometry, 1e-4);
    welds.set(geometry, w);
  }
  return w;
}

/**
 * Final audit (B03): three.js's `mergeVertices` with numeric hashing. The original builds a text key of every
 * attribute value for every vertex, which was about half the cost of building a new figure (a freeze of 140–210 ms on
 * a slow phone when a guest in a new look arrived). This keys each vertex by the same truncated values, hashed as
 * numbers with exact comparison on a hit, so the result is the same: the same unique vertices in the same order and
 * the same index (checked against `mergeVertices` in tests/weld.test.ts). Anything it does not handle (an index,
 * morph targets, interleaved or normalized attributes) goes to `mergeVertices`.
 */
export function weldVertices(geometry: THREE.BufferGeometry, tolerance = 1e-4): THREE.BufferGeometry {
  const steps = weldSteps(geometry, tolerance, Infinity);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** `weldVertices` a slice at a time (`every` vertices a step), for big meshes built over several frames. */
export function* weldSteps(geometry: THREE.BufferGeometry, tolerance = 1e-4, every = 8000): Generator<void, THREE.BufferGeometry, void> {
  const names = Object.keys(geometry.attributes);
  const attrs = names.map((n) => geometry.attributes[n]);
  if (geometry.getIndex() || Object.keys(geometry.morphAttributes).length > 0 || attrs.length === 0
    || attrs.some((a) => (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || a.normalized)) {
    return mergeVertices(geometry, tolerance);
  }
  // The same rounding as mergeVertices: truncate value × 10^decimals + half the tolerance.
  tolerance = Math.max(tolerance, Number.EPSILON);
  const multiplier = Math.pow(10, Math.log10(1 / tolerance));
  const additive = tolerance * 0.5 * multiplier;
  const sources = attrs.map((a) => (a as THREE.BufferAttribute).array as ArrayLike<number>);
  const sizes = attrs.map((a) => a.itemSize);
  const width = sizes.reduce((s, n) => s + n, 0);
  const count = geometry.getAttribute('position').count;
  const keys = new Float64Array(count * width);
  const outs = attrs.map((a) => new ((a as THREE.BufferAttribute).array.constructor as new (n: number) => THREE.TypedArray)(count * a.itemSize));
  const chain = new Int32Array(count);
  const heads = new Map<number, number>();
  const index = new Uint32Array(count);
  const key = new Float64Array(width);
  let unique = 0;
  for (let i = 0; i < count; i++) {
    if (i > 0 && i % every === 0) yield;
    let h = 0x811c9dc5;
    let o = 0;
    for (let a = 0; a < sources.length; a++) {
      const size = sizes[a];
      const src = sources[a];
      for (let k = 0; k < size; k++) {
        const v = Math.trunc(src[i * size + k] * multiplier + additive);
        key[o++] = v;
        h = Math.imul(h ^ (v | 0), 16777619);
        h = Math.imul(h ^ ((v / 4294967296) | 0), 16777619);
      }
    }
    let found = -1;
    for (let c = heads.get(h) ?? -1; c >= 0; c = chain[c]) {
      let same = true;
      const base = c * width;
      for (let k = 0; k < width; k++) if (keys[base + k] !== key[k]) { same = false; break; }
      if (same) { found = c; break; }
    }
    if (found < 0) {
      found = unique++;
      keys.set(key, found * width);
      chain[found] = heads.get(h) ?? -1;
      heads.set(h, found);
      for (let a = 0; a < sources.length; a++) {
        const size = sizes[a];
        const src = sources[a];
        const out = outs[a];
        for (let k = 0; k < size; k++) out[found * size + k] = src[i * size + k];
      }
    }
    index[i] = found;
  }
  const result = new THREE.BufferGeometry();
  result.name = geometry.name;
  result.userData = geometry.userData;
  result.morphTargetsRelative = geometry.morphTargetsRelative;
  for (const g of geometry.groups) result.addGroup(g.start, g.count, g.materialIndex);
  result.setDrawRange(geometry.drawRange.start, geometry.drawRange.count);
  names.forEach((name, a) => {
    const src = attrs[a] as THREE.BufferAttribute;
    const Ctor = src.constructor as new (array: THREE.TypedArray, itemSize: number, normalized?: boolean) => THREE.BufferAttribute;
    result.setAttribute(name, new Ctor(outs[a].slice(0, unique * src.itemSize), src.itemSize, src.normalized));
  });
  result.setIndex(unique > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
  return result;
}
