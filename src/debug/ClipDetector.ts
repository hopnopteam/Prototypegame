/**
 * Zero clipping, the dynamic detector (dev tool, `?clip=1`; never on in play). Read-only: it samples the running game
 * and never changes its state, uses no game randomness and draws only to take a proof shot, so a run with it plays
 * exactly the same game as one without (the pacing simulator stays byte-identical).
 *
 * Each sample tests, for everything the camera can see:
 *  - people: every body and what it carries (hats, hair, bags, trays and props are its meshes) against the walls, the
 *    furniture and fixtures (tagged objects), and every other person;
 *  - world UI: bubbles, badges, pins, markers and labels (sprites on the world-UI layer) against each other, the HUD
 *    and the screen's edges;
 *  - the camera: anything in front of it cut by the near plane;
 *  - effects: live particles and flying bills inside a wall or a solid object.
 *
 * Solids are measured from their real vertices: every tagged object's parts, sliced in 12 cm bands of height, each
 * band a convex outline; a person's vertices inside a band's outline by more than TOL is a hit, with its depth.
 * Walls are the layouts' wall boxes. Scripts: scripts/clip-run.mjs drives it in lockstep and writes the report.
 */
import * as THREE from 'three';
import type { Game } from '../gameplay/Game';
import { WORLD_UI_LAYER } from '../world/CameraRig';
import { FLOOR_Y } from '../world/CarriageView';
import { ACTIVE_ROUTE } from '../config/routes';

/** Overlap allowed before a pair counts as clipping (metres): resting contact, not passing through. */
export const TOL = 0.01;
/** Height of a band a solid is sliced into (metres). */
const BAND = 0.12;
/** A solid whose top is this close to the floor is floor dressing (litter, a mat, a puddle): walked over, never through. */
const FLAT = 0.045;
/** World-UI rule: two labels may touch or stack, but not cover each other by more than this share of the smaller. */
const UI_OVERLAP = 0.12;
/** A label is "under the HUD" when this share of it is covered by a HUD element. */
const UI_UNDER = 0.12;

type Pt = [number, number];
interface Band { y0: number; y1: number; hull: Pt[] }
/** A solid, in its group's own space (`space`: a carriage or the platform, which slide; null for world space). */
interface Solid { label: string; owner: string; box: THREE.Box3; bands: Band[]; kind: 'object' | 'wall' | 'person'; space: THREE.Object3D | null }

export interface ClipHit {
  kind: 'person-wall' | 'person-object' | 'person-person' | 'ui-ui' | 'ui-hud' | 'ui-edge' | 'camera-near' | 'fx-solid';
  a: string;
  b: string;
  depth: number;
  at: [number, number, number];
  t: number;
  route: string;
  where: string;
}

interface Person { root: THREE.Object3D; label: string; pose: string; owner: string; pts: Float32Array; box: THREE.Box3; parts: Solid[] }

const v = new THREE.Vector3();
const v2 = new THREE.Vector3();

function cross(o: Pt, a: Pt, b: Pt): number { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
/** Convex hull (monotone chain), counter-clockwise. */
function hull(points: Pt[]): Pt[] {
  if (points.length < 3) return points.slice();
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lower: Pt[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}
/** How far a point is inside a convex outline (negative: outside). A hull of fewer than 3 points has no inside. */
function depthIn(h: Pt[], x: number, z: number): number {
  if (h.length < 3) return -1;
  let d = Infinity;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len = Math.hypot(ex, ez);
    if (len < 1e-9) continue;
    const s = (ex * (z - a[1]) - ez * (x - a[0])) / len;
    if (s < d) d = s;
    if (d < 0) return d;
  }
  return d;
}

/** Slices triangles (world space) into bands of height, each band the hull of the triangles' pieces in it. */
/** Splits triangles into connected pieces (sharing a corner, to 0.1 mm); at most 64 pieces, the rest kept together. */
function components(tris: Float32Array, count: number): { tris: Float32Array; count: number }[] {
  if (count < 2 || count > 40000) return [{ tris, count }];
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const seen = new Map<string, number>();
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3;
      const key = `${Math.round(tris[o] * 1e4)},${Math.round(tris[o + 1] * 1e4)},${Math.round(tris[o + 2] * 1e4)}`;
      const other = seen.get(key);
      if (other === undefined) seen.set(key, t);
      else { const a = find(t), b = find(other); if (a !== b) parent[a] = b; }
    }
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < count; t++) { const r = find(t); let g = groups.get(r); if (!g) groups.set(r, (g = [])); g.push(t); }
  if (groups.size === 1 || groups.size > 64) return [{ tris, count }];
  return [...groups.values()].map((list) => {
    const out = new Float32Array(list.length * 9);
    list.forEach((t, i) => out.set(tris.subarray(t * 9, t * 9 + 9), i * 9));
    return { tris: out, count: list.length };
  });
}

function bandsOf(tris: Float32Array, count: number): { bands: Band[]; box: THREE.Box3 } {
  const box = new THREE.Box3();
  if (count === 0) return { bands: [], box };
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < count * 9; i += 3) { const y = tris[i + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; box.expandByPoint(v.set(tris[i], y, tris[i + 2])); }
  const n = Math.max(1, Math.ceil((y1 - y0) / BAND));
  const pts: Pt[][] = Array.from({ length: n }, () => []);
  const ylo = new Array<number>(n).fill(Infinity), yhi = new Array<number>(n).fill(-Infinity);
  const at = (b: number, y: number): void => { if (y < ylo[b]) ylo[b] = y; if (y > yhi[b]) yhi[b] = y; };
  for (let t = 0; t < count; t++) {
    const o = t * 9;
    const ys = [tris[o + 1], tris[o + 4], tris[o + 7]];
    const lo = Math.min(...ys), hi = Math.max(...ys);
    const b0 = Math.max(0, Math.floor((lo - y0) / BAND)), b1 = Math.min(n - 1, Math.floor((hi - y0) / BAND));
    for (let b = b0; b <= b1; b++) {
      const ya = y0 + b * BAND, yb = ya + BAND;
      // The triangle's corners inside the band, and where its edges cross the band's planes.
      for (let k = 0; k < 3; k++) {
        const p = o + k * 3, q = o + ((k + 1) % 3) * 3;
        const py = tris[p + 1], qy = tris[q + 1];
        if (py >= ya && py <= yb) { pts[b].push([tris[p], tris[p + 2]]); at(b, py); }
        for (const yy of [ya, yb]) {
          if ((py - yy) * (qy - yy) < 0) {
            const s = (yy - py) / (qy - py);
            pts[b].push([tris[p] + (tris[q] - tris[p]) * s, tris[p + 2] + (tris[q + 2] - tris[p + 2]) * s]);
            at(b, yy);
          }
        }
      }
    }
  }
  // Each band only as tall as what is in it (a counter's top band ends at its top, so a plate set on it is not "in" it).
  const bands: Band[] = [];
  for (let b = 0; b < n; b++) if (pts[b].length >= 3) bands.push({ y0: Math.max(y0 + b * BAND, ylo[b]), y1: Math.min(y0 + (b + 1) * BAND, yhi[b]), hull: hull(pts[b]) });
  return { bands, box };
}

/** The world triangles of a range of a mesh's vertices (indexed or not). */
function trianglesOf(mesh: THREE.Mesh, start: number, end: number, matrix: THREE.Matrix4): { tris: Float32Array; count: number } {
  const g = mesh.geometry as THREE.BufferGeometry;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const index = g.getIndex();
  const n = Math.floor((end - start) / 3);
  const tris = new Float32Array(n * 9);
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) {
      const i = start + t * 3 + k;
      const id = index ? index.getX(i) : i;
      v.fromBufferAttribute(pos, id).applyMatrix4(matrix);
      tris[t * 9 + k * 3] = v.x; tris[t * 9 + k * 3 + 1] = v.y; tris[t * 9 + k * 3 + 2] = v.z;
    }
  }
  return { tris, count: n };
}

/** Shown and on the stage: every parent visible, up to the scene (a platform that has left is a detached tree whose
 * strollers are still "visible", in its own space). */
const visibleChain = (o: THREE.Object3D | null): boolean => {
  let n = o, last: THREE.Object3D | null = null;
  for (; n; n = n.parent) { if (!n.visible) return false; last = n; }
  return (last as THREE.Scene | null)?.isScene === true;
};

/** Pairs where contact is intended (the allow-list; docs/CLIPPING_AUDIT.md gives each its reason). */
export const ALLOW: { pose: RegExp; solid: RegExp; why: string }[] = [
  { pose: /^sit$/, solid: /chair|stool|seat|sofa|bench|banquette|armchair|couch|ottoman|pouf|wing|cinema|recliner|throne|loveseat|bed|bunk|berth|cot/i, why: 'a body sitting on its seat (a guest settling in sits on the edge of their bed)' },
  { pose: /^sleep$/, solid: /bed|bunk|berth|cot|mattress|pillow|blanket|duvet|sheet|hammock|spa_table|massage|lounger/i, why: 'a sleeper lying in their bed, a guest lying on the massage table, a swimmer resting on their pool lounger under a towel' },
  { pose: /^lounge$/, solid: /lounger|deckchair|cabana|chaise|daybed|towel/i, why: 'a sunbather lying on their lounger' },
  { pose: /^swim$/, solid: /pool|water|lagoon/i, why: 'a swimmer in the water' },
  { pose: /^play$/, solid: /prop:play/i, why: 'a child playing in their play corner (in the sandpit, the ball pit, among the toys on the mat)' },
];

/**
 * World-UI pairs that share screen space by design (§2D allow-list; each needs the owner's approval). A label that
 * matches one never counts as overlapping, under the HUD or cut by the edge.
 */
export const UI_ALLOW: { label: RegExp; why: string }[] = [
  { label: /^guide-ring$/, why: "the tutorial's ripple: a thin ring with a clear middle that grows out round the badge it points at and fades as it goes, so it rings that badge (and the arrow over it) by design and may fade out past the screen's edge" },
];
const uiAllowed = (label: string): boolean => UI_ALLOW.some((a) => a.label.test(label));

export class ClipDetector {
  readonly hits: ClipHit[] = [];
  /** The worst hit of each kind of case (by key), with a proof shot. */
  readonly worst = new Map<string, ClipHit & { count: number; shot?: string }>();
  samples = 0;
  stats: Record<string, number> = {};
  offstage = 0;
  private peopleSeen = 0;
  private emptySamples = 0;
  private solids: Solid[] = [];
  /** The group being collected (solids keep its space). */
  private space: THREE.Object3D | null = null;
  private solidsKey = '';
  shots = true;
  maxShots = 120;

  constructor(private readonly game: Game) {
    const batch = (game.player.view.constructor as unknown as { batch: { everyoneInView: boolean } | null }).batch;
    if (batch) batch.everyoneInView = true;
  }

  /** One sample of everything (call between simulation steps). */
  sample(): void {
    this.samples++;
    const g = this.game;
    const cam = g.stage.rig.camera;
    cam.updateMatrixWorld();
    g.stage.scene.updateMatrixWorld();
    this.refreshSolids();
    const people = this.people();
    this.peopleSeen += people.length;
    if (!people.length) this.emptySamples++;
    this.stats = { people: people.length, peopleAvg: +(this.peopleSeen / Math.max(1, this.samples)).toFixed(1), emptySamples: this.emptySamples, solids: this.solids.length, offstage: this.offstage, roots: ((this.game.player.view.constructor as unknown as { batch: { roots: Map<unknown, number> } | null }).batch?.roots.size ?? 0) };
    this.peopleChecks(people);
    // The world-UI layout pass runs before every drawn frame; the lockstep run draws none, so run it here first.
    g.labelLayout.update(cam, g.stage.width, g.stage.height, g.ui.labelObstacles?.() ?? []);
    this.uiChecks(cam);
    this.cameraChecks(cam);
    this.fxChecks();
  }

  private record(hit: Omit<ClipHit, 't' | 'route' | 'where'>): void {
    const g = this.game;
    const where = this.whereAt(hit.at[0], hit.at[2]);
    const full: ClipHit = { ...hit, t: +g.lifetimeSeconds().toFixed(1), route: ACTIVE_ROUTE.id, where };
    this.hits.push(full);
    const key = `${hit.kind}|${hit.a.replace(/#\d+|\d+(\.\d+)?/g, '')}|${hit.b.replace(/#\d+|\d+(\.\d+)?/g, '')}|${where.replace(/#\d+/, '')}`;
    const prev = this.worst.get(key);
    if (!prev) {
      const w = { ...full, count: 1, shot: undefined as string | undefined };
      this.worst.set(key, w);
      if (this.shots && this.worst.size <= this.maxShots) w.shot = this.shoot(full.at);
    } else {
      prev.count++;
      if (hit.depth > prev.depth * 1.5 && this.shots) {
        Object.assign(prev, full, { count: prev.count });
        prev.shot = this.shoot(full.at);
      }
    }
    if (this.hits.length > 20000) this.hits.splice(0, 10000);
  }

  private whereAt(x: number, z: number): string {
    const g = this.game;
    if (Math.abs(x) > 2.6) return x > 0 ? 'platform' : 'lakeside';
    const views = g.train.views;
    for (const view of views) {
      const z0 = view.group.position.z;
      if (z >= z0 - 0.5 && z <= z0 + view.layout.length + 0.5) return `${view.layout.type}@t${view.tier}`;
    }
    return 'outside';
  }

  /** The proof: the game's own camera, drawn once, as a JPEG with the hit ringed. */
  private shoot(at: [number, number, number]): string | undefined {
    try {
      const g = this.game;
      const r = g.stage.renderer;
      // The game's camera, slid over so the hit is in the middle and moved in a little closer.
      const main = g.stage.rig.camera;
      const cam = main.clone();
      const dir = main.getWorldDirection(new THREE.Vector3());
      const t = dir.y !== 0 ? (at[1] - main.position.y) / dir.y : 10;
      const centre = main.position.clone().addScaledVector(dir, t);
      cam.position.add(new THREE.Vector3(at[0], at[1], at[2]).sub(centre)).addScaledVector(dir, t * 0.35);
      cam.updateMatrixWorld();
      // The crowd is drawn from the batch, which is filled only on a drawn frame (none in a lockstep run): fill it for
      // this shot, or the people in it are where they stood at the last drawn frame.
      (g.player.view.constructor as unknown as { batch: { sync(c?: THREE.Camera, a?: number): void } | null }).batch?.sync(cam, 1);
      r.render(g.stage.scene, cam);
      const src = r.domElement;
      const c = document.createElement('canvas');
      c.width = src.width; c.height = src.height;
      const x = c.getContext('2d')!;
      x.drawImage(src, 0, 0);
      v.set(at[0], at[1], at[2]).project(cam);
      if (v.z < 1) {
        x.strokeStyle = '#ff2d55'; x.lineWidth = Math.max(3, c.width / 160);
        x.beginPath(); x.arc((v.x + 1) / 2 * c.width, (1 - v.y) / 2 * c.height, c.width / 14, 0, Math.PI * 2); x.stroke();
      }
      return c.toDataURL('image/jpeg', 0.72);
    } catch { return undefined; }
  }

  // ─── Solids: tagged objects and walls ───────────────────────────────────────────────────────────────────────────
  private refreshSolids(): void {
    const g = this.game;
    const views = g.train.views;
    // Solids are kept in their group's own space (groups slide: the platform, a carriage rolling in), so only what the
    // groups hold matters here.
    const key = views.map((w) => `${w.group.uuid}:${w.group.children.map((c) => (c as THREE.Mesh).geometry?.uuid ?? c.uuid).join(',')}`).join('|') + `|${g.station.view.group.visible}:${g.station.view.group.children.map((c) => (c as THREE.Mesh).geometry?.uuid ?? c.uuid).join(',')}`;
    if (key === this.solidsKey && this.samples % 20 !== 0) return;
    this.solidsKey = key;
    const solids: Solid[] = [];
    for (const view of views) {
      view.group.updateMatrixWorld(true);
      for (const w of view.layout.walls) {
        const box = new THREE.Box3(new THREE.Vector3(w.x0, FLOOR_Y, w.z0), new THREE.Vector3(w.x1, FLOOR_Y + w.height, w.z1));
        solids.push({ label: `wall:${w.kind}`, owner: `${view.layout.type}`, box, bands: [], kind: 'wall', space: view.group });
      }
      this.collectTagged(view.group, `${view.layout.type}@t${view.tier}`, solids);
    }
    const platform = g.station.view.group;
    if (visibleChain(platform)) this.collectTagged(platform, 'platform', solids);
    this.solids = solids;
  }

  /** Every tagged object (merged-mesh ranges, tagged meshes and groups, instanced stock) under a group, part by part. */
  private collectTagged(root: THREE.Object3D, owner: string, out: Solid[]): void {
    const m = new THREE.Matrix4();
    root.updateMatrixWorld(true);
    // Everything in the group's own space.
    const toLocal = root.matrixWorld.clone().invert();
    const local = (mesh: THREE.Object3D): THREE.Matrix4 => new THREE.Matrix4().multiplyMatrices(toLocal, mesh.matrixWorld);
    this.space = root;
    const walk = (o: THREE.Object3D): void => {
      if (!o.visible) return;
      // People are checked as people.
      if (typeof o.userData.object === 'string' && o.userData.object.startsWith('character')) return;
      if ((o as THREE.Sprite).isSprite) return;
      if (o.layers.mask === (1 << WORLD_UI_LAYER)) return;
      if (typeof o.userData.object === 'string' && !(o as THREE.Mesh).isMesh) {
        const label = o.userData.object as string;
        o.traverse((c) => {
          const cm = c as THREE.Mesh;
          if (!cm.isMesh || cm.userData.noAudit || !visibleChain(cm)) return;
          this.addMesh(cm, label, owner, out, local(cm));
        });
        return;
      }
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && visibleChain(mesh) && !mesh.userData.noAudit) {
        const geometry = mesh.geometry;
        const ranges = geometry.userData.objects as { label: string; start: number; end: number }[] | undefined;
        const starts = geometry.userData.partStarts as number[] | undefined;
        const inst = mesh as THREE.InstancedMesh;
        if (inst.isInstancedMesh && typeof inst.userData.stock === 'string') {
          const tri = trianglesOf(mesh, 0, geometry.getIndex()?.count ?? geometry.getAttribute('position').count, new THREE.Matrix4());
          for (let i = 0; i < inst.count; i++) {
            inst.getMatrixAt(i, m);
            m.premultiply(local(inst));
            const t = new Float32Array(tri.tris.length);
            for (let k = 0; k < t.length; k += 3) { v.set(tri.tris[k], tri.tris[k + 1], tri.tris[k + 2]).applyMatrix4(m); t[k] = v.x; t[k + 1] = v.y; t[k + 2] = v.z; }
            this.push(out, `${inst.userData.stock}`, owner, t, tri.count);
          }
        } else if (ranges && ranges.length) {
          const idxCount = geometry.getIndex()?.count ?? geometry.getAttribute('position').count;
          for (const r of ranges) {
            // Parts inside the object (each a box, a cylinder, a model): sliced on their own.
            const ps = (starts ?? [r.start]).filter((s) => s >= r.start && s < r.end);
            if (!ps.length || ps[0] !== r.start) ps.unshift(r.start);
            for (let i = 0; i < ps.length; i++) {
              const s = ps[i], e = Math.min(i + 1 < ps.length ? ps[i + 1] : r.end, idxCount);
              const a = s - (s % 3), b = e - (e % 3);
              if (b <= a) continue;
              const tri = trianglesOf(mesh, a, b, local(mesh));
              this.push(out, r.label, owner, tri.tris, tri.count);
            }
          }
        } else if (typeof mesh.userData.object === 'string') {
          this.addMesh(mesh, mesh.userData.object, owner, out, local(mesh));
        }
      }
      for (const c of o.children) walk(c);
    };
    walk(root);
  }

  private addMesh(mesh: THREE.Mesh, label: string, owner: string, out: Solid[], matrix: THREE.Matrix4): void {
    const g = mesh.geometry as THREE.BufferGeometry;
    const pos = g.getAttribute('position');
    if (!pos) return;
    const count = g.getIndex()?.count ?? pos.count;
    const tri = trianglesOf(mesh, 0, count - (count % 3), matrix);
    this.push(out, label, owner, tri.tris, tri.count);
  }

  private push(out: Solid[], label: string, owner: string, tris: Float32Array, count: number): void {
    // Each connected piece on its own (a counter and the rail posts over it are two pieces, not one hull).
    const pieces = components(tris, count);
    if (pieces.length > 1) {
      for (const piece of pieces) this.pushPiece(out, label, owner, piece.tris, piece.count);
      return;
    }
    this.pushPiece(out, label, owner, tris, count);
  }

  private pushPiece(out: Solid[], label: string, owner: string, tris: Float32Array, count: number): void {
    const { bands, box } = bandsOf(tris, count);
    if (!bands.length) return;
    // Floor dressing (litter, mats, puddles) is walked over.
    if (box.max.y < FLOOR_Y + FLAT) return;
    // A glowing lamp shade or a label's board in the lamp material is part of its object (its own label with ~glow).
    out.push({ label, owner, box, bands, kind: 'object', space: this.space });
  }

  // ─── People ─────────────────────────────────────────────────────────────────────────────────────────────────────
  private people(): Person[] {
    const g = this.game;
    const batch = (g.player.view.constructor as unknown as { batch: { roots: Map<THREE.Object3D, number> } | null }).batch;
    const names = new Map<THREE.Object3D, { label: string; owner: string; pose?: string }>();
    const load = (st: { items?: readonly unknown[] } | undefined): string => (st?.items?.length ? `+${st.items.length}${(st.items as string[]).slice(0, 2).join(',')}` : '');
    names.set(g.player.view.root, { label: `conductor${load(g.player.stack as never)}`, owner: 'conductor' });
    for (const m of g.staff.members) names.set(m.view.root, { label: `staff:${m.role}${load((m as unknown as { stack?: never }).stack)}`, owner: `staff${m.view.root.id}` });
    for (const gu of g.guests.list) {
      const id = (gu.archetype as { id?: string }).id ?? 'guest';
      names.set(gu.view.root, { label: `guest:${id}:${gu.state}`, owner: `guest${gu.id}`, pose: gu.view.root.position.y < FLOOR_Y - 0.15 ? 'swim' : undefined });
      const playing = gu.outing?.venue.kind === 'kids' && gu.outing.seated && (gu.state === 'seated' || gu.state === 'consuming');
      if (gu.child) names.set(gu.child.root, { label: `child:${id}:${gu.state}`, owner: `guest${gu.id}`, pose: playing ? 'play' : undefined });
    }
    const out: Person[] = [];
    for (const root of batch?.roots.keys() ?? []) {
      // On the stage and shown (the batch's own "drawn" flag is as old as the last drawn frame in a lockstep run).
      const hidden = (batch as unknown as { hideEveryone?: boolean }).hideEveryone && root.userData.cinematic !== true;
      if (hidden || !root.parent || !visibleChain(root)) continue;
      // A batched figure's matrices are composed only when a frame is drawn (the lockstep runs draw none): compose
      // them here from where the figure is now, or every check reads where it stood at the last drawn frame.
      const parent = root.parent as THREE.Object3D;
      parent.updateWorldMatrix(true, false);
      if (root.matrixAutoUpdate) root.updateMatrix();
      root.matrixWorld.multiplyMatrices(parent.matrixWorld, root.matrix);
      for (const c of root.children) c.updateMatrixWorld(true);
      // Only where play happens and the camera goes: the train, the platform, the rear deck (people walking in from
      // off stage are counted once they arrive).
      root.getWorldPosition(v);
      if (!this.inWorld(v.x, v.z)) { this.offstage++; continue; }
      const n = names.get(root) ?? { label: `extra:${root.userData.object ?? root.name ?? 'person'}`, owner: `x${root.id}` };
      const view = (root.userData.view ?? null) as { pose?: string } | null;
      const pose = n.pose ?? ((view as unknown as { pose?: string } | null)?.pose ?? this.poseOf(root, view));
      const pts: number[] = [];
      const box = new THREE.Box3();
      const parts: Solid[] = [];
      root.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.noAudit || !visibleChain(mesh)) return;
        if ((mesh.material as THREE.Material)?.transparent && ((mesh.material as THREE.MeshBasicMaterial).opacity ?? 1) < 0.2) return;
        const geo = mesh.geometry as THREE.BufferGeometry;
        const pos = geo.getAttribute('position');
        if (!pos) return;
        const step = pos.count > 600 ? 2 : 1;
        for (let i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
          pts.push(v.x, v.y, v.z);
          box.expandByPoint(v);
        }
        const count = geo.getIndex()?.count ?? pos.count;
        const tri = trianglesOf(mesh, 0, count - (count % 3), mesh.matrixWorld);
        const b = bandsOf(tri.tris, tri.count);
        if (b.bands.length) parts.push({ label: n.label, owner: n.owner, box: b.box, bands: b.bands, kind: 'person', space: null });
      });
      if (!pts.length) continue;
      out.push({ root, label: n.label, pose, owner: n.owner, pts: new Float32Array(pts), box, parts });
    }
    return out;
  }

  /** On the train's floor, the platform or the rear deck (the walkable areas, widened by a body's reach). */
  private inWorld(x: number, z: number): boolean {
    const areas = (this.game.map.walk as unknown as { areas: { x0: number; z0: number; x1: number; z1: number }[] }).areas;
    for (const a of areas) if (x >= a.x0 - 0.7 && x <= a.x1 + 0.7 && z >= a.z0 - 0.7 && z <= a.z1 + 0.7) return true;
    return false;
  }

  private poseOf(root: THREE.Object3D, _view: unknown): string {
    // CharacterView keeps its pose private; the batch's roots map back to the views through the game's lists.
    const g = this.game;
    const find = (view: { root: THREE.Object3D; pose?: string } | null | undefined): string | null => (view && view.root === root ? ((view as unknown as { pose: string }).pose ?? 'stand') : null);
    let p = find(g.player.view as never);
    if (p) return p;
    for (const m of g.staff.members) { p = find(m.view as never); if (p) return p; }
    for (const gu of g.guests.list) { p = find(gu.view as never) ?? find(gu.child as never); if (p) return p; }
    return 'stand';
  }

  /** The deepest point of a set of points inside a solid's bands. */
  private deepest(pts: Float32Array, s: Solid): { depth: number; at: [number, number, number] } | null {
    let best = TOL, at: [number, number, number] | null = null;
    if (s.kind === 'wall') {
      const b = s.box;
      for (let i = 0; i < pts.length; i += 3) {
        const x = pts[i], y = pts[i + 1], z = pts[i + 2];
        if (y <= b.min.y || y >= b.max.y || x <= b.min.x || x >= b.max.x || z <= b.min.z || z >= b.max.z) continue;
        const d = Math.min(x - b.min.x, b.max.x - x, z - b.min.z, b.max.z - z);
        if (d > best) { best = d; at = [x, y, z]; }
      }
    } else {
      for (let i = 0; i < pts.length; i += 3) {
        const x = pts[i], y = pts[i + 1], z = pts[i + 2];
        if (x < s.box.min.x || x > s.box.max.x || z < s.box.min.z || z > s.box.max.z || y < s.box.min.y || y > s.box.max.y) continue;
        for (const band of s.bands) {
          if (y < band.y0 || y > band.y1) continue;
          const d = depthIn(band.hull, x, z);
          if (d > best) { best = d; at = [x, y, z]; }
        }
      }
    }
    return at ? { depth: best, at } : null;
  }

  private allowed(pose: string, solid: string): boolean {
    for (const a of ALLOW) if (a.pose.test(pose) && a.solid.test(solid)) return true;
    return false;
  }

  /** Points (world) in a group's own space, with their box; the inverse matrices are worked out once a sample. */
  private inSpace(pts: Float32Array, space: THREE.Object3D | null, cache: Map<THREE.Object3D | null, { pts: Float32Array; box: THREE.Box3 }>): { pts: Float32Array; box: THREE.Box3 } {
    let hit = cache.get(space);
    if (hit) return hit;
    if (!space) hit = { pts, box: new THREE.Box3().setFromArray(pts) };
    else {
      const inv = space.matrixWorld.clone().invert();
      const out = new Float32Array(pts.length);
      for (let i = 0; i < pts.length; i += 3) { v.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(inv); out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z; }
      hit = { pts: out, box: new THREE.Box3().setFromArray(out) };
    }
    cache.set(space, hit);
    return hit;
  }

  private toWorld(at: [number, number, number], space: THREE.Object3D | null): [number, number, number] {
    if (!space) return at;
    v.set(at[0], at[1], at[2]).applyMatrix4(space.matrixWorld);
    return [v.x, v.y, v.z];
  }

  /** The people in a case at the last sample (store shots stage round them). */
  readonly offenders = new Set<THREE.Object3D>();

  private peopleChecks(people: Person[]): void {
    this.offenders.clear();
    for (const p of people) {
      const cache = new Map<THREE.Object3D | null, { pts: Float32Array; box: THREE.Box3 }>();
      for (const s of this.solids) {
        const local = this.inSpace(p.pts, s.space, cache);
        if (!s.box.intersectsBox(local.box)) continue;
        if (s.kind === 'object' && this.allowed(p.pose, s.label)) continue;
        const hit = this.deepest(local.pts, s);
        if (hit) this.offenders.add(p.root);
        if (hit) this.record({ kind: s.kind === 'wall' ? 'person-wall' : 'person-object', a: `${p.label}[${p.pose}]`, b: s.label, depth: +hit.depth.toFixed(3), at: this.toWorld(hit.at, s.space) });
      }
    }
    for (let i = 0; i < people.length; i++) {
      for (let j = 0; j < people.length; j++) {
        if (i === j) continue;
        const a = people[i], b = people[j];
        if (a.owner === b.owner) continue;
        if (!a.box.intersectsBox(b.box)) continue;
        let worst: { depth: number; at: [number, number, number] } | null = null;
        for (const part of b.parts) {
          if (!part.box.intersectsBox(a.box)) continue;
          const h = this.deepest(a.pts, part);
          if (h && (!worst || h.depth > worst.depth)) worst = h;
        }
        if (worst) { this.offenders.add(a.root); this.offenders.add(b.root); }
        if (worst && i < j) this.record({ kind: 'person-person', a: `${a.label}[${a.pose}]`, b: `${b.label}[${b.pose}]`, depth: +worst.depth.toFixed(3), at: worst.at });
      }
    }
  }

  // ─── World UI ───────────────────────────────────────────────────────────────────────────────────────────────────
  private uiChecks(cam: THREE.PerspectiveCamera): void {
    const g = this.game;
    const W = innerWidth, H = innerHeight;
    const rects: { label: string; parent: THREE.Object3D | null; x0: number; y0: number; x1: number; y1: number; at: [number, number, number] }[] = [];
    const k = H / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    g.stage.scene.traverseVisible((o) => {
      const s = o as THREE.Sprite;
      if (!s.isSprite || !(s.layers.mask & (1 << WORLD_UI_LAYER))) return;
      const mat = s.material as THREE.SpriteMaterial;
      if ((mat.opacity ?? 1) < 0.15 || !mat.map) return;
      s.getWorldPosition(v);
      v2.copy(v).applyMatrix4(cam.matrixWorldInverse);
      const depth = -v2.z;
      if (depth <= cam.near) return;
      const ws = new THREE.Vector3();
      s.getWorldScale(ws);
      const px = mat.sizeAttenuation === false ? k : k / depth;
      const w = Math.abs(ws.x) * px, h = Math.abs(ws.y) * px;
      if (w < 6 || h < 6) return;
      v2.copy(v).project(cam);
      const sx = (v2.x + 1) / 2 * W, sy = (1 - v2.y) / 2 * H;
      const x0 = sx - w * s.center.x, y1 = sy + h * s.center.y;
      // Wholly off screen: not shown, so not cut.
      if (x0 + w < 0 || x0 > W || y1 < 0 || y1 - h > H) return;
      if (uiAllowed(s.name)) return;
      rects.push({ label: s.name || s.parent?.name || 'sprite', parent: s.parent, x0, y0: y1 - h, x1: x0 + w, y1, at: [v.x, v.y, v.z] });
    });
    const area = (r: { x0: number; y0: number; x1: number; y1: number }): number => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
    const inter = (a: typeof rects[number] | DOMRect, b: typeof rects[number]): number => {
      const ax0 = 'left' in a ? a.left : a.x0, ax1 = 'right' in a ? a.right : a.x1, ay0 = 'top' in a ? a.top : a.y0, ay1 = 'bottom' in a ? a.bottom : a.y1;
      return Math.max(0, Math.min(ax1, b.x1) - Math.max(ax0, b.x0)) * Math.max(0, Math.min(ay1, b.y1) - Math.max(ay0, b.y0));
    };
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        // One label's own parts (a job badge and the ring that fills round it) share their place by design.
        if (rects[i].parent && rects[i].parent === rects[j].parent) continue;
        const o = inter(rects[i], rects[j]);
        if (o > UI_OVERLAP * Math.min(area(rects[i]), area(rects[j]))) this.record({ kind: 'ui-ui', a: rects[i].label, b: rects[j].label, depth: +(o / Math.min(area(rects[i]), area(rects[j]))).toFixed(2), at: rects[i].at });
      }
    }
    const hud = [...document.querySelectorAll('.hud-top, nav.trainmap, .side > *')].filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 4 && r.height > 4);
    for (const r of rects) {
      for (const h of hud) {
        const o = inter(h, r);
        if (o > UI_UNDER * area(r)) { this.record({ kind: 'ui-hud', a: r.label, b: 'hud', depth: +(o / area(r)).toFixed(2), at: r.at }); break; }
      }
      const cut = Math.max(0, -r.x0) + Math.max(0, r.x1 - W) + Math.max(0, -r.y0) + Math.max(0, r.y1 - H);
      if (cut > 2) this.record({ kind: 'ui-edge', a: r.label, b: 'screen edge', depth: +cut.toFixed(0), at: r.at });
    }
  }

  // ─── Camera ─────────────────────────────────────────────────────────────────────────────────────────────────────
  private cameraChecks(cam: THREE.PerspectiveCamera): void {
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    const camPos = cam.getWorldPosition(new THREE.Vector3());
    const sphere = new THREE.Sphere();
    this.game.stage.scene.traverseVisible((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (o as THREE.Sprite).isSprite || !(mesh.layers.mask & cam.layers.mask)) return;
      const geo = mesh.geometry as THREE.BufferGeometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      if (!geo.boundingSphere) return;
      sphere.copy(geo.boundingSphere).applyMatrix4(mesh.matrixWorld);
      // Huge things (the ground, the water, the sky) always reach past the near plane somewhere off to the side.
      if (sphere.radius > 60) return;
      const d = dir.dot(v.copy(sphere.center).sub(camPos));
      if (d - sphere.radius > cam.near || d + sphere.radius < 0) return;
      if (!frustum.intersectsSphere(sphere)) return;
      // Vertices between the camera and its near plane, inside the view: cut.
      const pos = geo.getAttribute('position');
      if (!pos || (mesh as THREE.InstancedMesh).isInstancedMesh) {
        this.record({ kind: 'camera-near', a: mesh.name || mesh.parent?.name || 'mesh', b: 'near plane', depth: +(cam.near - (d - sphere.radius)).toFixed(2), at: [sphere.center.x, sphere.center.y, sphere.center.z] });
        return;
      }
      const step = Math.max(1, Math.floor(pos.count / 400));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
        const dd = dir.dot(v2.copy(v).sub(camPos));
        if (dd <= 0 || dd >= cam.near) continue;
        v2.copy(v).project(cam);
        if (Math.abs(v2.x) <= 1 && Math.abs(v2.y) <= 1) {
          this.record({ kind: 'camera-near', a: mesh.name || mesh.parent?.name || 'mesh', b: 'near plane', depth: +(cam.near - dd).toFixed(2), at: [v.x, v.y, v.z] });
          return;
        }
      }
    });
  }

  // ─── Effects ────────────────────────────────────────────────────────────────────────────────────────────────────
  private fxChecks(): void {
    const g = this.game;
    const parts = g.particles as unknown as { points: THREE.Points; life: Float32Array; kind: Uint8Array; kinds: string[]; capacity: number };
    const pos = parts.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    parts.points.updateMatrixWorld();
    // Each effect's points by what it is (a particle kind, or a flying bill), so a case names its effect.
    const groups = new Map<string, number[]>();
    const add = (label: string, x: number, y: number, z: number): void => {
      let list = groups.get(label);
      if (!list) groups.set(label, (list = []));
      list.push(x, y, z);
    };
    for (let i = 0; i < parts.capacity; i++) {
      if (parts.life[i] <= 0) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(parts.points.matrixWorld);
      add(`effect:${parts.kinds?.[parts.kind[i]] ?? 'particle'}`, v.x, v.y, v.z);
    }
    const bills = g.cashView.mesh;
    const m = new THREE.Matrix4();
    for (let i = 0; i < bills.count; i++) {
      bills.getMatrixAt(i, m);
      v.setFromMatrixPosition(m.premultiply(bills.matrixWorld));
      if (Math.abs(m.elements[0]) + Math.abs(m.elements[5]) < 1e-4) continue;
      add('effect:bill', v.x, v.y, v.z);
    }
    for (const [label, list] of groups) {
      const arr = new Float32Array(list);
      const cache = new Map<THREE.Object3D | null, { pts: Float32Array; box: THREE.Box3 }>();
      for (const s of this.solids) {
        const local = this.inSpace(arr, s.space, cache);
        if (!s.box.intersectsBox(local.box)) continue;
        const hit = this.deepest(local.pts, s);
        if (hit && hit.depth > 0.03) this.record({ kind: 'fx-solid', a: label, b: s.label, depth: +hit.depth.toFixed(3), at: this.toWorld(hit.at, s.space) });
      }
    }
  }

  /**
   * A still (store screenshots): forgets every case so far, samples once and returns this frame's cases.
   */
  still(): { kind: string; a: string; b: string; depth: number }[] {
    this.hits.length = 0;
    this.worst.clear();
    const shots = this.shots;
    this.shots = false;
    this.solidsKey = '';
    this.sample();
    this.shots = shots;
    return [...this.worst.values()].map((c) => ({ kind: c.kind, a: c.a, b: c.b, depth: c.depth }));
  }

  /** The report: counts by kind and the worst case of each key. */
  report(): { stats: Record<string, number>; samples: number; byKind: Record<string, number>; cases: (ClipHit & { count: number; shot?: string })[] } {
    const byKind: Record<string, number> = {};
    for (const w of this.worst.values()) byKind[w.kind] = (byKind[w.kind] ?? 0) + w.count;
    return { stats: this.stats, samples: this.samples, byKind, cases: [...this.worst.values()].sort((a, b) => b.count - a.count) };
  }
}
