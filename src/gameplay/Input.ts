import { FIRST_PERSON, FPS } from '../config/cameraStyle';

/**
 * Floating joystick: touch anywhere on the game view, drag to walk. The stick appears where the finger lands
 * and follows it if dragged beyond the rim, so one thumb can play anywhere on screen. Arrow keys and WASD
 * work on desktop.
 */
export class Input {
  x = 0;
  y = 0;
  active = false;
  private pointerId: number | null = null;
  private originX = 0;
  private originY = 0;
  private readonly keys = new Set<string>();
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly radius = 56;
  private readonly deadZone = 0.12;
  onFirstInteraction: (() => void) | null = null;
  enabled = true;
  /** Set by the autopilot; wins over touch and keys while present. */
  override: { x: number; y: number } | null = null;
  /** The first-person build: a second finger (the right of the screen, or a mouse anywhere there) drags the view. */
  private lookId: number | null = null;
  private lookX = 0;
  private lookY = 0;
  private lookDX = 0;
  private lookDY = 0;

  constructor(private readonly surface: HTMLElement, overlay: HTMLElement) {
    this.base = document.createElement('div');
    this.base.className = 'joystick';
    this.knob = document.createElement('div');
    this.knob.className = 'joystick-knob';
    this.base.appendChild(this.knob);
    overlay.appendChild(this.base);
    if (FIRST_PERSON) this.hint = this.makeHint(overlay);

    surface.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove, { passive: false });
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.key.toLowerCase());
      if (FIRST_PERSON) this.used(!['arrowleft', 'arrowright', 'q', 'e'].includes(e.key.toLowerCase()));
      this.firstInteraction();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.release();
    });
    // Session 76: a finger that was down as the app went away often never gets its pointerup or pointercancel on
    // Android, so the stick stayed held by a pointer that no longer exists and every new touch was ignored (the
    // owner's "fails to perform anything" on coming back). Leaving always lets go.
    document.addEventListener('visibilitychange', () => {
      this.keys.clear();
      this.release();
    });
    window.addEventListener('pagehide', () => this.release());
  }

  /** Stick direction with keyboard fallback, in screen space (x right, y down), length ≤ 1. */
  read(): { x: number; y: number } {
    if (this.override) return this.override;
    if (!this.enabled) return { x: 0, y: 0 };
    let kx = 0;
    let ky = 0;
    // First person: the side arrows turn (keyTurn), A and D step sideways.
    if ((!FIRST_PERSON && this.keys.has('arrowleft')) || this.keys.has('a')) kx -= 1;
    if ((!FIRST_PERSON && this.keys.has('arrowright')) || this.keys.has('d')) kx += 1;
    if (this.keys.has('arrowup') || this.keys.has('w')) ky -= 1;
    if (this.keys.has('arrowdown') || this.keys.has('s')) ky += 1;
    if (kx !== 0 || ky !== 0) {
      const l = Math.hypot(kx, ky);
      return { x: kx / l, y: ky / l };
    }
    return { x: this.x, y: this.y };
  }

  /** The first-person build: a soft two-part hint along the bottom (walk on the left, look on the right) until both are used. */
  private hint: HTMLDivElement | null = null;
  private walked = false;
  private looked = false;

  private makeHint(overlay: HTMLElement): HTMLDivElement {
    const hint = document.createElement('div');
    hint.style.cssText = 'position:absolute;left:0;right:0;bottom:calc(var(--strip-h, 64px) + 70px);display:flex;pointer-events:none;transition:opacity .8s;z-index:3;';
    for (const [arrows, word] of [['↕ ↔', 'Drag to walk'], ['⟲ ⟳', 'Drag to look']]) {
      const half = document.createElement('div');
      half.style.cssText = 'flex:1;margin:0 10px;padding:10px 0 9px;border-radius:16px;background:rgba(20,24,48,.42);color:#fff;text-align:center;font:700 15px/1.25 Jost,system-ui,sans-serif;text-shadow:0 1px 2px rgba(0,0,0,.5);';
      half.innerHTML = `<div style="font-size:20px;opacity:.85">${arrows}</div>${word}`;
      hint.appendChild(half);
    }
    overlay.appendChild(hint);
    return hint;
  }

  private used(walk: boolean): void {
    if (walk) this.walked = true;
    else this.looked = true;
    if (this.hint && this.walked && this.looked) {
      const hint = this.hint;
      this.hint = null;
      hint.style.opacity = '0';
      setTimeout(() => hint.remove(), 900);
    }
  }

  /** The first-person build: pixels dragged on the look side since the last call (then cleared). */
  takeLook(out: { x: number; y: number }): { x: number; y: number } {
    out.x = this.enabled ? this.lookDX : 0;
    out.y = this.enabled ? this.lookDY : 0;
    this.lookDX = 0;
    this.lookDY = 0;
    return out;
  }

  /** The first-person build: −1…1 from the turning keys (left arrow and Q turn left). */
  keyTurn(): number {
    if (!this.enabled) return 0;
    let t = 0;
    if (this.keys.has('arrowleft') || this.keys.has('q')) t -= 1;
    if (this.keys.has('arrowright') || this.keys.has('e')) t += 1;
    return t;
  }

  /** A look drag is under way (the view is the player's, not the auto-turn's). */
  get looking(): boolean {
    return this.lookId !== null;
  }

  release(): void {
    this.lookId = null;
    this.pointerId = null;
    this.active = false;
    this.x = 0;
    this.y = 0;
    this.base.classList.remove('visible');
  }

  private firstInteraction(): void {
    if (this.onFirstInteraction) {
      const fn = this.onFirstInteraction;
      this.onFirstInteraction = null;
      fn();
    }
  }

  private readonly onDown = (e: PointerEvent): void => {
    this.firstInteraction();
    if (!this.enabled) return;
    if (FIRST_PERSON) {
      const rect = this.surface.getBoundingClientRect();
      // The right of the screen looks; the left walks (a primary touch always takes its side afresh).
      if (e.clientX - rect.left > rect.width * FPS.moveShare) {
        if (this.lookId !== null && !e.isPrimary) return;
        this.lookId = e.pointerId;
        this.lookX = e.clientX;
        this.lookY = e.clientY;
        e.preventDefault();
        return;
      }
      if (e.isPrimary) this.lookId = null;
    }
    // A primary pointer starts a new touch: whatever pointer still held the stick has gone without telling us. A second
    // finger (not primary) leaves the stick with the first.
    if (this.pointerId !== null && !e.isPrimary) return;
    this.pointerId = e.pointerId;
    const rect = this.surface.getBoundingClientRect();
    this.originX = e.clientX - rect.left;
    this.originY = e.clientY - rect.top;
    this.active = true;
    this.x = 0;
    this.y = 0;
    this.base.style.transform = `translate(${this.originX - this.radius}px, ${this.originY - this.radius}px)`;
    this.knob.style.transform = 'translate(0px, 0px)';
    this.base.classList.add('visible');
    e.preventDefault();
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (FIRST_PERSON && e.pointerId === this.lookId) {
      this.used(false);
      this.lookDX += e.clientX - this.lookX;
      this.lookDY += e.clientY - this.lookY;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
      e.preventDefault();
      return;
    }
    if (e.pointerId !== this.pointerId) return;
    const rect = this.surface.getBoundingClientRect();
    let dx = e.clientX - rect.left - this.originX;
    let dy = e.clientY - rect.top - this.originY;
    const d = Math.hypot(dx, dy);
    if (d > this.radius) {
      // Drag the stick along so the thumb never runs out of room.
      const excess = d - this.radius;
      this.originX += (dx / d) * excess;
      this.originY += (dy / d) * excess;
      dx = e.clientX - rect.left - this.originX;
      dy = e.clientY - rect.top - this.originY;
      this.base.style.transform = `translate(${this.originX - this.radius}px, ${this.originY - this.radius}px)`;
    }
    if (FIRST_PERSON && Math.hypot(dx, dy) > 12) this.used(true);
    const nx = dx / this.radius;
    const ny = dy / this.radius;
    const magnitude = Math.min(1, Math.hypot(nx, ny));
    if (magnitude < this.deadZone) {
      this.x = 0;
      this.y = 0;
    } else {
      const scaled = (magnitude - this.deadZone) / (1 - this.deadZone);
      this.x = (nx / magnitude) * scaled;
      this.y = (ny / magnitude) * scaled;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    e.preventDefault();
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId === this.lookId) {
      this.lookId = null;
      return;
    }
    if (e.pointerId !== this.pointerId) return;
    this.release();
  };
}
