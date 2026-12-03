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
 * the same index (checked against `mergeVertices` in tests/weld.test.ts). Indexed geometry is read in its index's order (as
 * mergeVertices does). Anything it does not handle (morph targets, interleaved or normalized attributes) goes to `mergeVertices`.
 */
export function weldVertices(geometry: THREE.BufferGeometry, tolerance = 1e-4): THREE.BufferGeometry {
  const welder = Welder.for(geometry, tolerance);
  if (!welder) return mergeVertices(geometry, tolerance);
  welder.keyRange(0, welder.vertices);
  welder.weldRange(0, welder.corners);
  return welder.result();
}

/** `weldVertices` a slice at a time (`every` vertices a step), for big meshes built over several frames. */
export function* weldSteps(geometry: THREE.BufferGeometry, tolerance = 1e-4, every = 8000): Generator<void, THREE.BufferGeometry, void> {
  const welder = Welder.for(geometry, tolerance);
  if (!welder) return mergeVertices(geometry, tolerance);
  for (let i = 0; i < welder.vertices; i += every) {
    if (i > 0) yield;
    welder.keyRange(i, Math.min(welder.vertices, i + every));
  }
  for (let i = 0; i < welder.corners; i += every) {
    yield;
    welder.weldRange(i, Math.min(welder.corners, i + every));
  }
  return welder.result();
}

/**
 * Session 84 (phone performance): the weld as plain methods over one Float64Array of every vertex's truncated values
 * (a generator reading mixed typed arrays kept V8 from optimising it; it was a third of the cost of building a
 * figure). Each source vertex is keyed and hashed once; corners (in the index's order, as mergeVertices reads an
 * indexed geometry) are looked up in an open-addressing table. The output depends only on which vertex comes first,
 * so it is mergeVertices' exactly (tests/weld.test.ts).
 */
class Welder {
  readonly vertices: number;
  readonly corners: number;
  private readonly width: number;
  private readonly keys: Float64Array;
  private readonly hashes: Int32Array;
  private readonly table: Int32Array;
  private readonly mask: number;
  /** Each unique vertex's source vertex. */
  private readonly reps: Int32Array;
  private readonly index: Uint32Array;
  private unique = 0;

  static for(geometry: THREE.BufferGeometry, tolerance: number): Welder | null {
    const attrs = Object.values(geometry.attributes);
    if (Object.keys(geometry.morphAttributes).length > 0 || attrs.length === 0
      || attrs.some((a) => (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || a.normalized)) return null;
    return new Welder(geometry, tolerance);
  }

  private constructor(private readonly geometry: THREE.BufferGeometry, private readonly tolerance: number) {
    const attrs = Object.values(geometry.attributes) as THREE.BufferAttribute[];
    this.width = attrs.reduce((s, a) => s + a.itemSize, 0);
    this.vertices = geometry.getAttribute('position').count;
    const index = geometry.getIndex();
    this.corners = index ? index.count : this.vertices;
    this.keys = new Float64Array(this.vertices * this.width);
    this.hashes = new Int32Array(this.vertices);
    let size = 1024;
    while (size < this.corners * 2) size *= 2;
    this.table = new Int32Array(size);
    this.mask = size - 1;
    this.reps = new Int32Array(this.corners);
    this.index = new Uint32Array(this.corners);
  }

  /** Keys and hashes source vertices `from`…`to`: the same rounding as mergeVertices (value × 10^decimals + half the tolerance, truncated). */
  keyRange(from: number, to: number): void {
    const tolerance = Math.max(this.tolerance, Number.EPSILON);
    const multiplier = Math.pow(10, Math.log10(1 / tolerance));
    const additive = tolerance * 0.5 * multiplier;
    const keys = this.keys;
    const width = this.width;
    let o = 0;
    for (const attr of Object.values(this.geometry.attributes) as THREE.BufferAttribute[]) {
      const size = attr.itemSize;
      // Read once into a plain Float64Array, so the hot loops below see one array type.
      const src = new Float64Array((attr.array as THREE.TypedArray).subarray(from * size, to * size));
      for (let v = from; v < to; v++) {
        const base = v * width + o;
        const s = (v - from) * size;
        for (let k = 0; k < size; k++) keys[base + k] = Math.trunc(src[s + k] * multiplier + additive);
      }
      o += size;
    }
    const hashes = this.hashes;
    for (let v = from; v < to; v++) {
      let h = 0x811c9dc5;
      const base = v * width;
      for (let k = 0; k < width; k++) {
        const x = keys[base + k];
        // The table only needs a spread, never an exact key (matches are compared value by value): the low 32 bits.
        h = Math.imul(h ^ (x | 0), 16777619);
      }
      hashes[v] = h;
    }
  }

  /** Welds corners `from`…`to` (after every vertex is keyed). */
  weldRange(from: number, to: number): void {
    const indexArray = this.geometry.getIndex()?.array ?? null;
    const { keys, hashes, table, mask, reps, index, width } = this;
    for (let i = from; i < to; i++) {
      const vi = indexArray ? indexArray[i] : i;
      const h = hashes[vi];
      const at = vi * width;
      let found = -1;
      let slot = (h ^ (h >>> 15)) & mask;
      for (let c = table[slot]; c !== 0; slot = (slot + 1) & mask, c = table[slot]) {
        const u = c - 1;
        const rep = reps[u];
        if (hashes[rep] !== h) continue;
        if (rep === vi) { found = u; break; }
        const base = rep * width;
        let same = true;
        for (let k = 0; k < width; k++) if (keys[base + k] !== keys[at + k]) { same = false; break; }
        if (same) { found = u; break; }
      }
      if (found < 0) {
        found = this.unique++;
        reps[found] = vi;
        table[slot] = found + 1;
      }
      index[i] = found;
    }
  }

  result(): THREE.BufferGeometry {
    const geometry = this.geometry;
    const unique = this.unique;
    const result = new THREE.BufferGeometry();
    result.name = geometry.name;
    result.userData = geometry.userData;
    result.morphTargetsRelative = geometry.morphTargetsRelative;
    for (const g of geometry.groups) result.addGroup(g.start, g.count, g.materialIndex);
    result.setDrawRange(geometry.drawRange.start, geometry.drawRange.count);
    for (const [name, attr] of Object.entries(geometry.attributes) as [string, THREE.BufferAttribute][]) {
      const size = attr.itemSize;
      const src = attr.array as ArrayLike<number>;
      const out = new (attr.array.constructor as new (n: number) => THREE.TypedArray)(unique * size);
      for (let u = 0; u < unique; u++) {
        const s = this.reps[u] * size;
        for (let k = 0; k < size; k++) out[u * size + k] = src[s + k];
      }
      const Ctor = attr.constructor as new (array: THREE.TypedArray, itemSize: number, normalized?: boolean) => THREE.BufferAttribute;
      result.setAttribute(name, new Ctor(out, size, attr.normalized));
    }
    const index = this.index;
    result.setIndex(unique > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
    return result;
  }
}
