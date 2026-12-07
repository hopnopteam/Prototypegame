import { Recovery } from './gameplay/Recovery';
import { flatDetailTexture, LIGHT_UNIFORMS } from './world/materials';
import { Game, RouteReload, SAVE_KEY } from './gameplay/Game';
import { ACTIVE_ROUTE } from './config/routes';
import { TUNNEL_KEY } from './gameplay/RouteLine';
import { CAMERA_STYLE } from './config/cameraStyle';
import { CameraTuner } from './ui/CameraTuner';
import { NEW_LOOK } from './config/look';

// Visual overhaul (config/look.ts): the restyled HUD hangs off this class.
if (NEW_LOOK) document.body.classList.add('look-new');
import { connectNative, restoreSave } from './services/native';
import { h } from './ui/dom';
import { Loader, nextPaint } from './ui/Loader';
import { loadIconImages } from './ui/iconImages';
import { Ui } from './ui/Ui';
import { loadDetailTextures } from './world/detailTextures';
import { bootFinished, bootStarted, restartSafe, SAFE_MODE } from './config/safeMode';

/** Seconds of play after the loading screen before a launch counts as having started safely. */
const BOOT_SAFE_SECONDS = 4;

/** Longest the loading screen waits for the first frames to settle (seconds), and at least how long it draws them. */
const SETTLE_MAX_SECONDS = 6;
const SETTLE_MIN_SECONDS = 1.2;
/** Frames drawn unseen before play, whatever the clock says. */
const SETTLE_MIN_FRAMES = 24;
/** Session 84: the slice of passenger-look building between paints of the loading screen, and the most it may take. */
const LOOK_SLICE_MS = 24;
const LOOK_WARM_MAX_MS = 7000;
/** Longest to wait for the sounds to render (a phone's slow offline render must not hold the game). */
const AUDIO_WAIT_MS = 4000;
/**
 * `?sim=1`: the pacing simulator drives this page (scripts/pacing.mjs). Once loaded the game stays paused and runs in
 * lockstep (`Game.lockstep`): it moves only when the simulator calls `simulate`, so a seed replays the same game.
 */
const SIM_DRIVEN = new URLSearchParams(location.search).get('sim') === '1';
/** `?capture=1`: a frame-by-frame recording (scripts/transition-walkthrough.mjs) steps the game itself from the first frame. */
const CAPTURE = new URLSearchParams(location.search).get('capture') === '1';

/**
 * Boots the game behind the loading screen (session 26, owner: "right as the game starts it glitches quite a lot in
 * frame rate, then later gets smooth… a 5–6 second loading wouldn't hurt"). Everything that made the first seconds
 * stutter now happens unseen: the shaders compile (warm-up), the sounds render, and the game draws its first frames
 * behind the cover with a big work budget, until the light bake, the scenery and any rebuilds are done and the GPU
 * and the JIT are warm. Then one tap (where the browser needs it for sound) starts the music and the game together.
 */
async function boot(): Promise<void> {
  // Safe mode (config/safeMode.ts): a launch that dies while loading leaves this mark behind, and the next one starts
  // safe. Leaving on purpose (closing the app, switching away) is not a crash, so it clears the mark.
  bootStarted();
  const leave = (): void => bootFinished();
  addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });
  if (SAFE_MODE) document.body.classList.add('safe-mode');
  const canvas = document.getElementById('scene') as HTMLCanvasElement | null;
  const overlay = document.getElementById('ui');
  if (!canvas || !overlay) throw new Error('Night Express: missing #scene or #ui');
  const loader = new Loader(document.getElementById('loader'));
  // Phase 4: the far end of the tunnel to a new line: the loading screen is the dark of the tunnel.
  const tunnel = takeTunnel();
  if (tunnel) loader.tunnel(ACTIVE_ROUTE.name);
  loader.progress(0.06);

  // In the app, a save the system cleared from the web view comes back from the app's own storage first.
  await restoreSave(SAVE_KEY);
  // Session 51: the item icons rendered from the models, decoded before anything draws an icon.
  await loadIconImages();
  loader.progress(0.14);
  await nextPaint();

  const ui = new Ui(overlay);
  // Sheets raised while starting up (offline earnings, offers, the press) wait until the intro is over.
  ui.screens.holdForTitle(true);
  let game: Game;
  try {
    game = new Game(canvas, overlay, ui);
  } catch (error) {
    // Phase 4: the save is on another route than the page loaded with; load again on it.
    if (error instanceof RouteReload) {
      location.reload();
      return;
    }
    loader.hide(true);
    overlay.appendChild(h('div.splash', {}, h('div.title', { text: 'Night Express' }), h('div.tag', { text: 'This phone could not start 3D graphics. Updating Chrome and Android System WebView usually fixes it.' })));
    throw error;
  }
  ui.bind(game);
  // Session 58: the My Perfect Hotel camera build's tuning panel.
  if (CAMERA_STYLE !== 'default' && CAMERA_STYLE !== 'fps') new CameraTuner(document.body, game.stage.rig, game.econ.camera);
  (window as unknown as { nightExpress: Game }).nightExpress = game;
  // Zero clipping (dev tool): `?clip=1` exposes the read-only clip detector; scripts/clip-run.mjs samples it.
  if (new URLSearchParams(location.search).get('clip') === '1') void import('./debug/ClipDetector').then((m) => { (window as unknown as { __clip: unknown }).__clip = new m.ClipDetector(game); });
  // Session 76: coming back always works: an unclean return starts again from the save (gameplay/Recovery.ts).
  if (!SIM_DRIVEN && !CAPTURE) (window as unknown as { nightExpressRecovery: Recovery }).nightExpressRecovery = new Recovery(game);
  const app = connectNative({
    pause: () => game.toBackground(),
    resume: () => game.toForeground(),
    back: () => ui.closeTopSheet(),
  });
  loader.progress(0.42);
  await nextPaint();

  await loadDetailTextures();
  // The sheet's pixels were let go once on the GPU: until it is decoded again the flat layer stands in (an emptied
  // texture would be drawn incomplete). Only reached when Recovery could not start the page again.
  game.stage.restoreListeners.push(() => {
    LIGHT_UNIFORMS.uNxDetail.value = flatDetailTexture();
    void loadDetailTextures();
  });
  await game.stage.warmUp();
  loader.progress(0.66);
  if (!game.skippedEarly) {
    // Session 84 (phone performance): every passenger look is built here, in slices with the loading screen up, while
    // the sounds render off the main thread (a look left for play was built a piece a frame: 15–60 ms stalls in the
    // first minute on a mid-range phone). Capped, so a very slow device still starts.
    let audioDone = false;
    void game.audio.ready().then(() => (audioDone = true));
    const started = performance.now();
    for (;;) {
      const waited = performance.now() - started;
      const more = game.warmLooks(LOOK_SLICE_MS);
      if ((!more || waited > LOOK_WARM_MAX_MS) && (audioDone || waited > AUDIO_WAIT_MS)) break;
      loader.progress(0.66 + 0.08 * Math.min(1, waited / LOOK_WARM_MAX_MS));
      await new Promise((done) => setTimeout(done, more ? 0 : 16));
    }
  }
  loader.progress(0.74);

  // The first frames, drawn unseen (the game stays paused: the opening's clock does not run).
  game.paused = true;
  game.loading = true;
  game.start();
  // The app's launch screen gives way to the loading screen once there is a frame behind it.
  requestAnimationFrame(() => requestAnimationFrame(() => app.ready()));
  const started = performance.now();
  let frames = 0;
  while (!game.skippedEarly) {
    await nextPaint();
    frames++;
    const seconds = (performance.now() - started) / 1000;
    loader.progress(0.74 + 0.26 * Math.min(1, seconds / SETTLE_MIN_SECONDS, frames / SETTLE_MIN_FRAMES));
    if ((game.settled && seconds >= SETTLE_MIN_SECONDS && frames >= SETTLE_MIN_FRAMES) || seconds >= SETTLE_MAX_SECONDS) break;
  }
  game.loading = false;
  loader.progress(1);

  // Session 29 (partner: "audio starts quietly after the first touch (browser rule); never show a prompt for it"): no
  // "Tap to play". The apps start the sound at once; in a browser tab it starts, fading in, on the player's first touch.
  if (!game.skippedEarly) await game.audio.tryStart();
  loader.hide(game.skippedEarly);
  game.audio.startMusic();
  game.stage.restartJudging();

  // No title screen and no story intro (session 32, owner: "loading and then gameplay"): everyone starts playing the
  // moment the loading screen goes. `Game.playIntro` stays for a future trailer but is not called.
  game.paused = SIM_DRIVEN;
  game.lockstep = SIM_DRIVEN || CAPTURE;
  ui.screens.holdForTitle(false);
  // The Grand Departure: an arrival the save says is waiting (or a Debug preview) plays out of the tunnel's dark;
  // otherwise the old tunnel exit, and `?transition=…` starts a preview.
  const arriving = !SIM_DRIVEN && game.routeLine.arriveOnBoot();
  if (!arriving && tunnel) ui.tunnelOut(ACTIVE_ROUTE.name, (seconds) => game.analytics.log('transition_skipped', { beat: 'tunnelOut', seconds: Math.round(seconds * 10) / 10 }));
  if (!arriving && !SIM_DRIVEN) game.routeLine.startFromParam();
  game.booted = true;
  // How long the player waited from opening the app to playing (`Health:Load`).
  game.analytics.log('health_load', { seconds: Math.round(performance.now() / 100) / 10 });
  setTimeout(bootFinished, BOOT_SAFE_SECONDS * 1000);
}

/** Phase 4: true once, on the load that follows opening a new line (RouteLine leaves the note on its way out). */
function takeTunnel(): boolean {
  try {
    const id = sessionStorage.getItem(TUNNEL_KEY);
    sessionStorage.removeItem(TUNNEL_KEY);
    return id === ACTIVE_ROUTE.id;
  } catch {
    return false;
  }
}

/**
 * An error while loading leaves the player on a frozen loading screen: show why and offer a restart in safe mode
 * (the same mode a crash during loading switches on by itself).
 */
function bootFailed(error: unknown): void {
  console.error('Night Express: failed to start', error);
  const overlay = document.getElementById('ui') ?? document.body;
  document.getElementById('loader')?.remove();
  // The 3D start-up failure already shows its own message.
  if (overlay.querySelector('.splash')) return;
  overlay.appendChild(h('div.splash', {},
    h('div.title', { text: 'Night Express' }),
    h('div.tag', { text: SAFE_MODE ? 'The game could not start on this device. Updating Chrome and Android System WebView usually fixes it.' : 'The game could not start. Safe mode uses simpler graphics that work on more devices.' }),
    SAFE_MODE ? null : h('button.btn.primary', { onclick: () => restartSafe() }, 'Restart in safe mode'),
  ));
}

boot().catch(bootFailed);
