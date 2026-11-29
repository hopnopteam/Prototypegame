import { INTERVIEW_HOSTS, TRAIN_NAME_MAX, type InterviewDef, type WhistleDef } from '../config/press';
import { MONETIZATION_ENABLED } from '../config/economy';
import { formatNumber } from '../core/math';
import type { DoubleChoice } from '../gameplay/GameUi';
import type { FrontPageReward } from '../gameplay/Press';
import type { NewsItem } from '../save/SaveData';
import { h, icon } from './dom';
import type { Screens } from './Screens';
import type { Ui } from './Ui';

/**
 * The press sheets: naming your train, the Rail Gazette, Rails Tonight interviews and the Golden Whistle
 * Awards. Styled as railway ephemera: newsprint, a TV studio card, a gilt awards programme.
 */
export class PressScreens {
  constructor(private readonly screens: Screens, private readonly ui: Ui) {}

  private get game() {
    return this.ui.game;
  }

  naming(suggestions: string[], onDone: (name: string) => void): void {
    const input = h('input.name-input', { type: 'text', maxlength: String(TRAIN_NAME_MAX), value: suggestions[0] ?? '', 'aria-label': 'Train name', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const chips = h('div.name-chips', {}, ...suggestions.map((name) => h('button.name-chip', {
      onclick: () => {
        input.value = name;
        this.game.audio.play('click');
      },
    }, name)));
    let close: () => void = () => undefined;
    const done = (): void => {
      close();
      onDone(input.value);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done();
    });
    close = this.screens.sheet('Name your train', 'news', [
      h('p.lead', { text: 'The Rail Gazette wants to write about you. What is she called?' }),
      input,
      chips,
      h('button.btn.primary', { 'data-default': '', onclick: done }, 'Paint it on'),
    ], { closable: false, center: true, className: 'naming' });
  }

  interview(def: InterviewDef, _trainName: string, onAnswer: (index: number) => void): void {
    let close: () => void = () => undefined;
    const answers = def.answers.map((answer, i) => h('button.answer', {
      'data-default': i === 0 ? '' : undefined,
      onclick: () => {
        close();
        onAnswer(i);
      },
    }, h('span.say', { text: `“${answer.text}”` }), h('span.perk', {}, icon(perkIcon(answer.perk.kind), 16), answer.perk.label)));
    const host = INTERVIEW_HOSTS[def.show];
    const gazette = def.show === 'gazette';
    close = this.screens.sheet(host.title, gazette ? 'news' : 'mic', [
      h(`div.tv${gazette ? '.gazette' : ''}` as 'div', {},
        h('div.onair', { text: host.badge }),
        h('div.host', {}, icon(gazette ? 'news' : 'mic', 30), h('div', {}, h('b', { text: host.host }))),
        h('p.question', { text: `“${def.question}”` }),
      ),
      ...answers,
    ], { closable: false, center: true, className: 'interview' });
  }

  /**
   * The Golden Whistle ceremony (fix list 4.4): the stage goes dark, two spotlights sweep and find the trophy, the
   * crowd at the foot of the screen cheers, confetti falls, and the ceremony's own music plays with the theme
   * ducked beneath it. The award, the train's name and the prize, then Collect.
   */
  ceremony(def: WhistleDef, trainName: string, reward: FrontPageReward, onDone: () => void): void {
    const g = this.game;
    const chips: HTMLElement[] = [];
    if (reward.cash > 0) chips.push(h('span', {}, icon('cash', 26), `+${formatNumber(reward.cash)}`));
    if (reward.gems > 0) chips.push(h('span', {}, icon('gem', 24), `+${reward.gems}`));
    if (reward.railMiles > 0) chips.push(h('span', {}, icon('miles', 24), `+${reward.railMiles}`));
    const shades = ['#3A2E5C', '#463868', '#33284F', '#51406F'];
    const crowd = h('div.crowd', { 'aria-hidden': 'true' }, ...Array.from({ length: 18 }, (_, i) => h(`i${i % 3 === 1 ? '.arms' : ''}` as 'i', {
      style: { '--d': `${((i * 0.173) % 0.5).toFixed(2)}s`, '--h': `${46 + ((i * 37) % 28)}px`, background: shades[i % shades.length], color: shades[i % shades.length] },
    })));
    const colours = ['#FFD45A', '#E8577A', '#6CBF7C', '#5FA3E0', '#F2E3C6', '#EDA94E'];
    const confetti = h('div.confetti', { 'aria-hidden': 'true' }, ...Array.from({ length: 36 }, (_, i) => h('i', {
      style: { left: `${(i * 37) % 100}%`, background: colours[i % colours.length], '--d': `${((i * 0.29) % 3).toFixed(2)}s`, '--x': `${((i * 53) % 60) - 30}px` },
    })));
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      stage.classList.add('out');
      window.setTimeout(() => stage.remove(), 320);
      this.screens.release();
      onDone();
    };
    const stage = h('div.scrim.center.ceremony-stage', { role: 'dialog', 'aria-label': `The Golden Whistle: ${def.name}` },
      h('div.beam.l'), h('div.beam.r'), confetti,
      h('div.ceremony-card', {},
        h('div.kicker', { text: 'The Golden Whistle' }),
        h('div.cup', {}, icon('trophy', 132)),
        h('h3', { text: def.name }),
        h('p.train', { text: trainName }),
        chips.length > 0 ? h('div.reward', {}, ...chips) : null,
        h('button.btn.green', { 'data-default': '', onclick: () => finish() }, 'Collect'),
      ),
      crowd,
    );
    this.ui.root.appendChild(stage);
    this.screens.hold();
    g.audio.play('ceremony');
    g.haptics.success();
    window.setTimeout(() => g.audio.play('heart', { volume: 0.5 }), 900);
  }

  /**
   * The front page: the paper spins in and lands, your train in the photo, the headline, and a reward to
   * collect. Only big moments get one, so each feels like an event.
   */
  frontPage(item: NewsItem, reward: FrontPageReward, gemCost: number, onCollect: (choice: DoubleChoice) => void): void {
    const g = this.game;
    const photo = h('canvas.photo', { width: 600, height: 260 });
    drawTrainPhoto(photo, item);
    const chips: HTMLElement[] = [];
    if (reward.cash > 0) chips.push(h('span', {}, icon('cash', 26), `+${formatNumber(reward.cash)}`));
    if (reward.gems > 0) chips.push(h('span', {}, icon('gem', 24), `+${reward.gems}`));
    if (reward.railMiles > 0) chips.push(h('span', {}, icon('miles', 24), `+${reward.railMiles}`));
    let done = false;
    const finish = (choice: DoubleChoice): void => {
      if (done) return;
      done = true;
      scrim.classList.add('out');
      window.setTimeout(() => scrim.remove(), 260);
      this.screens.release();
      onCollect(choice);
    };
    // Session 71 (owner: "far more detailed… just normal looking paper, it should have a well made stamp"): the line's
    // completion is a special edition: a fuller masthead with its dateline, the photo with a red rubber stamp slammed
    // across its corner, the story's deck under the headline and columns of print.
    const special = item.trigger === 'routeComplete';
    const stamp = special ? h('canvas.fp-stamp', { width: 300, height: 300 }) : null;
    if (stamp) drawStamp(stamp, 'LINE COMPLETE', item.headline.replace(/\s*Restored!?$/i, '').toUpperCase());
    const paper = h(special ? 'article.frontpage.special' : 'article.frontpage', { role: 'dialog', 'aria-label': `The Rail Gazette: ${item.headline}` },
      special
        ? h('div.masthead', {},
          h('div.fp-ears', {}, h('span', { text: 'Late final' }), h('span', { text: 'One penny' })),
          h('div.paper-name', { text: 'The Rail Gazette' }),
          h('div.fp-dateline', {}, h('span', { text: 'Special edition' }), h('span', { text: '★' }), h('span', { text: `No. ${String(1000 + item.id).slice(-4)}` })),
        )
        : h('div.masthead', {}, h('div.paper-name', { text: 'The Rail Gazette' }), h('div.edition', { text: 'Extra!' })),
      special ? h('div.fp-photo', {}, photo, stamp) : photo,
      h('h3', { text: item.headline }),
      special && item.body ? h('p.fp-deck', { text: item.body }) : null,
      special ? h('div.fp-columns', {}, h('i'), h('i'), h('i')) : null,
      chips.length > 0 ? h('div.reward', {}, ...chips) : null,
      MONETIZATION_ENABLED ? h('div.btn-row', {},
        h('button.btn.primary', { onclick: () => finish('ad') }, icon('ad', 22), '×2 Free'),
        h('button.btn.gem', { onclick: () => finish('gems'), disabled: g.wallet.get('gems') < gemCost }, icon('gem', 20), `×2 · ${gemCost}`),
      ) : null,
      h('button.btn.green', { 'data-default': '', onclick: () => finish('none') }, 'Collect'),
    );
    const scrim = h('div.scrim.center.press-scrim', {}, h('div.rays'), paper);
    this.ui.root.appendChild(scrim);
    this.screens.hold();
    g.audio.play('whoosh');
    window.setTimeout(() => {
      g.audio.play('clunk', { volume: 0.5 });
      g.haptics.light();
    }, 700);
    // The stamp comes down once the paper has landed: a thud and a jolt of the page.
    if (special) window.setTimeout(() => {
      g.audio.play('clunk');
      g.haptics.medium();
    }, STAMP_AT_MS);
  }
}

/** When the stamp lands on the special edition (its CSS animation delay is the same). */
const STAMP_AT_MS = 1250;

/**
 * A red rubber stamp on a canvas: two rings, the words round them (`top` over the arc, `bottom` under it), a star in the
 * middle, and the worn look of real ink: speckles knocked out of it and a few pale streaks, from a fixed seed so the
 * stamp is the same every time (no game randomness).
 */
function drawStamp(canvas: HTMLCanvasElement, top: string, bottom: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const c = size / 2;
  const ink = '#B42A23';
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = size * 0.035;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = size * 0.014;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, c, size * 0.255, 0, Math.PI * 2);
  ctx.stroke();
  // The words round the ring: the top one reading over it, the bottom one under it.
  const ring = (text: string, radius: number, from: number, upper: boolean): void => {
    const px = Math.round(size * (text.length > 16 ? 0.074 : 0.092));
    ctx.font = `800 ${px}px "Playfair Display", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Each letter takes about two thirds of its height along the ring.
    const spread = Math.min(Math.PI * 0.95, (text.length * px * 0.68) / radius);
    for (let i = 0; i < text.length; i++) {
      const a = from + (upper ? -1 : 1) * (spread / 2 - (spread * (i + 0.5)) / text.length);
      ctx.save();
      ctx.translate(c + Math.cos(a) * radius, c + Math.sin(a) * radius);
      ctx.rotate(a + (upper ? Math.PI / 2 : -Math.PI / 2));
      ctx.fillText(text[i], 0, 0);
      ctx.restore();
    }
  };
  ring(top, size * 0.33, -Math.PI / 2, true);
  ring(bottom.length > 22 ? bottom.slice(0, 22) : bottom, size * 0.33, Math.PI / 2, false);
  // The star in the middle, and the year band across it.
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? size * 0.13 : size * 0.055;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  // Worn ink: speckles knocked out and pale streaks where the stamp did not quite meet the paper.
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 520; i++) {
    ctx.globalAlpha = 0.35 + rnd() * 0.65;
    ctx.beginPath();
    ctx.arc(rnd() * size, rnd() * size, 0.6 + rnd() * size * 0.009, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 5; i++) {
    ctx.globalAlpha = 0.22;
    ctx.fillRect(0, rnd() * size, size, size * (0.01 + rnd() * 0.02));
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function perkIcon(kind: string): 'cash' | 'ticket' | 'bolt' {
  return kind === 'tipBonus' ? 'cash' : kind === 'fareBonus' ? 'ticket' : 'bolt';
}

/**
 * The paper's photo: your train as it looked that day (its livery and how many carriages it had), crossing
 * the countryside, printed in soft newsprint tones.
 */
export function drawTrainPhoto(canvas: HTMLCanvasElement, item: Pick<NewsItem, 'livery' | 'trim' | 'carriages' | 'id' | 'paints'>): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const hgt = canvas.height;
  const sky = ctx.createLinearGradient(0, 0, 0, hgt);
  sky.addColorStop(0, '#E9DFC9');
  sky.addColorStop(1, '#F4ECDB');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, hgt);
  // Hills, fields, a tree line: every photo is a little different.
  const seed = item.id * 1.7;
  const layers: [number, string][] = [[0.52, '#CFD3B0'], [0.62, '#B9C497'], [0.74, '#A9B886']];
  layers.forEach(([y, color], i) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, hgt);
    for (let x = 0; x <= w; x += 12) ctx.lineTo(x, hgt * y + Math.sin(x / (60 + i * 20) + seed + i) * (10 - i * 2));
    ctx.lineTo(w, hgt);
    ctx.fill();
  });
  ctx.fillStyle = '#8FA274';
  for (let i = 0; i < 7; i++) {
    const x = ((i * 97 + item.id * 53) % w);
    ctx.beginPath();
    ctx.arc(x, hgt * 0.6, 14 + (i % 3) * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Track.
  const railY = hgt * 0.8;
  ctx.fillStyle = '#9C8E7C';
  ctx.fillRect(0, railY + 16, w, 5);
  // The train, right to left: locomotive then carriages.
  const n = Math.max(1, Math.min(6, item.carriages));
  const carW = Math.min(92, (w - 150) / n);
  let x = w - 30 - 110;
  const body = item.livery;
  // Locomotive: boiler, cab, chimney with a puff of steam.
  ctx.fillStyle = body;
  ctx.fillRect(x + 20, railY - 36, 70, 36);
  ctx.fillRect(x, railY - 56, 34, 56);
  ctx.fillStyle = item.trim;
  ctx.fillRect(x + 4, railY - 48, 26, 12);
  ctx.fillStyle = '#2E2D34';
  ctx.fillRect(x + 72, railY - 58, 12, 22);
  ctx.fillStyle = '#FFFFFFCC';
  for (const [dx, dy, r] of [[78, -70, 10], [66, -86, 14], [48, -100, 18]] as const) {
    ctx.beginPath();
    ctx.arc(x + dx, railY + dy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#2E2D34';
  for (const dx of [10, 40, 70]) {
    ctx.beginPath();
    ctx.arc(x + dx, railY + 8, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < n; i++) {
    x -= carW + 6;
    // Each carriage in its own class paint (a mixed train is part of the story).
    const paint = item.paints?.[i];
    ctx.fillStyle = paint?.body ?? body;
    ctx.fillRect(x, railY - 44, carW, 44);
    ctx.fillStyle = paint?.trim ?? item.trim;
    ctx.fillRect(x, railY - 10, carW, 4);
    ctx.fillStyle = '#FBEBC0';
    const windows = Math.max(2, Math.floor(carW / 22));
    for (let k = 0; k < windows; k++) ctx.fillRect(x + 6 + k * ((carW - 12) / windows), railY - 34, (carW - 12) / windows - 6, 14);
    ctx.fillStyle = '#2E2D34';
    for (const dx of [12, carW - 12]) {
      ctx.beginPath();
      ctx.arc(x + dx, railY + 6, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Newsprint: a light sepia wash and a fine halftone.
  ctx.fillStyle = 'rgba(120, 96, 64, 0.12)';
  ctx.fillRect(0, 0, w, hgt);
  ctx.fillStyle = 'rgba(42, 36, 51, 0.06)';
  for (let yy = 0; yy < hgt; yy += 4) for (let xx = (yy / 4) % 2 ? 2 : 0; xx < w; xx += 4) ctx.fillRect(xx, yy, 1.2, 1.2);
}
