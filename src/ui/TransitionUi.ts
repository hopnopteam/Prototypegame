import { ECONOMY } from '../config/economy';
import type { LineTransitionDef } from '../config/lineTransition';
import type { RouteArchive } from '../save/SaveData';
import { routeById } from '../config/routes';
import { drawLinePostcard } from './linePostcard';
import { icon } from './dom';

/** The chest's confetti: how many bits and their colours (the game's palette). */
const CONFETTI = 28;
const CONFETTI_COLORS = ['#FFD266', '#FF7A8A', '#7FD8FF', '#9CE08A', '#FFFFFF', '#F2A93B'];

/** The corner label (beat and seconds) shows only for the walkthrough recordings (`?gdlabel=1`). */
const LABEL = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gdlabel') === '1';

const BEAT_NAMES: Record<string, string> = {
  hero: 'Look what you built', lever: 'The lever', depot: 'The depot', tunnel: 'Into the tunnel', dark: 'The reload (dark)',
  burst: 'Out onto the coast', arrival: 'The arrival', chest: 'The chest', postcard: 'The postcard', idle: '',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * The Grand Departure's screen layer: the letterbox, the captions, the skip button, the lever's drag and the hand
 * that shows it, the dawn tint, the tunnel's dark and the light at its far end, the flash, the chest card and the
 * postcard. Plain DOM over the game, outside the HUD (which the `gd-cine` class on the body hides meanwhile).
 */
export class TransitionUi {
  private readonly root = el('div', 'gd');
  private readonly top = el('div', 'gd-bar gd-top');
  private readonly bottom = el('div', 'gd-bar gd-bottom');
  private readonly captionEl = el('div', 'gd-caption');
  private readonly skipBtn = el('button', 'gd-skip', 'Skip ›');
  private readonly cornerEl = el('div', 'gd-corner');
  private readonly leverZone = el('div', 'gd-lever');
  private readonly hand = el('div', 'gd-hand');
  private readonly leverFill = el('div', 'gd-lever-fill');
  private readonly leverKnob = el('div', 'gd-lever-knob');
  private readonly dawnEl = el('div', 'gd-dawn');
  private readonly darkEl = el('div', 'gd-dark');
  private readonly flashEl = el('div', 'gd-flash');
  private readonly dipEl = el('div', 'gd-dip');
  private dragFrom: number | null = null;

  constructor(onSkip: (beat?: string) => void, onDrag: (dy: number) => void, onRelease: () => void) {
    if (typeof document === 'undefined') return;
    this.darkEl.appendChild(el('div', 'tunnel-lamps'));
    // Session 71 (owner: "the drag to pull down lever is very poorly constructed… looks cheap"): a brass lever in an
    // iron slot on the right of the screen, its knob following the finger down; the whole screen still takes the drag.
    const slot = el('div', 'gd-lever-slot');
    slot.append(this.leverFill, this.leverKnob);
    this.leverKnob.appendChild(this.hand);
    this.leverZone.append(slot);
    this.root.append(this.dawnEl, this.darkEl, this.flashEl, this.dipEl, this.top, this.bottom, this.captionEl, this.leverZone, this.skipBtn, this.cornerEl);
    document.body.appendChild(this.root);
    this.skipBtn.addEventListener('click', () => onSkip());
    this.cornerEl.hidden = !LABEL;
    this.leverZone.addEventListener('pointerdown', (e) => {
      this.dragFrom = e.clientY;
      this.leverZone.setPointerCapture(e.pointerId);
    });
    this.leverZone.addEventListener('pointermove', (e) => {
      if (this.dragFrom !== null) onDrag(Math.max(0, e.clientY - this.dragFrom));
    });
    const up = (): void => {
      this.dragFrom = null;
      onRelease();
    };
    this.leverZone.addEventListener('pointerup', up);
    this.leverZone.addEventListener('pointercancel', up);
  }

  cinematic(on: boolean): void {
    this.root.classList.toggle('on', on);
    if (!on) this.caption(null);
    // The corner label (recordings only) is about the sequence: it goes with it.
    this.cornerEl.hidden = !LABEL || !on;
  }

  caption(text: string | null): void {
    this.captionEl.textContent = text ?? '';
    this.captionEl.classList.toggle('shown', !!text);
  }

  corner(phase: string, seconds: number): void {
    if (!LABEL) return;
    this.cornerEl.textContent = `${BEAT_NAMES[phase] ?? phase} · ${seconds.toFixed(1)} s`;
  }

  skip(show: boolean): void {
    this.skipBtn.classList.toggle('shown', show);
  }

  lever(show: boolean): void {
    this.leverZone.classList.toggle('shown', show);
  }

  /** The on-screen lever's knob down its slot (0 up, 1 thrown); `done` turns it green as the points switch. */
  leverProgress(p: number, done: boolean): void {
    this.leverZone.style.setProperty('--pull', p.toFixed(3));
    this.leverZone.classList.toggle('done', done);
  }

  leverHint(show: boolean): void {
    this.hand.classList.toggle('shown', show);
  }

  dawn(amount: number): void {
    this.dawnEl.style.opacity = amount.toFixed(3);
  }

  /** The screen goes black (with the tunnel's lamps rushing past when `lamps`). */
  dark(on: boolean, lamps: boolean): void {
    this.darkEl.classList.toggle('on', on);
    this.darkEl.classList.toggle('lamps', on && lamps);
    if (on) this.darkEl.style.setProperty('--hole', '0%');
  }

  /** The circle of light at the tunnel's far end (0 a pinprick, 1 the whole screen). */
  burstLight(u: number): void {
    this.darkEl.classList.add('lamps');
    this.darkEl.style.setProperty('--hole', `${(u * u * 140).toFixed(1)}%`);
  }

  /** A short dip to black and back (time passing between two moments of one shot). */
  dip(): void {
    this.dipEl.classList.remove('go');
    void this.dipEl.offsetWidth;
    this.dipEl.classList.add('go');
  }

  flash(): void {
    this.flashEl.classList.remove('go');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('go');
  }

  /**
   * The line-complete chest (session 71, owner: "so unceremonious… no celebratory or anything special"): a dark stage
   * with turning gold rays, the "Line complete!" ribbon, the chest dropping in, shaking and bursting open in a ring of
   * light and confetti, the two rewards popping out of it one after the other, then the Collect button. What came
   * along stays as one quiet line. The timings are CSS delays (`CHEST_*`), so the capture steps them frame by frame.
   */
  chest(def: LineTransitionDef, brought: { gems: number; conductor: string }, preview: boolean, onCollect: () => void): void {
    const stage = el('div', 'gd-chest-stage');
    stage.append(el('div', 'gd-chest-rays'), el('div', 'gd-chest-glow'));
    const ribbon = el('div', 'gd-chest-ribbon', def.captions.chest ?? 'Line complete');
    const box = el('div', 'gd-chest-box');
    box.append(el('div', 'gd-chest-burst'), icon('chest', 132, 'gd-chest-icon'));
    const confetti = el('div', 'gd-chest-confetti');
    for (let i = 0; i < CONFETTI; i++) {
      const bit = el('i', '');
      // A fixed spread (no randomness): an angle round the chest, a distance, a spin and a colour from the palette.
      const angle = (i / CONFETTI) * Math.PI * 2 + (i % 3) * 0.21;
      const dist = 110 + ((i * 37) % 90);
      bit.style.setProperty('--x', `${Math.round(Math.cos(angle) * dist)}px`);
      bit.style.setProperty('--y', `${Math.round(Math.sin(angle) * dist * 0.8 - 40)}px`);
      bit.style.setProperty('--r', `${(i * 47) % 360}deg`);
      bit.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      confetti.appendChild(bit);
    }
    box.appendChild(confetti);
    const gains = el('div', 'gd-chest-gains');
    const gain = (iconName: 'gem' | 'cash', value: number, label: string, cls: string): HTMLElement => {
      const chip = el('div', `gd-gain ${cls}`);
      chip.append(icon(iconName, 44), el('b', '', `+${value}`), el('span', '', label));
      return chip;
    };
    // Gems switched off (config `switches.gems`): the chest is a purse of Fares to start the new line with.
    const gemsOn = ECONOMY.switches.gems;
    gains.append(gemsOn ? gain('gem', def.chest.gems, 'Gems', 'gem') : gain('cash', def.chest.cash, 'Fares', 'cash'));
    const hint = el('div', 'gd-chest-hint', gemsOn ? 'Enough for a conductor level and a boost' : 'A head start on the new line');
    const carried = el('div', 'gd-chest-carried', gemsOn ? `Carried over: ${brought.gems} gems and your conductor` : 'Carried over: your conductor');
    const card = el('div', 'gd-chest');
    card.append(ribbon, box, gains, hint, carried);
    if (preview) card.append(el('div', 'gd-preview', 'Preview: nothing is paid'));
    const btn = el('button', 'btn primary big gd-collect', 'Collect');
    btn.addEventListener('click', () => {
      stage.classList.add('gone');
      window.setTimeout(() => stage.remove(), 420);
      onCollect();
    }, { once: true });
    card.append(btn);
    stage.appendChild(card);
    this.root.appendChild(stage);
  }

  /** The finished train's postcard slides in, stamped, and goes into the album. */
  postcard(def: LineTransitionDef, archive: RouteArchive | null, onOpen: () => void): void {
    const card = el('div', 'gd-postcard');
    const canvas = document.createElement('canvas');
    drawLinePostcard(canvas, def, archive, routeById(archive?.route.id)?.name ?? 'Your train', 2);
    card.append(canvas, el('div', 'gd-postcard-word', 'Into your album'));
    document.body.appendChild(card);
    onOpen();
    const gone = (): void => {
      card.classList.add('gone');
      window.setTimeout(() => card.remove(), 500);
    };
    card.addEventListener('click', gone, { once: true });
    window.setTimeout(gone, 5200);
  }
}
