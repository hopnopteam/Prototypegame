import type { Walkable } from '../sim/Walkable';

/**
 * Zero clipping (a carried load into a wall or furniture), drawing only: someone standing still with a trolley or a
 * stack in front of them is drawn turned to the nearest way their load clears the walls and the furniture, across its
 * width. Their position, path and the facing play uses are untouched.
 */
/** How far ahead the nose of a luggage trolley and the front of a carried stack reach (metres). */
export const TROLLEY_NOSE = 0.85;
export const STACK_NOSE = 0.56;
/** Half the width of a luggage trolley and of a carried tray or stack. */
export const TROLLEY_HALF = 0.3;
export const STACK_HALF = 0.2;
/** How far clear of a wall a load is kept. */
const LOAD_MARGIN = 0.03;

/** The facing nearest `want` (radians) at which a load of `reach` and half-width `half` is clear; `want` if none. */
export function clearFacing(walk: Walkable, x: number, z: number, want: number, reach: number, half: number, steps = 12): number {
  const clear = (a: number): boolean => {
    const fx = Math.sin(a), fz = Math.cos(a);
    for (const f of [1, 0.6]) {
      for (const side of [-1, 0, 1]) {
        const px = x + fx * reach * f + fz * half * side, pz = z + fz * reach * f - fx * half * side;
        if (!walk.clearOfWalls(px, pz, LOAD_MARGIN) || !walk.clearOfFurniture(px, pz, LOAD_MARGIN)) return false;
      }
    }
    return true;
  };
  if (clear(want)) return want;
  for (let k = 1; k <= steps; k++) {
    const a = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
    if (clear(a)) return a;
  }
  return want;
}
