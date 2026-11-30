import { describe, expect, it } from 'vitest';
import { ARCHETYPES, ROUTE_ARCHETYPES } from '../src/config/content';
import { CROWD } from '../src/config/crowd';
import { companionLook, passengerLook, warmPassengerLooks } from '../src/gameplay/Guests';
import { warmLookSteps } from '../src/world/CharacterView';

// Final audit (B03): every look a passenger of this route can wear is built ahead of time, a piece a frame.
describe('passenger looks built ahead of time', () => {
  it('every archetype, look and companion builds', () => {
    for (const r of ROUTE_ARCHETYPES) {
      if (r.weight <= 0) continue;
      const a = ARCHETYPES.find((x) => x.id === r.id) ?? r;
      for (let v = 0; v < CROWD.variants; v++) {
        const look = passengerLook(a, v);
        expect(() => { for (const _ of warmLookSteps(look)) { /* step */ } }, `${a.id} look ${v}: ${JSON.stringify(look)}`).not.toThrow();
      }
      const c = companionLook(a);
      if (c) expect(() => { for (const _ of warmLookSteps(c)) { /* step */ } }, `${a.id} companion`).not.toThrow();
    }
  });

  it('runs to the end in small steps', () => {
    let steps = 0;
    for (const _ of warmPassengerLooks()) steps++;
    expect(steps).toBeGreaterThan(20);
  });
});
