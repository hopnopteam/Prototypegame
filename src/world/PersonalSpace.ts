import * as THREE from 'three';

/**
 * Zero clipping (people through people): the crowd's own spacing is part of play (where everyone walks and stands, which
 * the pacing simulator replays byte for byte), and it lets two people stand closer than their bodies are wide (arms
 * and coats reach past the 0.26 m everyone walks with). So the drawing keeps them apart instead: every standing figure
 * is drawn a little off its spot, eased, away from anyone too close (the conductor never moves; everyone else makes
 * way for them), never into a wall or furniture. Visual only: nothing in play reads where a figure is drawn.
 */
/** Two standing figures' middles are kept at least this far apart (a body with its arms is about 0.32 m each side). */
const APART = 0.64;
/** The most a figure is drawn off its spot. */
const MAX_OFFSET = 0.5;
/** The search for room round a figure crowded by furniture. */
const ROOM_STEP = 0.04;
const ROOM_MAX = 0.3;
/** A figure moving faster than this (m/s) is walking. */
const WALKING = 0.3;
/** How close to straight behind (the cosine) two walkers are drawn side by side instead. */
const IN_LINE = 0.7;
/** Relaxation passes over the pairs. */
const PASSES = 6;
/** How quickly the drawn offset follows (1/s). */
const EASE = 9;

export interface Spaced {
  root: THREE.Object3D;
  /** The conductor: never pushed by anyone (everyone else makes way), only drawn clear of furniture and walls. */
  fixed: boolean;
  /** A figure kept in a moving group's space (a platform stroller): its parent, which only slides. */
  frame?: THREE.Object3D;
  /** Its own room check (world space), in place of the shared floor's. */
  open?: (x: number, z: number) => boolean;
  /** Only "not inside anything" (a hair's margin): from a spot already tight against a stall or a desk, a figure may
   * still be drawn apart as long as it stays out of the thing itself. */
  hard?: (x: number, z: number) => boolean;
  /** How far its body (and what it carries) reaches from its middle; APART / 2 when unset. */
  reach?: number;
}

interface State {
  ox: number;
  oz: number;
  /** Where it was last drawn, to tell a figure play has moved from one it left where it was. */
  wx: number;
  wz: number;
  /** Where play put it last step (its walking direction). */
  px: number;
  pz: number;
  vx: number;
  vz: number;
}

export class PersonalSpace {
  private readonly states = new WeakMap<THREE.Object3D, State>();
  private readonly bx: number[] = [];
  private readonly bz: number[] = [];
  private readonly tx: number[] = [];
  private readonly tz: number[] = [];
  private readonly vx: number[] = [];
  private readonly vz: number[] = [];

  /**
   * Takes the drawn offset off a figure that keeps its own state in its position (a stroller walks on from wherever it
   * is drawn): call before it moves, so offsets never pile up into its walk.
   */
  restore(root: THREE.Object3D): void {
    const s = this.states.get(root);
    if (!s) return;
    if (Math.abs(root.position.x - s.wx) < 1e-9 && Math.abs(root.position.z - s.wz) < 1e-9) {
      root.position.x -= s.ox;
      root.position.z -= s.oz;
    }
    s.ox = 0;
    s.oz = 0;
    s.wx = NaN;
    s.wz = NaN;
  }

  /**
   * `people` are the standing figures this step (their roots in world space, positioned by play); `open(x, z)` says
   * whether a point is clear floor for a figure.
   */
  apply(people: readonly Spaced[], open: (x: number, z: number) => boolean, dt: number, roomy: (x: number, z: number) => boolean = () => true, hardDefault?: (x: number, z: number) => boolean): void {
    const n = people.length;
    const bx = this.bx, bz = this.bz, tx = this.tx, tz = this.tz;
    const vx = this.vx, vz = this.vz;
    bx.length = bz.length = tx.length = tz.length = vx.length = vz.length = n;
    // Where play put each one (take off last step's offset if play left it where it was drawn).
    for (let i = 0; i < n; i++) {
      const r = people[i].root;
      let s = this.states.get(r);
      if (!s) this.states.set(r, (s = { ox: 0, oz: 0, wx: NaN, wz: NaN, px: NaN, pz: NaN, vx: 0, vz: 0 }));
      const fx = people[i].frame?.position.x ?? 0, fz = people[i].frame?.position.z ?? 0;
      const same = Math.abs(r.position.x - s.wx) < 1e-9 && Math.abs(r.position.z - s.wz) < 1e-9;
      bx[i] = (same ? r.position.x - s.ox : r.position.x) + fx;
      bz[i] = (same ? r.position.z - s.oz : r.position.z) + fz;
      tx[i] = 0;
      tz[i] = 0;
      // Walking direction, from where play put it last step (no jump counts as a walk).
      const mx = bx[i] - s.px, mz = bz[i] - s.pz;
      const ok = dt > 0 && Number.isFinite(mx) && Math.hypot(mx, mz) < 0.2;
      s.vx = ok ? mx / dt : 0;
      s.vz = ok ? mz / dt : 0;
      s.px = bx[i];
      s.pz = bz[i];
      vx[i] = s.vx;
      vz[i] = s.vz;
    }
    // The pushes that would part everyone too close, settled over a few passes (in a line of people one push
    // undoes another).
    for (let pass = 0; pass < PASSES; pass++)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = bx[j] + tx[j] - bx[i] - tx[i], dz = bz[j] + tz[j] - bz[i] - tz[i];
        const d2 = dx * dx + dz * dz;
        const apart = (people[i].reach ?? APART / 2) + (people[j].reach ?? APART / 2);
        if (d2 >= apart * apart) continue;
        const d = Math.sqrt(d2);
        // Exactly on one spot: part them along a fixed direction (never a random one: the drawing is repeatable).
        let ux = d > 1e-4 ? dx / d : 1, uz = d > 1e-4 ? dz / d : 0;
        // Two walking the same way, one behind the other: step aside (side by side) instead of along the line, where
        // a whole file has no room to spread.
        const si2 = Math.hypot(vx[i], vz[i]), sj2 = Math.hypot(vx[j], vz[j]);
        if (si2 > WALKING && sj2 > WALKING) {
          const wx = (vx[i] + vx[j]) / 2, wz = (vz[i] + vz[j]) / 2, wl = Math.hypot(wx, wz);
          if (wl > WALKING && Math.abs(ux * wx + uz * wz) / wl > IN_LINE) {
            // Sideways, the one on the left of the walk going left (a fixed rule: the drawing is repeatable).
            let sx = -wz / wl, sz = wx / wl;
            const side = (bx[j] - bx[i]) * sx + (bz[j] - bz[i]) * sz;
            if (side < 0 || (side === 0 && people[i].root.id > people[j].root.id)) { sx = -sx; sz = -sz; }
            ux = sx;
            uz = sz;
          }
        }
        const gap = (apart - d) * (pass === 0 ? 1 : 0.6);
        const fi = people[i].fixed, fj = people[j].fixed;
        if (fi && fj) continue;
        const si = fi ? 0 : fj ? 1 : 0.5;
        const sj = fj ? 0 : fi ? 1 : 0.5;
        tx[i] -= ux * gap * si;
        tz[i] -= uz * gap * si;
        tx[j] += ux * gap * sj;
        tz[j] += uz * gap * sj;
      }
    }
    const k = Math.min(1, dt * EASE);
    for (let i = 0; i < n; i++) {
      const p = people[i];
      const s = this.states.get(p.root) as State;
      const own = p.open;
      const free = own ? own : open;
      const room = own ? own : roomy;
      let ox = tx[i], oz = tz[i];
      const len = Math.hypot(ox, oz);
      if (len > MAX_OFFSET) { ox *= MAX_OFFSET / len; oz *= MAX_OFFSET / len; }
      // A body's room from the furniture and the walls too (a queue spot by the desk, a cubicle): the nearest drawn
      // spot round the pushed one where the whole body clears them.
      // (The conductor too: never pushed by anyone, but drawn clear of furniture and walls like everyone else.)
      if (!room(bx[i] + ox, bz[i] + oz)) {
        let best: [number, number] | null = null;
        for (let r = ROOM_STEP; r <= ROOM_MAX + 1e-6 && !best; r += ROOM_STEP) {
          for (let a = 0; a < 8; a++) {
            const cx = ox + Math.cos((a * Math.PI) / 4) * r, cz = oz + Math.sin((a * Math.PI) / 4) * r;
            if (Math.hypot(cx, cz) <= MAX_OFFSET && room(bx[i] + cx, bz[i] + cz) && free(bx[i] + cx, bz[i] + cz)) { best = [cx, cz]; break; }
          }
        }
        if (best) { ox = best[0]; oz = best[1]; }
      }
      // Never into a wall or a piece of furniture: shorten the step until it is clear floor (or none).
      if (ox !== 0 || oz !== 0) {
        const tight = !free(bx[i], bz[i]);
        const hard = p.hard ?? hardDefault;
        const ok = (x: number, z: number): boolean => free(x, z) || (tight && !!hard && hard(x, z));
        let f = 1;
        while (f > 0.01 && !ok(bx[i] + ox * f, bz[i] + oz * f)) f *= 0.5;
        if (f <= 0.01) f = 0;
        ox *= f;
        oz *= f;
      }
      // Making room happens at once (two people walking into each other close the gap faster than any easing);
      // settling back onto the spot is eased.
      if (ox * ox + oz * oz > s.ox * s.ox + s.oz * s.oz) { s.ox = ox; s.oz = oz; }
      else { s.ox += (ox - s.ox) * k; s.oz += (oz - s.oz) * k; }
      p.root.position.x = bx[i] + s.ox - (p.frame?.position.x ?? 0);
      p.root.position.z = bz[i] + s.oz - (p.frame?.position.z ?? 0);
      s.wx = p.root.position.x;
      s.wz = p.root.position.z;
    }
  }
}
