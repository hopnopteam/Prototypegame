/**
 * Safe mode (owner, 30 Nov: "the game is crashing on load… my partner uses BlueStacks"). A device whose graphics
 * driver chokes on one of the game's GPU features (an emulator translating WebGL to the PC's graphics, an old phone)
 * kills the page while it loads, before any error can be caught. So the boot leaves a mark as it starts and clears it
 * once the game is on screen: a launch that finds the mark still there knows the last one died loading and starts in
 * safe mode, which keeps to the plainest features every WebGL 2 device draws (32-bit vertex data, no detail texture
 * array, the Low tier, no canvas antialiasing). Safe mode then stays on for that device (a fast start every time
 * rather than a crash every other launch). `?safe=1` turns it on for a visit, `?safe=0` clears it.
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
const SAFE_KEY = 'nightexpress.safeMode.v2';
const DEATHS_KEY = 'nightexpress.bootDeaths';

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

function decide(): boolean {
  const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('safe') : null;
  if (param === '0') {
    write(SAFE_KEY, null);
    write(GUARD_KEY, null);
    return false;
  }
  if (param === '1') return true;
  if (read(SAFE_KEY) === '1') return true;
  // An Android emulator (BlueStacks, LDPlayer, Nox…) reports the PC's graphics card or a software renderer, which no
  // phone has: it starts safe from the first launch rather than after a crash.
  if (emulator()) {
    write(SAFE_KEY, '1');
    return true;
  }
  // The last launch started loading and never finished: this one starts safe; two in a row, and safe mode stays.
  if (read(GUARD_KEY) !== null) {
    const deaths = Number(read(DEATHS_KEY) ?? '0') + 1;
    write(DEATHS_KEY, String(deaths));
    if (deaths >= 2) write(SAFE_KEY, '1');
    return true;
  }
  return false;
}

/** Desktop GPU names and software renderers seen through Android emulators' GL translation. */
const EMULATOR_GPU = /nvidia|geforce|quadro|radeon|amd |intel\(r\)|intel hd|iris|uhd graphics|direct3d|d3d1[01]|swiftshader|llvmpipe|virgl|vmware|virtualbox|bluestacks|gfxstream|android emulator/i;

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

export const SAFE_MODE: boolean = typeof localStorage === 'undefined' ? false : decide();

/** Called as the boot starts: if the page dies before `bootFinished`, the next launch starts safe. */
export function bootStarted(): void {
  write(GUARD_KEY, String(Date.now()));
}

/** Called once the game is on screen and playing. */
export function bootFinished(): void {
  write(GUARD_KEY, null);
  // A full-graphics launch that came through clears the count; a safe one keeps it, so a phone that dies on full graphics
  // every time settles into safe mode rather than crashing every other launch.
  if (!SAFE_MODE) write(DEATHS_KEY, null);
}

/** Turns safe mode on for this device and reloads (the error screen's button). */
export function restartSafe(): void {
  write(SAFE_KEY, '1');
  write(GUARD_KEY, null);
  location.reload();
}

/** The Debug sheet's switch: safe mode on or off for this device, then a reload. */
export function setSafeMode(on: boolean): void {
  write(SAFE_KEY, on ? '1' : null);
  write(GUARD_KEY, null);
  location.reload();
}
