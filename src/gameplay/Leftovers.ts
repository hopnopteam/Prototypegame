import * as THREE from 'three';
import { isBag, type ItemKind } from '../core/types';
import { FLOOR_Y } from '../world/CarriageView';
import type { Actor } from './Actor';
import type { World } from './World';

/** Seconds something must have been wanted by nobody before it vanishes from the conductor's hands. */
const PLAYER_AFTER = 2.2;
/** A helper's leftovers wait a little longer (they may be on their way to put them back). */
const STAFF_AFTER = 4;
/** How high over the head a leftover floats as it goes. */
const LIFT = 1.9;

/**
 * Owner (1 Dec: "as you are taking orders… the train stops, then you're just holding them and you have the option to
 * throw them into the dustbin. There should be a smarter way… it just vanishes out of their hand"): something carried
 * that nobody wants any more (the guest got off, gave up, or a helper served them first) floats up out of the hands and
 * vanishes in a puff after a moment, so the next job is plain. A bag waits while the doors are open (it can still go
 * back on the barrow) and is sent on after its owner once they close. Nothing is charged.
 */
export class Leftovers {
  private readonly since = new Map<Actor, number>();
  private readonly to = new THREE.Vector3();

  constructor(private readonly w: World) {}

  update(dt: number): void {
    this.check(this.w.player, dt, PLAYER_AFTER);
    for (const m of this.w.staff.members) this.check(m, dt, STAFF_AFTER);
  }

  private check(actor: Actor, dt: number, after: number): void {
    const kind = this.leftover(actor);
    if (!kind) {
      this.since.delete(actor);
      return;
    }
    const held = (this.since.get(actor) ?? 0) + dt;
    if (held < after) {
      this.since.set(actor, held);
      return;
    }
    this.since.delete(actor);
    const w = this.w;
    const n = w.demand.surplus(actor, kind);
    for (let i = 0; i < n; i++) {
      actor.stack.remove(kind, () => this.to.set(actor.pos.x, FLOOR_Y + LIFT, actor.pos.z), () => {
        w.particles.emit('dust', actor.pos.x, FLOOR_Y + LIFT, actor.pos.z, 6, 0.18);
        w.particles.emit('sparkle', actor.pos.x, FLOOR_Y + LIFT, actor.pos.z, 3, 0.14);
      });
    }
    if (actor.isPlayer) w.audio.play('pop');
  }

  private leftover(actor: Actor): ItemKind | null {
    const w = this.w;
    for (const kind of actor.stack.items) {
      if (isBag(kind) && w.journey.doorsOpen) continue;
      if (kind === 'crate') continue;
      if (w.demand.surplus(actor, kind) > 0) return kind;
    }
    return null;
  }
}
