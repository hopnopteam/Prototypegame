import { drawLinePostcard } from './linePostcard';
import { menuArt } from './menuArt';
import { linePostcardId } from '../sim/lineTransition';
import { NEW_LOOK, setLook } from '../config/look';
import { carryOver } from '../sim/carryOver';
import { DEBUG_JUMP, setDebugJump } from '../config/debugJump';
import { SAFE_MODE, SAFE_REASON, setSafeMode } from '../config/safeMode';
import { ACTIVE_ROUTE, ROUTES, UPCOMING_ROUTES } from '../config/routes';
import { ANALYTICS } from '../config/analytics';
import { MockAdService } from '../services/ads';
import { setTestStore, testStoreOn } from '../services/billing';
import { CARRIAGE_CATALOGUE, CARRIAGE_ORDER, GEM_EXCHANGE, PRODUCTS, STATIONS, type PostcardArt, type ProductDef } from '../config/content';
import { CLASSES } from '../config/classes';
import { AUDIO } from '../config/audio';
import { ECONOMY, MONETIZATION_ENABLED } from '../config/economy';
import { STORE_BUILD } from '../config/god';
import { MaxAdService } from '../services/maxAds';
import { TEST_REWARD_ADS_KEY, testRewardAdsOn } from '../gameplay/Gems';
import { PRIVACY_POLICY_URL } from '../config/privacy';
import { formatDuration, formatNumber } from '../core/math';
import type { DoubleChoice, NextLineInfo } from '../gameplay/GameUi';
import { INTERVIEWS, RIVALS_ENABLED } from '../config/press';
import { LIVERIES, liveryFor } from '../world/palette';
import { OUTFITS, type OutfitDef } from '../config/wardrobe';
import { QUALITY_TIERS, VISUALS } from '../config/visuals';
import { h, icon } from './dom';
import { ownerPortrait } from './portraits';
import { drawBlankStamp, paintPostcard, type PostcardText } from './postcard';
import type { IconName } from './icons';
import type { Ui } from './Ui';

interface SheetOptions {
  closable?: boolean;
  center?: boolean;
  onClose?: () => void;
  className?: string;
  /**
   * Session 64: taps are ignored for this long after the sheet opens (the Debug sheet opens on the fifth of a quick
   * run of taps, and the next one used to land on whatever button was under the finger).
   */
  guardMs?: number;
}
/** Session 64: how long the Debug sheet ignores taps after it opens. */
const DEBUG_GUARD_MS = 900;

/** Every modal sheet. Opening one pauses the simulation; closing the last one resumes it. */
/** Taps on Settings' build line that open the Debug sheet (Phase 1). */
const DEBUG_TAPS = 5;
/** Phase 3, the return screen: the count-up, the auto-collect (all within 3 s), the bills in the pile, the coins. */
const WB_COUNT_MS = 1100;
const WB_AUTO_MS = 2600;
const WB_OUT_MS = 320;
const WB_PILE_MAX = 16;
const WB_COINS = 14;
/** Phase 5 hook: the ×2 for a rewarded ad on the return screen (off until ads come in). */
const OFFLINE_DOUBLE_ENABLED = false;

export class Screens {
  private open = 0;
  /** While the title screen or the intro is up, sheets wait here and open once play begins. */
  private titleHold = false;
  private readonly deferred: HTMLElement[] = [];

  constructor(private readonly ui: Ui) {}

  private get game() {
    return this.ui.game;
  }

  /** True while any sheet is up (or the title holds them); centre-screen announcements wait for it. */
  get isOpen(): boolean {
    return this.open > 0 || this.titleHold;
  }

  /** True while a sheet is actually on screen (not just held back). */
  get anyOpen(): boolean {
    return this.open > 0;
  }

  /**
   * Closes the top sheet as its own close button would (Android's back button). False when nothing could be
   * closed (no sheet, or one that must be answered).
   */
  closeTop(): boolean {
    const scrims = this.ui.root.querySelectorAll<HTMLElement>(':scope > .scrim');
    const top = scrims[scrims.length - 1];
    const button = top?.querySelector<HTMLButtonElement>('header .close');
    if (!button) return top !== undefined;
    button.click();
    return true;
  }

  /** Closes every sheet (the Debug sheet's line transition starts on a clear screen). */
  closeAllSheets(): void {
    for (let i = 0; i < 6 && this.closeTop(); i++) {
      // Each call closes the top one.
    }
  }

  /** The title screen and the intro keep sheets back (offline earnings, offers, the press) until play. */
  holdForTitle(on: boolean): void {
    this.titleHold = on;
    if (on) return;
    for (const scrim of this.deferred.splice(0)) this.present(scrim);
  }

  private present(scrim: HTMLElement): void {
    if (this.titleHold) {
      this.deferred.push(scrim);
      return;
    }
    this.ui.root.appendChild(scrim);
    this.setOpen(1);
  }

  sheet(title: string, iconName: IconName | null, content: (Node | null | false)[], options: SheetOptions = {}): () => void {
    const closable = options.closable ?? true;
    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      // Session 29: a panel closing is a quiet whoosh (the close button's click stays its own).
      this.game?.audio.play('whoosh', { pitch: 0.85 });
      const waiting = this.deferred.indexOf(scrim);
      if (waiting >= 0) this.deferred.splice(waiting, 1);
      else {
        scrim.remove();
        this.setOpen(-1);
      }
      options.onClose?.();
    };
    const header = h('header', {},
      iconName ? icon(iconName, 34) : null,
      h('h2', { text: title }),
      closable ? h('button.close', { 'aria-label': 'Close', onclick: () => { this.game.audio.play('click'); close(); } }, '×') : null,
    );
    const body = h('div.content');
    for (const node of content) if (node) body.appendChild(node);
    if (options.guardMs) {
      body.style.pointerEvents = 'none';
      setTimeout(() => (body.style.pointerEvents = ''), options.guardMs);
    }
    const sheet = h(`div.sheet${options.className ? `.${options.className}` : ''}` as 'div', { role: 'dialog', 'aria-label': title }, header, body);
    const scrim = h(`div.scrim${options.center ? '.center' : ''}` as 'div', {
      onclick: (e: Event) => {
        if (closable && e.target === scrim) close();
      },
    }, sheet);
    this.present(scrim);
    this.game?.audio.play('whoosh');
    return close;
  }

  /** A custom full-screen moment (the front page) counts as an open sheet while it is up. */
  hold(): void {
    this.setOpen(1);
  }

  release(): void {
    this.setOpen(-1);
  }

  private setOpen(delta: number): void {
    this.open = Math.max(0, this.open + delta);
    if (this.game) {
      this.game.paused = this.open > 0 || document.hidden;
      this.game.input.release();
      this.game.input.enabled = this.open === 0;
    }
  }

  // ─── Rewards ────────────────────────────────────────────────────────────────

  levelUp(level: number, reward: { cash: number }, _gemCost: number, onCollect: (choice: DoubleChoice) => void): void {
    let close: () => void = () => undefined;
    const finish = (choice: DoubleChoice): void => {
      close();
      onCollect(choice);
    };
    // Session 26 (owner: "feels like a prototype"): a celebration, not a list. The star with the new level in it over a
    // burst of rays, what the level opens as icon tiles, the reward, one button.
    const perks = levelPerkItems(level);
    close = this.sheet(`Level ${level}`, 'star', [
      h('div.lvup', {},
        h('div.lvup-burst', { 'aria-hidden': 'true' }),
        h('div.lvup-star', {}, h('b', { text: String(level) })),
        h('div.lvup-title', { text: 'Level up!' }),
        h('div.lvup-sub', { text: this.game.press.trainName }),
      ),
      perks.length > 0 ? h('div.lvup-perks', { style: { '--cols': String(perks.length <= 4 ? perks.length : perks.length <= 6 ? 3 : 4) } }, ...perks.map((p, i) => h('div.lvup-perk', { style: { animationDelay: `${0.35 + i * 0.12}s` } }, icon(p.icon, 34), h('span', { text: p.text })))) : null,
      // §8.1: 5 gems and the level's cash, or for an ad 10 gems and double the cash (20 gems and double for 30 gems).
      this.ui.gemsUi.doubles(
        h('span.db-stack', {}, h('span', {}, icon('cash', 24), `+${formatNumber(reward.cash)}`), this.game.gems.on ? h('span', {}, icon('gem', 22), `+${this.game.econ.gems.sources.levelUp}`) : null),
        h('span.db-stack', {}, h('span', {}, icon('cash', 26), `+${formatNumber(reward.cash * 2)}`), this.game.gems.on ? h('span', {}, icon('gem', 24), `+${this.game.econ.gems.sources.levelUpAd}`) : null),
        'levelUp', this.game.econ.gems.sources.levelUpGems.pay, finish),
    ], { closable: false, center: true, className: 'levelup-sheet' });
  }

  /**
   * The league table: the rivals (their owner's face: smug ahead of you, scowling once passed, with what
   * passing them is worth or a tick), and you among them.
   */
  private league(): HTMLElement {
    const g = this.game;
    const reputation = g.data.route.stars;
    const rows = [...g.press.league.map((r) => ({ rival: r, name: r.name, owner: r.owner.name, rep: r.reputation, you: false, livery: r.livery })),
      { rival: null, name: g.press.trainName, owner: 'You', rep: reputation, you: true, livery: g.currentLivery().body }]
      .sort((a, b) => b.rep - a.rep || (a.you ? -1 : 1));
    return h('ol.league', {}, ...rows.map((row, i) => {
      const passed = row.rival !== null && row.rival.reputation <= reputation;
      return h(`li${row.you ? '.you' : ''}${passed ? '.passed' : ''}` as 'li', {},
        h('span.rank', { text: String(i + 1) }),
        row.rival ? ownerPortrait(row.rival, 30, passed ? 'humbled' : 'smug') : h('span.swatch', { style: { background: row.livery } }),
        h('span.name', {}, h('b', { text: row.name }), h('small', { text: row.owner })),
        h('span.rep', {}, icon('star', 14), formatNumber(row.rep)),
        row.rival ? h('span.spoils', {}, passed ? icon('check', 18) : h('small', { text: row.rival.spoils.perk.label })) : h('span.spoils'),
      );
    }));
  }

  /**
   * The league (session 23: from the menu, or a tap on a league story on the news strip): who is next, how far,
   * what passing them is worth, and the whole table.
   */
  leagueSheet(): void {
    const g = this.game;
    const standing = g.press.standing;
    const next = standing.next;
    const stars = g.data.route.stars;
    const below = g.press.league.filter((r) => r.reputation <= stars).reduce((m, r) => Math.max(m, r.reputation), 0);
    const pct = next ? Math.max(4, Math.min(100, Math.round(((stars - below) / Math.max(1, next.reputation - below)) * 100))) : 100;
    const spoils = next?.spoils;
    this.sheet('Countryside League', 'trophy', [
      next && spoils
        ? h('div.race-card', {},
          ownerPortrait(next, 72, pct >= 80 ? 'nervous' : 'smug'),
          h('div.info', {},
            h('b', { text: next.owner.name }),
            h('small', { text: next.name }),
            h('div.bar', {}, h('i', { style: { width: `${pct}%` } })),
            h('span.gap', {}, icon('star', 14), ` ${formatNumber(Math.max(0, next.reputation - stars))} to go`),
          ),
        )
        : h('p.lead', { text: 'Number one: the best sleeper on the line.' }),
      next && spoils
        ? h('div.spoils-row', {},
          h('span.what', { text: spoils.what }),
          h('span.chip-s', { text: spoils.perk.label }),
          h('span.chip-s', {}, icon('cash', 16), formatNumber(spoils.cashPerCarriage * g.train.count)),
          spoils.gems ? h('span.chip-s', {}, icon('gem', 14), String(spoils.gems)) : null,
        )
        : null,
      this.league(),
    ], { className: 'league-sheet' });
  }

  /** The menu: everything that is not play, one tap away and out of the way. */
  menu(): void {
    const g = this.game;
    let close: () => void = () => undefined;
    const go = (fn: () => void) => () => {
      g.audio.play('click');
      close();
      fn();
    };
    const dailyCount = g.meta.claimableQuests() + (g.meta.canClaimLogin() ? 1 : 0);
    // Session 75 (owner: "the menus… dedicated aesthetic and art that pops and has depth… less AI slop"; "we don't need
    // route level, we don't need route map"): a grid of coloured tiles, each with its own big picture, instead of a list.
    const tile = (tone: string, iconName: IconName, label: string, detail: string, onclick: () => void, badge = 0, wide = false): HTMLElement =>
      h(`button.menu-tile.${tone}${wide ? '.wide' : ''}` as 'button', { onclick },
        h('span.mt-art', {}, menuArt(tone, wide ? 72 : 66) ?? icon(iconName, wide ? 64 : 56)),
        h('span.mt-text', {}, h('b', { text: label }), h('small', { text: detail })),
        badge > 0 ? h('span.count', { text: String(badge) }) : null,
      );
    const standing = g.press.standing;
    const upgrades = this.affordableUpgrades();
    const goal = g.objectives.visible;
    const tiles = [
      goal ? tile('t-goal', goal.icon, 'Goal', `${goal.text} · ${Math.min(g.objectives.shown.progress, g.objectives.shown.target)}/${g.objectives.shown.target}`, go(() => this.goal()), 0, true) : null,
      g.progression.isFeatureUnlocked('conductorUpgrades') ? tile('t-conductor', 'conductor', 'Conductor', g.econ.switches.skins ? 'Upgrades and outfits' : 'Upgrades', go(() => this.upgrades()), upgrades) : null,
      // Owner (1 Dec): the boosts button left the play screen; gems, boosts and instant cash are here.
      tile('t-shop', 'bag', 'Shop', g.econ.switches.gems ? 'Gems, boosts and cash' : 'Boosts and upgrades', go(() => this.ui.gemsUi.shop('boosts'))),
      MONETIZATION_ENABLED || !g.econ.switches.skins ? null : tile('t-paint', 'paint', 'Paint Shop', 'Liveries', go(() => this.paintSheet())),
      g.meta.questsUnlocked() || g.meta.loginUnlocked() ? tile('t-daily', 'calendar', 'Daily', 'Calendar and quests', go(() => this.daily()), dailyCount) : null,
      tile('t-album', 'album', 'Postcards', `${g.data.meta.postcards.length} collected`, go(() => this.album())),
      RIVALS_ENABLED ? tile('t-league', 'trophy', 'League', `#${standing.rank} of ${standing.total}`, go(() => this.leagueSheet())) : null,
      tile('t-settings', 'gear', 'Settings', 'Sound and more', go(() => this.settings())),
    ].filter((t): t is HTMLElement => t !== null);
    // An odd number of small tiles: the last one runs the whole row (no hole in the grid).
    const small = tiles.filter((t) => !t.classList.contains('wide'));
    if (small.length % 2 === 1) small[small.length - 1].classList.add('wide');
    close = this.sheet(g.data.press.trainName || 'Menu', 'menu', [
      h('div.menu-grid', {}, ...tiles),
    ], { className: 'menu-sheet' });
  }

  /** Session 37: the current goal, its progress and reward (goals no longer sit on the play screen). */
  /**
   * Phase 4, the offer to open the next line (owner: "players choose when to press it… warn them before they leave
   * that unbought upgrades will be lost"): what goes along (gems, the conductor), what stays behind with the
   * route's train, and how many upgrades are still unbought. "Not yet" keeps the player on the route; the right rail's
   * button brings the offer back.
   */
  nextLine(info: NextLineInfo, onBoard: () => void, onStay?: () => void): void {
    // Session 71 (owner: "too crowded and confusing, make it simpler, bigger… buttons that are clickable more easily"):
    // the ticket says where you are going in big type, what you keep as three big chips, what stays in one line, the
    // upgrades left as one short pill, and two full-width buttons.
    const c = info.conductor;
    const level = c.speed + c.capacity + c.fareBonus;
    let close = (): void => undefined;
    let boarded = false;
    const keepChip = (iconName: IconName, value: string, label: string): HTMLElement => h('div.gt-keep', {}, icon(iconName, 34), h('b', { text: value }), h('span', { text: label }));
    const board = h('button.btn.primary.big.gt-board', { onclick: () => { boarded = true; close(); onBoard(); } }, icon('ticket', 28), info.ticket?.button ?? `Open the ${info.to}`);
    close = this.sheet(info.ticket?.title ?? info.to, 'ticket', [
      h('div.gt-route', {},
        h('div.gt-from', { text: info.from }),
        h('div.gt-arrow', {}, icon('carriage', 26)),
        h('div.gt-to', { text: info.to }),
      ),
      info.preview ? h('div.gt-left.preview', {}, icon('lock', 22), h('span', { text: 'Preview: nothing is carried over' })) : null,
      h('div.gt-keep-title', { text: 'You keep' }),
      h('div.gt-keeps', {},
        this.game.gems.on ? keepChip('gem', formatNumber(info.gems), 'Gems') : null,
        keepChip('conductor', level > 0 ? `+${level}` : '0', 'Conductor'),
      ),
      h('div.gt-stays', {}, icon('carriage', 22), h('span', { text: 'Your train, Fares and shoes stay here' })),
      info.unbought > 0 ? h('div.gt-left', { role: 'alert' }, icon('lock', 22), h('span', { text: `${info.unbought} upgrade${info.unbought === 1 ? '' : 's'} left unbought` })) : h('div.gt-left.done', {}, icon('check', 22), h('span', { text: 'Every upgrade bought' })),
      h('div.gt-buttons', {}, board, h('button.btn.big.gt-stay', { 'data-default': '', onclick: () => close() }, info.unbought > 0 ? 'Not yet' : 'Stay a while')),
    ], { className: 'nextline-sheet.golden-ticket', center: true, onClose: () => { if (!boarded) onStay?.(); } });
  }

  /** Phase 4: the route map, every route of the line: done with its final stats, the one being played, and what is to come. */
  routeMap(): void {
    const g = this.game;
    g.analytics.log('route_map_opened', { route: ACTIVE_ROUTE.id });
    const cards: HTMLElement[] = [];
    ROUTES.forEach((r, i) => {
      const archive = g.data.routes[r.id];
      const done = g.data.completedRoutes.includes(r.id);
      const active = r.id === ACTIVE_ROUTE.id;
      const status = active ? 'Now travelling' : done ? 'Complete' : 'Locked';
      const stats = archive
        ? h('div.rm-stats', {},
          h('span', {}, icon('carriage', 18), `${archive.route.carriages.length} carriages`),
          h('span', {}, icon('star', 18), `Level ${archive.route.level}`),
          h('span', {}, icon('person', 18), `${formatNumber(archive.stats.guests)} guests`),
          h('span', {}, icon('clock', 18), formatDuration(archive.stats.minutes * 60)))
        : active
          ? h('div.rm-stats', {},
            h('span', {}, icon('carriage', 18), `${g.train.count} of ${r.maxCarriages} carriages`),
            h('span', {}, icon('star', 18), `Level ${g.progression.level}`))
          : null;
      // The Grand Departure's tease: the next line glows, with what opens it and how far along the player is.
      const isNext = !active && !done && ROUTES[i - 1]?.id === ACTIVE_ROUTE.id;
      const glow = isNext && g.routeLine.teaseUp;
      const need = isNext
        ? h('div.rm-need', { text: `${Math.min(g.train.count, ACTIVE_ROUTE.maxCarriages)}/${ACTIVE_ROUTE.maxCarriages} carriages · Level ${g.progression.level}/${g.progression.maxLevel}` })
        : null;
      cards.push(h(`div.rm-card${active ? '.active' : done ? '.done' : '.locked'}${glow ? '.glow' : ''}` as 'div', {},
        h('div.rm-num', { text: String(i + 1) }),
        h('div.rm-body', {}, h('div.rm-name', { text: r.name }), h('div.rm-status', {}, done && !active ? icon('check', 18) : null, status), stats, need),
      ));
    });
    UPCOMING_ROUTES.forEach((r, i) => {
      cards.push(h('div.rm-card.soon', {},
        h('div.rm-num', { text: String(ROUTES.length + i + 1) }),
        h('div.rm-body', {}, h('div.rm-name.silhouette', { text: r.name }), h('div.rm-status', { text: 'Coming soon' })),
      ));
    });
    let close = (): void => undefined;
    close = this.sheet('Route map', 'map', [
      h('div.routemap', {}, ...cards),
      h('button.btn', { onclick: () => { close(); this.album(); } }, icon('album', 22), 'Postcard album'),
    ], { className: 'routemap-sheet' });
  }

  goal(): void {
    const g = this.game;
    const def = g.objectives.visible;
    if (!def) return;
    const { progress, target } = g.objectives.shown;
    const pct = Math.round((Math.min(progress, target) / target) * 100);
    const r = def.reward;
    const reward = r.cash ? `${formatNumber(r.cash)} Fares` : '';
    this.sheet('Goal', def.icon, [
      h('div.quest', {}, icon(def.icon, 30), h('div.info', {}, `${def.text} · ${Math.min(progress, target)} / ${target}`, h('div.bar', {}, h('i', { style: { width: `${pct}%` } })))),
      reward ? h('p', { text: `Reward: ${reward}` }) : null,
      def.event === 'conductor' ? h('button.btn', { text: 'Conductor', onclick: () => this.upgrades() }) : null,
    ]);
  }

  /** The next Golden Whistle (fix list 4.4): the Train Rating to hold and how many stops in a row so far. */
  private whistleGoal(): HTMLElement[] {
    const next = this.game.press.nextWhistle;
    if (!next) return [h('div.section-title', { text: 'Golden Whistle' }), h('p', { text: 'Every Golden Whistle won. A legend of the line.' })];
    const pct = Math.round((next.streak / next.def.stops) * 100);
    return [
      h('div.section-title', { text: `Golden Whistle: ${next.def.name}` }),
      h('div.quest', {}, icon('trophy', 30), h('div.info', {}, `${next.streak} / ${next.def.stops} stops in a row at ${next.def.minRating.toFixed(1)}★`, h('div.bar', {}, h('i', { style: { width: `${pct}%` } })))),
    ];
  }

  /** Tap the level ring: where you are, what the next level brings, and who to overtake. */
  progress(): void {
    const g = this.game;
    const p = g.progression;
    const lp = p.levelProgress();
    const standing = g.press.standing;
    const next = p.level + 1;
    const perks = p.isMaxLevel ? [] : levelPerks(next);
    const reward = p.isMaxLevel ? null : p.rewardFor(next);
    const pct = Math.round(lp.fraction * 100);
    this.sheet(`Level ${p.level}`, 'star', [
      h('p.lead', { text: `${g.press.trainName} · ${g.currentLivery().name} livery` }),
      p.isMaxLevel
        ? h('p', { text: 'Countryside Local is at its top level: the finest train on the line.' })
        : h('div.quest', {}, icon('star', 30), h('div.info', {}, `${lp.current} / ${lp.needed} stars to level ${next}`, h('div.bar', {}, h('i', { style: { width: `${pct}%` } })))),
      reward ? h('div.section-title', { text: `Level ${next} brings` }) : null,
      reward ? h('ul.perks', {}, ...[g.gems.on ? `+${g.econ.gems.sources.levelUp} gems and +${formatNumber(reward.cash)} Fares` : `+${formatNumber(reward.cash)} Fares`, ...perks].map((t) => h('li', { text: t }))) : null,
      ...this.whistleGoal(),
      RIVALS_ENABLED ? h('div.section-title', { text: 'Countryside League' }) : null,
      RIVALS_ENABLED ? h('p', { text: standing.next ? `Overtake ${standing.next.owner.name}'s ${standing.next.name} in ${formatNumber(standing.next.reputation - g.data.route.stars)} stars.` : 'Number one: the best sleeper on the line.' }) : null,
      RIVALS_ENABLED ? this.league() : null,
      h('p.small', { text: 'Stars come from building, cleaning cabins, bringing requests and perfect station stops.' }),
    ]);
  }

  /**
   * Phase 3, the return screen (publisher: "make the return exciting… keep it short"): a pile of bills springs up, the
   * total counts up, and a tap (or 2.6 s) collects it with a burst of coins flying to the cash counter, all within three
   * seconds. The ×2 for a rewarded ad is a hook for Phase 5 (`OFFLINE_DOUBLE_ENABLED`), off for now.
   */
  offline(amount: number, seconds: number, gemCost: number, onCollect: (choice: DoubleChoice) => void): void {
    const amountEl = h('span.wb-num', { text: '0' });
    const bills = Array.from({ length: Math.min(WB_PILE_MAX, 4 + Math.round(Math.log10(Math.max(10, amount)) * 4)) }, (_, i) =>
      h('i.wb-bill', { style: { '--i': String(i), '--x': `${((i * 37) % 9) - 4}px`, '--r': `${((i * 53) % 11) - 5}deg` } }));
    let collected = false;
    const collect = (): void => {
      if (collected) return;
      collected = true;
      this.coinBurst(card);
      this.game?.audio.play('cash');
      this.game?.haptics.success();
      card.classList.add('wb-out');
      setTimeout(() => {
        scrim.remove();
        this.setOpen(-1);
        onCollect('none');
      }, WB_OUT_MS);
    };
    const card = h('div.wb-card', {},
      h('div.wb-title', { text: 'Welcome back!' }),
      h('div.wb-sub', { text: `Your staff ran the train for ${formatDuration(seconds)}` }),
      h('div.wb-pile', {}, ...bills),
      h('div.wb-amount', {}, icon('cash', 34), '+', amountEl),
      // §8.1: both amounts side by side, the pair under the doubled one; never collected by itself.
      this.ui.gemsUi.doubles(
        h('span', {}, icon('cash', 22), `+${formatNumber(amount)}`),
        h('span', {}, icon('cash', 24), `+${formatNumber(amount * 2)}`),
        'offline', gemCost,
        (choice) => { if (choice === 'none') { collect(); return; } collected = true; scrim.remove(); this.setOpen(-1); onCollect(choice); }),
    );
    const scrim = h('div.scrim.center.welcome-back', { onclick: () => { /* §8: only the buttons collect */ } }, card);
    this.present(scrim);
    // The count-up and the auto-collect start once the screen is really up (it may wait behind the loading screen).
    let start = 0;
    const tick = (now: number): void => {
      if (collected) return;
      if (!scrim.isConnected) { requestAnimationFrame(tick); return; }
      if (!start) start = now;
      const t = Math.min(1, (now - start) / WB_COUNT_MS);
      amountEl.textContent = formatNumber(Math.round(amount * (1 - (1 - t) ** 3)));
      if (now - start >= WB_AUTO_MS && !OFFLINE_DOUBLE_ENABLED) { /* never auto-collected: the double is on offer */ }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Coins burst from the return card and fly to the cash counter. */
  private coinBurst(from: HTMLElement): void {
    const root = this.ui.root;
    const a = from.getBoundingClientRect();
    const target = root.querySelector('.pill.cash')?.getBoundingClientRect();
    const r = root.getBoundingClientRect();
    for (let i = 0; i < WB_COINS; i++) {
      const coin = h('i.wb-coin');
      const x0 = a.left + a.width / 2 - r.left;
      const y0 = a.top + a.height * 0.55 - r.top;
      const ang = (i / WB_COINS) * Math.PI * 2;
      coin.style.left = `${x0}px`;
      coin.style.top = `${y0}px`;
      root.appendChild(coin);
      const burst = `translate(${Math.cos(ang) * 70}px, ${Math.sin(ang) * 50 - 30}px)`;
      const end = target ? `translate(${target.left + target.width * 0.25 - r.left - x0}px, ${target.top + target.height / 2 - r.top - y0}px) scale(0.6)` : burst;
      coin.animate([{ transform: 'translate(0,0) scale(0.4)', opacity: 1 }, { transform: burst + ' scale(1)', opacity: 1, offset: 0.35 }, { transform: end, opacity: 0.9 }], { duration: 650 + i * 18, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = () => coin.remove();
    }
  }

  firstClass(discounted: boolean, price: string, onBuy: () => void, onClose: () => void): void {
    const product = PRODUCTS.find((p) => p.id === 'first_class_ticket')!;
    let bought = false;
    const close = this.sheet('First Class Ticket', 'ticket', [
      h('p.lead', { text: 'Ride in style, on every route, forever.' }),
      h('div.product.hero', {},
        icon('ticket', 56),
        h('div.info', {},
          h('b', { text: 'No forced ads, ever' }),
          h('span', { text: 'Plus 300 gems. Rewarded bonuses stay available whenever you want them.' }),
        ),
      ),
      h('button.btn.green', {
        onclick: () => {
          bought = true;
          close();
          onBuy();
        },
      }, discounted ? h('s', { style: { opacity: '0.6', marginRight: '6px' }, text: product.price }) : null, `Buy ${price}`),
      h('button.btn', { onclick: () => close() }, 'Maybe later'),
    ], { center: true, onClose: () => { if (!bought) onClose(); } });
  }

  // ─── Store ──────────────────────────────────────────────────────────────────

  store(): void {
    const g = this.game;
    let close: () => void = () => undefined;
    const buy = async (id: string): Promise<void> => {
      close();
      await g.monetization.purchase(id, id === 'first_class_ticket' && g.data.monetization.firstClassIgnored >= g.econ.offers.firstClassDiscountAfterIgnores);
    };
    const productRow = (id: string, hero: boolean): HTMLElement => {
      const p = PRODUCTS.find((x) => x.id === id)!;
      const owned = g.iap.isOwned(id);
      return h(`div.product${hero ? '.hero' : ''}` as 'div', {},
        icon(id === 'first_class_ticket' ? 'ticket' : 'skate', 48),
        h('div.info', {}, h('b', { text: p.name }), h('span', { text: p.description })),
        h('button.buy', { disabled: owned, onclick: () => void buy(id) }, owned ? 'Owned' : g.iap.priceLabel(id, id === 'first_class_ticket' && g.data.monetization.firstClassIgnored >= g.econ.offers.firstClassDiscountAfterIgnores)),
      );
    };
    const gemPacks = h('div.grid-2', {}, ...PRODUCTS.filter((p) => p.id.startsWith('gems_')).map((p) =>
      h('button.gem-card', { onclick: () => void buy(p.id) }, icon('gem', 36), formatNumber(p.grants.gems ?? 0), h('small', { text: p.name }), h('span.price', { text: p.price })),
    ));
    const exchange = (() => {
      const next = g.tiles.cheapest();
      const amount = Math.max(GEM_EXCHANGE.minCash, Math.round((next ? g.unlocks.remaining(next.def.id) : 0) * GEM_EXCHANGE.fractionOfNextTile));
      return h('div.product', {},
        icon('cash', 44),
        h('div.info', {}, h('b', { text: `${formatNumber(amount)} Fares` }), h('span', { text: 'Enough for your next unlock.' })),
        h('button.buy', {
          disabled: g.wallet.get('gems') < GEM_EXCHANGE.gems,
          onclick: () => {
            if (g.wallet.trySpend('gems', GEM_EXCHANGE.gems, 'exchange')) {
              g.wallet.add('cash', amount, 'exchange');
              g.audio.play('cash');
              close();
            }
          },
        }, icon('gem', 18), ` ${GEM_EXCHANGE.gems}`),
      );
    })();
    close = this.sheet('Shop', 'bag', [
      productRow('first_class_ticket', true),
      productRow('conductor_scooter', false),
      h('div.section-title', { text: 'Paint shop' }),
      this.paintShop(() => { close(); this.store(); }),
      h('div.section-title', { text: 'Gems' }),
      gemPacks,
      h('div.section-title', { text: 'Exchange' }),
      exchange,
      h('p', { style: { fontSize: '13px', opacity: '0.7' }, text: 'Prototype store: purchases are simulated and no money is charged.' }),
    ]);
    g.analytics.log('iap_offer_shown', { product: 'store', trigger: 'store_button' });
  }

  /** Monetization off, the side rail's paint button opens the Paint Shop on its own (no store around it). */
  paintSheet(): void {
    let close: () => void = () => undefined;
    close = this.sheet('Paint Shop', 'paint', [
      h('p', { text: 'New liveries come with route levels; the rest are bought with gems you earn on the line.' }),
      this.paintShop(() => { close(); this.paintSheet(); }),
    ]);
  }

  /** Liveries: earned ones by reputation, premium ones for gems. Cosmetic only. */
  paintShop(refresh: () => void): HTMLElement {
    const g = this.game;
    const current = g.currentLivery();
    const following = g.data.cosmetics.livery === null;
    const card = (id: string | null, name: string, body: string, trim: string, action: HTMLElement): HTMLElement =>
      h(`div.livery${(id === null ? following : !following && current.id === id) ? '.on' : ''}` as 'div', {},
        h('div.mini', { style: { background: body } }, h('i', { style: { background: trim } })),
        h('b', { text: name }),
        action,
      );
    const earned = liveryFor(g.data.route.level);
    const cards = [card(null, 'Latest earned', earned.body, earned.trim,
      h('button.buy', { disabled: following, onclick: () => { g.chooseLivery(null); refresh(); } }, following ? 'Painted' : 'Paint'))];
    for (const l of LIVERIES) {
      const available = g.liveryAvailable(l);
      const painted = !following && current.id === l.id;
      let action: HTMLElement;
      if (available) action = h('button.buy', { disabled: painted, onclick: () => { g.chooseLivery(l.id); refresh(); } }, painted ? 'Painted' : 'Paint');
      else if (l.minLevel !== undefined) action = h('button.buy', { disabled: true }, `Level ${l.minLevel}`);
      else {
        // Gems v2 (§3): the gem liveries at 300–500 (`gems.liveries`, in the palette's order).
        const cost = g.econ.gems.liveries[LIVERIES.filter((x) => x.gems !== undefined).indexOf(l)] ?? l.gems ?? 0;
        action = this.ui.gemsUi.gemButton(cost, () => {
          if (!g.gems.spend(cost, `livery:${l.id}`, `livery:${l.id}`)) return;
          g.data.cosmetics.owned.push(l.id);
          g.analytics.log('iap_offer_purchased', { product: `livery:${l.id}`, currency: 'gems', amount: cost });
          g.chooseLivery(l.id);
          refresh();
        }, undefined, true);
      }
      cards.push(card(l.id, l.name, l.body, l.trim, action));
    }
    return h('div.liveries', {}, ...cards);
  }

  mockStore(product: ProductDef, priceLabel: string): Promise<boolean> {
    return new Promise((resolve) => {
      let answered = false;
      const close = this.sheet('Mock store', 'bag', [
        h('p.lead', { text: `${product.name}: ${product.description}` }),
        h('p', { text: `Price ${priceLabel}. This is a prototype: nothing is charged.` }),
        h('div.btn-row', {},
          h('button.btn', { onclick: () => { answered = true; close(); resolve(false); } }, 'Cancel'),
          h('button.btn.green', { onclick: () => { answered = true; close(); resolve(true); } }, 'Buy (mock)'),
        ),
      ], { center: true, onClose: () => { if (!answered) resolve(false); } });
    });
  }

  mockAd(kind: 'rewarded' | 'interstitial', placement: string, seconds: number): Promise<'completed' | 'skipped'> {
    return new Promise((resolve) => {
      let left = seconds;
      const count = h('div.count', { text: String(Math.ceil(left)) });
      const done = (result: 'completed' | 'skipped'): void => {
        window.clearInterval(timer);
        overlay.remove();
        resolve(result);
      };
      const overlay = h('div.mock-ad', { role: 'dialog', 'aria-label': 'Mock advertisement' },
        h('span.tag', { text: kind === 'rewarded' ? 'TEST AD' : 'MOCK AD' }),
        h('h2', { text: 'Your ad here' }),
        h('p', { text: `Placement: ${placement}` }),
        count,
        kind === 'rewarded' ? h('button.skip', { onclick: () => done('skipped') }, 'Close (no reward)') : null,
      );
      this.ui.root.appendChild(overlay);
      const timer = window.setInterval(() => {
        left -= 0.1;
        count.textContent = String(Math.max(0, Math.ceil(left)));
        if (left <= 0) done('completed');
      }, 100);
    });
  }

  // ─── The conductor (gems v2, §2) ─────────────────────────────────────────────

  /** Conductor levels the player can buy with the gems they have now (the menu's and HUD's badge). */
  affordableUpgrades(): number {
    const g = this.game;
    let n = 0;
    for (const key of ['speed', 'capacity', 'fareBonus'] as const) {
      const cost = g.gems.nextCost(key);
      if (cost !== null && cost <= g.wallet.get(g.gems.on ? 'gems' : 'cash')) n++;
    }
    return n;
  }

  /** The conductor's page: the shop's Conductor tab (levels, uniforms, liveries). */
  upgrades(): void {
    this.ui.gemsUi.shop('conductor');
  }

  /**
   * The wardrobe: outfits earned by route level, and uniforms bought with gems, each with its small bonus for as
   * long as it is owned (gems v2, §3; prices and bonuses in `gems.uniforms`).
   */
  wardrobe(refresh: () => void): HTMLElement {
    const g = this.game;
    const worn = g.player.outfit();
    const cards = OUTFITS.map((o) => {
      const uniform = g.econ.gems.uniforms.find((u) => u.id === o.id);
      const earned = o.minLevel !== undefined ? g.progression.level >= o.minLevel : g.data.cosmetics.outfits.includes(o.id);
      const portrait = h('canvas', { width: 120, height: 120 });
      drawConductorPortrait(portrait, o);
      let action: HTMLElement;
      if (worn.id === o.id) action = h('button.buy', { disabled: true }, 'Wearing');
      else if (earned) action = h('button.buy', { onclick: () => { g.data.cosmetics.outfit = o.id; g.save.markDirty(); g.audio.play('sparkle'); g.player.view.bounce(1); refresh(); } }, 'Wear');
      else if (o.minLevel !== undefined || !uniform) action = h('button.buy', { disabled: true }, `Level ${o.minLevel ?? 1}`);
      else {
        action = this.ui.gemsUi.gemButton(uniform.gems, () => {
          if (!g.gems.spend(uniform.gems, `uniform:${o.id}`, `outfit:${o.id}`)) return;
          g.data.cosmetics.outfits.push(o.id);
          g.data.cosmetics.outfit = o.id;
          g.save.markDirty();
          g.audio.play('unlock');
          g.analytics.log('iap_offer_purchased', { product: `outfit:${o.id}`, currency: 'gems', amount: uniform.gems });
          g.player.view.bounce(1);
          refresh();
        }, undefined, true);
      }
      return h(`div.livery${worn.id === o.id ? '.on' : ''}` as 'div', {}, portrait, h('b', { text: o.name }), uniform ? h('small.bonus', { text: uniform.words }) : null, action);
    });
    return h('div.liveries.outfits', {}, ...cards);
  }

  // ─── Album ──────────────────────────────────────────────────────────────────

  album(): void {
    const g = this.game;
    const have = new Set(g.data.meta.postcards);
    // Session 43: every card is a vintage stamp (`ui/postcard.ts`).
    const cards: { id: string; art: PostcardArt; text: PostcardText; blurb: string }[] = [
      ...STATIONS.map((s, i) => ({ id: s.id, art: s.postcard, blurb: s.blurb, text: { name: s.name, kicker: ACTIVE_ROUTE.name, number: i + 1, value: 10 + i * 5 } })),
    ];
    const grid = h('div.postcards', {}, ...cards.map((card) => {
      const canvas = h('canvas', {});
      if (!have.has(card.id)) {
        drawBlankStamp(canvas);
        return h('div.postcard.locked', {}, canvas);
      }
      paintPostcard(canvas, card.art, card.text);
      return h('button.postcard', { 'aria-label': card.text.name, onclick: () => this.postcard(card.art, card.text, card.blurb) }, canvas);
    }));
    // The Grand Departure: a postcard of every finished train (drawn again from its archive each time), and a
    // silhouetted slot for the train being built now.
    const lines: HTMLElement[] = [];
    for (const r of ROUTES) {
      const def = r.transition;
      if (!def) continue;
      if (have.has(linePostcardId(r.id))) {
        const canvas = h('canvas', {}) as HTMLCanvasElement;
        drawLinePostcard(canvas, def, g.data.routes[r.id] ?? null, r.name, 2);
        lines.push(h('button.line-card', { 'aria-label': r.name, onclick: () => { g.analytics.log('postcard_opened', {}); this.linePostcard(r.id); } }, canvas));
      } else if (r.id === ACTIVE_ROUTE.id) {
        lines.push(h('div.line-card.silhouette', {}, h('span', { text: `The ${r.name}: still to finish` })));
      }
    }
    const stationCount = cards.filter((c) => have.has(c.id)).length;
    this.sheet('Postcards', 'album', [
      lines.length ? h('div.section-title', { text: 'Your trains' }) : null,
      lines.length ? h('div.line-cards', {}, ...lines) : null,
      h('div.section-title', { text: 'Stations' }),
      h('p', { text: `${stationCount} of ${cards.length} collected. Every station has one.` }),
      grid,
    ]);
  }

  /** A finished train's postcard, large. */
  private linePostcard(routeId: string): void {
    const r = ROUTES.find((x) => x.id === routeId);
    if (!r?.transition) return;
    const canvas = h('canvas', {}) as HTMLCanvasElement;
    drawLinePostcard(canvas, r.transition, this.game.data.routes[routeId] ?? null, r.name, 3);
    this.sheet(r.name, 'album', [h('div.postcard-big.line', {}, canvas), h('p.postcard-blurb', { text: r.transition.postcard.caption })]);
  }

  /** One postcard, large, with its station's line. */
  private postcard(art: PostcardArt, text: PostcardText, blurb: string): void {
    const canvas = h('canvas', {});
    paintPostcard(canvas, art, text);
    this.sheet(text.name, 'album', [h('div.postcard-big', {}, canvas), h('p.postcard-blurb', { text: blurb })]);
  }

  // ─── Daily: calendar and quests ──────────────────────────────────────

  daily(): void {
    const g = this.game;
    const meta = g.meta;
    let close: () => void = () => undefined;
    const reopen = (): void => {
      close();
      this.daily();
    };
    const parts: (Node | null)[] = [];
    if (meta.loginUnlocked()) {
      const rewards = g.econ.daily.loginRewards;
      const next = meta.login.nextIndex;
      const canClaim = meta.canClaimLogin();
      parts.push(h('div.section-title', { text: 'Daily calendar' }));
      parts.push(h('div.calendar', {}, ...rewards.map((r, i) => {
        const done = i < next && !(!canClaim && i === next);
        const cls = i === next && canClaim ? '.today' : done || (!canClaim && i < next) ? '.done' : '';
        // Every day pays its gems (§5); the cash days add their Fares.
        const gems = g.econ.gems.sources.login[i % g.econ.gems.sources.login.length];
        return h(`div.day${cls}` as 'div', {}, `Day ${i + 1}`, icon('gem', 26), String(gems), r.cash ? h('small', {}, `+${formatNumber(r.cash)}`) : null);
      })));
      if (canClaim) {
        const gemCost = g.econ.rewarded.loginDouble.gemCost;
        parts.push(h('div.btn-row', {},
          h('button.btn.green', { onclick: () => { meta.claimLogin(false); g.audio.play('chest'); reopen(); } }, 'Claim'),
          !MONETIZATION_ENABLED ? null : h('button.btn.primary', {
            onclick: () => {
              close();
              void g.monetization.runRewarded('loginDouble', false, gemCost, () => { meta.claimLogin(true); g.audio.play('chest'); }).then((ok) => { if (!ok) meta.claimLogin(false); });
            },
          }, icon('ad', 22), '×2 Free'),
        ));
      }
    }
    if (meta.questsUnlocked()) {
      parts.push(h('div.section-title', { text: 'Today’s quests' }));
      meta.quests().forEach((q, i) => {
        const pct = Math.round((q.progress / q.target) * 100);
        parts.push(h('div.quest', {},
          icon('gem', 30),
          h('div.info', {}, `${q.label} ${q.progress}/${q.target}`, h('div.bar', {}, h('i', { style: { width: `${pct}%` } }))),
          h('button', { disabled: q.claimed || q.progress < q.target, onclick: () => { meta.claimQuest(i); reopen(); } }, q.claimed ? 'Done' : `+${g.econ.gems.sources.quest}`),
        ));
      });
    }
    close = this.sheet('Daily', 'calendar', parts);
  }

  // ─── Settings and developer tools ──────────────────────────────────────────

  /** The SFX volume (session 29): a slider, saved; a soft click plays at the new level as it is let go. */
  private volumeSlider(): HTMLElement {
    const g = this.game;
    const s = g.data.settings;
    const slider = h('input.volume', { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(s.sfxVolume * 100)), 'aria-label': 'Sound volume' }) as HTMLInputElement;
    slider.addEventListener('input', () => {
      s.sfxVolume = Number(slider.value) / 100;
      g.applySettings();
    });
    slider.addEventListener('change', () => {
      g.save.markDirty();
      g.audio.play('click');
    });
    return h('div.toggle.volume-row', {}, 'Volume', slider);
  }

  settings(): void {
    const g = this.game;
    const s = g.data.settings;
    let close: () => void = () => undefined;
    const toggle = (label: string, value: boolean, set: (v: boolean) => void): HTMLElement => {
      const sw = h(`button.switch${value ? '.on' : ''}` as 'button', { role: 'switch', 'aria-checked': String(value), 'aria-label': label });
      sw.addEventListener('click', () => {
        const next = !sw.classList.contains('on');
        sw.classList.toggle('on', next);
        sw.setAttribute('aria-checked', String(next));
        set(next);
        g.applySettings();
        g.save.markDirty();
        g.analytics.log('setting_changed', { setting: label, value: next ? 'on' : 'off' });
      });
      return h('div.toggle', {}, label, sw);
    };
    const confirmReset = h('div.btn-row', { hidden: true },
      h('button.btn', { onclick: () => { confirmReset.hidden = true; resetButton.hidden = false; } }, 'Keep playing'),
      h('button.btn.danger', { onclick: () => g.resetProgress() }, 'Erase progress'),
    );
    const resetButton = h('button.btn', { onclick: () => { resetButton.hidden = true; confirmReset.hidden = false; } }, 'Start over');
    let buildTaps = 0;
    close = this.sheet('Settings', 'gear', [
      toggle('Sound', s.sound, (v) => (s.sound = v)),
      // Session 29: one SFX volume slider (saved), the Sound switch above being the mute.
      this.volumeSlider(),
      // Session 28: no Music switch while the game has no music (`AUDIO.music.enabled`).
      AUDIO.music.enabled ? toggle('Music', s.music, (v) => (s.music = v)) : null,
      toggle('Vibration', s.haptics, (v) => (s.haptics = v)),
      this.qualityPicker(),
      s.devTools ? h('button.btn.primary', { onclick: () => { close(); this.devPanel(); } }, icon('wrench', 24), 'Open developer tools') : null,
      // §6: anything the store still holds (a payment that cleared later, a pack never delivered) is delivered now.
      // The packs are consumable, so this matters most for the permanent products to come.
      // Gems off: nothing is sold for real money, so nothing to restore.
      !g.econ.switches.gems ? null : h('button.btn', {
        onclick: async () => {
          const held = await g.purchases.restore();
          g.ui.toast(held > 0 ? `Restored ${held} purchase${held > 1 ? 's' : ''}` : 'Nothing to restore', 'check');
        },
      }, 'Restore purchases'),
      // "Ads and tracking": the consent choice again (the ad network's form where the region has one), or the policy.
      h('button.btn', { onclick: () => void this.privacy() }, 'Privacy'),
      resetButton,
      confirmReset,
      // Final build (owner: "a better more intuitive way to get into the debug option"; then "we'll remove it later but
      // for now we need it"): a plain Debug button in every build, the Google Play one included. `STORE_BUILD` hides it
      // there (session 85, owner: "the final aab… as clean as possible"): no button and no five taps in the Play build;
      // the test, god and preview builds keep both.
      STORE_BUILD ? null : h('button.btn.debug-open', { onclick: () => { close(); this.debugSheet(); } }, icon('wrench', 22), DEBUG_JUMP ? 'Debug (playing a debug train)' : 'Debug'),
      h('p', { style: { fontSize: '13px', opacity: '0.7' }, text: `Night Express · Session ${g.data.profile.sessionCount} · ${formatDuration(g.lifetimeSeconds())} played` }),
      h('p', {
        style: { fontSize: '12px', opacity: '0.55' },
        text: `Build ${ANALYTICS.build} · Analytics ${g.analyticsStatus}${DEBUG_JUMP ? ' · DEBUG' : ''}${SAFE_MODE ? ` · Safe mode (${SAFE_REASON})` : ''}`,
        onclick: () => {
          if (STORE_BUILD || ++buildTaps < DEBUG_TAPS) return;
          buildTaps = 0;
          close();
          this.debugSheet();
        },
      }),
    ]);
  }

  /**
   * Settings → Privacy: the consent choice again. With Google's form in the build (an AdMob id), MAX shows it where the
   * region has one; with the game's own card (the Play build today), the card, anywhere; otherwise the policy.
   * A choice made here applies to every ad from now on (refusals get non-personalised ads).
   */
  private async privacy(): Promise<void> {
    const g = this.game;
    g.analytics.log('setting_changed', { setting: 'Privacy', value: 'opened' });
    const max = g.ads instanceof MaxAdService ? g.ads : null;
    const st = max ? (max.status ?? (await max.refreshStatus())) : null;
    if (max && st?.consentFlow && (await max.showPrivacy())) return;
    if (max && st?.ownConsent) {
      this.consent(false, st.choice ?? '', (granted) => void max.setConsent(granted));
      return;
    }
    if (PRIVACY_POLICY_URL) {
      this.openPolicy();
      return;
    }
    g.ui.toast('No privacy choices to make here', 'check');
  }

  /** The privacy policy in the phone's browser (the app's web view opens no windows), or a new tab on the web. */
  openPolicy(): void {
    const max = this.game.ads instanceof MaxAdService ? this.game.ads : null;
    if (!PRIVACY_POLICY_URL) return;
    if (max) {
      void max.openUrl(PRIVACY_POLICY_URL).then((opened) => {
        if (!opened) window.open(PRIVACY_POLICY_URL, '_blank', 'noopener');
      });
      return;
    }
    window.open(PRIVACY_POLICY_URL, '_blank', 'noopener');
  }

  /**
   * The game's own consent card (Play Store compliance: no AdMob id, so no Google form). Shown once at the first
   * launch to a player where the GDPR applies, before any ad is requested (MAX waits for it), and from Settings →
   * Privacy to anyone. Both answers are one equal tap (no nudging), and either way the game plays the same: a "no"
   * still gets ads, just not personalised ones. `first`: the launch ask, which cannot be closed without an answer.
   */
  consent(first: boolean, current: string, choose: (granted: boolean) => void): void {
    const g = this.game;
    let close: () => void = () => undefined;
    const pick = (granted: boolean): void => {
      g.audio.play('click');
      g.analytics.log('setting_changed', { setting: 'Consent', value: granted ? 'allow' : 'deny' });
      choose(granted);
      close();
      if (!first) g.ui.toast(granted ? 'Personalised ads on' : 'Personalised ads off', 'check');
    };
    const now = current === 'granted' ? 'Right now: personalised ads.' : current === 'denied' ? 'Right now: ads that are not personalised.' : null;
    close = this.sheet('Your privacy', 'lock', [
      h('div.consent', {},
        h('p.consent-lead', { text: 'Night Express is free to play, paid for by ads.' }),
        h('p', { text: 'With your OK, our ad partner AppLovin and the companies it works with may use your phone\'s advertising ID to show you ads that suit you and to measure how they do.' }),
        h('p', { text: 'Say no and you still see ads, just not personalised ones. The game plays exactly the same either way.' }),
        now ? h('p.consent-now', { text: now }) : null,
        h('div.consent-buttons', {},
          h('button.btn.consent-yes', { onclick: () => pick(true) }, 'Allow'),
          h('button.btn.consent-no', { onclick: () => pick(false) }, 'Don\'t allow'),
        ),
        h('p.consent-foot', {},
          'You can change this any time in Settings, Privacy. ',
          PRIVACY_POLICY_URL ? h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); this.openPolicy(); } }, 'Privacy policy') : null,
        ),
      ),
    ], { closable: !first, center: true, className: 'consent-sheet', guardMs: first ? 600 : 0 });
  }

  /** Debug: the ad network's state, the forced-ad rules' last decisions, and analytics (keys masked). */
  private adsSheet(): void {
    const g = this.game;
    const max = g.ads instanceof MaxAdService ? g.ads : null;
    const mask = (key: string): string => (key ? `${key.slice(0, 4)}…${key.slice(-4)} (${key.length})` : 'none');
    const row = (k: string, v: string): HTMLElement => h('div.econ-row', {}, h('span.k', { text: k }), h('span.v', { text: v }));
    const statusBox = h('div.econ-list');
    const paint = (): void => {
      const st = max?.status;
      const e = g.econ.ads;
      const rows: HTMLElement[] = [
        row('Ad network', max ? 'AppLovin MAX' : g.ads.real ? 'test ads (?ads=mock)' : 'none (web: shadow decisions only)'),
        row('Forced ads', g.monetization.forcedAds ? (g.monetization.noForcedAds ? 'off (No Ads)' : 'on') : 'off'),
        row('Interstitial ready', String(g.ads.isInterstitialReady('departure'))),
        row('Rewarded ready', String(g.ads.isRewardedReady('payRest'))),
      ];
      if (st) {
        rows.push(row('MAX', `${st.configured ? (st.initialized ? 'initialised' : 'starting') : 'not configured'} · SDK ${st.sdkVersion ?? '?'}`));
        rows.push(row('Ad units', `interstitial ${st.interstitialUnit ? 'set' : 'MISSING'} · rewarded ${st.rewardedUnit ? 'set' : 'MISSING'}`));
        rows.push(row('Test mode', `${st.testMode ? 'on' : 'off'} · ${st.testDevices ?? 0} test device(s) in the build`));
        rows.push(row('Consent', `${st.consentFlow ? 'Google form (UMP)' : st.ownConsent ? `game's card · ${st.choice || 'not asked'}${st.waitingForConsent ? ' · MAX waiting' : ''}` : 'off'} · region ${st.geography ?? '?'} · ${st.consentSet ? (st.consent ? 'consented' : 'refused') : 'not set'}${st.debugGdpr ? ' · pretend EU' : ''}`));
      }
      rows.push(row('Departures (lifetime)', String(g.monetization.departures)));
      rows.push(row('Rules', `stops ${e.noAdStopsNewPlayer} · grace ${e.firstSessionGraceSeconds}/${e.sessionGraceSeconds}s · cooldown ${e.cooldownSeconds}s · after reward ${e.afterRewardedSeconds}s · cap ${e.maxPerSession || 'none'}`));
      for (const d of g.monetization.forcedLog.slice(-8).reverse()) {
        rows.push(row(`Departure ${d.departure} · ${formatDuration(d.life)}`, `${d.verdict}${d.result ? ` (${d.result})` : ''}${d.shadow ? ' · shadow' : ''}`));
      }
      rows.push(row('GameAnalytics', `${g.analyticsStatus} · build ${ANALYTICS.build}`));
      rows.push(row('Game key', mask(ANALYTICS.gameKey)));
      rows.push(row('Secret key', mask(ANALYTICS.secretKey)));
      rows.push(row('Events this session', String(g.analytics.total)));
      statusBox.replaceChildren(...rows);
    };
    paint();
    if (max) void max.refreshStatus().then(paint);
    const testRewards = testRewardAdsOn();
    const testSwitch = h(`button.switch${testRewards ? '.on' : ''}` as 'button', { role: 'switch', 'aria-checked': String(testRewards), 'aria-label': 'Test reward ads', disabled: STORE_BUILD });
    testSwitch.addEventListener('click', () => {
      try {
        localStorage.setItem(TEST_REWARD_ADS_KEY, testRewardAdsOn() ? '0' : '1');
      } catch {
        // No storage: nothing to switch.
      }
      testSwitch.classList.toggle('on', testRewardAdsOn());
    });
    const eu = !!max?.status?.debugGdpr;
    const euSwitch = h(`button.switch${eu ? '.on' : ''}` as 'button', { role: 'switch', 'aria-checked': String(eu), 'aria-label': 'Pretend EU', disabled: !max || STORE_BUILD });
    euSwitch.addEventListener('click', () => {
      const next = !euSwitch.classList.contains('on');
      euSwitch.classList.toggle('on', next);
      max?.setDebugConsentRegion(next);
      g.ui.toast('Restart the app to see the consent form', 'check');
    });
    this.sheet('Ads & analytics', 'wrench', [
      statusBox,
      h('div.debug-pair', {},
        h('button.btn.debug-go', { onclick: () => max?.showDebugger(), disabled: !max }, 'MAX debugger'),
        h('button.btn.debug-go', { onclick: () => void this.privacy() }, 'Privacy form'),
      ),
      h('div.debug-switch', {}, h('span', { text: 'Pretend EU for consent (restart)' }), euSwitch),
      h('div.debug-switch', {}, h('span', { text: STORE_BUILD ? 'Test reward ads (not in the Play build)' : 'Test reward ads (no network)' }), testSwitch),
      h('p.debug-note', { text: 'Every rule is a Remote Config key: ads.<name> (see Economy).' }),
    ]);
  }

  /**
   * The Debug sheet (Phase 1, redone for the final build: owner, "the debug menu itself should not be cluttered or
   * clipped"). Three cards, each a short list: build a train (route, carriages, tier, helpers, Open) on its own save,
   * the line switch, and tools. Every choice is a compact segmented row like Graphics in Settings, every action one
   * full-width button with a short label, so nothing is cut off from a 320 px phone up.
   */
  private debugSheet(): void {
    const current = DEBUG_JUMP;
    let route = current?.route ?? ACTIVE_ROUTE.id;
    const orderOf = (id: string): string[] => {
      const r = ROUTES.find((x) => x.id === id) ?? ACTIVE_ROUTE;
      return r.id === ACTIVE_ROUTE.id ? CARRIAGE_ORDER.map((t) => CARRIAGE_CATALOGUE[t].name) : r.carriageOrder.map((t) => CARRIAGE_CATALOGUE[t]?.name ?? t);
    };
    let carriages = Math.min(current?.carriages ?? orderOf(route).length, orderOf(route).length);
    let tier = current?.tier ?? 0;
    let staffed = current?.staffed ?? false;

    const segRow = <T,>(values: T[], label: (v: T) => string, get: () => T, set: (v: T) => void): { el: HTMLElement; paint: () => void } => {
      const el = h('div.segmented.debug-seg', { style: { gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` } });
      const buttons = values.map((v) => {
        const b = h('button.seg', { type: 'button' }, label(v)) as HTMLButtonElement;
        b.addEventListener('click', () => { set(v); paint(); });
        el.appendChild(b);
        return { v, b };
      });
      const paint = (): void => {
        for (const { v, b } of buttons) {
          b.classList.toggle('on', v === get());
          b.setAttribute('aria-pressed', String(v === get()));
        }
      };
      paint();
      return { el, paint };
    };
    const field = (label: string, control: HTMLElement): HTMLElement => h('div.debug-field', {}, h('span.debug-label', { text: label }), control);

    const listEl = h('p.debug-train');
    const carriageHolder = h('div');
    const buildCarriages = (): void => {
      const names = orderOf(route);
      carriages = Math.min(Math.max(1, carriages), names.length);
      const row = segRow(names.map((_, i) => i + 1), String, () => carriages, (v) => { carriages = v; showList(); });
      carriageHolder.replaceChildren(row.el);
    };
    const showList = (): void => { listEl.textContent = orderOf(route).slice(0, carriages).join(' · '); };
    buildCarriages();
    showList();
    const routeRow = segRow(ROUTES.map((r) => r.id), (id) => (ROUTES.find((r) => r.id === id)?.name ?? id).split(' ')[0], () => route, (v) => {
      if (v === route) return;
      route = v;
      carriages = orderOf(route).length;
      buildCarriages();
      showList();
    });
    const tierRow = segRow([0, 1, 2, 3], (v) => (v === 0 ? 'Broken' : String(v)), () => tier, (v) => (tier = v));
    const staffSwitch = h(`button.switch${staffed ? '.on' : ''}` as 'button', { role: 'switch', 'aria-checked': String(staffed), 'aria-label': 'Every helper hired' });
    staffSwitch.addEventListener('click', () => {
      staffed = !staffed;
      staffSwitch.classList.toggle('on', staffed);
      staffSwitch.setAttribute('aria-checked', String(staffed));
    });
    const classic = h(`button.switch${NEW_LOOK ? '' : '.on'}` as 'button', { role: 'switch', 'aria-checked': String(!NEW_LOOK), 'aria-label': 'Classic look' });
    // Safe mode (config/safeMode.ts): on by itself after a crash while loading; switched here for testing.
    const safe = h(`button.switch${SAFE_MODE ? '.on' : ''}` as 'button', { role: 'switch', 'aria-checked': String(SAFE_MODE), 'aria-label': 'Safe mode' });
    safe.addEventListener('click', () => setSafeMode(!SAFE_MODE));
    classic.addEventListener('click', () => setLook(NEW_LOOK ? 'classic' : 'new'));
    // §6: the test store (fake purchases) in every build but the Google Play one; off shows "store unavailable".
    const testOn = testStoreOn();
    const testStore = h(`button.switch${testOn && !STORE_BUILD ? '.on' : ''}` as 'button', { role: 'switch', 'aria-checked': String(testOn && !STORE_BUILD), 'aria-label': 'Test store', disabled: STORE_BUILD });
    testStore.addEventListener('click', () => { setTestStore(!testOn); location.reload(); });

    this.sheet('Debug', 'wrench', [
      h('div.debug-card', {},
        h('div.debug-card-title', { text: 'Build a train' }),
        field('Line', routeRow.el),
        field('Carriages', carriageHolder),
        listEl,
        field('Tier', tierRow.el),
        h('div.debug-switch', {}, h('span', { text: 'Every helper hired' }), staffSwitch),
        h('button.btn.primary.debug-go', { onclick: () => setDebugJump({ carriages, tier, staffed, ...(route !== ROUTES[0].id ? { route } : {}) }) }, 'Open this train'),
        current ? h('button.btn.debug-go', { onclick: () => setDebugJump(null) }, 'Back to my game') : null,
        h('p.debug-note', { text: 'Plays on its own save. Your own progress is never touched.' }),
      ),
      h('div.debug-card', {},
        h('div.debug-card-title', { text: 'Line switch' }),
        // Owner, 1 Dec ("keep it simple for the line switch mode to be played in debug mode"): one way in, the real one.
        // The finished Route 1 train at its last level pulls into the grand station a few seconds after loading, and the
        // switch plays exactly as for a player who got there, on to the Riviera (on the debug save). The previews that
        // played it mid-ride over a moving countryside are gone from the sheet (`?transition=play` still works).
        h('button.btn.primary.debug-go', { onclick: () => setDebugJump({ carriages: 99, tier: 3, staffed: true, end: true, route: ROUTES[0].id }) }, 'Play the line switch'),
        h('p.debug-note', { text: 'Opens at the grand station on its own save.' }),
      ),
      h('div.debug-card', {},
        h('div.debug-card-title', { text: 'Tools' }),
        h('button.btn.debug-go', { onclick: () => { this.closeAllSheets(); this.devPanel(); } }, 'Developer tools'),
        h('div.debug-pair', {},
          h('button.btn.debug-go', { onclick: () => this.economySheet() }, 'Economy'),
          h('button.btn.debug-go', { onclick: () => this.carryOverSheet() }, 'Carry-over'),
        ),
        h('button.btn.debug-go', { onclick: () => this.adsSheet() }, 'Ads & analytics'),
        h('div.debug-switch', {}, h('span', { text: 'Classic look (reloads)' }), classic),
        h('div.debug-switch', {}, h('span', { text: 'Safe mode (reloads)' }), safe),
        h('div.debug-switch', {}, h('span', { text: STORE_BUILD ? 'Test store (not in the Play build)' : 'Test store (reloads)' }), testStore),
        h('div.debug-pair', {},
          h('button.btn.debug-go', { onclick: () => { this.game.wallet.add('gems', 1000, 'dev'); } }, '+1,000 gems'),
          h('button.btn.debug-go', { onclick: () => { this.game.gems.resetAdCaps(); this.game.ui.toast('Ad caps reset', 'ad'); } }, 'Reset ad caps'),
        ),
      ),
    ], { guardMs: DEBUG_GUARD_MS });
  }

  /**
   * Phase 3: every pacing value in force and where it came from: the route's economy (config/routes.ts), a GameAnalytics
   * Remote Config applied at start-up, or one fetched this session (applied live; prices take it from the next launch).
   */
  private economySheet(): void {
    const g = this.game;
    const rows: [string, unknown][] = [];
    const walk = (prefix: string, value: unknown): void => {
      if (Array.isArray(value)) value.forEach((v, i) => walk(`${prefix}.${i}`, v));
      else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(`${prefix}.${k}`, v);
      else rows.push([prefix, value]);
    };
    const e = g.econ;
    walk('route', e.route);
    for (const k of ['moveSpeed', 'speedCap', 'maxDashMultiplier'] as const) rows.push([`player.${k}`, e.player[k]]);
    rows.push(['player.shoes.perLevel', e.player.shoes.perLevel]);
    walk('priceScale', e.priceScale);
    walk('priceCurve', e.priceCurve);
    walk('progression.levelThresholds', e.progression.levelThresholds);
    walk('progression.levelCash', e.progression.levelCash);
    for (const k of ['baseFare', 'alightTip', 'luggageTip', 'requestTip', 'bathroomTip', 'stationBonusCash'] as const) rows.push([`money.${k}`, e.money[k]]);
    for (const k of ['efficiency', 'capSeconds'] as const) rows.push([`offline.${k}`, e.offline[k]]);
    rows.push(['station.kiosk.offlinePerMinute', e.station.kiosk.offlinePerMinute]);
    walk('conductor', e.conductor);
    // "Ads and tracking": every ad rule and reward-ad cap and size, with where it came from.
    walk('ads', e.ads);
    walk('gems.ads', e.gems.ads);
    for (const [role, v] of Object.entries(e.staff)) if (v && typeof v === 'object' && 'speed' in v) rows.push([`staff.${role}.speed`, (v as { speed: number }).speed]);
    const fetched = new Set(Object.keys(g.remoteFetched).map((k) => k.split('__').join('.')));
    const atStart = new Set(g.remoteApplied);
    const source = (path: string): string => (fetched.has(path) ? (atStart.has(path) ? 'remote' : 'remote · next launch') : atStart.has(path) ? 'remote (cached)' : 'local');
    const remoteCount = rows.filter(([p]) => source(p) !== 'local').length;
    this.sheet('Economy', 'wrench', [
      h('p', { style: { fontSize: '12px', opacity: '0.7' }, text: `Route: ${g.data.route.id} · ${rows.length} values · ${remoteCount} from GameAnalytics Remote Configs (${g.analyticsStatus})` }),
      h('div.econ-list', {}, ...rows.map(([path, value]) => {
        const src = source(path);
        return h(`div.econ-row${src === 'local' ? '' : '.remote'}` as 'div', {}, h('span.k', { text: path }), h('span.v', { text: String(value) }), h('span.s', { text: src }));
      })),
    ]);
  }

  /** Phase 3: a dry run of the carry-over to the next route (nothing is changed): what would be kept and reset. */
  private carryOverSheet(): void {
    const g = this.game;
    const { data, kept, cashLeft } = carryOver(g.data, 'next-route', Date.now());
    const line = (k: string, v: string): HTMLElement => h('div.econ-row', {}, h('span.k', { text: k }), h('span.v', { text: v }));
    this.sheet('Carry-over', 'wrench', [
      h('p', { style: { fontSize: '12px', opacity: '0.7' }, text: 'A dry run: what finishing this route would carry to the next one. Nothing is changed.' }),
      h('div.section-title', { text: 'Kept' }),
      line('Gems', String(kept.gems)),
      line('Conductor', `speed ${kept.conductor.speed}, carry ${kept.conductor.capacity}, fares ${kept.conductor.fareBonus}`),
      line('Postcards', String(data.meta.postcards.length)),
      h('div.section-title', { text: 'Reset' }),
      line('Cash', `${Math.floor(cashLeft)} → ${data.wallet.cash}`),
      line('Carriages', `${g.data.route.carriages.length} → ${data.route.carriages.length}`),
      line('Unlocks (shoes too)', `${g.data.route.unlocked.length} → ${data.route.unlocked.length}`),
      line('Staff', `${Object.keys(g.data.staff).length} → ${Object.keys(data.staff).length}`),
      line('Route level', `${g.data.route.level} → ${data.route.level}`),
      line('Station upgrades', `${(g.data.station.owned[g.data.route.id] ?? []).length} → ${(data.station.owned['next-route'] ?? []).length}`),
    ]);
  }

  /** Graphics: Auto (the device's best, stepping down if it struggles) or a fixed tier. */
  private qualityPicker(): HTMLElement {
    const g = this.game;
    const s = g.data.settings;
    const options: { value: typeof s.quality; label: string }[] = [
      { value: 'auto', label: 'Auto' },
      ...QUALITY_TIERS.map((t) => ({ value: t, label: VISUALS.quality.tiers[t].label })),
    ];
    const note = h('span.quality-now', { text: s.quality === 'auto' ? g.stage.tierLabel : '' });
    const buttons = options.map((o) => {
      const b = h(`button.seg${s.quality === o.value ? '.on' : ''}` as 'button', { 'aria-pressed': String(s.quality === o.value) }, o.label);
      b.addEventListener('click', () => {
        s.quality = o.value;
        g.stage.setQuality(o.value, s.qualityAuto);
        g.analytics.log('setting_changed', { setting: 'Graphics', value: o.value });
        g.save.markDirty();
        for (const other of buttons) {
          other.classList.toggle('on', other === b);
          other.setAttribute('aria-pressed', String(other === b));
        }
        note.textContent = o.value === 'auto' ? g.stage.tierLabel : '';
      });
      return b;
    });
    return h('div.toggle.quality', {}, h('span', {}, 'Graphics ', note), h('div.segmented', {}, ...buttons));
  }

  devPanel(): void {
    const g = this.game;
    const mockAds = g.ads instanceof MockAdService ? g.ads : null;
    let close: () => void = () => undefined;
    const stats = h('div.stat');
    const logEl = h('div.log');
    const refresh = (): void => {
      const j = g.journey;
      stats.textContent = [
        `${Math.round(g.stage.smoothedFps)} fps · ${g.stage.drawCalls} draw calls · ${g.stage.tierLabel}`,
        `Lifetime ${formatDuration(g.lifetimeSeconds())} · session ${g.data.profile.sessionCount}`,
        `Phase ${j.phase} (${Math.ceil(j.timeLeft)}s left) · stop #${j.stopSerial} · legs ${j.legsCompleted}`,
        `Last interstitial check: ${g.monetization.lastVerdict}`,
        `Guests ${g.guests.list.length} · queue ${g.guests.queue.length} · staff ${g.staff.members.length} · save ${g.save.outcome}`,
      ].join('\n');
      stats.style.whiteSpace = 'pre-line';
      const events = (g.analytics as unknown as { history: { event: string; params: Record<string, unknown> }[] }).history.slice(-18).reverse();
      logEl.textContent = events.map((e) => `${e.event} ${JSON.stringify(e.params)}`).join('\n');
    };
    refresh();
    const timer = window.setInterval(refresh, 500);
    const b = (label: string, fn: () => void, cls = ''): HTMLButtonElement => h(`button.btn${cls}` as 'button', { onclick: () => { fn(); refresh(); } }, label);
    const timeSlider = h('input', { type: 'range', min: '0', max: '100', value: '-1', 'aria-label': 'Time of day' }) as HTMLInputElement;
    timeSlider.addEventListener('input', () => g.setTimeOfDay(Number(timeSlider.value) / 100));
    close = this.sheet('Dev tools', 'wrench', [
      stats,
      h('div.section-title', { text: 'Time' }),
      h('div.grid-3', {},
        b('×1', () => (g.timeScale = 1)), b('×3', () => (g.timeScale = 3)), b('×8', () => (g.timeScale = 8)),
        b('Next station', () => g.devSkipToStation()), b('Day cycle', () => g.setTimeOfDay(null)), b('Night', () => g.setTimeOfDay(0.8)),
        b('Live stats', () => g.setPerfOverlay(!g.perfOverlayOn)),
      ),
      h('label', { style: { fontSize: '13px', fontWeight: '700' } }, 'Time of day', timeSlider),
      h('div.section-title', { text: 'Economy' }),
      h('div.grid-3', {},
        b('+500 fares', () => g.wallet.add('cash', 500, 'dev')), b('+100 gems', () => g.wallet.add('gems', 100, 'dev')), b('+1,000 gems', () => g.wallet.add('gems', 1000, 'dev')),
        b('+50 stars', () => g.devAddStars(50)), b('Fund next tile', () => g.devCompleteNextTile()), b('Press moment now', () => { close(); g.press.flushPending(); }),
      ),
      h('div.section-title', { text: 'Recording' }),
      h('div.grid-3', {},
        b(g.creativeMode ? 'Creative off' : 'Creative on', () => {
          g.creativeMode = !g.creativeMode;
          g.guidance.enabled = !g.creativeMode;
          g.coach.enabled = !g.creativeMode;
          g.ui.setHidden(g.creativeMode);
          if (g.creativeMode) {
            close();
            this.creativeExit();
          }
        }, '.primary'),
        b('Zoom out', () => g.stage.rig.setZoom(1.35)), b('Zoom in', () => g.stage.rig.setZoom(0.85)),
      ),
      h('div.section-title', { text: 'Mock services' }),
      h('div.grid-3', {},
        mockAds ? b(mockAds.simulateNoFill ? 'Ads: no fill' : 'Ads: fill', () => (mockAds.simulateNoFill = !mockAds.simulateNoFill)) : null,
        b(g.iap.simulateFailure ? 'IAP: fail' : 'IAP: ok', () => (g.iap.simulateFailure = !g.iap.simulateFailure)),
        b('Clear purchases', () => g.iap.clearOwned()),
      ),
      h('div.section-title', { text: 'Analytics (latest first)' }),
      logEl,
    ], { onClose: () => window.clearInterval(timer), className: 'dev' });
  }

  private creativeExit(): void {
    const g = this.game;
    const btn = h('button.btn.creative-exit', {
      onclick: () => {
        g.creativeMode = false;
        g.guidance.enabled = true;
        g.coach.enabled = true;
        g.ui.setHidden(false);
        btn.remove();
      },
    }, 'Exit creative');
    this.ui.root.appendChild(btn);
  }
}

/** What reaching a route level brings besides the reward: features, a new livery, the press. */
/** What a level opens, each with its icon, in the fewest words (the level-up card's tiles). */
export function levelPerkItems(level: number): { icon: IconName; text: string }[] {
  const items: { icon: IconName; text: string }[] = [];
  // Session 30: the come-back hooks (calendar, quests, the chest) open at level 2 with the conductor's upgrades.
  const features: Record<number, { icon: IconName; text: string }[]> = {
    2: [{ icon: 'conductor', text: 'Conductor upgrades' }, ...(ECONOMY.chest.enabled ? [{ icon: 'chest' as IconName, text: 'Daily chest' }] : []), ...(ECONOMY.switches.dailyRewards ? [{ icon: 'calendar' as IconName, text: 'Daily rewards' }] : [])],
  };
  if (features[level]) items.push(...features[level]);
  if (!MONETIZATION_ENABLED && !ECONOMY.journey.heldStops && level === ECONOMY.perks.holdTrainLevel) items.push({ icon: 'hold', text: 'Hold the train' });
  if (!MONETIZATION_ENABLED && level === ECONOMY.perks.scooterLevel) items.push({ icon: 'scooter', text: `Scooter ${Math.round(ECONOMY.perks.scooterSeconds / 60)} min` });
  const cls = CLASSES.find((c) => c.level === level && c.tier > 0);
  if (cls) items.push({ icon: cls.icon, text: cls.name });
  const livery = LIVERIES.find((l) => l.minLevel === level);
  if (livery && level > 1) items.push({ icon: 'paint', text: livery.name });
  const outfit = OUTFITS.find((o) => o.minLevel === level);
  if (outfit && level > 1 && ECONOMY.switches.skins) items.push({ icon: 'conductor', text: outfit.name });
  if (ECONOMY.switches.gazette && INTERVIEWS.some((i) => i.level === level)) items.push({ icon: 'mic', text: 'Interview' });
  return items.slice(0, 4);
}

export function levelPerks(level: number): string[] {
  const perks: string[] = [];
  const features: Record<number, string> = {
    2: !ECONOMY.switches.dailyRewards ? 'Conductor upgrades' : ECONOMY.chest.enabled ? 'Conductor upgrades, the daily calendar and quests, and the Station Master\'s Chest' : 'Conductor upgrades, the daily calendar and quests',
  };
  if (features[level]) perks.push(features[level]);
  // Monetization off: what used to be an ad or a purchase is a level's reward (config: perks).
  if (!MONETIZATION_ENABLED && !ECONOMY.journey.heldStops && level === ECONOMY.perks.holdTrainLevel) perks.push('Hold the train at last call');
  if (!MONETIZATION_ENABLED && level === ECONOMY.perks.scooterLevel) perks.push(`The Conductor's Scooter for ${Math.round(ECONOMY.perks.scooterSeconds / 60)} minutes`);
  // A new carriage class to upgrade to (Basic is where every carriage starts).
  const cls = CLASSES.find((c) => c.level === level && c.tier > 0);
  if (cls) perks.push(`${cls.name} carriages`);
  const livery = LIVERIES.find((l) => l.minLevel === level);
  if (livery && level > 1) perks.push(`New livery: ${livery.name}`);
  const outfit = OUTFITS.find((o) => o.minLevel === level);
  if (outfit && level > 1 && ECONOMY.switches.skins) perks.push(`New outfit: ${outfit.name}`);
  if (ECONOMY.switches.gazette && INTERVIEWS.some((i) => i.level === level)) perks.push('A Rails Tonight interview');
  return perks;
}

/** The wardrobe card: a head-and-shoulders portrait of the conductor in the outfit. */
function drawConductorPortrait(canvas: HTMLCanvasElement, o: OutfitDef): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  ctx.fillStyle = '#F4ECDB';
  ctx.fillRect(0, 0, w, w);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#2A2433';
  // Coat.
  ctx.fillStyle = o.body;
  ctx.beginPath();
  ctx.moveTo(18, 120);
  ctx.quadraticCurveTo(22, 78, 60, 76);
  ctx.quadraticCurveTo(98, 78, 102, 120);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = o.accent;
  for (const y of [92, 106]) {
    ctx.beginPath();
    ctx.arc(60, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Head, moustache.
  ctx.fillStyle = '#F1C7A5';
  ctx.beginPath();
  ctx.arc(60, 56, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2A2433';
  for (const x of [52, 68]) {
    ctx.beginPath();
    ctx.arc(x, 55, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#4A3426';
  ctx.beginPath();
  ctx.ellipse(55, 65, 6, 2.6, 0.2, 0, Math.PI * 2);
  ctx.ellipse(65, 65, 6, 2.6, -0.2, 0, Math.PI * 2);
  ctx.fill();
  // Hat.
  if (o.hat === 'boater') {
    ctx.fillStyle = o.hatColor;
    ctx.beginPath();
    ctx.ellipse(60, 38, 34, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(42, 22, 36, 16);
    ctx.strokeRect(42, 22, 36, 16);
    ctx.fillStyle = o.bandColor;
    ctx.fillRect(42, 31, 36, 6);
  } else {
    ctx.fillStyle = o.hatColor;
    ctx.beginPath();
    ctx.moveTo(34, 40);
    ctx.quadraticCurveTo(36, 18, 60, 17);
    ctx.quadraticCurveTo(84, 18, 86, 40);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = o.bandColor;
    ctx.fillRect(34, 36, 52, 7);
    ctx.fillStyle = '#E2B653';
    ctx.beginPath();
    ctx.arc(60, 28, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}
