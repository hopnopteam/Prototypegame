import * as THREE from 'three';
import type { ItemKind } from '../core/types';
import type { Actor } from './Actor';
import type { World } from './World';
import type { Zone } from './Zones';

export interface SourceSpec {
  kind: ItemKind;
  /** World point items fly out of (and back into). */
  point: () => THREE.Vector3;
  stock: () => number;
  take: () => void;
  /** Puts a returned item back. Sources without it never take items back. */
  giveBack?: (kind: ItemKind) => void;
  /**
   * Phase 4: every kind the source takes back (the barrow: suitcases and surfboards, whichever is on top). Defaults to
   * `kind` alone.
   */
  returns?: readonly ItemKind[];
  /** Seconds between items once the actor has settled in. */
  interval: number;
}

const tmp = new THREE.Vector3();

/** What the actor holds that this source would take back (none for a source that takes nothing back). */
function returnable(w: World, actor: Actor, spec: SourceSpec): ItemKind | null {
  if (!spec.giveBack) return null;
  for (const kind of spec.returns ?? [spec.kind]) if (w.demand.surplus(actor, kind) > 0) return kind;
  return null;
}

/** Whether a source has anything to do for anyone right now (drives the zone's active state). */
export function sourceActive(w: World, spec: SourceSpec): boolean {
  const d = w.demand;
  const player = w.player;
  if (returnable(w, player, spec)) return true;
  if (spec.stock() <= 0) return false;
  if (d.playerWants(spec.kind) > 0) return true;
  for (const m of w.staff.members) if (d.wants(m, spec.kind) || returnable(w, m, spec)) return true;
  return false;
}

/**
 * Standing at a supply source. The ring fills over a short dwell first, so walking past never grabs
 * anything; then surplus goes back on the shelf and exactly the needed items come off it, one by one.
 */
export function sourceStay(w: World, zone: Zone, actor: Actor, dt: number, spec: SourceSpec): boolean {
  const d = w.demand;
  const back = returnable(w, actor, spec);
  const canReturn = back !== null;
  const canTake = !actor.stack.isFull && spec.stock() > 0 && d.wants(actor, spec.kind);
  if (!canReturn && !canTake) {
    if (actor.isPlayer) zone.progress = 0;
    return false;
  }
  const dwell = actor.isPlayer ? w.econ.zones.pickupDwellSeconds * (1 - w.gems.effect().pickup) : w.econ.zones.staffPickupDwellSeconds;
  if (zone.timer < dwell) {
    zone.timer += dt * actor.workMultiplier;
    if (actor.isPlayer) zone.progress = Math.min(1, zone.timer / dwell);
    return true;
  }
  zone.repeat -= dt * actor.workMultiplier;
  if (zone.repeat > 0) return true;
  zone.repeat = spec.interval;

  if (canReturn) {
    actor.stack.remove(back, () => clearOfSolids(w, spec.point().clone()));
    spec.giveBack!(back);
    w.audio.play('drop', { pitch: 1.2 });
    w.events.emit('item.returned', { item: back, byPlayer: actor.isPlayer });
    return true;
  }
  const from = clearOfSolids(w, tmp.copy(spec.point()));
  actor.stack.add(spec.kind, from, overTop(w, from, actor.pos.x, actor.pos.z));
  spec.take();
  actor.view.bounce(0.3);
  w.audio.play('pickup', { pitch: 1 + actor.stack.count * 0.08 });
  if (actor.isPlayer) w.haptics.light();
  w.events.emit('item.picked', { item: spec.kind, byPlayer: actor.isPlayer });
  return true;
}

/** How far over the top of what holds it a taken item starts its flight (metres). */
const SOURCE_CLEAR = 0.04;

/**
 * Zero clipping (drawing only): an item taken from (or given back to) a source starts (or ends) its flight on top of
 * whatever stands there, never inside it (a cup taken at the urn appeared inside the pile of linen beside it).
 */
function clearOfSolids(w: World, p: THREE.Vector3): THREE.Vector3 {
  const top = w.solids.topAt(p.x, p.y, p.z);
  if (Number.isFinite(top)) p.y = top + SOURCE_CLEAR;
  return p;
}

/** Samples along a flight's ground track. */
const TRACK_SAMPLES = 10;

/**
 * Zero clipping (drawing only): the highest thing standing between a source and the carrier, which the item's arc
 * must clear (a cup from the urn flew through the tall linen cupboard beside it). NaN when the way is open.
 */
function overTop(w: World, from: THREE.Vector3, x: number, z: number): number {
  let top = NaN;
  for (let i = 1; i < TRACK_SAMPLES; i++) {
    const f = i / TRACK_SAMPLES;
    const t = w.solids.columnTop(from.x + (x - from.x) * f, from.z + (z - from.z) * f);
    if (Number.isFinite(t) && !(t <= top) && t > from.y) top = t;
  }
  return top;
}
