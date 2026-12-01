/**
 * Safe mode (owner, 30 Nov: "the game is crashing on load… my partner uses BlueStacks"). A device whose graphics
 * driver chokes on one of the game's GPU features (an emulator translating WebGL to the PC's graphics, an old phone)
 * kills the page while it loads, before any error can be caught. So the boot leaves a mark as it starts and clears it
 * once the game is on screen: a launch that finds the mark still there knows the last one died loading and starts in
 * safe mode, which keeps to the plainest features every WebGL 2 device draws (32-bit vertex data, no detail texture
 * array, the Low tier, no canvas antialiasing). `?safe=1` turns it on for a visit, `?safe=0` clears it.
 */
const GUARD_KEY = 'nightexpress.bootGuard';
/**
 * Owner (1 Dec: "you changed a lot of graphics… don't mess it up"): earlier versions put a real phone into safe mode by
 * themselves (after one or two interrupted loads, which Android's background reloads cause without any crash, or by
 * mistaking its graphics chip for an emulator's), and it stayed there. Now safe mode comes on only by the player's
 * choice or after three loads in a row that died; the keys are new, so every phone caught before is on full graphics.
 */
const SAFE_KEY = 'nightexpress.safeMode.v3';
const DEATHS_KEY = 'nightexpress.bootDeaths.v2';
const OLD_KEYS = ['nightexpress.safeMode', 'nightexpress.safeMode.v2', 'nightexpress.bootDeaths'];
/** Loads in a row that died before the game was on screen, before a device starts safe. */
const DEATHS_FOR_SAFE = 3;

/**
 * Owner (1 Dec, build 208 on their phone: "Safe mode (emulator)"): guessing an emulator from the graphics chip's name
 * caught a real phone, so nothing guesses any more. Safe mode comes on only when the player chooses it or after three
 * loads in a row died (an emulator that cannot draw the game gets there by itself).
 */
export type SafeReason = 'chosen' | 'crash' | null;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: no guard, the game starts as usual.
  }
}

function decide(): SafeReason {
  for (const key of OLD_KEYS) write(key, null);
  const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('safe') : null;
  if (param === '0') {
    write(SAFE_KEY, null);
    write(GUARD_KEY, null);
    write(DEATHS_KEY, null);
    return null;
  }
  if (param === '1' || read(SAFE_KEY) === '1') return 'chosen';
  // The player switched it off in the Debug sheet: full graphics, whatever the device says.
  if (read(SAFE_KEY) === '0') return null;
  // Loads that started and never finished: only several in a row mean the device cannot draw the game.
  if (read(GUARD_KEY) !== null) {
    const deaths = Number(read(DEATHS_KEY) ?? '0') + 1;
    write(DEATHS_KEY, String(deaths));
    if (deaths >= DEATHS_FOR_SAFE) return 'crash';
  }
  return null;
}

/** Why this launch is in safe mode (shown on the Settings build line), or null. */
export const SAFE_REASON: SafeReason = typeof localStorage === 'undefined' ? null : decide();
export const SAFE_MODE: boolean = SAFE_REASON !== null;

/** Called as the boot starts: if the page dies before `bootFinished`, the next launch starts safe. */
export function bootStarted(): void {
  write(GUARD_KEY, String(Date.now()));
}

/** Called once the game is on screen and playing. */
export function bootFinished(): void {
  write(GUARD_KEY, null);
  // A full-graphics launch that came through clears the count; a crash-safe one keeps it, so a device that dies on full
  // graphics every time stays safe rather than crashing every other launch.
  if (SAFE_REASON !== 'crash') write(DEATHS_KEY, null);
}

/** Turns safe mode on for this device and reloads (the error screen's button). */
export function restartSafe(): void {
  write(SAFE_KEY, '1');
  write(GUARD_KEY, null);
  location.reload();
}

/** The Debug sheet's switch: safe mode on or off for this device, then a reload. */
export function setSafeMode(on: boolean): void {
  write(SAFE_KEY, on ? '1' : '0');
  write(GUARD_KEY, null);
  if (!on) write(DEATHS_KEY, null);
  location.reload();
}
