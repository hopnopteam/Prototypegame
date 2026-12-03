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

  /**
   * The naming card: tonight's front page waiting for its headline (session 79; rebuilt 2 Dec, owner: "more alignment
   * and depth… too AI generated… much more realistic"). A sheet of newsprint with the Gazette's masthead and folio,
   * "Introducing" over the headline where the name is set in type (the input), a deck, a halftone photograph of the
   * player's own train with its caption, readers' suggestions in a ruled box, and a red rubber stamp that sends it to
   * press. While the name is typed the frame stays put and the page slides up clear of the keyboard (keepAboveKeyboard).
   */
  naming(suggestions: string[], onDone: (name: string) => void): void {
    const g = this.game;
    const input = h('input.gz-type', { type: 'text', maxlength: String(TRAIN_NAME_MAX), value: suggestions[0] ?? '', 'aria-label': 'Train name', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'done' }) as HTMLInputElement;
    const picks: HTMLElement[] = [];
    const mark = (): void => {
      for (const p of picks) p.classList.toggle('on', p.dataset.name === input.value.trim());
    };
    for (const name of suggestions) {
      picks.push(h('button.gz-pick', {
        'data-name': name,
        onclick: () => {
          input.value = name;
          mark();
          g.audio.play('click');
        },
      }, name));
    }
    input.addEventListener('input', mark);
    let done = false;
    let release = (): void => undefined;
    const finish = (): void => {
      if (done) return;
      done = true;
      input.blur();
      release();
      paper.classList.add('gz-sent');
      g.audio.play('clunk', { volume: 0.6 });
      g.haptics.light();
      window.setTimeout(() => {
        scrim.classList.add('out');
        window.setTimeout(() => scrim.remove(), 240);
        this.screens.release();
        onDone(input.value);
      }, GZ_SEND_MS);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish();
    });
    const photo = h('canvas.gz-photo', { width: 600, height: 250 }) as HTMLCanvasElement;
    const livery = g.currentLivery();
    drawTrainPhoto(photo, { id: 7, livery: livery.body, trim: livery.trim, carriages: g.train.count, paints: g.train.paints() });
    const station = g.station.currentStation().name;
    const paper = h('article.gz.gz-naming', { role: 'dialog', 'aria-label': 'Name your train' },
      gazetteMasthead('Front page', ['Weather', 'Clear, stars by night'], ['Price', 'One penny']),
      h('div.gz-kicker', {}, h('span', { text: 'Introducing' })),
      h('label.gz-head', {}, input),
      h('p.gz-deck', { text: 'A new sleeper joins the country line, and the whole platform turns out to see her off.' }),
      h('figure.gz-fig', {},
        photo,
        h('figcaption', {}, h('b', { text: 'Pride of the line. ' }), `The new sleeper at ${station} station last night. Gazette staff photograph.`),
      ),
      h('section.gz-picks', {},
        h('h4', { text: 'Our readers suggest' }),
        h('div.gz-pick-list', {}, ...picks),
      ),
      h('button.gz-stamp', { 'data-default': '', onclick: finish }, h('span', { text: 'Send to press' })),
      h('footer.gz-foot', { text: 'Timetables, p. 4  ·  Weather, p. 6  ·  Letters, p. 9' }),
    );
    mark();
    const wrap = h('div.gz-wrap', {}, paper);
    const scrim = h('div.scrim.center.press-scrim.gz-scrim', {}, wrap);
    this.ui.root.appendChild(scrim);
    release = keepAboveKeyboard(wrap, input);
    this.screens.hold();
    g.audio.play('whoosh');
  }

  /**
   * The interview: a page of the Gazette (session 79; rebuilt 2 Dec, owner: "more alignment and depth… much more
   * realistic"). The question is the headline, over the reporter's byline and engraved portrait, a few lines of real
   * copy with a drop capital, and a reader's reply coupon: tap a reply, a red tick goes in its box and the coupon is
   * stamped "To print" before the page goes.
   */
  interview(def: InterviewDef, trainName: string, onAnswer: (index: number) => void): void {
    const g = this.game;
    const host = INTERVIEW_HOSTS[def.show];
    let chosen = false;
    const opts = def.answers.map((answer, i) => {
      const opt: HTMLElement = h('button.gz-opt', {
        'data-default': i === 0 ? '' : undefined,
        onclick: () => {
          if (chosen) return;
          chosen = true;
          opt.classList.add('picked');
          coupon.classList.add('gz-chosen');
          g.audio.play('clunk', { volume: 0.7 });
          g.haptics.medium();
          window.setTimeout(() => {
            scrim.classList.add('out');
            window.setTimeout(() => scrim.remove(), 240);
            this.screens.release();
            onAnswer(i);
          }, GZ_STAMP_MS);
        },
      },
      h('span.gz-box', { 'aria-hidden': 'true' }, tickMark()),
      h('span.gz-say', { text: `“${answer.text}”` }),
      h('span.gz-perk', {}, icon(perkIcon(answer.perk.kind), 14), answer.perk.label));
      return opt;
    });
    const portrait = h('canvas.gz-portrait', { width: 96, height: 112 });
    drawReporter(portrait);
    const name = trainName.trim();
    const who = name ? `the conductor of ${name}` : 'the conductor of the new sleeper';
    const coupon = h('div.gz-coupon', {},
      h('div.gz-coupon-head', {}, h('span', { text: '\u2702' }), h('b', { text: 'Your reply' }), h('i', { text: 'tick one' })),
      ...opts,
      h('span.gz-printed', { 'aria-hidden': 'true', text: 'To print' }),
    );
    const paper = h('article.gz.gz-interview', { role: 'dialog', 'aria-label': `${host.title}: interview` },
      gazetteMasthead(def.level === 0 ? 'Night edition' : 'Late edition', ['Inside', 'Timetables, p. 4'], ['Price', 'One penny']),
      h('div.gz-kicker', {}, h('span', { text: 'Exclusive interview' })),
      h('h3.gz-headline', { text: `“${quoteWithin(def.question)}”` }),
      h('div.gz-byline', {},
        h('figure.gz-portrait-frame', {}, portrait),
        h('div.gz-by', {},
          h('b', { text: `By ${host.host}` }),
          h('span', { text: 'Railway correspondent' }),
        ),
      ),
      h('p.gz-body', { text: `Our correspondent caught up with ${who} between stations last night, notebook in hand, and put to them the question every platform on the line is asking. Readers will find the reply below; it goes to print tonight.` }),
      coupon,
      h('footer.gz-foot', { text: 'Continued on page 3' }),
    );
    const wrap = h('div.gz-wrap', {}, paper);
    const scrim = h('div.scrim.center.press-scrim.gz-scrim', {}, wrap);
    this.ui.root.appendChild(scrim);
    this.screens.hold();
    g.audio.play('whoosh');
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

/** How long the naming card shows its name set in type before the page goes. */
const GZ_SEND_MS = 520;
/** How long the chosen reply shows its "To print" stamp before the page goes. */
const GZ_STAMP_MS = 650;

/**
 * The Rail Gazette's masthead, set like a real one: two boxed ears either side over the nameplate, then the folio
 * between a heavy and a fine rule (the volume and number, the edition, today's date).
 */
function gazetteMasthead(edition: string, left: [string, string], right: [string, string]): HTMLElement {
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const ear = ([title, line]: [string, string]): HTMLElement => h('div.gz-ear', {}, h('b', { text: title }), h('span', { text: line }));
  return h('header.gz-mast', {},
    h('div.gz-ears', {}, ear(left), ear(right)),
    h('div.gz-name', { text: 'The Rail Gazette' }),
    h('div.gz-folio', {}, h('span', { text: 'No. 1,204' }), h('b', { text: edition }), h('span', { text: today })),
  );
}

/** Straight quotes inside a quotation set as single curly ones, as a newspaper does (“…calls you ‘a line’…”). */
function quoteWithin(text: string): string {
  let open = true;
  return text.replace(/"/g, () => {
    const q = open ? '\u2018' : '\u2019';
    open = !open;
    return q;
  }).replace(/'/g, '\u2019');
}

/** A hand-drawn red tick, drawn in when a reply is picked (its stroke animates). */
function tickMark(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3.5 13.5 C6 15.5 7.5 17.5 9 20.5 C11.5 13 15.5 7 21.5 2.5');
  svg.appendChild(path);
  return svg;
}

/**
 * The page keeps its size while a name is typed (owner, 2 Dec: "the keyboard space is optimised and the newspaper…
 * is not changing a lot"). The game's frame is a portrait column as tall as the window, so an Android keyboard that
 * shortens the window narrowed everything (the page, the HUD, the 3D view). While the input has focus the frame is
 * held at its pixel size and the page slides up just far enough to keep the name line above the keyboard. Returns
 * the release (call when the page goes).
 */
function keepAboveKeyboard(wrap: HTMLElement, input: HTMLInputElement): () => void {
  const app = document.getElementById('app');
  let frozen = false;
  let lift = 0;
  const visibleBottom = (): number => {
    const vv = window.visualViewport;
    return vv ? vv.offsetTop + vv.height : window.innerHeight;
  };
  const place = (): void => {
    if (!frozen) return;
    const r = input.getBoundingClientRect();
    // Where the name line sits with no lift, and how far the keyboard leaves above it.
    const bottom = r.bottom + lift + KEYBOARD_GAP;
    const next = Math.max(0, Math.round(bottom - visibleBottom()));
    if (Math.abs(next - lift) < 2) return;
    lift = next;
    wrap.style.setProperty('--gz-lift', `${-lift}px`);
  };
  const freeze = (): void => {
    if (frozen || !app) return;
    frozen = true;
    const box = app.getBoundingClientRect();
    app.style.width = `${box.width}px`;
    app.style.height = `${box.height}px`;
    app.style.maxWidth = 'none';
    wrap.classList.add('gz-typing');
    // The keyboard takes a moment to come up: look again as it does.
    for (const ms of [60, 220, 420]) window.setTimeout(place, ms);
  };
  const thaw = (): void => {
    if (!frozen || !app) return;
    frozen = false;
    lift = 0;
    wrap.style.setProperty('--gz-lift', '0px');
    wrap.classList.remove('gz-typing');
    app.style.width = '';
    app.style.height = '';
    app.style.maxWidth = '';
  };
  const onResize = (): void => place();
  input.addEventListener('focus', freeze);
  // A tap on a suggestion blurs the input for a moment; only let go once the keyboard has had time to close.
  const onBlur = (): void => {
    window.setTimeout(() => {
      if (document.activeElement !== input) thaw();
    }, 260);
  };
  input.addEventListener('blur', onBlur);
  window.visualViewport?.addEventListener('resize', onResize);
  window.addEventListener('resize', onResize);
  return () => {
    input.removeEventListener('focus', freeze);
    input.removeEventListener('blur', onBlur);
    window.visualViewport?.removeEventListener('resize', onResize);
    window.removeEventListener('resize', onResize);
    thaw();
  };
}

/** Room left between the name line and the top of the keyboard (px). */
const KEYBOARD_GAP = 18;

/**
 * Percy Inkwell, engraved: a sepia oval, a bowler, round spectacles, a moustache and a pencil behind the ear, drawn in
 * the paper's ink with a little cross-hatching (no game randomness; the same every time).
 */
function drawReporter(canvas: HTMLCanvasElement): void {
  const c = canvas.getContext('2d');
  if (!c) return;
  const w = canvas.width;
  const hgt = canvas.height;
  const ink = '#2B2420';
  c.clearRect(0, 0, w, hgt);
  c.save();
  c.beginPath();
  c.ellipse(w / 2, hgt / 2, w / 2 - 3, hgt / 2 - 3, 0, 0, Math.PI * 2);
  c.fillStyle = '#E8DCC0';
  c.fill();
  c.clip();
  // Hatched background, darker toward the bottom.
  c.strokeStyle = 'rgba(43, 36, 32, 0.28)';
  c.lineWidth = 1;
  for (let x = -hgt; x < w + hgt; x += 5) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x + hgt, hgt);
    c.stroke();
  }
  // Shoulders and a coat.
  c.fillStyle = '#4A3D34';
  c.beginPath();
  c.ellipse(w / 2, hgt + 8, w * 0.46, hgt * 0.36, 0, Math.PI, 0);
  c.fill();
  c.fillStyle = '#F4ECDB';
  c.beginPath();
  c.moveTo(w / 2 - 9, hgt - 30);
  c.lineTo(w / 2, hgt - 12);
  c.lineTo(w / 2 + 9, hgt - 30);
  c.closePath();
  c.fill();
  c.fillStyle = '#9E2A22';
  c.beginPath();
  c.moveTo(w / 2 - 6, hgt - 28);
  c.lineTo(w / 2 + 6, hgt - 28);
  c.lineTo(w / 2, hgt - 20);
  c.closePath();
  c.fill();
  // Face.
  const fx = w / 2;
  const fy = hgt * 0.5;
  c.fillStyle = '#F1DDBF';
  c.strokeStyle = ink;
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(fx, fy, 22, 26, 0, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  // Ears.
  for (const side of [-1, 1]) {
    c.beginPath();
    c.ellipse(fx + side * 22, fy + 2, 4, 7, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }
  // Bowler.
  c.fillStyle = ink;
  c.beginPath();
  c.ellipse(fx, fy - 20, 30, 6, 0, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.ellipse(fx, fy - 24, 20, 17, 0, Math.PI, 0);
  c.fill();
  c.fillStyle = '#9E2A22';
  c.fillRect(fx - 20, fy - 27, 40, 4);
  // Pencil behind the ear.
  c.save();
  c.translate(fx + 22, fy - 6);
  c.rotate(-0.9);
  c.fillStyle = '#E0A93A';
  c.fillRect(-2, -14, 4, 22);
  c.fillStyle = ink;
  c.fillRect(-2, -18, 4, 4);
  c.restore();
  // Spectacles, eyes and brows.
  c.lineWidth = 1.8;
  for (const side of [-1, 1]) {
    c.beginPath();
    c.arc(fx + side * 9, fy + 1, 6.5, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(fx + side * 9, fy + 2, 1.8, 0, Math.PI * 2);
    c.fillStyle = ink;
    c.fill();
    c.beginPath();
    c.moveTo(fx + side * 4, fy - 9);
    c.lineTo(fx + side * 14, fy - 10);
    c.stroke();
  }
  c.beginPath();
  c.moveTo(fx - 2.5, fy + 1);
  c.lineTo(fx + 2.5, fy + 1);
  c.stroke();
  // Nose, moustache and a smile.
  c.beginPath();
  c.moveTo(fx, fy + 5);
  c.quadraticCurveTo(fx + 4, fy + 11, fx, fy + 12);
  c.stroke();
  c.fillStyle = '#5A4434';
  c.beginPath();
  c.moveTo(fx, fy + 14);
  c.quadraticCurveTo(fx - 11, fy + 12, fx - 14, fy + 18);
  c.quadraticCurveTo(fx - 6, fy + 17, fx, fy + 16);
  c.quadraticCurveTo(fx + 6, fy + 17, fx + 14, fy + 18);
  c.quadraticCurveTo(fx + 11, fy + 12, fx, fy + 14);
  c.fill();
  c.beginPath();
  c.arc(fx, fy + 17, 5, 0.2, Math.PI - 0.2);
  c.stroke();
  c.restore();
  // The oval's frame.
  c.strokeStyle = ink;
  c.lineWidth = 3;
  c.beginPath();
  c.ellipse(w / 2, hgt / 2, w / 2 - 3, hgt / 2 - 3, 0, 0, Math.PI * 2);
  c.stroke();
}
