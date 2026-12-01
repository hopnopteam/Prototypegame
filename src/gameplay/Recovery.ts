import { isNative } from '../services/native';
import type { Game } from './Game';

/**
 * Coming back to the app (session 76, owner: "when we close the app or let it remain open and we come back it fails to
 * perform anything… people will keep coming back, we need this to be smooth and operational from everywhere").
 *
 * Every way back was tested in desktop Chrome and worked (a lost and restored context, two hours away, a relaunch in the
 * opening, a boot with no size), but on Android the WebView can drop or half-restore the game's GPU data while the app
 * is away: the owner's recording shows the scene with its carriages, platform, ground and people gone and nothing
 * responding. Re-uploading a whole train's buffers in one frame on a phone that has just reclaimed its memory is not
 * something we can trust, while a cold start from the save is the path every player takes and is tested at every moment
 * of play (session 44). So whenever coming back is not clean, the page starts again from the save:
 *  - the WebGL context was lost (restored or not),
 *  - a GL out-of-memory or lost-context error shows up in the first seconds back,
 *  - no frame is drawn within a few seconds of coming back (the loop or the WebView is stuck),
 *  - a run of frames fail with an error,
 *  - in the app, after a long time away (the system has had all that time to reclaim memory; offline earnings are
 *    shown at boot from the save written on the way out).
 * A restart taken on the way back writes nothing (the save made on the way out holds the time away, so offline
 * earnings are paid in full); one taken while playing saves first. At most `MAX_RESTARTS` in `RESTART_WINDOW_MS`, so a
 * device that keeps failing falls back to the old in-place restore instead of looping.
 */
export const RECOVERY = {
  /** In the app, a return after this long (seconds) starts again from the save. */
  freshStartAfterSeconds: 300,
  /** A return with no frame drawn for this long (ms) is a stuck page. */
  stallMs: 5000,
  /** How long after a return (ms) GL errors are checked, and how often (frames). */
  probeMs: 6000,
  probeEveryFrames: 20,
  /** Frames in a row that throw before the page starts again. */
  failedFrames: 20,
};

const RESTARTS_KEY = 'nightexpress.recoveries';
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 120_000;

const GL_OUT_OF_MEMORY = 0x0505;
const GL_CONTEXT_LOST = 0x9242;

export type RecoveryReason = 'contextLost' | 'glError' | 'stall' | 'frameErrors' | 'longAway';

export class Recovery {
  /** The page is going away (a restart is under way): nothing else should run. */
  reloading = false;
  private lost = false;
  private probeUntil = 0;
  private stallTimer = 0;

  constructor(private readonly game: Game, private readonly reload: () => void = () => location.reload()) {
    const canvas = game.stage.renderer.domElement;
    canvas.addEventListener('webglcontextlost', () => {
      this.lost = true;
      // Lost while playing: start again now (the game state is current, so it is saved first). Lost in the background:
      // the return does it, without writing, so the time away is kept.
      if (!document.hidden && !game.inBackground) this.restart('contextLost', true);
    });
    game.onReturn = (away) => this.onReturn(away);
    game.onFrameDrawn = () => this.onFrame();
    game.onFrameFailure = (error, inARow) => this.onFrameFailure(error, inARow);
  }

  /** Asked first as the game comes back (`Game.toForeground`): true when the page is starting again instead. */
  private onReturn(awaySeconds: number): boolean {
    if (this.reloading) return true;
    if (this.lost && this.restart('contextLost', false)) return true;
    if (isNative && awaySeconds >= RECOVERY.freshStartAfterSeconds && this.restart('longAway', false)) return true;
    // A clean return: watch the first seconds for a broken GPU or a stuck loop.
    this.probeUntil = performance.now() + RECOVERY.probeMs;
    this.probeFrames = 0;
    const drawn = this.game.framesDrawn;
    window.clearTimeout(this.stallTimer);
    this.stallTimer = window.setTimeout(() => {
      if (document.hidden || this.game.inBackground || this.game.lockstep) return;
      if (this.game.framesDrawn === drawn) this.restart('stall', true);
    }, RECOVERY.stallMs);
    return false;
  }

  private probeFrames = 0;

  private onFrame(): void {
    if (this.probeUntil === 0) return;
    if (performance.now() > this.probeUntil) {
      this.probeUntil = 0;
      return;
    }
    if (++this.probeFrames % RECOVERY.probeEveryFrames !== 0) return;
    const gl = this.game.stage.renderer.getContext();
    if (gl.isContextLost()) {
      this.restart('contextLost', true);
      return;
    }
    const error = gl.getError();
    if (error === GL_OUT_OF_MEMORY || error === GL_CONTEXT_LOST) this.restart('glError', true);
  }

  private onFrameFailure(error: unknown, inARow: number): void {
    // The first of a run is still an uncaught error to the page (the analytics error handler, the smoke run), just no
    // longer one that stops the frame loop.
    if (inARow === 1) queueMicrotask(() => { throw error; });
    if (inARow >= RECOVERY.failedFrames) this.restart('frameErrors', true);
  }

  /** Starts the page again from the save; false (and nothing done) when it has already done so too often. */
  restart(reason: RecoveryReason, saveFirst: boolean): boolean {
    if (this.reloading) return true;
    if (!this.allowed()) {
      this.lost = false;
      return false;
    }
    this.reloading = true;
    this.game.reloading = true;
    try {
      this.game.analytics.log('recovery', { reason });
      if (saveFirst) this.game.save.saveNow();
    } catch {
      // The save on the way out (or the last autosave) stands.
    }
    this.reload();
    return true;
  }

  private allowed(): boolean {
    const now = Date.now();
    let recent: number[] = [];
    try {
      const raw = sessionStorage.getItem(RESTARTS_KEY);
      if (raw) recent = (JSON.parse(raw) as number[]).filter((t) => typeof t === 'number' && now - t < RESTART_WINDOW_MS);
    } catch {
      recent = [];
    }
    if (recent.length >= MAX_RESTARTS) return false;
    recent.push(now);
    try {
      sessionStorage.setItem(RESTARTS_KEY, JSON.stringify(recent));
    } catch {
      // Without storage there is no loop guard; a restart is still better than a broken screen.
    }
    return true;
  }
}
