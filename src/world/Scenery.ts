import * as THREE from 'three';
import { frameWork } from '../core/Background';
import { Rng } from '../core/Rng';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBuilder } from './geo';
import { CHUNK, chunkSteps, FILL_KINDS, FILL_SLOTS, fillGeometries, LAND_DECK, runSteps, SHORE_DECK, type ChunkBuild, type DeckEntry, type FillKind, type LandKind, type PieceKind, type ShoreKind } from './Lakeside';
import { ADD_GLOW, glowTexture, MATERIALS, PATTERN } from './materials';
import { PALETTE } from './palette';
import { groundHeight, SCENERY_SPREAD, WORLD_TRACK_HALF } from './terrain';
import { PlanarReflection, REFLECT_LAYER, Water } from './Water';

/** The track: the ballast's height and its top's half width, the rails' half gauge, where the rails stand. */
export const BALLAST_HEIGHT = 0.1;
export const BALLAST_TOP_HALF = 1.75;
export const RAIL_GAUGE_HALF = 0.72;
/** How far the track runs on past the scenery's span (metres). */
const TRACK_TAIL = 80;
export const RAIL_BASE = BALLAST_HEIGHT + 0.04;
/** Billboards stand just beyond the ballast on the land side, where the camera always catches them. */
const BILLBOARD_X = 4.25 + SCENERY_SPREAD;
const BILLBOARD_W = 2.3;
const BILLBOARD_H = 1.2;
/** The world the stretches tile: from well ahead of the locomotive to well behind the longest train. */
const SPAN_MIN = -96;
const SPAN_MAX = 150;
/** No stretch of the same kind comes back within this many (about a minute at cruising speed). */
const NO_REPEAT = 4;
/**
 * Milliseconds per frame spent building the next stretch ahead of time. A whole stretch costs several
 * milliseconds (many more on a phone): built in slices it never shows as a hitch.
 */
const BUILD_BUDGET_MS = 1.5;
/** Seconds between wisps from each chimney, and the stretch around the view (world z, from the focus) that smokes. */
const CHIMNEY_PUFF_SECONDS = 0.45;
const CHIMNEY_VIEW: [number, number] = [-50, 18];

interface Chunk {
  group: THREE.Group;
  terrain: THREE.Mesh;
  /** Both sides' props in one mesh (lake side first; shadow maps are off on every tier, so the land side's casting no longer matters). */
  props: THREE.Mesh;
  propsLake: number;
  /** Final audit (B07): the lamps' glow and their pools of light, both sides in one mesh each (lake side first). */
  glow: THREE.Mesh;
  pools: THREE.Mesh;
  /** How many of their vertices are the lake side's (the land side is cut off by the draw range near the platform). */
  glowLake: number;
  poolsLake: number;
  beam: THREE.Mesh;
  sails: THREE.Mesh;
  /** Scroll-space position of the stretch's start (z); world z = this + scroll. */
  z: number;
  build: ChunkBuild | null;
  /** This stretch's instanced fill (one mesh per kind, culled with the stretch). */
  fill: Record<FillKind, THREE.InstancedMesh>;
  landHidden: boolean;
}

/** A stretch's finished geometry, ready to swap in. */
interface Prepared {
  build: ChunkBuild;
  props: Sides | null;
  glow: Sides | null;
  pools: Sides | null;
}

/** The next stretch to come round, being built ahead of time. */
interface Pending {
  chunk: Chunk;
  z: number;
  steps: Generator<void, Prepared>;
  ready: Prepared | null;
}

const dummy = new THREE.Object3D();
/**
 * Final audit (B07): a shot that sees this many stretches at once (the line switch's crane over the whole train) draws
 * the fill as one instanced mesh a kind instead of one a kind a stretch: every stretch is in view anyway, so nothing is
 * drawn that would have been culled, and ~80 draw calls become ~10. Below `WIDE_OFF` it goes back to the stretches
 * (culled one by one, which is cheaper when only a few are in view).
 */
export const WIDE_ON = 8;
export const WIDE_OFF = 6;
/**
 * In a wide shot the smallest plants are a pixel or less across: every few of them is enough (the grass tufts, which
 * are most of the fill's triangles, one in four).
 */
const WIDE_THIN: Partial<Record<FillKind, number>> = { tuft: 4, flower: 3, reed: 2 };
/** Stretches nearer the camera than this (m, to their nearest point) keep every plant. */
const WIDE_THIN_FROM = 70;
const wideFrustum = new THREE.Frustum();
const wideMatrix = new THREE.Matrix4();
const wideBox = new THREE.Box3();
/** Session 69: the low plants whose proportions vary most (`writeFill`). */
const SMALL_FILL: ReadonlySet<FillKind> = new Set<FillKind>(['reed', 'lily', 'flower', 'tuft', 'bush']);
const EMPTY = new THREE.BufferGeometry();
const built = (b: GeoBuilder): THREE.BufferGeometry | null => (b.isEmpty ? null : b.build());

/** A soft round pool of lamplight on the ground (additive decal), drawn once. */
/** A lamp's warm pool on the ground (session 24: opaque and added, so it can never darken; see glowTexture). */
const POOL_MATERIAL = new THREE.MeshBasicMaterial({ map: glowTexture(64, 64, 32, 32, 0, 32, [[0, 0.55], [0.45, 0.22], [1, 0]]), color: '#FFBE78', ...ADD_GLOW, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

/** A lake-side and a land-side geometry in one, moved out to the world (lake side first). */
interface Sides {
  geometry: THREE.BufferGeometry;
  lakeCount: number;
}
function sides(lake: THREE.BufferGeometry | null, land: THREE.BufferGeometry | null): Sides | null {
  lake?.translate(-SCENERY_SPREAD, 0, 0);
  land?.translate(SCENERY_SPREAD, 0, 0);
  const count = (g: THREE.BufferGeometry | null): number => g?.getAttribute('position').count ?? 0;
  let geometry: THREE.BufferGeometry | null;
  if (lake && land) {
    geometry = mergeGeometries([lake, land], false);
    lake.dispose();
    land.dispose();
  } else geometry = lake ?? land;
  if (!geometry) return null;
  geometry.computeBoundingSphere();
  return { geometry, lakeCount: count(lake) };
}

function poolGeometry(pools: ChunkBuild['pools'], land: boolean, s0: number): THREE.BufferGeometry | null {
  const list = pools.filter((p) => p.land === land);
  if (list.length === 0) return null;
  const pos: number[] = [];
  const uv: number[] = [];
  for (const p of list) {
    const y = groundHeight(p.x, s0 + p.z) + 0.025;
    const r = p.r;
    const quad = [[-r, -r, 0, 0], [r, -r, 1, 0], [r, r, 1, 1], [-r, -r, 0, 0], [r, r, 1, 1], [-r, r, 0, 1]];
    for (const [dx, dz, u, v] of quad) {
      pos.push(p.x + dx, y, p.z + dz);
      uv.push(u, v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

/** Windmill sails: four lattice blades round a hub, facing the line. */
const SAILS_GEOMETRY = (() => {
  const b = new GeoBuilder();
  b.cylinder(0, 0, 0, 0.12, 0.12, 0.25, '#4E4038', 8, 'x');
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const g = new THREE.BoxGeometry(0.04, 2.4, 0.42);
    g.translate(0, 1.35, 0.12);
    g.rotateX(a);
    b.add(g, '#E8DFCC', 0.08, 0, 0, 0, 0, 0, { pattern: PATTERN.stripesZ, color2: '#8A7A66', scale: 0.12, shade: 1 });
  }
  return b.build();
})();

/**
 * The moonlit lakeside that scrolls past the (stationary) train. Built from continuous functions (terrain.ts)
 * one stretch at a time, so the bank, the lake and the fields never break at a seam; the lake runs on far past
 * anything the camera can see. Each stretch pairs a lake-side and a land-side piece from shuffled decks, so
 * nothing repeats within a minute. Trees, reeds, rocks, lilies and flowers are instanced; everything moves by
 * one group offset each frame.
 */
export class Scenery {
  readonly group = new THREE.Group();
  readonly water: Water;
  private readonly scrollRoot = new THREE.Group();
  private scroll = 0;
  /** How far the countryside has scrolled (m; the far ranges slide by a share of it). */
  get scrolled(): number {
    return this.scroll;
  }
  private readonly sleepers: THREE.InstancedMesh;
  private readonly bedMesh: THREE.Mesh;
  /** Where the track bed starts ahead of the train (its front, at rest), and how far it is pulled back now. */
  private readonly trackFront: number;
  private trackShift = 0;
  private sleeperBase = 0;
  private sleeperOffset = 0;
  private readonly rng = new Rng(20261001);
  private readonly chunks: Chunk[] = [];
  private readonly shapes = fillGeometries();
  private readonly recentShore: ShoreKind[] = [];
  private readonly recentLand: LandKind[] = [];
  private readonly lastShore = new Map<ShoreKind, number>();
  private readonly lastLand = new Map<LandKind, number>();
  private placed = 0;
  private forced: { shore?: ShoreKind; land?: LandKind } | null = null;
  private hideRegion: { x0: number; x1: number; z0: number; z1: number } | null = null;
  private hideKey = '';
  private reflection: PlanarReflection | null = null;
  /** Roadside billboards for the player's train (a marketing upgrade), scrolling with the countryside. */
  private readonly billboards: THREE.Group[] = [];
  private readonly billboardMaterial = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  private time = 0;
  private smokeTimer = 0;
  private pending: Pending | null = null;

  constructor() {
    // The lake covers everything on the lake side, far beyond the view; the ground lies over it where it rises.
    this.water = new Water(-260, -2.4, SPAN_MIN - 90, SPAN_MAX + 90);
    this.group.add(this.water.mesh, this.scrollRoot);

    // Track bed and rails. Rails are uniform along z, so they stay put while the sleepers scroll.
    // Owner: "can we please improve railway track": a raised ballast bed with sloping shoulders (it was a flat dotted
    // slab), rails with a foot, a dark web and a polished head (they were pale flat bars), timber sleepers with iron
    // tie plates under each rail, bedded into the stones.
    const bed = new GeoBuilder();
    // Past the scenery's span at the back, so the track runs on behind a full ten-carriage train and its teaser.
    const length = SPAN_MAX - SPAN_MIN + TRACK_TAIL + 60;
    const mid = (SPAN_MIN + SPAN_MAX + TRACK_TAIL) / 2;
    const foot = WORLD_TRACK_HALF - 0.52;
    const shoulder = new THREE.Shape();
    shoulder.moveTo(-foot, 0);
    shoulder.lineTo(-BALLAST_TOP_HALF, BALLAST_HEIGHT);
    shoulder.lineTo(BALLAST_TOP_HALF, BALLAST_HEIGHT);
    shoulder.lineTo(foot, 0);
    shoulder.closePath();
    const ballast = new THREE.ExtrudeGeometry(shoulder, { depth: length, bevelEnabled: false, curveSegments: 1 });
    bed.add(ballast, '#8A857D', 0, 0, mid - length / 2, 0, 0, 0, { pattern: PATTERN.dots, color2: '#6F6A63', scale: 0.06, shade: 1, surface: 'stone' });
    for (const x of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
      bed.box(x, RAIL_BASE + 0.008, mid, 0.13, 0.016, length, PALETTE.railSide, 0, { shade: 0.75, surface: 'iron' });
      bed.box(x, RAIL_BASE + 0.055, mid, 0.032, 0.09, length, PALETTE.railSide, 0, { shade: 0.6, surface: 'iron' });
      bed.box(x, RAIL_BASE + 0.113, mid, 0.072, 0.04, length, PALETTE.rail, 0, { shade: 0.85, surface: 'iron' });
      bed.box(x, RAIL_BASE + 0.136, mid, 0.056, 0.006, length, PALETTE.railTop, 0, { shade: 1, surface: { roughness: 0.3, metalness: 0.6 } });
    }
    const bedMesh = new THREE.Mesh(bed.build(), MATERIALS.scenery);
    this.bedMesh = bedMesh;
    this.trackFront = mid - length / 2;
    bedMesh.receiveShadow = true;
    bedMesh.userData.object = 'scenery:track';
    this.group.add(bedMesh);

    const sleeper = new GeoBuilder().box(0, BALLAST_HEIGHT + 0.005, 0, 2.6, 0.07, 0.24, '#5C4331', 0, { shade: 0.85, surface: 'wood', pattern: PATTERN.stripesZ, color2: '#4E3829', scale: 0.05 });
    // Tie plates and their spikes under each rail.
    for (const x of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
      sleeper.box(x, RAIL_BASE - 0.004, 0, 0.26, 0.012, 0.2, '#3B3633', 0, { shade: 0.8, surface: 'iron' });
      for (const dx of [-0.1, 0.1]) sleeper.box(x + dx, RAIL_BASE + 0.008, 0, 0.025, 0.02, 0.025, '#2B2725', 0, { shade: 0.8, surface: 'iron' });
    }
    const sleeperGeo = sleeper.build();
    this.sleepers = new THREE.InstancedMesh(sleeperGeo, MATERIALS.scenery, Math.ceil((SPAN_MAX - SPAN_MIN + TRACK_TAIL + 40) / 0.7));
    this.sleepers.frustumCulled = false;
    this.sleepers.receiveShadow = true;
    this.group.add(this.sleepers);

    const count = Math.ceil((SPAN_MAX - SPAN_MIN) / CHUNK) + 1;
    for (let i = 0; i < count; i++) {
      const chunk = this.makeChunk(i);
      chunk.z = SPAN_MIN + i * CHUNK;
      this.chunks.push(chunk);
      this.assign(chunk);
    }
    this.writeSleepers();
  }

  /** Called when the train grows. The stretches already cover the longest train. */
  setSpan(_trainRearZ: number): void {
    this.writeSleepers();
  }

  /** The region hidden for the platform (world coordinates), or null between stations. */
  get hiddenRegion(): { x0: number; x1: number; z0: number; z1: number } | null {
    return this.hideRegion;
  }

  /** Land-side scenery inside this region is hidden (the station platform and building occupy it). */
  setHiddenRegion(region: { x0: number; x1: number; z0: number; z1: number } | null): void {
    this.hideRegion = region;
  }

  /** Real reflections on the lake (HIGH and ULTRA): a mirror pass at `scale` of the screen, or off (0). */
  setReflections(scale: number): PlanarReflection | null {
    if (scale <= 0) {
      this.reflection?.dispose();
      this.reflection = null;
      return null;
    }
    if (this.reflection) this.reflection.setScale(scale);
    else this.reflection = new PlanarReflection(this.water, scale);
    return this.reflection;
  }

  /** Phase 4c: how far the last simulation step scrolled, and how far back the frame draws it (render interpolation). */
  private stepDz = 0;
  private drawnBack = 0;

  update(dt: number, speed: number): void {
    const dz = speed * dt;
    this.stepDz = dz;
    this.scroll += dz;
    this.scrollRoot.position.z = this.scroll;
    // Stretches that have passed behind the train go round to the front with new pieces (built ahead of time).
    for (const chunk of this.chunks) if (chunk.z + this.scroll > SPAN_MAX) this.recycle(chunk);
    this.prebuild();
    this.updateHidden();
    if (dz !== 0) {
      // The sleepers move as one row (their spacing repeats every 0.7 m): no per-sleeper writes.
      this.sleeperOffset = (this.sleeperOffset + dz) % 0.7;
      this.sleepers.position.z = this.sleeperOffset + this.trackShift + this.sleeperBase;
    }
    const span = SPAN_MAX - SPAN_MIN;
    for (const board of this.billboards) {
      board.position.z += dz;
      if (board.position.z > SPAN_MAX) board.position.z -= span;
      board.visible = !this.isHidden(board.position.x, board.position.z) && !this.isHidden(board.position.x, board.position.z - 1.5);
    }
    const tease = this.tease;
    if (tease) {
      this.teaseZ += dz;
      if (this.teaseZ > SPAN_MAX) this.teaseZ -= span * this.teaseLaps;
      tease.position.z = this.teaseZ;
      tease.visible = this.teaseZ > SPAN_MIN && !this.isHidden(4, this.teaseZ) && !this.isHidden(4, this.teaseZ - 6) && !this.isHidden(4, this.teaseZ + 6);
    }
    // Lighthouse beams sweep round; windmill sails turn.
    this.time += dt;
    for (const chunk of this.chunks) {
      if (chunk.beam.visible) chunk.beam.rotation.y = this.time * 0.9;
      if (chunk.sails.visible) chunk.sails.rotation.x = this.time * 0.6;
    }
  }

  /**
   * Cottage chimneys smoking gently (session 18): a wisp from each chimney near the view now and then, carried
   * along with the countryside. `focusZ` is where the camera looks; only chimneys around it puff.
   */
  smokeChimneys(dt: number, focusZ: number, emit: (x: number, y: number, z: number) => void): void {
    this.smokeTimer -= dt;
    if (this.smokeTimer > 0) return;
    this.smokeTimer = CHIMNEY_PUFF_SECONDS;
    for (const chunk of this.chunks) {
      const build = chunk.build;
      if (!build || build.chimneys.length === 0 || chunk.landHidden) continue;
      const z0 = chunk.z + this.scroll;
      if (z0 > focusZ + CHIMNEY_VIEW[1] || z0 + CHUNK < focusZ + CHIMNEY_VIEW[0]) continue;
      for (const c of build.chimneys) {
        const z = z0 + c.z;
        const x = c.x < 0 ? c.x - SCENERY_SPREAD : c.x + SCENERY_SPREAD;
        if (z < focusZ + CHIMNEY_VIEW[0] || z > focusZ + CHIMNEY_VIEW[1] || this.isHidden(x, z)) continue;
        emit(x, c.y, z);
      }
    }
  }

  /** Per-frame look: the water ripples, catches the moon and the train's windows. */
  /** Final audit (B07): the fill of every stretch in one mesh a kind (built on first use), and whether it shows. */
  private wide: Record<FillKind, THREE.InstancedMesh> | null = null;
  private wideOn = false;
  private wideDirty = true;
  /** Which stretches the last `stretchesInView` saw (a bit each): only they go into the wide meshes. */
  private inView = 0;
  private far = 0;
  private wideView = -1;
  private wideFar = -1;

  /** How many stretches the camera sees (their whole width, from the water to the hills). */
  stretchesInView(camera: THREE.Camera): number {
    wideMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    wideFrustum.setFromProjectionMatrix(wideMatrix);
    let n = 0;
    let mask = 0;
    let far = 0;
    const z = this.scrollRoot.position.z;
    const eye = camera.position;
    this.chunks.forEach((chunk, i) => {
      wideBox.min.set(-90, -4, chunk.z + z);
      wideBox.max.set(90, 24, chunk.z + z + CHUNK);
      if (!wideFrustum.intersectsBox(wideBox)) return;
      n++;
      mask |= 1 << i;
      if (wideBox.distanceToPoint(eye) > WIDE_THIN_FROM) far |= 1 << i;
    });
    this.inView = mask;
    this.far = far;
    return n;
  }

  /** Wide shots: the fill as one mesh a kind (see `WIDE_ON`); `false` hands it back to the stretches. */
  setWideFill(on: boolean): void {
    if (on === this.wideOn) {
      if (on && (this.wideDirty || this.wideView !== this.inView || this.wideFar !== this.far)) this.writeWide();
      return;
    }
    this.wideOn = on;
    if (on && !this.wide) {
      const wide = {} as Record<FillKind, THREE.InstancedMesh>;
      for (const kind of FILL_KINDS) {
        const sample = this.chunks[0]?.fill[kind];
        const m = new THREE.InstancedMesh(this.shapes[kind], MATERIALS.scenery, FILL_SLOTS[kind] * Math.max(1, this.chunks.length));
        m.count = 0;
        m.visible = false;
        m.castShadow = sample?.castShadow ?? false;
        m.receiveShadow = true;
        m.layers.enable(REFLECT_LAYER);
        this.scrollRoot.add(m);
        wide[kind] = m;
      }
      this.wide = wide;
    }
    if (on) this.writeWide();
    for (const chunk of this.chunks) for (const kind of FILL_KINDS) chunk.fill[kind].visible = !on && chunk.fill[kind].count > 0;
    if (!on && this.wide) for (const kind of FILL_KINDS) this.wide[kind].visible = false;
  }

  /** Every stretch's fill copied into the wide meshes, each moved to where its stretch stands. */
  private writeWide(): void {
    this.wideDirty = false;
    this.wideView = this.inView;
    this.wideFar = this.far;
    if (!this.wide) return;
    for (const kind of FILL_KINDS) {
      const out = this.wide[kind];
      const dst = out.instanceMatrix.array as Float32Array;
      let n = 0;
      this.chunks.forEach((chunk, c) => {
        if (!(this.inView & (1 << c))) return;
        const thin = this.far & (1 << c) ? WIDE_THIN[kind] ?? 1 : 1;
        const src = chunk.fill[kind];
        const from = src.instanceMatrix.array as Float32Array;
        for (let i = 0; i < src.count && n < out.instanceMatrix.count; i += thin) {
          dst.set(from.subarray(i * 16, i * 16 + 16), n * 16);
          // A stretch only moves along the line: its offset is the translation's z.
          dst[n * 16 + 14] += chunk.z;
          n++;
        }
      });
      out.count = n;
      out.visible = n > 0;
      out.instanceMatrix.needsUpdate = true;
      if (n > 0) out.computeBoundingSphere();
    }
  }

  present(dt: number, _focus: THREE.Vector3, night: number, _resolution: { width: number; height: number }, _zoom: number): void {
    this.water.update(dt, this.scroll - this.drawnBack, night);
  }

  /**
   * Phase 4c: draws the countryside `alpha` of the way through the last simulation step (the scroll moves in fixed
   * steps; frames fall between them). `uninterpolate` puts it back before the next step.
   */
  interpolate(alpha: number): void {
    const back = (1 - alpha) * this.stepDz;
    if (back === 0) return;
    this.drawnBack = back;
    this.scrollRoot.position.z -= back;
    this.sleepers.position.z -= back;
    for (const board of this.billboards) board.position.z -= back;
    if (this.tease) this.tease.position.z -= back;
  }

  uninterpolate(): void {
    const back = this.drawnBack;
    if (back === 0) return;
    this.drawnBack = 0;
    this.scrollRoot.position.z += back;
    this.sleepers.position.z += back;
    for (const board of this.billboards) board.position.z += back;
    if (this.tease) this.tease.position.z += back;
  }

  /** No more rock cuttings (they hid the train): the moon always shines. Kept for the lighting hook. */
  darknessAt(_z: number): number {
    return 0;
  }

  /**
   * The Grand Departure's tease: a set piece (the next line's tunnel portal) that scrolls past with the countryside, once
   * every `laps` laps of the scenery's span (a surprise, not a fixture). Null takes it away. Visual only: no game
   * randomness, nothing walkable.
   */
  private tease: THREE.Group | null = null;
  private teaseZ = 0;
  private teaseLaps = 3;
  setTease(group: THREE.Group | null, laps = 3): void {
    if (this.tease === group) return;
    if (this.tease) this.group.remove(this.tease);
    this.tease = group;
    this.teaseLaps = Math.max(1, laps);
    if (!group) return;
    // First seen a little after it is put up: it comes round from ahead of the train.
    this.teaseZ = SPAN_MIN - 20;
    group.position.z = this.teaseZ;
    group.visible = false;
    this.group.add(group);
  }

  get teaseShown(): THREE.Group | null {
    return this.tease;
  }

  /** Shows `count` billboards with this poster (null removes them), on the land side. */
  setBillboards(texture: THREE.Texture | null, count: number): void {
    if (this.billboardMaterial.map !== texture) {
      this.billboardMaterial.map?.dispose();
      this.billboardMaterial.map = texture;
      this.billboardMaterial.needsUpdate = true;
    }
    const wanted = texture ? count : 0;
    while (this.billboards.length < wanted) {
      const board = buildBillboard(this.billboardMaterial);
      const i = this.billboards.length;
      board.position.set(BILLBOARD_X, 0, SPAN_MIN + ((i + 0.5) / wanted) * (SPAN_MAX - SPAN_MIN));
      this.group.add(board);
      this.billboards.push(board);
    }
    while (this.billboards.length > wanted) {
      const board = this.billboards.pop();
      if (board) this.group.remove(board);
    }
  }

  /** True where the platform is: ambient life stays out of it too. */
  readonly isHiddenAt = (x: number, z: number): boolean => this.isHidden(x, z);

  private isHidden(x: number, z: number): boolean {
    const r = this.hideRegion;
    return !!r && x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  }

  private makeChunk(index: number): Chunk {
    const group = new THREE.Group();
    const mesh = (material: THREE.Material, cast: boolean, reflect: boolean, receive = true): THREE.Mesh => {
      const m = new THREE.Mesh(EMPTY, material);
      m.castShadow = cast;
      m.receiveShadow = receive;
      if (reflect) m.layers.enable(REFLECT_LAYER);
      group.add(m);
      return m;
    };
    const beam = new THREE.Mesh(BEAM_GEOMETRY, BEAM_MATERIAL);
    beam.visible = false;
    beam.layers.enable(REFLECT_LAYER);
    group.add(beam);
    const sails = new THREE.Mesh(SAILS_GEOMETRY, MATERIALS.scenery);
    sails.visible = false;
    sails.castShadow = true;
    group.add(sails);
    this.scrollRoot.add(group);
    void index;
    const fill = {} as Record<FillKind, THREE.InstancedMesh>;
    for (const kind of FILL_KINDS) {
      const m = new THREE.InstancedMesh(this.shapes[kind], MATERIALS.scenery, FILL_SLOTS[kind]);
      m.count = 0;
      m.castShadow = kind === 'pine' || kind === 'spruce' || kind === 'broadleaf' || kind === 'palm' || kind === 'cypress' || kind === 'lemon';
      m.receiveShadow = true;
      m.layers.enable(REFLECT_LAYER);
      group.add(m);
      fill[kind] = m;
    }
    const pools = (): THREE.Mesh => {
      const m = new THREE.Mesh(EMPTY, POOL_MATERIAL);
      m.renderOrder = 2;
      group.add(m);
      return m;
    };
    const chunk: Chunk = {
      group,
      terrain: mesh(MATERIALS.scenery, false, false),
      // Lakeside pieces are built in their own coordinates and moved out to the world (SCENERY_SPREAD).
      // Neither side casts a shadow (the moon shines from the lake side, so its props would throw theirs into the
      // cut-away train: a lamp post read as a dark figure sliding across the floor, session 20; and shadow maps are off).
      props: mesh(MATERIALS.scenery, false, true),
      propsLake: 0,
      glow: mesh(MATERIALS.lamps, false, true, false),
      pools: pools(),
      glowLake: 0,
      poolsLake: 0,
      beam,
      sails,
      z: 0,
      build: null,
      fill,
      landHidden: false,
    };
    // A stretch's pieces never move inside it (only the stretch itself, when it comes round, and the beam
    // and sails, which turn): their matrices are composed once, not every frame (two hundred objects).
    for (const child of group.children) {
      if (child === beam || child === sails) continue;
      child.matrixAutoUpdate = false;
      child.updateMatrix();
    }
    group.matrixAutoUpdate = false;
    return chunk;
  }

  /** The next card from a deck: weighted, never a kind within its gap, never one of the last few. */
  private draw<K extends string>(deck: DeckEntry<K>[], recent: K[], last: Map<K, number>): K {
    const n = this.placed;
    const options = deck.filter((d) => !recent.includes(d.kind) && (last.get(d.kind) === undefined || n - (last.get(d.kind) as number) > d.gap));
    const pool = options.length > 0 ? options : deck.slice(0, 1);
    let total = 0;
    for (const o of pool) total += o.weight;
    let roll = this.rng.next() * total;
    let kind = pool[pool.length - 1].kind;
    for (const o of pool) {
      roll -= o.weight;
      if (roll <= 0) {
        kind = o.kind;
        break;
      }
    }
    last.set(kind, n);
    recent.push(kind);
    if (recent.length > NO_REPEAT) recent.shift();
    return kind;
  }

  /** Dev and Creative Mode: puts a piece of this kind beside the camera (for screenshots and QA). */
  devShowPiece(kind: PieceKind, focusZ: number): void {
    const shore = SHORE_DECK.some((d) => d.kind === kind) ? (kind as ShoreKind) : undefined;
    const land = LAND_DECK.some((d) => d.kind === kind) ? (kind as LandKind) : undefined;
    for (const chunk of this.chunks) {
      const z0 = chunk.z + this.scroll;
      if (focusZ >= z0 - CHUNK * 0.5 && focusZ < z0 + CHUNK * 1.2) {
        this.forced = { shore, land };
        this.assign(chunk);
      }
    }
    this.forced = null;
  }

  /** The next stretch to come round is built and waiting (or there is none to build). */
  get prepared(): boolean {
    return !this.pending || this.pending.ready !== null;
  }

  /** Builds a stretch now, in one go (start-up and the dev tools). */
  private assign(chunk: Chunk): void {
    this.install(chunk, chunk.z, runSteps(this.prepare(chunk.z)));
  }

  /** Sends a stretch that has passed behind the train round to the front, with the stretch built for it. */
  private recycle(chunk: Chunk): void {
    const z = chunk.z - this.chunks.length * CHUNK;
    const pending = this.pending && this.pending.chunk === chunk && this.pending.z === z ? this.pending : null;
    this.pending = null;
    this.install(chunk, z, pending ? pending.ready ?? runSteps(pending.steps) : runSteps(this.prepare(z)));
  }

  /** Builds the next stretch to come round a slice at a time, within the frame's budget. */
  private prebuild(): void {
    if (!this.pending) {
      let next: Chunk | null = null;
      for (const chunk of this.chunks) if (!next || chunk.z > next.z) next = chunk;
      if (!next) return;
      const z = next.z - this.chunks.length * CHUNK;
      this.pending = { chunk: next, z, steps: this.prepare(z), ready: null };
    }
    const p = this.pending;
    if (p.ready) return;
    // First claim on the frame's shared work budget: the stretch must be ready before it comes round.
    const end = Math.min(performance.now() + BUILD_BUDGET_MS, frameWork.until);
    do {
      const r = p.steps.next();
      if (r.done) {
        p.ready = r.value;
        return;
      }
    } while (performance.now() < end);
  }

  /** A stretch's pieces and geometry, step by step (the deck cards are drawn when it starts). */
  private *prepare(z: number): Generator<void, Prepared> {
    const shore = this.forced?.shore ?? this.draw(SHORE_DECK, this.recentShore, this.lastShore);
    const land = this.forced?.land ?? this.draw(LAND_DECK, this.recentLand, this.lastLand);
    this.placed++;
    // Seeded by where the stretch is, so the same stretch always looks the same.
    const build = yield* chunkSteps(z, shore, land, Math.abs(Math.round(z * 7.31)) + 17);
    yield;
    const lake = built(build.lake);
    yield;
    const landProps = built(build.landProps);
    yield;
    const glow = sides(built(build.lakeGlow), built(build.landGlow));
    const pools = sides(poolGeometry(build.pools, false, z), poolGeometry(build.pools, true, z));
    const props = sides(lake, landProps);
    yield;
    return { build, props, glow, pools };
  }

  private install(chunk: Chunk, z: number, prepared: Prepared): void {
    const build = prepared.build;
    chunk.z = z;
    chunk.build = build;
    chunk.group.position.z = z;
    chunk.group.updateMatrix();
    const set = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry | null): void => {
      if (mesh.geometry !== EMPTY && mesh.geometry !== SAILS_GEOMETRY) mesh.geometry.dispose();
      mesh.geometry = geometry ?? EMPTY;
      mesh.visible = geometry !== null;
    };
    set(chunk.terrain, build.terrain);
    set(chunk.props, prepared.props?.geometry ?? null);
    chunk.propsLake = prepared.props?.lakeCount ?? 0;
    set(chunk.glow, prepared.glow?.geometry ?? null);
    set(chunk.pools, prepared.pools?.geometry ?? null);
    chunk.glowLake = prepared.glow?.lakeCount ?? 0;
    chunk.poolsLake = prepared.pools?.lakeCount ?? 0;
    chunk.beam.visible = build.beacon !== null;
    if (build.beacon) chunk.beam.position.copy(build.beacon).setX(build.beacon.x - SCENERY_SPREAD);
    chunk.sails.visible = build.windmill !== null;
    if (build.windmill) chunk.sails.position.copy(build.windmill).setX(build.windmill.x + SCENERY_SPREAD);
    chunk.landHidden = false;
    this.writeFill(chunk);
  }

  /** Writes a stretch's fill into its instanced meshes (only what shows: hidden land-side fill is left out). */
  private writeFill(chunk: Chunk): void {
    const used: Record<string, number> = {};
    const build = chunk.build;
    if (build) {
      for (const spot of build.fill) {
        const slot = used[spot.kind] ?? 0;
        if (slot >= FILL_SLOTS[spot.kind]) continue;
        const x = spot.land ? spot.x + SCENERY_SPREAD : spot.x - SCENERY_SPREAD;
        if (spot.land && this.isHidden(x, chunk.z + spot.z + this.scroll)) continue;
        dummy.position.set(x, spot.y, spot.z);
        dummy.rotation.set(0, spot.rot, 0);
        // Session 69 (de-slop T18: "reeds, grass and lilies stamped at one scale"): each one its own proportions, from
        // a hash of where it stands (no randomness): the small plants taller or squatter and wider or slimmer, trees
        // a little narrower or broader and never taller than placed (the land side's height rule holds).
        const hash = Math.sin(spot.x * 12.9898 + spot.z * 78.233) * 43758.5453;
        const u = hash - Math.floor(hash);
        const w = (hash * 7.13) - Math.floor(hash * 7.13);
        const small = SMALL_FILL.has(spot.kind);
        const tall = small ? 0.72 + u * 0.66 : 0.88 + u * 0.12;
        const wide = small ? 0.85 + w * 0.35 : 0.9 + w * 0.2;
        dummy.scale.set(spot.scale * wide, spot.scale * tall, spot.scale * (small ? wide * (0.9 + u * 0.2) : wide));
        dummy.updateMatrix();
        chunk.fill[spot.kind].setMatrixAt(slot, dummy.matrix);
        used[spot.kind] = slot + 1;
      }
    }
    for (const kind of FILL_KINDS) {
      const mesh = chunk.fill[kind];
      mesh.count = used[kind] ?? 0;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.count > 0) mesh.computeBoundingSphere();
      if (this.wideOn) mesh.visible = false;
    }
    this.wideDirty = true;
  }

  /**
   * The platform's region moves with the scenery, so which stretches it covers only changes when it is first
   * set (far ahead, off screen) or cleared: re-check then, and when a stretch comes round.
   */
  private updateHidden(): void {
    const r = this.hideRegion;
    const key = r ? `${Math.round(r.z0 - this.scroll)}|${Math.round(r.z1 - this.scroll)}` : '';
    const changed = key !== this.hideKey;
    this.hideKey = key;
    for (const chunk of this.chunks) {
      const z0 = chunk.z + this.scroll;
      const hide = !!r && z0 < r.z1 && z0 + CHUNK > r.z0;
      if (hide === chunk.landHidden && !changed) continue;
      chunk.landHidden = hide;
      const has = (m: THREE.Mesh): boolean => m.geometry !== EMPTY;
      // The land side's lamps and pools are the end of their meshes: cut off by the draw range.
      for (const [m, lakeCount] of [[chunk.props, chunk.propsLake], [chunk.glow, chunk.glowLake], [chunk.pools, chunk.poolsLake]] as const) {
        m.geometry.setDrawRange(0, hide ? lakeCount : Infinity);
        m.visible = has(m) && (!hide || lakeCount > 0);
      }
      chunk.sails.visible = !hide && chunk.build?.windmill !== null && chunk.build !== null;
      this.writeFill(chunk);
    }
  }

  /**
   * Owner, 1 Dec ("the train tracks glitch QUITE HEAVILY"): the line switch lays its own points and main line ahead of
   * the engine (world/TransitionSet.ts `buildYard`), so the scenery's track stops at `z` while it is up (null: the
   * whole track again). The bed and the row of sleepers are slid back as one; they are uniform along their length.
   */
  setTrackFront(z: number | null): void {
    this.trackShift = z === null ? 0 : Math.max(0, z - this.trackFront);
    this.bedMesh.position.z = this.trackShift;
    // The first sleeper half a spacing in from the bed's front (the row starts 10 m behind the bed at rest).
    this.sleeperBase = z === null ? 0 : this.trackFront - (SPAN_MIN - 20) + 0.35 - this.sleeperOffset;
    this.sleepers.position.z = this.sleeperOffset + this.trackShift + this.sleeperBase;
  }

  private writeSleepers(): void {
    const count = this.sleepers.count;
    for (let i = 0; i < count; i++) {
      dummy.position.set(0, 0, SPAN_MIN - 20 + i * 0.7);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.sleepers.setMatrixAt(i, dummy.matrix);
    }
    this.sleepers.instanceMatrix.needsUpdate = true;
  }
}

/** Kept clear of everything: the track bed (scenery never enters it). */
export const SCENERY_TRACK_HALF = WORLD_TRACK_HALF;

/** The lighthouse's sweeping beam: a long, faint cone of light, brightest at the lamp. */
const BEAM_GEOMETRY = (() => {
  const g = new THREE.ConeGeometry(1.1, 11, 16, 1, true);
  g.rotateZ(Math.PI / 2);
  g.translate(5.5, 0, 0);
  const colors = new Float32Array(g.getAttribute('position').count * 3);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = 1 - Math.min(1, pos.getX(i) / 11);
    colors.set([t, t * 0.92, t * 0.75], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
})();
const BEAM_MATERIAL = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false });

/** A billboard on two posts, turned toward the camera; the poster face shares one material. */
function buildBillboard(material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const b = new GeoBuilder();
  const y0 = 0.95;
  for (const dx of [-BILLBOARD_W * 0.35, BILLBOARD_W * 0.35]) b.box(dx, (y0 + BILLBOARD_H) / 2, -0.08, 0.1, y0 + BILLBOARD_H, 0.1, '#6B5A4A', 0, { shade: 0.85 });
  b.box(0, y0 + BILLBOARD_H / 2, -0.06, BILLBOARD_W + 0.16, BILLBOARD_H + 0.16, 0.05, '#F4EEE2', 0, { shade: 0.9 });
  b.box(0, y0 - 0.05, 0.1, BILLBOARD_W + 0.1, 0.05, 0.3, '#6B5A4A', 0, { shade: 1 });
  const frame = new THREE.Mesh(b.build(), MATERIALS.scenery);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(BILLBOARD_W, BILLBOARD_H), material);
  face.position.set(0, y0 + BILLBOARD_H / 2, -0.03);
  group.add(frame, face);
  // Face the camera (which looks from the land side and from behind the train).
  group.rotation.set(-0.28, 0.9, 0, 'YXZ');
  return group;
}
