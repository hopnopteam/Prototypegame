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
 * Owner (1 Dec: "you changed a lot of graphics… don't mess it up"): the first version switched a phone into safe mode for
 * good after ONE load that never finished, and a phone that reloads the game in the background (Android reclaiming the
 * web view's memory) can leave that mark without any crash at all: from then on it drew the plainest graphics (no wood
 * grain, no flagstones, the Low tier) with nothing on screen saying so. The key is new, so every phone caught that way
 * is back on full graphics; safe mode now stays on only when the player chooses it, on an emulator, or after two loads
 * in a row died (one alone is a single safe launch, then full graphics again).
 */
/**
 * Owner (1 Dec, on build 207: "yes it does say safe mode"): even the two-deaths rule caught a phone, since a launch made
 * safe by one interrupted load never cleared its count, so the next interruption made it stick. A real phone now never
 * goes into safe mode by itself except after three loads in a row that died (a device that really cannot draw the
 * game); an emulator is safe for that launch only (never stored); otherwise only the player turns it on. The keys are
 * new again, so every phone caught before is back on full graphics.
 */
const SAFE_KEY = 'nightexpress.safeMode.v3';
const DEATHS_KEY = 'nightexpress.bootDeaths.v2';
const OLD_KEYS = ['nightexpress.safeMode', 'nightexpress.safeMode.v2', 'nightexpress.bootDeaths'];
/** Loads in a row that died before the game was on screen, before a real phone starts safe. */
const DEATHS_FOR_SAFE = 3;

export type SafeReason = 'chosen' | 'emulator' | 'crash' | null;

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
  // An Android emulator (BlueStacks, LDPlayer, Nox…) reports the PC's graphics card or a software renderer, which no
  // phone has. Asked afresh every launch, never stored.
  if (emulator()) return 'emulator';
  // Loads that started and never finished: only several in a row mean the device cannot draw the game.
  if (read(GUARD_KEY) !== null) {
    const deaths = Number(read(DEATHS_KEY) ?? '0') + 1;
    write(DEATHS_KEY, String(deaths));
    if (deaths >= DEATHS_FOR_SAFE) return 'crash';
  }
  return null;
}

/** Desktop GPU names and software renderers seen through Android emulators' GL translation (no phone GPU's name). */
const EMULATOR_GPU = /nvidia|geforce|quadro|radeon|intel\(r\)|intel hd|iris|uhd graphics|direct3d|d3d1[01]|swiftshader|llvmpipe|virgl|vmware|virtualbox|bluestacks|gfxstream|android emulator/i;

function emulator(): boolean {
  if (typeof navigator === 'undefined' || !/android/i.test(navigator.userAgent)) return false;
  if (/bluestacks|ldplayer|nox|memu/i.test(navigator.userAgent)) return true;
  try {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const vendor = String(info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return EMULATOR_GPU.test(`${renderer} ${vendor}`);
  } catch {
    return false;
  }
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
