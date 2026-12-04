import { ACTIVE_ROUTE } from '../config/routes';
import type { ObjectiveDef } from '../config/objectives';
import * as THREE from 'three';
import { STATIONS, type ProductDef } from '../config/content';
import { RIVALS_ENABLED, type InterviewDef, type WhistleDef } from '../config/press';
import { MONETIZATION_ENABLED } from '../config/economy';
import { damp, formatClock, formatNumber } from '../core/math';
import type { StationResult } from '../gameplay/events';
import type { CoachAnchor } from '../gameplay/Coach';
import type { Game } from '../gameplay/Game';
import type { DoubleChoice, GameUi, NextLineInfo } from '../gameplay/GameUi';
import type { OfferView } from '../gameplay/Monetization';
import type { FrontPageReward, LeagueRow, WireNews } from '../gameplay/Press';
import type { FloatKind } from '../gameplay/UiApi';
import type { NewsItem } from '../save/SaveData';
import { forgetSize, h, icon, replayClass, setText, setVisible, sizeOf, watchTextFit } from './dom';
import type { IconName } from './icons';
import { PressScreens } from './PressScreens';
import { drawPostcard, postcardFontsReady } from './postcard';
import { loadStampPainting } from './stampArt';
import { drawOwnerPortrait, ownerPortrait } from './portraits';
import { Screens } from './Screens';
import { TrainMapUi } from './TrainMapUi';
import { GemsUi } from './GemsUi';
import type { PurchaseOutcome } from '../services/billing';
import { TILE_MARKER_ASPECT, TILE_MARKER_TIP, TILE_MARKER_WIDTH } from '../world/sprites';
import { TILE_MARKER_Y } from '../world/ZoneViews';
import { PLATFORM } from '../world/platformLayout';

/** Session 79: how long the guide arrow points at the bell after a tap on the "All aboard?" pill. */
const ABOARD_POINT_SECONDS = 5;

interface Floating {
  el: HTMLElement;
  pos: THREE.Vector3;
  age: number;
  life: number;
  rise: number;
  /** Speech bubbles are kept whole inside the play area. */
  speech: boolean;
  width: number;
}

/** A note flying from the conductor's head to the cash counter; the counter ticks up as each one lands. */
interface Flyer {
  el: HTMLElement;
  t: number;
  delay: number;
  fromX: number;
  fromY: number;
  amount: number;
  /** Cash notes land on the cash counter, stars in the route-level ring. */
  to: 'cash' | 'level';
}

/** The part of the screen the world owns: between the side columns, below the top bar, above the offer. */
interface PlayRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Floats spawned close together (same place, same moment) stack upward instead of overprinting. */
/** A zero box until the first frame is measured. */
const EMPTY_RECT: DOMRect = typeof DOMRect === 'function' ? new DOMRect() : ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 } as DOMRect);
const FLOAT_STACK_METRES = 0.34;
const FLOAT_NEAR = 0.9;
const FLOAT_LIFE = 1.15;
const EDGE = 6;
const FLYER_SECONDS = 0.5;
/** Stars float a moment where they were earned before flying to the level ring. */
const STAR_FLY_DELAY = 0.45;
/** Share of a level's stars at which the next level's reward is teased. */
const LEVEL_TEASE_AT = 0.75;
/** The Rush chip sits this far below the conductor's feet (px). */
const RUSH_CHIP_OFFSET = 6;
/**
 * Where the Rush chip hangs over the conductor (metres above the floor: over the cap). Final audit (B19): 1.62 put the
 * chip's lower edge on the conductor's face (the conductor is drawn a little larger than everyone, cap and all).
 */
const RUSH_HEAD_HEIGHT = 1.95;
/** The head counter waits this long after the last bill before sending the total to the counter. */
const BURST_HOLD_SECONDS = 0.35;
/** Tile labels show for the nearest tile within this many metres, floating this high above it. */
const TILE_TAG_RANGE = 2.6;
/** The close-up label's pointer below its box (the CSS ::after), so its tip lands on the marker's tip. */
const TILE_TAG_POINTER = 6;
/** Gems v2: how far above the conductor's head (px) the gem bubble's tail sits, clear of the Rush chip. */
const GEM_BUBBLE_ABOVE_HEAD = 30;
const GEM_BUBBLE_BELOW_FEET = 14;
/** Coach labels float above the guidance arrow. */
const GUIDE_HEIGHT = 2.55;
const TOAST_SECONDS = 2.2;
/** Fix list 6.3: the pop-ups and labels a floating world label steps aside for, and the margin round them (px). */
// Session 37: not the coach line: it points down at its spot, so the badge there must stay (it hid, and the tutorial's
// halo ringed an empty spot).
const POPUP_SELECTOR = '.celebrate .card, .banner, .ticket, .wire, .toast, .tile-tag';
const POPUP_MARGIN = 14;
/** A coach line shows its words this long, then shrinks to its icon (the arrow still points the way). */
const GUIDE_WORDS_SECONDS = 4;
/** The walkthrough's first lines keep their words a little longer. */
const GUIDE_STEP_WORDS_SECONDS = 7;
/** A coach cue that drops out for a moment stays up this long (no blinking). */
const GUIDE_GRACE_SECONDS = 0.9;
/** A new goal says what it is this long, then folds into its icon and count (tap it to read it again). */
const GOAL_WORDS_SECONDS = 3.5;
const MAX_TOASTS = 2;
/** Seconds a news strip stays up, and the pause before the next one slides in (session 20). */
const WIRE_SECONDS = 4.6;
/** A league story stays a little longer (there is a table to read). */
const WIRE_LEAGUE_SECONDS = 6.4;
const WIRE_GAP_MS = 600;
/** Strips waiting at most (older news simply drops off: what it paid is already in your pocket). */
const MAX_WIRES_WAITING = 3;
/** At most one guest reaction on screen, and a breather between them: personality, not chatter. */
const SPEECH_GAP_SECONDS = 4;
/** Session 26: a shorter stay (the card is smaller and reads at a glance). */
/** Phase 2 (owner: "a celebratory screen, skippable or auto-closing in ~1.5 s"): the stars land, then 1.5 s more. */
const RESULT_SECONDS = 2.6;
/** The station card's headline by its stars (and, for three, whether the stop was perfect: everyone and every bag). */
/** Phase 2: rewards only, never a grade: every stop with everyone aboard is a good one, more stars a better one. */
const RESULT_HEADLINES: Record<0 | 1 | 2 | 3, string> = {
  0: 'Off we go!',
  1: 'All aboard!',
  2: 'Great stop!',
  3: 'Perfect stop!',
};
/** Phase 4: how long the way into the tunnel and the way out of it play (ms; the loading screen sits between). */
const TUNNEL_IN_MS = 1500;
const TUNNEL_OUT_MS = 3500;
/** A new postcard's stamp waits for the arrival banner, then shows this long beside the toasts. */
const POSTCARD_TOAST_DELAY_MS = 2900;
const POSTCARD_TOAST_SECONDS = 3.6;
const POSTCARD_TOAST_SCALE = 0.34;
/** Stars and notes in flight at once, at most (beyond this a reward just counts in). */
const MAX_FLYERS = 12;
/** Seconds a queued announcement may wait (behind another one or an open sheet) before it is dropped. */
const BANNER_MAX_DELAY = 5;
const CELEBRATE_MAX_DELAY = 60;

/**
 * The DOM layer. Show, don't tell (session 11): the world and icons carry the game; words are the last
 * resort, a few at a time, and they fade. Layout contract (styles.css header): one top row (level, cash,
 * gems, menu) with a thin route line under it, a left column (train map) and a right column (shop,
 * conductor, boosts) of the same width, the middle column under the top bar for the goal chip or the
 * station ticket, and one small bottom slot for an offer with at most two toasts above it. World-anchored
 * feedback (numbers, icons, reactions, tile labels, coach cues) is clamped to the play rect between those.
 * HUD pieces appear only once they mean something. Writes to the DOM only when a value changes.
 */
/** How often the HUD targets are re-measured (seconds). */
const SNAPSHOT_SECONDS = 0.25;

/** The forced ad's curtain: its fade in before the ad and out after (ms; the CSS transitions match). */
const AD_CURTAIN_IN_MS = 650;
const AD_CURTAIN_OUT_MS = 550;

export class Ui implements GameUi {
  readonly root: HTMLElement;
  game!: Game;
  readonly screens: Screens;
  readonly pressScreens: PressScreens;
  /** Gems v2 on screen (GEMS_V2): the shop, the pay-the-rest bubble, the mail train, running boosts. */
  readonly gemsUi: GemsUi;
  private readonly floats: Floating[] = [];
  private readonly floatLayer: HTMLElement;
  private readonly toastLayer: HTMLElement;
  private readonly offerLayer: HTMLElement;
  /** Session 79: the "All aboard?" pill once the stop is done and the bell has waited a while. */
  private readonly aboardPill: { el: HTMLElement; note: HTMLElement; key: string };
  private readonly boostLayer: HTMLElement;
  private readonly pointerEl: HTMLElement;
  private readonly guide: { el: HTMLElement; icon: HTMLElement; text: HTMLElement; key: string; age: number };
  private guideLast: NonNullable<Game['coach']['current']> | null = null;
  /** Final audit (B11): the coach line's spot was off screen last frame (its words then stay up). */
  private guideOff = false;
  private guideGone = 0;
  /** The intro's caption card and its Skip button. */
  private readonly caption: { el: HTMLElement; kicker: HTMLElement; text: HTMLElement; skip: HTMLElement };
  private readonly gesture: HTMLElement;
  private readonly tileTag: { el: HTMLElement; name: HTMLElement; effect: HTMLElement; key: string };
  private readonly trainMap: TrainMapUi;
  private readonly hud: {
    top: HTMLElement; cash: HTMLElement; cashVal: HTMLElement; gems: HTMLElement; gemsVal: HTMLElement;
    level: HTMLButtonElement; levelBadge: HTMLElement; levelCount: HTMLElement;
    journey: HTMLElement; journeyTrain: HTMLElement; journeyFill: HTMLElement; journeyClock: HTMLElement; journeyWait: HTMLElement; journeyWaitCount: HTMLElement; journeyBell: HTMLElement; journeyStock: HTMLElement;
    rating: HTMLElement; ratingFill: HTMLElement;
    side: HTMLElement; menu: HTMLButtonElement; menuDot: HTMLElement; shop: HTMLButtonElement; conductor: HTMLButtonElement; conductorDot: HTMLElement;
    dare: HTMLButtonElement; dareFace: HTMLCanvasElement; dareIcon: HTMLElement; dareCount: HTMLElement;
  };
  /** What the dare chip shows (rival and icon), so its face is redrawn only when that changes. */
  private dareKey = '';
  /** Rival Watch (fix list 4.5): the bar at the foot of the screen and what it last showed. */
  private readonly rivalBar: { el: HTMLElement; face: HTMLCanvasElement; mine: HTMLElement; theirs: HTMLElement; fill: HTMLElement; prize: HTMLElement; key: string; rival: string };
  private displayedCash = 0;
  private lastCash = 0;
  private readonly objective: { el: HTMLElement; icon: HTMLElement; text: HTMLElement; fill: HTMLElement; count: HTMLElement; reward: HTMLElement; key: string; words: number };
  /** Where the tile label is on screen this frame (other labels keep clear of it). */
  private tileTagBox: { x0: number; x1: number; y0: number; y1: number } | null = null;
  private readonly rushChip: { el: HTMLElement; count: HTMLElement; bar: HTMLElement; streak: number };
  /** Stars already earned but still flying to the level ring. */
  private pendingStars = 0;
  /** Cash already in the wallet but still flying to the counter (shown once it lands). */
  private pendingHud = 0;
  private readonly burst = { el: null as unknown as HTMLElement, value: null as unknown as HTMLElement, total: 0, shown: 0, idle: 0, pop: 0, active: false };
  private readonly flyers: Flyer[] = [];
  private offersKey = '';
  private resultEl: HTMLElement | null = null;
  private resultTimer = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly screen = { x: 0, y: 0 };
  private readonly rect: PlayRect = { left: 0, right: 0, top: 0, bottom: 0 };
  private rectTimer = 0;
  private sinceSpeech = 99;
  private hidden = false;
  /**
   * Big centre-screen moments play one at a time so they never pile on top of each other. Each has a
   * deadline in game time (which stops while a sheet is open): a station banner is only worth showing
   * while the train is actually at that station.
   */
  private readonly announcements: { play: () => number; expires: number }[] = [];
  private announcementTimer = 0;
  private cardTimer = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    watchTextFit(root);
    this.screens = new Screens(this);
    this.pressScreens = new PressScreens(this.screens, this);
    this.gemsUi = new GemsUi(this);

    const cashVal = h('span.val', { text: '0' });
    const gemsVal = h('span.val', { text: '0' });
    const cash = h('div.pill.cash', { 'aria-label': 'Fares' }, icon('cash', 28), cashVal);
    const gems = h('div.pill.gems', { 'aria-label': 'Gems' }, icon('gem', 28), gemsVal, this.gemsUi.plusButton());
    // Session 26 (owner: "the bar for level upgrade we don't need that, just a star inside saying level is good
    // enough"): a gold star with the level in it. Stars still fly into it and it glows when the next level is near; the
    // count lives on the progress sheet, a tap away.
    const levelBadge = h('div.badge', { text: '1' });
    const levelCount = h('span.lv-count', { hidden: true });
    const level = h('button.level', { title: 'Level', 'aria-label': 'Level', onclick: () => this.tap(() => this.screens.progress()) }, h('div.lv-star', {}, levelBadge));
    // The route line: a thin rail with the train on it; at a stop it drains toward departure with a clock.
    const journeyTrain = h('div.train', {}, icon('carriage', 18));
    const journeyFill = h('i.fill');
    const journeyClock = h('span.clock');
    // Phase 2: a held stop shows who the train is still waiting for, then the bell once everyone is aboard.
    const journeyWaitCount = h('b');
    const journeyWait = h('span.wait', { hidden: true }, icon('ticket', 14), journeyWaitCount);
    const journeyBell = h('span.bellcue', { hidden: true }, icon('bell', 18));
    // Owner, 2 Dec: the cupboard's state at a stop, ticked the moment it is restocked (not only on the card after the bell).
    const journeyStock = h('span.stock', { hidden: true, 'aria-label': 'Supply cupboard' }, icon('crate', 16), h('i.stock-tick', { 'aria-hidden': 'true' }));
    // The Train Rating (fix list 4.2), session 26: one star and the number at the head of the route line (five little
    // stars were one more busy strip).
    const ratingFill = h('span.val', { text: '3.0' });
    const rating = h('div.rating', { role: 'img', 'aria-label': 'Train rating' }, icon('star', 15), ratingFill);
    const journey = h('div.journey', { 'aria-label': 'Journey' }, rating, h('div.track', {}, journeyFill, journeyTrain), journeyClock, journeyStock, journeyWait, journeyBell);

    const button = (name: IconName, label: string, onclick: () => void): HTMLButtonElement =>
      h('button', { 'aria-label': label, title: label, onclick: () => this.tap(onclick) }, icon(name, 26));
    const menuDot = h('span.dot', { hidden: true });
    const menu = button('menu', 'Menu', () => this.screens.menu());
    menu.classList.add('menu-btn');
    menu.appendChild(menuDot);
    // Monetization off (config: MONETIZATION_ENABLED), the shop is gone: the Paint Shop (liveries earned by level, the
    // rest for gems earned in play) is in the menu. Session 26 (owner: "the UI on screen feels way too cluttered…
    // minimalist… keep the style and information"): one top row and nothing down the right but boost timers; the
    // conductor's upgrades sit beside the menu.
    const shop = MONETIZATION_ENABLED ? button('bag', 'Shop', () => this.screens.store()) : button('paint', 'Paint Shop', () => this.screens.paintSheet());
    const conductorDot = h('span.dot', { hidden: true });
    const conductor = button('conductor', 'Conductor: upgrades and outfits', () => this.gemsUi.shop('conductor'));
    conductor.classList.add('menu-btn', 'conductor-btn');
    conductor.appendChild(conductorDot);
    const top = h('div.hud-top', {}, h('div.hud-row', {}, level, cash, gems, conductor, menu), journey);
    this.boostLayer = h('div.boost');
    // The rival's dare (session 24): their face ringed by how far along the dare is, its icon, the count; tap for
    // the league.
    const dareFace = h('canvas.portrait', { width: 72, height: 72 }) as HTMLCanvasElement;
    const dareIcon = h('span.dare-icon');
    const dareCount = h('span.rk');
    const dare = button('trophy', 'Rival\'s dare', () => this.screens.leagueSheet());
    dare.classList.add('rival');
    dare.replaceChildren(dareFace, dareIcon, dareCount);
    // The shop button only while monetization is on (the Paint Shop is in the menu otherwise).
    // Session 30, the Station Master's Chest (retention): full every few hours; a countdown under it until then.
    this.chestTime = h('span.chest-time');
    this.chestBtn = button('chest', 'Station Master\'s Chest', () => this.openChest());
    this.chestBtn.classList.add('chest');
    this.chestBtn.appendChild(this.chestTime);
    // Phase 4: once the route is complete, the way on to the next line (the player chooses when).
    this.nextLineBtn = button('map', 'Open the next line', () => this.game.routeLine.offer());
    this.nextLineBtn.classList.add('nextline', 'glow');
    const side = h('div.side', {}, MONETIZATION_ENABLED ? shop : null, this.nextLineBtn, this.chestBtn, this.gemsUi.mailTrain, this.boostLayer);

    this.floatLayer = h('div.floats');
    this.burst.value = h('span', { text: '+0' });
    this.burst.el = h('div.burst', { hidden: true }, icon('cash', 26), this.burst.value);
    this.floatLayer.appendChild(this.burst.el);
    this.toastLayer = h('div.toasts');
    this.offerLayer = h('div.offers');
    const aboardNote = h('small', { text: '' });
    this.aboardPill = {
      el: h('button.aboard-nudge', {
        hidden: true,
        'aria-label': 'All aboard: ring the bell',
        onclick: () => {
          const g = this.game;
          const at = g.player.pos;
          const call = g.station.outsideTrain(at) ? null : g.station.nearestCallBell(at.x, at.z);
          g.guidance.pointAt(call ?? PLATFORM.bellPad, ABOARD_POINT_SECONDS);
          g.audio.play('click');
        },
      }, h('span.an-bell', {}, icon('bell', 30)), h('span.an-words', {}, h('b', { text: 'All aboard?' }), aboardNote)),
      note: aboardNote,
      key: '',
    };
    this.pointerEl = h('div.pointer', { hidden: true });
    const guideIcon = h('span.guide-icon');
    const guideText = h('span.guide-text');
    this.guide = { el: h('div.guide', { role: 'status', hidden: true }, guideIcon, guideText), icon: guideIcon, text: guideText, key: '', age: 0 };
    this.gesture = h('div.gesture', { hidden: true, 'aria-hidden': 'true' }, h('div.track'), icon('hand', 44, 'ico hand'));
    const tagName = h('b');
    const tagEffect = h('span');
    this.tileTag = { el: h('div.tile-tag', { hidden: true }, tagName, tagEffect), name: tagName, effect: tagEffect, key: '' };
    this.trainMap = new TrainMapUi(() => this.game);
    const rushCount = h('b', { text: '' });
    const rushBar = h('i');
    this.rushChip = { el: h('div.rush', { hidden: true, 'aria-hidden': 'true' }, icon('bolt', 18), h('span.rush-word', { text: 'Rush' }), rushCount, h('div.bar', {}, rushBar)), count: rushCount, bar: rushBar, streak: 0 };
    const objIcon = h('span.obj-icon');
    const objText = h('span.obj-text');
    const objFill = h('i');
    const objCount = h('span.obj-count');
    const objReward = h('span.obj-reward');
    this.objective = {
      el: h('div.objective', { role: 'status', hidden: true, onclick: () => this.objectiveTapped() }, objIcon, h('div.obj-body', {}, h('div.obj-bar', {}, h('div.obj-track', {}, objFill), objCount), objText), objReward),
      icon: objIcon, text: objText, fill: objFill, count: objCount, reward: objReward, key: '', words: 0,
    };
    const captionKicker = h('div.cine-kicker');
    const captionText = h('div.cine-text');
    const skip = h('button.cine-skip', { hidden: true, onclick: () => this.game?.skipIntro() }, 'Skip ›');
    this.caption = { el: h('div.cine-caption', { hidden: true, role: 'status' }, captionKicker, captionText), kicker: captionKicker, text: captionText, skip };
    root.append(this.caption.el, skip);
    // Rival Watch (fix list 4.5, design A): the train just above you, your stars against theirs, the prize for passing
    // them. It shares the bottom slot with the offer chip (an offer, rare now, takes the slot while it is up).
    const rivalFace = h('canvas.portrait', { width: 72, height: 72 }) as HTMLCanvasElement;
    const rivalMine = h('b.rb-mine');
    const rivalTheirs = h('b.rb-theirs');
    const rivalFill = h('i');
    const rivalPrize = h('span.rb-prize');
    this.rivalBar = {
      el: h('div.rivalbar', { hidden: true, role: 'status' }, rivalFace,
        h('div.rb-body', {}, h('span.rb-you', { text: 'You' }), rivalMine, h('div.rb-track', {}, rivalFill), rivalTheirs), rivalPrize),
      face: rivalFace, mine: rivalMine, theirs: rivalTheirs, fill: rivalFill, prize: rivalPrize, key: '', rival: '',
    };
    root.append(this.floatLayer, this.tileTag.el, this.gemsUi.bubble, this.rushChip.el, this.guide.el, top, this.objective.el, side, this.trainMap.el, this.offerLayer, this.aboardPill.el, this.toastLayer, this.gesture, this.pointerEl);
    // Rival Watch is switched off (config: RIVALS_ENABLED); its bar only joins the page when it is on.
    if (RIVALS_ENABLED) root.insertBefore(this.rivalBar.el, this.offerLayer);

    this.hud = { top, cash, cashVal, gems, gemsVal, level, levelBadge, levelCount, journey, journeyTrain, journeyFill, journeyClock, journeyWait, journeyWaitCount, journeyBell, journeyStock, rating, ratingFill, side, menu, menuDot, shop, conductor, conductorDot, dare, dareFace, dareIcon, dareCount };
    window.addEventListener('resize', () => {
      this.rectTimer = 0;
      this.snapTimer = 0;
    });
  }

  private tap(action: () => void): void {
    this.game.audio.play('click');
    action();
  }

  /**
   * Cards the game raises while it is still being built (the welcome back of a returning player is raised in the
   * Game constructor), kept until the UI knows its game: their gem buttons ask the game which ads are ready.
   */
  private beforeBind: (() => void)[] = [];

  bind(game: Game): void {
    this.game = game;
    for (const show of this.beforeBind.splice(0)) show();
    this.displayedCash = game.wallet.get('cash');
    this.lastCash = this.displayedCash;
    game.events.on('currency.changed', ({ kind, delta }) => {
      if (delta <= 0) return;
      replayClass(kind === 'cash' ? this.hud.cash : this.hud.gems, ['bump']);
    });
    // §7: a bought pack pours into the counter; a spend sends a few gems out of it. Short, and the player is back at once.
    game.events.on('gems.bought', ({ gems }) => {
      this.gemsUi.flyGems(Math.min(18, 8 + Math.round(Math.log10(Math.max(10, gems)) * 2)), 'in');
      game.audio.play('chest');
      game.haptics.success();
    });
    game.events.on('gems.spent', ({ amount }) => this.gemsUi.flyGems(Math.min(8, 3 + Math.round(amount / 60)), 'out'));
  }

  // ─── Per-frame ──────────────────────────────────────────────────────────────

  /**
   * Where the HUD pieces are this frame, read once before anything is written (reading positions after
   * writing styles forces the browser to lay the page out again, several times a frame on a phone).
   */
  private readonly frame = { root: EMPTY_RECT, cash: EMPTY_RECT, level: EMPTY_RECT, conductor: EMPTY_RECT, map: EMPTY_RECT, reward: EMPTY_RECT, burst: EMPTY_RECT };

  private snapTimer = 0;

  /**
   * Fix list 6.3: the screen boxes of the pop-ups and labels showing (the centre card, the station result, the news
   * strip, toasts, the coach line, a tile's close-up label). Floating world labels under one step aside.
   */
  private popupRects: DOMRect[] = [];
  /** Zero clipping: the screen boxes floating labels keep out of (canvas pixels; see `snapshot`). */
  private readonly obstacles: { x0: number; y0: number; x1: number; y1: number }[] = [];
  labelObstacles(): readonly { x0: number; y0: number; x1: number; y1: number }[] {
    return this.obstacles;
  }
  private canvasRect: DOMRect = EMPTY_RECT;

  private snapshot(): void {
    const f = this.frame;
    f.root = this.root.getBoundingClientRect();
    this.popupRects.length = 0;
    for (const el of this.root.querySelectorAll(POPUP_SELECTOR)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) this.popupRects.push(r);
    }
    this.canvasRect = this.canvas?.getBoundingClientRect() ?? f.root;
    // Zero clipping (world UI): what floating labels keep out of, in canvas pixels: the top bar, the quick-travel
    // strip, the rail's buttons and every pop-up showing.
    const c = this.canvasRect;
    this.obstacles.length = 0;
    const keep = (r: DOMRect): void => { if (r.width > 0 && r.height > 0) this.obstacles.push({ x0: r.left - c.left, y0: r.top - c.top, x1: r.right - c.left, y1: r.bottom - c.top }); };
    for (const r of this.popupRects) keep(r);
    for (const el of this.root.querySelectorAll('.hud-top, nav.trainmap, .side > *')) keep(el.getBoundingClientRect());
    f.cash = this.hud.cash.getBoundingClientRect();
    f.level = this.hud.level.getBoundingClientRect();
    f.conductor = this.hud.conductor.getBoundingClientRect();
    f.map = this.trainMap.el.getBoundingClientRect();
    f.reward = this.objective.reward.getBoundingClientRect();
    f.burst = this.burst.el.getBoundingClientRect();
  }

  /**
   * Whether a point in the canvas's normalised device coordinates (−1…1, y up) sits under a pop-up or label, with a
   * margin so a label never brushes its edge (fix list 6.3).
   */
  underPopupAt(ndcX: number, ndcY: number): boolean {
    if (this.popupRects.length === 0) return false;
    const c = this.canvasRect;
    const x = c.left + ((ndcX + 1) / 2) * c.width;
    const y = c.top + ((1 - ndcY) / 2) * c.height;
    for (const r of this.popupRects) {
      if (x > r.left - POPUP_MARGIN && x < r.right + POPUP_MARGIN && y > r.top - POPUP_MARGIN && y < r.bottom + POPUP_MARGIN) return true;
    }
    return false;
  }

  /** The canvas the world is drawn in (for placing world points on screen). */
  canvas: HTMLCanvasElement | null = null;

  update(dt: number): void {
    const g = this.game;
    if (!g) return;
    // The HUD's targets (counters, the level star, the map) only move when the layout does: reading them a
    // few times a second is plenty, and every read is a layout the browser may have to do on the spot.
    this.snapTimer -= dt;
    if (this.snapTimer <= 0) {
      this.snapTimer = SNAPSHOT_SECONDS;
      this.snapshot();
    }
    // Session 32: menus, the map and the side rail are dimmed and out of reach during the first-passengers tutorial.
    const tutorial = g.coach?.tutorial ?? false;
    if (tutorial !== this.root.classList.contains('in-tutorial')) this.root.classList.toggle('in-tutorial', tutorial);
    this.sinceSpeech += dt;
    this.rectTimer -= dt;
    if (this.rectTimer <= 0) this.measure();
    this.updateHud(dt);
    this.updateOffers(g.monetization.offers);
    if (RIVALS_ENABLED) this.updateRivalBar(g.monetization.offers.length > 0);
    this.updateFloats(dt);
    this.updateBurst(dt);
    this.updatePointer();
    this.updateGuide(dt);
    this.updateTileTag();
    this.updateRush();
    this.updateObjective(dt);
    this.trainMap.update(dt);
    if (this.resultEl) {
      this.resultTimer -= dt;
      if (this.resultTimer <= 0) this.dismissResult();
    }
    this.announcementTimer -= dt;
    // Never play a banner over a sheet: it would hide the sheet's buttons and the player would miss it.
    while (this.announcements.length > 0 && this.announcements[0].expires < g.time) this.announcements.shift();
    if (this.announcementTimer <= 0 && this.announcements.length > 0 && !this.screens.isOpen) this.announcementTimer = this.announcements.shift()!.play();
  }

  /** Recomputes the play rect from the HUD's real boxes (cheap; twice a second and on resize). */
  private measure(): void {
    this.rectTimer = 0.5;
    const rootRect = this.root.getBoundingClientRect();
    const top = this.hud.journey.getBoundingClientRect();
    const side = this.hud.side.getBoundingClientRect();
    const map = this.trainMap.el.getBoundingClientRect();
    const offer = this.offerLayer.getBoundingClientRect();
    const r = this.rect;
    r.top = (top.bottom > 0 ? top.bottom : 90) - rootRect.top + EDGE;
    r.left = EDGE;
    r.right = (side.width > 0 && side.height > 0 ? side.left - rootRect.left : rootRect.width) - EDGE;
    r.bottom = (offer.height > 0 ? offer.top - rootRect.top : rootRect.height - 80) - EDGE;
    // Session 40b: the quick-travel strip runs along the bottom.
    if (map.height > 0) r.bottom = Math.min(r.bottom, map.top - rootRect.top - EDGE);
    // The station ticket takes the top of the middle column while it is up.
    // Its layout box, not its animated one: measured mid-slide it would read too short for half a second.
    if (this.resultEl) r.top = Math.max(r.top, this.resultEl.offsetTop + this.resultEl.offsetHeight + EDGE);
    // The objective banner takes the same slot when the ticket is not up.
    const banner = this.objective.el;
    if (!banner.hidden) r.top = Math.max(r.top, banner.offsetTop + banner.offsetHeight + EDGE);
    // Toasts sit above the offer slot: world text stays above them.
    const toast = this.toastLayer.lastElementChild?.getBoundingClientRect();
    if (toast && toast.height > 0) r.bottom = Math.min(r.bottom, toast.top - rootRect.top - EDGE);
  }

  private updateHud(dt: number): void {
    const g = this.game;
    const hud = this.hud;
    const cash = Math.max(0, g.wallet.get('cash') - this.pendingHud);
    // Roll the counter toward the real value so earnings feel like a flow, not a jump.
    this.displayedCash = Math.abs(cash - this.displayedCash) < 1 ? cash : damp(this.displayedCash, cash, 12, dt);
    if (cash < this.lastCash) this.displayedCash = Math.min(this.displayedCash, cash + (this.displayedCash - cash) * 0.5);
    this.lastCash = cash;
    setText(hud.cashVal, formatNumber(this.displayedCash));
    setText(hud.gemsVal, formatNumber(g.wallet.get('gems')));

    // Progressive reveal: each piece of the HUD arrives when it starts to matter.
    const ftue = g.data.profile.ftue;
    const flags = g.data.profile.flags;
    this.reveal(hud.level, ftue.first_unlock !== undefined || g.progression.level > 1);
    this.reveal(hud.journey, ftue.first_unlock !== undefined || g.journey.phase === 'arriving' || g.journey.phase === 'stationStop' || g.data.route.stopsCompleted > 0);
    // De-Slop B3: the gem counter comes with the first gem (it showed 0 for the whole first session).
    if (g.wallet.get('gems') > 0 && !flags.gems_seen) flags.gems_seen = true;
    this.reveal(hud.gems, !!flags.gems_seen && g.econ.switches.gems);
    if (MONETIZATION_ENABLED) this.reveal(hud.shop, !!flags.firstStationDone);
    const upgradesOpen = g.progression.isFeatureUnlocked('conductorUpgrades');
    this.reveal(hud.conductor, upgradesOpen);

    const p = g.progression;
    const lp = p.levelProgress();
    setText(hud.levelBadge, String(p.level));
    // The ring fills as the stars land in it (a level-up shows at once, so its card is never ahead of the ring).
    const shown = lp.needed > 0 ? Math.max(0, lp.current - this.pendingStars) / lp.needed : lp.fraction;
    const ring = (Math.round(Math.min(lp.fraction, shown) * 100) / 100).toFixed(2);
    if (hud.level.style.getPropertyValue('--p') !== ring) hud.level.style.setProperty('--p', ring);
    hud.level.classList.toggle('max', p.isMaxLevel);
    // Nearly there: the star glows (what the next level brings is one tap away, on the progress sheet).
    hud.level.classList.toggle('near', !p.isMaxLevel && lp.fraction >= LEVEL_TEASE_AT);
    const label = p.isMaxLevel ? `Level ${p.level}, max` : `Level ${p.level}: ${lp.current} of ${lp.needed} stars`;
    if (hud.level.title !== label) {
      hud.level.title = label;
      hud.level.setAttribute('aria-label', label);
    }

    const j = g.journey;
    // A held stop (the opening at Millbrook) has no clock: the train leaves once its passengers are aboard.
    const stopped = j.phase === 'stationStop' && !j.held;
    hud.journey.classList.toggle('stop', stopped);
    // Fix list 4.3: a big clock while stopped, yellow and then red (pulsing) as departure nears.
    const timer = g.econ.journey.timer;
    hud.journey.classList.toggle('warn', stopped && j.timeLeft <= timer.yellowAt && j.timeLeft > timer.redAt);
    hud.journey.classList.toggle('urgent', stopped && j.timeLeft <= timer.redAt);
    // On the move the train rides the line toward the station; at a stop the line drains toward departure.
    const progress = stopped ? Math.max(0, Math.min(1, j.timeLeft / Math.max(1, j.duration))) : j.phase === 'arriving' || j.phase === 'departing' ? (j.phase === 'arriving' ? 1 : 0) : j.legProgress;
    const pct = `${Math.round(progress * 1000) / 10}%`;
    if (hud.journeyTrain.style.left !== pct) hud.journeyTrain.style.left = pct;
    if (hud.journeyFill.style.width !== pct) hud.journeyFill.style.width = pct;
    // Phase 2: no clock at all on a held stop (the bell's three seconds included).
    const clocked = stopped && !j.heldStops;
    setText(hud.journeyClock, clocked ? formatClock(j.timeLeft) : '');
    const held = j.phase === 'stationStop' && j.heldStops && !g.station.prologue;
    const waitingFor = held && j.held ? g.guests.waitingCount() : 0;
    const bell = held && g.station.bellReady();
    setVisible(hud.journeyWait, waitingFor > 0);
    setText(hud.journeyWaitCount, String(waitingFor));
    setVisible(hud.journeyBell, bell);
    const stockShown = held && !g.coach?.tutorial;
    setVisible(hud.journeyStock, stockShown);
    if (stockShown) {
      const stocked = g.station.trainStocked();
      if (stocked !== hud.journeyStock.classList.contains('done')) {
        hud.journeyStock.classList.toggle('done', stocked);
        if (stocked) replayClass(hud.journeyStock, ['popped']);
      }
    }
    // Session 79: the "All aboard?" pill: the stop is done and nobody has rung the bell for a while.
    const nudge = bell && g.station.aboardNudge() && !this.sheetOpen;
    setVisible(this.aboardPill.el, nudge);
    if (nudge) {
      // UI audit (3 Dec): the sentence repeated the guide's "All aboard!" (ten words at once at the bell); the pill is its
      // bell and two words now, a tap still points the guide at the nearest bell.
      const note = '';
      if (note !== this.aboardPill.key) {
        this.aboardPill.key = note;
        setText(this.aboardPill.note, note);
      }
    }
    hud.journey.classList.toggle('held', held);
    const journeyLabel = clocked ? `${g.station.currentStation().name}: departs in ${formatClock(j.timeLeft)}` : held ? (bell ? 'Ring the bell to depart' : `${waitingFor} still to board`) : `Next: ${g.station.currentStation().name}`;
    if (hud.journey.getAttribute('aria-label') !== journeyLabel) hud.journey.setAttribute('aria-label', journeyLabel);


    if (RIVALS_ENABLED) this.updateDare();
    this.updateRating();

    const affordable = upgradesOpen && this.screens.affordableUpgrades() > 0;
    setVisible(hud.conductorDot, affordable);
    hud.conductor.classList.toggle('glow', affordable);
    const dailyCount = g.meta.claimableQuests() + (g.meta.canClaimLogin() ? 1 : 0);
    setVisible(hud.menuDot, dailyCount > 0);
    setText(hud.menuDot, String(dailyCount));

    setVisible(this.nextLineBtn, g.routeLine.canOpen && !g.ui.sheetOpen);
    // The Station Master's Chest: shown from its level, glowing when full, a countdown (h:mm) until then.
    const chestOpen = g.meta.chestUnlocked() && !g.flow.opening;
    setVisible(this.chestBtn, chestOpen);
    if (chestOpen) {
      const left = g.meta.chestLeft();
      const key = left > 0 ? String(Math.ceil(left / 60)) : 'ready';
      if (this.chestBtn.dataset.key !== key) {
        this.chestBtn.dataset.key = key;
        this.chestBtn.classList.toggle('glow', left <= 0);
        this.chestBtn.classList.toggle('waiting', left > 0);
        const mins = Math.ceil(left / 60);
        setText(this.chestTime, left > 0 ? `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}` : '!');
      }
    }

    // Boost timers, at the foot of the rail.
    const boostLeft = (g.data.monetization.speedBoostUntil - Date.now()) / 1000;
    const doubled = g.data.monetization.doubleFaresStop !== null && g.data.monetization.doubleFaresStop >= g.journey.stopSerial && g.data.monetization.doubleFaresStop <= g.journey.stopSerial + 1;
    // Happy Hour in the bar lounge (session 20): tips and fares up on the whole train for a while.
    const happy = g.venues.happyLeft;
    const scooterLeft = g.monetization.scooterLeft;
    this.gemsUi.update();
    const boostKey = `${boostLeft > 0 ? Math.ceil(boostLeft) : 0}|${doubled}|${happy > 0 ? Math.ceil(happy) : 0}|${Math.ceil(scooterLeft)}|${this.gemsUi.boostKey()}`;
    if (this.boostLayer.dataset.key !== boostKey) {
      this.boostLayer.dataset.key = boostKey;
      this.boostLayer.replaceChildren(...this.gemsUi.boostBadges());
      if (happy > 0) this.boostLayer.append(h('div.badge.happy', { title: 'Happy Hour' }, icon('party', 24), h('span', { text: formatClock(happy) })));
      if (scooterLeft > 0) this.boostLayer.append(h('div.badge', { title: 'Scooter' }, icon('scooter', 24), h('span', { text: formatClock(scooterLeft) })));
      if (boostLeft > 0) this.boostLayer.append(h('div.badge', { title: 'Roller skates' }, icon('skate', 24), h('span', { text: formatClock(boostLeft) })));
      if (doubled) this.boostLayer.append(h('div.badge', { title: 'Double fares at the next stop' }, icon('double', 24), h('span', { text: '×2' })));
    }
  }

  /**
   * The rival's dare chip (session 24): the face of the rival who dared you, ringed by how far along it is, the
   * dare's icon in a badge and the count; gold once it is met (the front page follows in the next calm).
   */
  private updateDare(): void {
    const hud = this.hud;
    const dare = this.game.press.dare;
    this.reveal(hud.dare, dare !== null);
    if (!dare) return;
    const key = `${dare.rival.name}|${dare.icon}`;
    if (key !== this.dareKey) {
      this.dareKey = key;
      drawOwnerPortrait(hud.dareFace, dare.rival.owner.look, dare.rival.livery, dare.rival.trim, 'smug');
      hud.dareIcon.replaceChildren(icon(dare.icon, 16));
      const label = `${dare.rival.owner.name}'s dare`;
      hud.dare.title = label;
      hud.dare.setAttribute('aria-label', label);
    }
    const met = dare.progress >= dare.target;
    setText(hud.dareCount, `${Math.min(dare.progress, dare.target)}/${dare.target}`);
    const p = (Math.round(Math.min(1, dare.progress / Math.max(1, dare.target)) * 100) / 100).toFixed(2);
    if (hud.dare.style.getPropertyValue('--p') !== p) hud.dare.style.setProperty('--p', p);
    hud.dare.classList.toggle('met', met);
  }

  /**
   * Rival Watch (fix list 4.5): their face, your stars, a bar for this leg of the table, their stars and what passing
   * them pays. At number one the bar is full and gold. Out of the way while an offer has the slot.
   */
  private updateRivalBar(offerUp: boolean): void {
    const bar = this.rivalBar;
    const watch = this.game.press.watch;
    const show = !!watch && !offerUp;
    if (bar.el.hidden === show) {
      bar.el.hidden = !show;
      this.rectTimer = 0;
      if (show) replayClass(bar.el, ['pop']);
    }
    if (!watch || !show) return;
    const rival = watch.rival;
    const name = rival?.name ?? '#1';
    if (name !== bar.rival) {
      // A new rival steps up (or you are number one): their face, and a little pop.
      const flip = bar.rival !== '';
      bar.rival = name;
      if (rival) drawOwnerPortrait(bar.face, rival.owner.look, rival.livery, rival.trim, 'smug');
      bar.face.hidden = !rival;
      bar.el.classList.toggle('top', !rival);
      if (flip) replayClass(bar.el, ['bump']);
    }
    const key = `${watch.mine}|${watch.theirs}|${watch.prize}|${Math.round(watch.fraction * 100)}`;
    if (key === bar.key) return;
    bar.key = key;
    setText(bar.mine, `${formatNumber(watch.mine)}★`);
    setText(bar.theirs, rival ? `${formatNumber(watch.theirs)}★` : '#1');
    bar.fill.style.width = `${Math.round(Math.min(1, watch.fraction) * 100)}%`;
    bar.prize.replaceChildren(...(watch.prize > 0 ? [icon('cash', 18), document.createTextNode(`+${formatNumber(watch.prize)}`)] : [icon('trophy', 20)]));
    const label = rival ? `Rival Watch: you ${watch.mine} stars, ${rival.name} ${watch.theirs}; passing them pays ${watch.prize}${watch.perk ? ` and ${watch.perk}` : ''}` : 'Number one in the Countryside League';
    bar.el.setAttribute('aria-label', label);
  }

  private ratingShown = '';

  /** The Train Rating's stars (fix list 4.2): filled to the rating, a bump when a stop moves it. */
  private updateRating(): void {
    const g = this.game;
    const hud = this.hud;
    const show = !!g.data.profile.flags.firstStationDone;
    hud.rating.hidden = !show;
    if (!show) return;
    const value = Math.round(g.trainRating() * 10) / 10;
    const key = value.toFixed(1);
    if (key === this.ratingShown) return;
    const changed = this.ratingShown !== '';
    this.ratingShown = key;
    setText(hud.ratingFill, key);
    const label = `Train rating ${key} of 5`;
    hud.rating.title = label;
    hud.rating.setAttribute('aria-label', label);
    if (changed) replayClass(hud.rating, ['bump']);
  }

  /** Shows an element with a little pop the first time it appears; keeps its layout slot while hidden. */
  private reveal(el: HTMLElement, show: boolean): void {
    const shown = !el.classList.contains('unrevealed');
    if (show === shown) return;
    el.classList.toggle('unrevealed', !show);
    if (show) {
      replayClass(el, ['pop']);
      this.rectTimer = 0;
    }
  }

  /** One offer at a time, in the one bottom slot: the most relevant one comes first from Monetization. */
  private updateOffers(all: OfferView[]): void {
    const offers = all.slice(0, 1);
    const key = offers.map((o) => `${o.id}:${o.label}`).join('|');
    if (key === this.offersKey) return;
    this.offersKey = key;
    this.rectTimer = 0;
    this.offerLayer.replaceChildren(
      ...offers.map((offer) =>
        h('div.chip', { title: offer.detail, 'aria-label': offer.detail },
          icon(offer.icon, 30),
          h('b.val', { text: offer.label }),
          offer.free ? h('button.take', { 'aria-label': offer.detail, onclick: () => void this.game.monetization.accept(offer.id, false) }, icon('check', 24)) : null,
          offer.free ? null : h('button.watch', { 'aria-label': `Watch an ad: ${offer.detail}`, onclick: () => void this.game.monetization.accept(offer.id, false) }, icon('ad', 24)),
          offer.free ? null : h('button.gems', { 'aria-label': `Pay ${offer.gemCost} gems: ${offer.detail}`, onclick: () => void this.game.monetization.accept(offer.id, true) }, icon('gem', 18), String(offer.gemCost)),
        ),
      ),
    );
  }

  private updateFloats(dt: number): void {
    const stage = this.game.stage;
    const r = this.rect;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.age += dt;
      const t = f.age / f.life;
      if (t >= 1) {
        f.el.remove();
        forgetSize(f.el);
        this.floats.splice(i, 1);
        continue;
      }
      this.tmp.copy(f.pos);
      this.tmp.y += t * f.rise;
      if (!stage.project(this.tmp, this.screen)) {
        f.el.style.opacity = '0';
        continue;
      }
      const w = sizeOf(f.el).w;
      // Not measured yet (its first frame): unseen, so it never shows unclamped over the rail.
      if (w === 0) {
        f.el.style.opacity = '0';
        continue;
      }
      const half = w / 2 + EDGE;
      // Kept whole inside the play rect; anything that would drift under the HUD fades out instead.
      const x = Math.min(Math.max(this.screen.x, r.left + half), r.right - half);
      const y = this.screen.y;
      let opacity = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      if (y < r.top + 14 || y > r.bottom - 10) opacity = 0;
      const scale = t < 0.15 ? 0.6 + (t / 0.15) * 0.5 : t < 0.25 ? 1.1 - ((t - 0.15) / 0.1) * 0.1 : 1;
      f.el.style.opacity = String(opacity);
      f.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
    }
  }

  /** Head counter: rolls up while bills stream in, then splits into notes that fly to the counter. */
  private updateBurst(dt: number): void {
    const b = this.burst;
    if (b.active) {
      const before = Math.floor(b.shown);
      b.shown = Math.min(b.total, b.shown + Math.max(1, b.total - b.shown) * dt * 7);
      if (Math.floor(b.shown) !== before) b.pop = 1;
      if (b.shown >= b.total) b.idle += dt;
      const player = this.game.player.pos;
      this.tmp.set(player.x, 2.55, player.z);
      if (this.game.stage.project(this.tmp, this.screen)) {
        b.pop = Math.max(0, b.pop - dt * 6);
        const scale = 1 + b.pop * 0.18;
        const r = this.rect;
        const y = Math.max(this.screen.y, r.top + 20);
        b.el.style.transform = `translate(${this.screen.x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
      }
      setText(b.value, `+${formatNumber(b.shown)}`);
      if (b.idle > BURST_HOLD_SECONDS) this.sendBurstToCounter();
    }
    this.updateFlyers(dt);
  }

  private sendBurstToCounter(): void {
    const b = this.burst;
    const total = b.total;
    const count = Math.max(3, Math.min(8, Math.round(total / 5)));
    const rootRect = this.frame.root;
    const start = this.frame.burst;
    const fromX = start.left + start.width / 2 - rootRect.left;
    const fromY = start.top + start.height / 2 - rootRect.top;
    let assigned = 0;
    for (let i = 0; i < count; i++) {
      const amount = i === count - 1 ? total - assigned : Math.floor(total / count);
      assigned += amount;
      const el = icon('cash', 28, 'ico flyer');
      this.floatLayer.appendChild(el);
      this.flyers.push({ el, t: 0, delay: i * 0.045, fromX: fromX + (Math.random() - 0.5) * 24, fromY: fromY + (Math.random() - 0.5) * 12, amount, to: 'cash' });
    }
    b.active = false;
    b.total = 0;
    b.shown = 0;
    b.idle = 0;
    b.el.classList.add('out');
    window.setTimeout(() => {
      if (!b.active) b.el.hidden = true;
      b.el.classList.remove('out');
    }, 220);
  }

  private updateFlyers(dt: number): void {
    if (this.flyers.length === 0) return;
    const rootRect = this.frame.root;
    const cashRect = this.frame.cash;
    const levelRect = this.frame.level;
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      const target = f.to === 'cash' ? cashRect : levelRect;
      const tx = (f.to === 'cash' ? target.left + 22 : target.left + target.width / 2) - rootRect.left;
      const ty = target.top + target.height / 2 - rootRect.top;
      if (f.delay > 0) {
        f.delay -= dt;
        f.el.style.opacity = '0';
        continue;
      }
      f.t += dt / FLYER_SECONDS;
      const t = Math.min(1, f.t);
      // Ease in: the notes linger a moment, then snap into the counter.
      const k = t * t * (3 - 2 * t) * 0.35 + t * t * 0.65;
      // Final audit (B17): the counter sits over the lake on screen, so notes drifting there read as bills floating on
      // the water. The wobble settles before they arrive and they shrink right into the counter (with a light outline
      // in styles.css), so they read as the HUD's, not the world's.
      const wobble = Math.sin(t * Math.PI) * (1 - t);
      const x = f.fromX + (tx - f.fromX) * k + wobble * 40 * (i % 2 ? 1 : -1);
      const y = f.fromY + (ty - f.fromY) * k - wobble * 30;
      const scale = 1 - t * t * 0.55;
      f.el.style.opacity = '1';
      f.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${t * 220}deg) scale(${scale})`;
      if (t >= 1) {
        f.el.remove();
        this.flyers.splice(i, 1);
        replayClass(f.to === 'cash' ? this.hud.cash : this.hud.level, ['bump']);
        if (f.to === 'cash') {
          this.pendingHud = Math.max(0, this.pendingHud - f.amount);
          this.game.audio.play('coin', { pitch: 2.4, volume: 0.35 });
        } else {
          this.pendingStars = Math.max(0, this.pendingStars - f.amount);
          this.game.audio.play('drip', { pitch: 1.6 + Math.random() * 0.3 });
        }
      }
    }
  }

  /**
   * The coach line, right where the action is: over the spot in the world (at the play rect's edge with
   * an arrow when the spot is off screen), beside the HUD button it is about, or as the walk gesture.
   */
  private updateGuide(dt: number): void {
    const g = this.game;
    // Nothing points or talks over the story shots (the intro).
    const line = this.hidden || this.screens.isOpen || g.inIntro ? null : g.coach.current;
    // The walk gesture gives way to a centre card or a toast (it would sit on top of them).
    const busyCentre = this.root.classList.contains('has-card') || this.toastLayer.childElementCount > 0;
    const gestureOn = !!line && 'gesture' in line.anchor && !busyCentre;
    setVisible(this.gesture, gestureOn);
    // A walk-gesture line has no spot to point at: while the gesture gives way it waits (never a label in a corner).
    // A line about a tile gives way to the tile's own label (its marker, or the close-up label when you are near):
    // one label per spot (session 16).
    let labelled = line && !('gesture' in line.anchor) && !this.onTile(line.anchor) ? line : null;
    // Session 37 (owner: "I don't like the flashing of the icons when they are shown… smoother"): a cue that drops
    // out for a moment (the arrow re-picking its target) stays up through a short grace instead of blinking.
    if (labelled) {
      this.guideLast = labelled;
      this.guideGone = 0;
    } else if (this.guideLast && this.guideGone < GUIDE_GRACE_SECONDS && !this.hidden && !this.screens.isOpen && !g.inIntro) {
      this.guideGone += dt;
      labelled = this.guideLast;
    } else {
      this.guideLast = null;
    }
    const key = labelled ? `${labelled.id}:${labelled.text}` : '';
    if (key !== this.guide.key) {
      this.guide.key = key;
      this.guide.age = 0;
      setVisible(this.guide.el, !!labelled);
      if (labelled) {
        this.guide.icon.replaceChildren(icon(labelled.icon, 22));
        this.guide.text.textContent = labelled.text;
        replayClass(this.guide.el, ['in'], ['in', 'compact']);
      }
    }
    if (!labelled) return;
    // Words for a moment, then just the icon: the arrow and the glowing spot keep pointing the way.
    this.guide.age += dt;
    const step = !g.coach.walkthroughDone;
    // Final audit (B11): while the spot is off screen the words stay (a bare icon at the edge was all a player had).
    const compact = !this.guideOff && this.guide.age > (step ? GUIDE_STEP_WORDS_SECONDS : GUIDE_WORDS_SECONDS);
    if (compact !== this.guide.el.classList.contains('compact')) this.guide.el.classList.toggle('compact', compact);
    const el = this.guide.el;
    const r = this.rect;
    const rootRect = this.frame.root;
    const { w: width, h: height } = sizeOf(el);
    // Its size is reported a frame after it appears (or changes words): until then it waits unseen, instead of
    // being placed as if it had no size (half of it over the top bar for that one frame).
    if (width === 0 || height === 0) {
      el.style.opacity = '0';
      return;
    }
    let x = 0;
    let y = 0;
    let tail = 'down';
    const anchor = labelled.anchor;
    if ('hud' in anchor) {
      // Beside the button: the train map on the left, the conductor button on the right.
      const target = anchor.hud === 'map' ? this.frame.map : this.frame.conductor;
      // The station ticket reaches down beside the rail; the line waits until it has gone.
      if (target.width === 0 || this.resultEl) {
        el.style.opacity = '0';
        return;
      }
      if (anchor.hud === 'map') {
        x = target.right - rootRect.left + 10 + width / 2;
        tail = 'left';
        y = target.top - rootRect.top + target.height / 2;
      } else {
        // The conductor button is in the top row (session 26): the label hangs below it, its tail pointing up.
        x = Math.min(target.left + target.width / 2 - rootRect.left, rootRect.width - EDGE - width / 2);
        tail = 'up';
        y = Math.max(target.bottom - rootRect.top + 12 + height / 2, r.top + height / 2);
      }
      // Only beside a button that is really there and below the top bar (never over the counters, even for
      // the frame a button is still revealing).
      const style = getComputedStyle(anchor.hud === 'map' ? this.trainMap.el : this.hud.conductor);
      // Slide down below the banner if need be, as long as it still sits beside (or just under) the button.
      y = Math.max(y, r.top + height / 2);
      const beside = anchor.hud === 'map' ? y - height / 2 < target.bottom - rootRect.top - 6 : y - height / 2 < target.bottom - rootRect.top + 40;
      if (style.visibility === 'hidden' || Number(style.opacity) < 0.5 || !beside || y + height / 2 > r.bottom) {
        el.style.opacity = '0';
        return;
      }
    } else if ('world' in anchor) {
      const at = anchor.label ?? anchor.world;
      this.tmp.set(at.x, anchor.height ?? GUIDE_HEIGHT, at.z);
      const onScreen = g.stage.project(this.tmp, this.screen);
      x = this.screen.x;
      y = this.screen.y - height / 2;
      const sideways = onScreen && (this.screen.x < r.left || this.screen.x > r.right) && this.screen.y > r.top && this.screen.y < r.bottom;
      this.guideOff = !onScreen || sideways || y < r.top + height / 2 || y > r.bottom - height / 2;
      if (sideways) {
        // Final audit (B11): off to one side, at that edge with the tail pointing the way.
        tail = this.screen.x < r.left ? 'left' : 'right';
        x = tail === 'left' ? r.left + width / 2 + 10 : r.right - width / 2 - 10;
        y = Math.min(Math.max(this.screen.y, r.top + height / 2 + 8), r.bottom - height / 2 - 8);
      } else if (this.guideOff) {
        // Off screen: park at the edge in its direction, pointing the way.
        tail = !onScreen || this.screen.y > r.bottom ? 'down' : 'up';
        y = tail === 'down' ? r.bottom - height / 2 - 8 : r.top + height / 2 + 8;
      }
    } else this.guideOff = false;
    x = Math.min(Math.max(x, r.left + width / 2), r.right - width / 2);
    el.dataset.tail = tail;
    el.style.opacity = '1';
    el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  }

  /**
   * The gem bubble stands above the conductor's cap (they are on the tile, so it hangs over both), kept whole inside
   * the play rect; it is interactive, so it never sits under the HUD.
   */
  private placeGemBubble(el: HTMLElement): void {
    const g = this.game;
    const pp = g.player.pos;
    const r = this.rect;
    const size = sizeOf(el);
    this.tmp.set(pp.x, RUSH_HEAD_HEIGHT, pp.z);
    if (size.w === 0 || !g.stage.project(this.tmp, this.screen)) {
      el.style.opacity = '0';
      return;
    }
    const half = size.w / 2;
    const x = Math.min(Math.max(this.screen.x, r.left + half), r.right - half);
    let bottom = Math.max(r.top + size.h, this.screen.y - GEM_BUBBLE_ABOVE_HEAD);
    // A card on screen (the stop's result, a banner, a toast) keeps it: the bubble drops below the conductor's feet,
    // and waits unseen if that is covered too.
    if (this.coversBox(x - half, bottom - size.h, x + half, bottom)) {
      this.tmp.set(pp.x, 0, pp.z);
      const feet = g.stage.project(this.tmp, this.screen) ? this.screen.y : bottom;
      bottom = Math.min(r.bottom, feet + GEM_BUBBLE_BELOW_FEET + size.h);
      if (this.coversBox(x - half, bottom - size.h, x + half, bottom)) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        this.tileTagBox = null;
        return;
      }
    }
    el.style.opacity = '1';
    el.style.pointerEvents = '';
    el.style.transform = `translate(${x}px, ${bottom}px) translate(-50%, -100%)`;
    this.tileTagBox = { x0: x - half, x1: x + half, y0: bottom - size.h, y1: bottom };
  }

  /** Whether a pop-up measured this frame overlaps a box in the root's own coordinates. */
  private coversBox(x0: number, y0: number, x1: number, y1: number): boolean {
    const o = this.frame.root;
    for (const p of this.popupRects) {
      if (p.right - o.left > x0 - POPUP_MARGIN && p.left - o.left < x1 + POPUP_MARGIN && p.bottom - o.top > y0 - POPUP_MARGIN && p.top - o.top < y1 + POPUP_MARGIN) return true;
    }
    return false;
  }

  /** Names the nearest tile and says what it does, so nothing is bought blind. */
  private updateTileTag(): void {
    const g = this.game;
    const guideOn = !this.guide.el.hidden;
    // Gems v2: standing on a tile, its gem bubble (pay the rest, or the tile's gem button) hangs over the conductor.
    const bubble = this.hidden ? null : this.gemsUi.tileBubble();
    if (bubble) {
      this.tileTagBox = null;
      this.placeGemBubble(bubble.el);
      if (!this.tileTag.el.hidden) setVisible(this.tileTag.el, false);
      this.tileTag.key = '';
      return;
    }
    const tag = this.hidden || guideOn ? null : g.tiles.nearTag(g.player.pos, TILE_TAG_RANGE);
    if (this.hidden || guideOn) g.tiles.clearTag();
    const t = this.tileTag;
    const work = tag?.work ? tag.work.map((w) => `${w.verb} ${w.done}/${w.need}`).join('|') : '';
    const key = tag ? `${tag.label}|${tag.effect}|${work}` : '';
    if (key !== t.key) {
      t.key = key;
      setVisible(t.el, !!tag);
      if (tag) {
        t.name.textContent = tag.label;
        if (tag.work) {
          // One requirement a line, each with its own small bar (De-Slop B2).
          t.effect.replaceChildren(...tag.work.map((w) => {
            const fill = h('i');
            fill.style.transform = `scaleX(${(w.need > 0 ? Math.min(1, w.done / w.need) : 1).toFixed(3)})`;
            return h('span.req', {}, h('em', { text: `${w.verb} ${w.done}/${w.need}` }), h('i.req-bar', {}, fill));
          }));
        } else t.effect.textContent = tag.effect;
        t.el.classList.toggle('locked', tag.locked);
      }
    }
    this.tileTagBox = null;
    if (!tag) return;
    // The label takes the marker's exact place: its pointer's tip where the marker's was (the marker hangs at
    // a constant size on screen, so its tip sits a fixed share of its height below where it hangs).
    this.tmp.set(tag.x, TILE_MARKER_Y, tag.z);
    const r = this.rect;
    const size = sizeOf(t.el);
    if (size.w === 0 || size.h === 0 || !g.stage.project(this.tmp, this.screen)) {
      t.el.style.opacity = '0';
      return;
    }
    const markerPx = TILE_MARKER_WIDTH * TILE_MARKER_ASPECT * g.stage.rig.camera.projectionMatrix.elements[5] * (g.stage.size.height / 2);
    const tip = this.screen.y + markerPx * TILE_MARKER_TIP;
    const bottom = tip - TILE_TAG_POINTER;
    if (bottom - size.h < r.top || tip > r.bottom) {
      t.el.style.opacity = '0';
      return;
    }
    const half = size.w / 2;
    const x = Math.min(Math.max(this.screen.x, r.left + half), r.right - half);
    // De-Slop B (fresh-eyes T02): never over the conductor. If the label would cover them, it rises above their cap.
    let lift = 0;
    const tx = this.screen.x;
    const ty = this.screen.y;
    const pp = g.player.pos;
    this.tmp.set(pp.x, RUSH_HEAD_HEIGHT, pp.z);
    if (g.stage.project(this.tmp, this.screen)) {
      const headY = this.screen.y;
      this.tmp.set(pp.x, 0, pp.z);
      const feetY = g.stage.project(this.tmp, this.screen) ? this.screen.y : headY + 60;
      const px = this.screen.x;
      if (px > x - half - 12 && px < x + half + 12 && headY < bottom && feetY > bottom - size.h) lift = Math.max(0, bottom - (headY - 8));
    }
    this.screen.x = tx;
    this.screen.y = ty;
    if (lift > 0 && bottom - lift - size.h < r.top) {
      // No room above the conductor: the marker's place is theirs for now.
      t.el.style.opacity = '0';
      return;
    }
    const top = bottom - lift;
    this.tileTagBox = { x0: x - half, x1: x + half, y0: top - size.h, y1: tip - lift };
    t.el.style.opacity = '1';
    t.el.style.transform = `translate(${x}px, ${top}px) translate(-50%, -100%)`;
  }

  /**
   * The objective banner (MPH-style task): the current goal, a progress bar and its reward. It shares the
   * middle column with the station ticket and steps aside while the ticket is up.
   */
  private updateObjective(dt: number): void {
    const g = this.game;
    const o = this.objective;
    const def = g.objectives.visible;
    // Session 37 (owner: "don't show challenges on main screen, only show them when they are achieved, otherwise keep
    // the progress hidden under UI"): the chip appears only for the moment a goal is met; progress lives in the menu.
    const show = !!def && g.objectives.done && !this.hidden && !this.resultEl;
    setVisible(o.el, show);
    if (!show || !def) return;
    // The goal's words show while it is new (or tapped), then fold away: the icon and count remain.
    if (o.words > 0) {
      o.words -= dt;
      if (o.words <= 0) {
        o.el.classList.remove('open');
        this.rectTimer = 0;
      }
    }
    const done = g.objectives.done;
    const { progress, target } = g.objectives.shown;
    const key = `${def.id}|${progress}|${done}`;
    if (key === o.key) return;
    const fresh = !o.key.startsWith(`${def.id}|`);
    o.key = key;
    o.el.classList.toggle('done', done);
    o.el.classList.toggle('interactive', def.event === 'conductor' && !done);
    o.icon.replaceChildren(icon(done ? 'check' : def.icon, 26));
    setText(o.text, done ? 'Done!' : def.text);
    o.fill.style.transform = `scaleX(${Math.min(1, progress / target).toFixed(3)})`;
    setText(o.count, `${Math.min(progress, target)}/${target}`);
    const r = def.reward;
    o.reward.replaceChildren(...(r.cash ? [icon('cash', 18), document.createTextNode(String(r.cash))] : []));
    if (fresh) {
      replayClass(o.el, ['pop', 'open'], ['pop']);
      o.words = GOAL_WORDS_SECONDS;
      this.rectTimer = 0;
    }
  }

  /** Tapping the goal reads it out again; goals that live in a menu open it. */
  private objectiveTapped(): void {
    const def = this.game.objectives.visible;
    if (!def || this.game.objectives.done) return;
    if (def.event === 'conductor') {
      this.tap(() => this.screens.upgrades());
      return;
    }
    this.game.audio.play('click');
    this.objective.el.classList.add('open');
    this.objective.words = GOAL_WORDS_SECONDS;
    this.rectTimer = 0;
  }

  objectiveDone(def: ObjectiveDef): void {
    const cash = def.reward.cash ?? 0;
    const o = this.objective.el;
    replayClass(o, ['flash']);
    if (cash <= 0 || o.hidden) return;
    // The reward flies from the banner's chip into the cash counter (shown as it lands).
    const rootRect = this.frame.root;
    const chip = this.frame.reward;
    const count = Math.max(2, Math.min(6, Math.round(cash / 5)));
    let assigned = 0;
    for (let i = 0; i < count; i++) {
      const amount = i === count - 1 ? cash - assigned : Math.floor(cash / count);
      assigned += amount;
      const el = icon('cash', 26, 'ico flyer');
      this.floatLayer.appendChild(el);
      this.flyers.push({ el, t: 0, delay: 0.25 + i * 0.06, fromX: chip.left + chip.width / 2 - rootRect.left, fromY: chip.top + chip.height / 2 - rootRect.top, amount, to: 'cash' });
    }
    this.pendingHud += cash;
  }

  /** The Rush chip over the conductor's head (De-Slop B2: it lay on the floor as a bare "×2"): "Rush ×2" with the bolt, popping as it grows, a bar draining toward the lapse. */
  private updateRush(): void {
    const g = this.game;
    const rush = g.rush;
    const chip = this.rushChip;
    const on = !this.hidden && !this.screens.isOpen && rush.streak >= 2;
    if (on && chip.el.hidden) chip.el.style.opacity = '0';
    setVisible(chip.el, on);
    if (!on) {
      chip.streak = 0;
      return;
    }
    if (chip.streak !== rush.streak) {
      chip.streak = rush.streak;
      setText(chip.count, `×${rush.streak}`);
      // Not '.pop': that class is the HUD reveal animation, which animates transform.
      replayClass(chip.el, [rush.lastMilestone === rush.streak ? 'milestone' : 'tick'], ['tick', 'milestone']);
    }
    chip.bar.style.transform = `scaleX(${rush.fraction.toFixed(3)})`;
    const p = g.player.pos;
    this.tmp.set(p.x, RUSH_HEAD_HEIGHT, p.z);
    const r = this.rect;
    // Only over the conductor, inside the play area: never parked at a corner or over the HUD.
    if (!g.stage.project(this.tmp, this.screen) || this.screen.y < r.top || this.screen.y > r.bottom) {
      chip.el.style.opacity = '0';
      return;
    }
    const size = sizeOf(chip.el);
    const half = size.w / 2;
    const x = Math.min(Math.max(this.screen.x, r.left + half), r.right - half);
    const y = Math.max(this.screen.y - RUSH_CHIP_OFFSET - size.h, r.top);
    // The tile label wins if they would touch (it is what the player is deciding about).
    const tag = this.tileTagBox;
    const clash = !!tag && x + half > tag.x0 && x - half < tag.x1 && y + size.h > tag.y0 && y < tag.y1;
    chip.el.style.opacity = clash ? '0' : '1';
    chip.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, 0)`;
  }

  /** The anchor is a tile (it speaks for itself). */
  private onTile(anchor: CoachAnchor): boolean {
    return 'world' in anchor && this.game.tiles.tileAt(anchor.world.x, anchor.world.z);
  }

  private updatePointer(): void {
    const p = this.game.guidance.pointer;
    // The coach label already points the way when it is up.
    const show = p.visible && !this.hidden && this.guide.el.hidden && !this.game.inIntro;
    setVisible(this.pointerEl, show);
    if (show) this.pointerEl.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.angle}rad)`;
  }

  // ─── UiApi ──────────────────────────────────────────────────────────────────

  /** Stars earned in the world fly up into the route-level ring, which fills as they land. */
  flyStars(amount: number, x: number, y: number, z: number): boolean {
    if (this.hidden || this.hud.level.classList.contains('unrevealed')) return false;
    this.tmp.set(x, y, z);
    if (!this.game.stage.project(this.tmp, this.screen)) return false;
    // Session 26: at most three stars per reward, and no more than a dozen in the air at once.
    if (this.flyers.length > MAX_FLYERS) return true;
    const count = Math.max(1, Math.min(3, amount));
    let assigned = 0;
    for (let i = 0; i < count; i++) {
      const share = i === count - 1 ? amount - assigned : Math.floor(amount / count);
      assigned += share;
      const el = icon('star', 24, 'ico flyer');
      this.floatLayer.appendChild(el);
      this.flyers.push({ el, t: 0, delay: STAR_FLY_DELAY + i * 0.07, fromX: this.screen.x + (Math.random() - 0.5) * 20, fromY: this.screen.y - 20, amount: share, to: 'level' });
    }
    this.pendingStars += amount;
    return true;
  }

  floatText(text: string, x: number, y: number, z: number, kind: FloatKind): void {
    if (this.floats.length > 24) return;
    // Session 35: a passenger's praise pops in with a heart, bigger and bouncier than a number.
    const el = kind === 'praise'
      ? h('div.float.praise', {}, h('span.praise-word', {}, icon('heart', 20), text))
      : h(`div.float.${kind}` as 'div', {}, kind === 'star' ? icon('star', 20) : null, text);
    this.floatLayer.appendChild(el);
    this.floats.push({ el, pos: new THREE.Vector3(x, y + this.stackOffset(x, z), z), age: 0, life: FLOAT_LIFE, rise: 1.1, speech: false, width: 0 });
  }

  floatIcon(name: IconName, x: number, y: number, z: number, kind: FloatKind, crossed = false): void {
    if (this.floats.length > 24) return;
    const el = h(`div.float.icon.${kind}${crossed ? '.crossed' : ''}` as 'div', {}, icon(name, kind === 'miss' ? 26 : 32));
    this.floatLayer.appendChild(el);
    this.floats.push({ el, pos: new THREE.Vector3(x, y + this.stackOffset(x, z), z), age: 0, life: FLOAT_LIFE, rise: 0.9, speech: false, width: 0 });
  }

  /** How far up a new float must start so it does not overprint recent ones at the same spot. */
  private stackOffset(x: number, z: number): number {
    let n = 0;
    for (const f of this.floats) {
      if (f.age < f.life * 0.45 && Math.abs(f.pos.x - x) < FLOAT_NEAR && Math.abs(f.pos.z - z) < FLOAT_NEAR) n++;
    }
    return n * FLOAT_STACK_METRES;
  }

  showCaption(caption: { kicker?: string; text: string } | null): void {
    const c = this.caption;
    setVisible(c.el, !!caption);
    setVisible(c.skip, !!caption);
    // The story plays on a clear screen: the HUD waits until it is over (Skip sat on top of the menu button).
    this.root.classList.toggle('in-intro', !!caption);
    if (!caption) return;
    setVisible(c.kicker, !!caption.kicker);
    c.kicker.textContent = caption.kicker ?? '';
    c.text.textContent = caption.text;
    replayClass(c.el, ['in']);
  }

  reaction(name: IconName, x: number, y: number, z: number, tone: 'good' | 'bad' = 'good', crossed = false): void {
    if (this.sinceSpeech < SPEECH_GAP_SECONDS || this.floats.some((f) => f.speech)) return;
    this.sinceSpeech = 0;
    const el = h(`div.speech${tone === 'bad' ? '.bad' : ''}${crossed ? '.crossed' : ''}` as 'div', {}, icon(name, 26));
    this.floatLayer.appendChild(el);
    this.floats.push({ el, pos: new THREE.Vector3(x, y, z), age: 0, life: 2.2, rise: 0.3, speech: true, width: 0 });
  }

  cashCollected(amount: number): void {
    if (amount <= 0) return;
    this.pendingHud += amount;
    const b = this.burst;
    b.total += amount;
    b.idle = 0;
    b.pop = 1;
    if (!b.active) {
      b.active = true;
      b.shown = 0;
      b.el.hidden = false;
      b.el.classList.remove('out');
    }
  }

  get sheetOpen(): boolean {
    return this.screens.anyOpen;
  }

  closeTopSheet(): boolean {
    return this.screens.closeTop();
  }

  private readonly chestBtn: HTMLButtonElement;
  private readonly nextLineBtn: HTMLButtonElement;
  private readonly chestTime: HTMLElement;

  /** Opens a full chest: the cash and gems fly to their counters with the chest's chime; otherwise a soft tock. */
  private openChest(): void {
    const g = this.game;
    const got = g.meta.openChest();
    if (!got) {
      g.audio.play('tock');
      return;
    }
    g.audio.play('chest');
    this.toast(`+${formatNumber(got.cash)}`, 'cash');
    this.chestBtn.dataset.key = '';
  }

  notEnoughGems(missing: number, what = ''): void {
    this.gemsUi.notEnough(missing, what);
  }

  /**
   * Owner (3 Dec: "forced ads after every station stop, but make it smooth"): before a forced ad a soft dusk falls over
   * the game with a small card ("Short break · back on the line in a moment"), and after it the card goes and the
   * game fades back in, so the ad never cuts in or out hard.
   */
  adCurtain(on: boolean): Promise<void> {
    let el = this.root.querySelector<HTMLElement>('.ad-curtain');
    if (!el) {
      el = h('div.ad-curtain', { 'aria-hidden': 'true' },
        h('div.ad-curtain-card', {}, icon('carriage', 40), h('b', { text: 'Short break' }), h('span', { text: 'Back on the line in a moment' })));
      this.root.appendChild(el);
    }
    const curtain = el;
    return new Promise((done) => {
      requestAnimationFrame(() => {
        curtain.classList.toggle('on', on);
        window.setTimeout(done, on ? AD_CURTAIN_IN_MS : AD_CURTAIN_OUT_MS);
      });
    });
  }

  toast(text: string, iconName?: IconName): void {
    const el = h('div.toast', {}, iconName ? icon(iconName, 22) : null, h('span', { text }));
    this.toastLayer.appendChild(el);
    for (let toasts = this.toastLayer.querySelectorAll('.toast'); toasts.length > MAX_TOASTS; toasts = this.toastLayer.querySelectorAll('.toast')) toasts[0].remove();
    this.rectTimer = 0;
    window.setTimeout(() => {
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 320);
    }, TOAST_SECONDS * 1000);
  }

  /**
   * The news strip (session 20): a slip of newsprint with the Gazette's masthead (or the rival's face), a few
   * words and what it paid, sliding in above the offer slot and away again. One at a time; it waits while a
   * sheet is open; it never pauses the game.
   */
  wire(news: WireNews): void {
    this.wireQueue.push(news);
    if (this.wireQueue.length > MAX_WIRES_WAITING) this.wireQueue.splice(0, this.wireQueue.length - MAX_WIRES_WAITING);
    this.pumpWire();
  }

  private wireQueue: WireNews[] = [];
  private wireEl: HTMLElement | null = null;

  private pumpWire(): void {
    if (this.wireEl || this.wireQueue.length === 0) return;
    if (this.busy) {
      window.setTimeout(() => this.pumpWire(), 800);
      return;
    }
    const news = this.wireQueue.shift()!;
    const pic = news.rival ? ownerPortrait(news.rival, 34, news.tone === 'win' ? 'humbled' : 'smug') : icon(news.icon, 26);
    const reward = news.reward;
    const chips: HTMLElement[] = [];
    if (reward?.cash) chips.push(h('span.pay', {}, icon('cash', 16), h('b', { text: `+${formatNumber(reward.cash)}` })));
    if (reward?.gems) chips.push(h('span.pay', {}, icon('gem', 16), h('b', { text: `+${reward.gems}` })));
    const league = news.league?.length ? h('ol.np-league', {}, ...news.league.map((row) => this.leagueLine(row))) : null;
    // Session 23 (owner: "better the design language of the newspaper and rivals"): a slip of the Rail Gazette,
    // its masthead over a double rule, the story in a serif, and the league round your place when it is league
    // news. It never pauses the game; tap a league story for the whole table, or any other to clear it.
    const el = h(`div.wire.${news.tone}` as 'div', { role: 'status' },
      h('div.np-head', {}, h('span.np-mast', { text: 'The Rail Gazette' }), h('span.np-kick', { text: news.kicker ?? 'Late edition' })),
      h('div.np-body', {}, h('span.np-pic', {}, pic), h('span.np-headline', { text: news.headline }), ...chips),
      news.note ? h('div.np-note', { text: news.note }) : null,
      league);
    const seconds = league ? WIRE_LEAGUE_SECONDS : WIRE_SECONDS;
    let gone = false;
    const dismiss = (): void => {
      if (gone) return;
      gone = true;
      el.classList.add('out');
      window.setTimeout(() => {
        el.remove();
        this.wireEl = null;
        window.setTimeout(() => this.pumpWire(), WIRE_GAP_MS);
      }, 320);
    };
    el.addEventListener('click', () => {
      if (league) this.screens.leagueSheet();
      dismiss();
    });
    this.wireEl = el;
    this.toastLayer.prepend(el);
    this.rectTimer = 0;
    window.setTimeout(dismiss, seconds * 1000);
  }

  /** One line of the league on the news strip: the place, the train's livery, its name and its stars. */
  private leagueLine(row: LeagueRow): HTMLElement {
    return h(`li${row.you ? '.you' : ''}${row.up ? '.up' : ''}` as 'li', {},
      h('span.rk', { text: String(row.rank) }),
      h('span.sw', { style: { background: `linear-gradient(${row.livery} 62%, ${row.trim} 62% 78%, ${row.livery} 78%)` } }),
      h('span.nm', { text: row.name }),
      row.up ? h('span.arrow', { text: '▲' }) : null,
      h('span.st', {}, icon('star', 12), formatNumber(row.stars)));
  }

  stationBanner(title: string, stationId?: string): void {
    // Session 43 (owner: "the image logo below looks default and too weird, remove it… more exciting and colorful,
    // different for each one"): the name alone on a ribbon in the station's own colours and motif.
    const sign = STATIONS.find((s) => s.id === stationId)?.sign;
    this.announce(BANNER_MAX_DELAY, () => {
      const el = h(`div.banner${sign ? `.station.motif-${sign.motif}` : ''}` as 'div', { role: 'status' }, h('div.sign', { text: title }));
      if (sign) {
        el.style.setProperty('--st-from', sign.from);
        el.style.setProperty('--st-to', sign.to);
        el.style.setProperty('--st-trim', sign.trim);
        el.style.setProperty('--st-lip', darken(sign.to, 0.42));
      }
      this.clearCards();
      this.root.appendChild(el);
      this.holdCard(2700);
      window.setTimeout(() => el.remove(), 2700);
      return 2.2;
    });
  }

  postcardToast(stationId: string): void {
    const index = STATIONS.findIndex((s) => s.id === stationId);
    if (index < 0) return;
    const station = STATIONS[index];
    // After the arrival banner has had the screen to itself.
    // The stamp's serif is loaded while the banner shows (canvas text never waits for a font).
    const fonts = Promise.all([postcardFontsReady(), loadStampPainting(station.postcard.scene)]);
    window.setTimeout(() => void fonts.then(() => {
      const canvas = h('canvas', {});
      // A third of the album's size is plenty for a 34 px stamp, and quick to draw in the middle of a stop.
      drawPostcard(canvas, station.postcard, { name: station.name, kicker: ACTIVE_ROUTE.name, number: index + 1, value: 10 + index * 5 }, POSTCARD_TOAST_SCALE);
      const el = h('button.toast.stamp-toast', { 'aria-label': 'New postcard', onclick: () => this.screens.album() }, canvas, h('span', { text: 'New postcard' }));
      this.toastLayer.appendChild(el);
      this.rectTimer = 0;
      window.setTimeout(() => {
        el.classList.add('out');
        window.setTimeout(() => el.remove(), 320);
      }, POSTCARD_TOAST_SECONDS * 1000);
    }), POSTCARD_TOAST_DELAY_MS);
  }

  celebrate(title: string, subtitle: string | null, iconName: IconName): void {
    this.announce(CELEBRATE_MAX_DELAY, () => {
      const el = h('div.celebrate', { role: 'status' }, h('div.card', {}, icon(iconName, 46), h('div.big', { text: title }), subtitle ? h('div.small', { text: subtitle }) : null));
      this.clearCards();
      this.root.appendChild(el);
      this.holdCard(2900);
      window.setTimeout(() => el.remove(), 2900);
      return 2.4;
    });
  }

  /** A new centre card replaces the one fading out, so two never share the middle of the screen. */
  private clearCards(): void {
    for (const old of this.root.querySelectorAll('.celebrate, .banner')) old.remove();
  }

  /** While a centre card is up, world labels and the train map step aside so the card reads alone. */
  private holdCard(ms: number): void {
    this.root.classList.add('has-card');
    window.clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => this.root.classList.remove('has-card'), ms);
  }

  private announce(maxDelay: number, play: () => number): void {
    this.announcements.push({ play, expires: (this.game?.time ?? 0) + maxDelay });
  }

  /**
   * The station result (session 24, owner: "one big card… headline, 3 stars, Boarded 10/10, total earned,
   * bonus, no other text"): a headline, three stars that pop in (grey for what was missed), who boarded, what the
   * stop earned and the bonus with its perfect streak. Missed travellers (once the soft cues are on) add one soft
   * red line with the fares they would have paid: shown, never taken.
   */
  showResult(result: StationResult): void {
    this.dismissResult();
    // Phase 2 (owner: "★ everyone boarded; ★★ + restocked; ★★★ + every guest happy… no grades, no negative wording…
    // a celebratory screen"): the stars pop in, three chips say what each one was for (lit when earned, a quiet
    // outline when not, never red), and the bonus. It closes by itself a moment after the stars land; tap to skip.
    const rated = Number.isFinite(result.rating) ? Math.max(0, Math.min(3, Math.round(result.rating))) : 3;
    const headline = result.clean && result.streak > 1 ? `Perfect ×${result.streak}!` : RESULT_HEADLINES[rated as 0 | 1 | 2 | 3];
    const stars = h('div.stars', {});
    for (let i = 0; i < 3; i++) {
      const star = h(`i${i < rated ? '.on' : '.off'}` as 'i', {}, icon('star', 22));
      star.style.animationDelay = `${0.15 + i * 0.16}s`;
      stars.appendChild(star);
    }
    const chip = (name: IconName, label: string, on: boolean, delay: number): HTMLElement => {
      const el = h(`div.res-chip${on ? '.on' : ''}` as 'div', {}, icon(name, 16), h('span', { text: label }), on ? icon('check', 13) : null);
      el.style.animationDelay = `${delay}s`;
      return el;
    };
    const chips = h('div.res-chips', {},
      chip('person', `Boarded ${result.boarded}`, result.waiting === 0, 0.15),
      chip('box', 'Restocked', result.restocked, 0.31),
      chip('heart', 'Happy', result.happy, 0.47));
    const bonus = result.bonusCash > 0 ? h('div.res-bonuschip', {}, icon('chest', 18), h('b', { text: `+${formatNumber(result.bonusCash)}` })) : null;
    const el = h(`div.ticket.result.celebrate-stop${result.clean ? '.perfect' : ''}` as 'div', {
      role: 'status',
      'aria-label': `${result.stationName}: ${rated} stars, ${result.boarded} boarded${result.bonusCash > 0 ? `, bonus ${result.bonusCash}` : ''}`,
      onclick: () => this.dismissResult(),
    },
      h('div.res-head', {}, stars, h('h3', { text: headline }), bonus),
      // Owner (1 Dec: "why would somebody watch an ad on the screen that gives them the result… remove it"): the card
      // only celebrates; the stop's bonus is paid as it is, with no ×2 offer.
      chips,
    );
    // The card replaces this stop's arrival banner if it is somehow still up (they share the middle column).
    this.root.querySelectorAll('.banner').forEach((b) => b.remove());
    this.root.appendChild(el);
    this.root.classList.add('has-ticket');
    this.resultEl = el;
    const shown = RESULT_SECONDS;
    this.resultTimer = shown;
    this.resultUntil = (this.game?.time ?? 0) + shown;
    this.rectTimer = 0;
  }

  private dismissResult(): void {
    const el = this.resultEl;
    if (!el) return;
    this.resultEl = null;
    // Phase 2: a natural break for the ad layer (the stop's card has closed).
    this.game?.breaks?.request('bonusClosed');
    this.rectTimer = 0;
    this.root.classList.remove('has-ticket');
    el.classList.add('out');
    window.setTimeout(() => el.remove(), 400);
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.root.classList.toggle('hud-hidden', hidden);
  }

  // ─── Modals the game asks for ───────────────────────────────────────────────

  showLevelUp(level: number, reward: { cash: number }, gemCost: number, onCollect: (choice: DoubleChoice) => void): void {
    if (!this.game) {
      this.beforeBind.push(() => this.showLevelUp(level, reward, gemCost, onCollect));
      return;
    }
    this.screens.levelUp(level, reward, gemCost, onCollect);
  }

  showOffline(amount: number, seconds: number, gemCost: number, onCollect: (choice: DoubleChoice) => void): void {
    // A returning player's welcome back is raised in the Game constructor, before bind (it crashed the launch).
    if (!this.game) {
      this.beforeBind.push(() => this.showOffline(amount, seconds, gemCost, onCollect));
      return;
    }
    this.screens.offline(amount, seconds, gemCost, onCollect);
  }

  showConsent(choice: string, onChoice: (granted: boolean) => void): void {
    if (!this.game) {
      this.beforeBind.push(() => this.showConsent(choice, onChoice));
      return;
    }
    this.screens.consent(true, choice, onChoice);
  }

  showFirstClassOffer(discounted: boolean, price: string, onBuy: () => void, onClose: () => void): void {
    this.screens.firstClass(discounted, price, onBuy, onClose);
  }

  // ─── Press ──────────────────────────────────────────────────────────────────

  get busy(): boolean {
    return this.screens.isOpen;
  }

  /** The ticket's time on screen in game time (so the press waits for it the same in play and in simulation). */
  get ticketUp(): boolean {
    return this.resultEl !== null && (this.game?.time ?? 0) < this.resultUntil;
  }

  private resultUntil = 0;

  showNaming(suggestions: string[], onDone: (name: string) => void): void {
    this.pressScreens.naming(suggestions, onDone);
  }

  showInterview(def: InterviewDef, trainName: string, onAnswer: (index: number) => void): void {
    this.pressScreens.interview(def, trainName, onAnswer);
  }

  showCeremony(def: WhistleDef, trainName: string, reward: FrontPageReward, onDone: () => void): void {
    this.pressScreens.ceremony(def, trainName, reward, onDone);
  }


  showFrontPage(item: NewsItem, reward: FrontPageReward, gemCost: number, onCollect: (choice: DoubleChoice) => void): void {
    this.pressScreens.frontPage(item, reward, gemCost, onCollect);
  }

  showNextLine(info: NextLineInfo, onBoard: () => void, onStay?: () => void): void {
    this.screens.nextLine(info, onBoard, onStay);
  }

  /**
   * Phase 4, the way into the tunnel (about 1.5 s): the screen darkens as tunnel lamps rush past, the next line's name
   * comes up, then `onDark` (the save moves on and the page loads again; the loading screen carries the tunnel on).
   */
  tunnelIn(routeName: string, onDark: () => void): void {
    const el = h('div.tunnel.in', { 'aria-hidden': 'true' }, h('div.tunnel-lamps'), h('div.tunnel-name', { text: routeName }));
    this.root.appendChild(el);
    this.game.audio.play('whistle');
    window.setTimeout(onDark, TUNNEL_IN_MS);
  }

  /**
   * Phase 4, out of the tunnel onto the new line (about 3.5 s, a tap skips it): dark with the lamps still rushing past,
   * then the tunnel mouth opens into the light and the line's name rides in on a ribbon. `onSkip` hears a skip and how
   * many seconds in it came.
   */
  tunnelOut(routeName: string, onSkip: (seconds: number) => void): void {
    const el = h('div.tunnel.out', { 'aria-hidden': 'true' }, h('div.tunnel-lamps'), h('div.tunnel-mouth'), h('div.tunnel-name', { text: routeName }));
    const started = performance.now();
    let gone = false;
    const finish = (skipped: boolean): void => {
      if (gone) return;
      gone = true;
      if (skipped) onSkip((performance.now() - started) / 1000);
      el.classList.add('gone');
      window.setTimeout(() => el.remove(), 400);
      this.stationBanner(routeName);
    };
    el.addEventListener('pointerdown', () => finish(true));
    this.root.appendChild(el);
    window.setTimeout(() => finish(false), TUNNEL_OUT_MS);
  }


  // ─── Mock presenters ────────────────────────────────────────────────────────

  present(kind: 'rewarded' | 'interstitial', placement: string, seconds: number): Promise<'completed' | 'skipped'> {
    return this.screens.mockAd(kind, placement, seconds);
  }

  confirm(product: ProductDef, priceLabel: string): Promise<boolean> {
    return this.screens.mockStore(product, priceLabel);
  }

  /** The test store's purchase sheet (§6): the tester picks the outcome. */
  testPurchase(id: string, price: string): Promise<PurchaseOutcome> {
    return this.gemsUi.testPurchase(id, price);
  }
}

/** A colour darker by `amount` (0–1), for a banner's lip and tails. */
function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number): number => Math.round(v * (1 - amount));
  return `#${((c(n >> 16) << 16) | (c((n >> 8) & 255) << 8) | c(n & 255)).toString(16).padStart(6, '0')}`;
}
