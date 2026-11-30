import { describe, expect, it } from 'vitest';
import { ECONOMY } from '../src/config/economy';
import { Walkable } from '../src/sim/Walkable';
import { layoutVariants } from './layoutVariants';

/**
 * Final audit (found by the pacing simulator, Route 1 fast seed 2): a floor plan's hand-placed nav edge ran through a
 * piece of furniture (the Cinema's Makeover). The path planner trusts the plan's edges, so a conductor sent along one
 * walked into the furniture, turned back, and was sent along it again, for ever. No edge in any plan, at any tier, with
 * every piece of furniture there, may cross the furniture as the player's radius sees it.
 */
describe('nav edges', () => {
  for (const v of layoutVariants()) {
    it(`${v.name}: no edge crosses furniture`, () => {
      const walk = new Walkable(ECONOMY.player.radius);
      walk.rebuild([{ layout: v.layout, originZ: 0 }], { doorsOpen: true, platform: null, rearDeck: null });
      const nodes = new Map(v.layout.nodes.map((n) => [n.id, n]));
      const crossing: string[] = [];
      for (const e of v.layout.edges) {
        const a = nodes.get(e.a);
        const b = nodes.get(e.b);
        if (!a || !b) continue;
        if (!walk.segmentBlocked(a.x, a.z, b.x, b.z)) continue;
        // What it runs through (the furniture's box grown by the player's radius), for the message.
        const hit = (walk as unknown as { blocked: { x0: number; z0: number; x1: number; z1: number }[] }).blocked
          .find((r) => new Walkable(0).segmentBlocked.call({ blocked: [r] }, a.x, a.z, b.x, b.z));
        const box = hit ? ` through [${hit.x0.toFixed(2)}..${hit.x1.toFixed(2)}, ${hit.z0.toFixed(2)}..${hit.z1.toFixed(2)}]` : '';
        crossing.push(`${e.a} (${a.x.toFixed(2)}, ${a.z.toFixed(2)}) - ${e.b} (${b.x.toFixed(2)}, ${b.z.toFixed(2)})${box}`);
      }
      expect(crossing).toEqual([]);
    });
  }
});
