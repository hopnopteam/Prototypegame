/**
 * Gems v2 on screen (owner's "In-app purchases, part 1", §7 and §8.3): the "+" on the gem counter, the shop with its
 * three tabs (Gems, Boosts, Conductor), the "not enough gems" sheet, the one button style for a gem price, the
 * watch-or-pay pair (a big green FREE ad button and a smaller gem button, in that order everywhere), the "pay the rest"
 * bubble over the tile the conductor stands on, the tile's own gem button, the mail train, running boosts on the HUD
 * and the doubles on the level-up, return and stop screens. Everything here exists only while `GEMS_V2` is on.
 */
import type { BoostId, ConductorTrack } from '../config/gems';
import { formatClock, formatNumber } from '../core/math';
import { nextLevelWords, smallestCovering } from '../sim/gems';
import type { AdSpotId } from '../gameplay/Gems';
import type { PurchaseOutcome } from '../services/billing';
import { h, icon } from './dom';
import { drawUi3d } from './iconImages';
import type { IconName } from './icons';
import type { Ui } from './Ui';

export type ShopTab = 'gems' | 'boosts' | 'conductor';

/** Each pack's picture grows with it: [icon, x %, y %, size px] laid over one another, back to front. */
const PACK_ART: Record<string, [IconName, number, number, number][]> = {
  gems_200: [['gem', 50, 52, 46]],
  gems_600: [['gem', 32, 60, 36], ['gem', 68, 60, 36], ['gem', 50, 42, 42]],
  gems_950: [['gem', 26, 64, 32], ['gem', 74, 64, 32], ['gem', 38, 44, 36], ['gem', 62, 44, 36], ['gem', 50, 62, 40]],
  gems_1400: [['bag', 50, 50, 64], ['gem', 30, 72, 30], ['gem', 70, 72, 30]],
  gems_3200: [['bag', 40, 50, 66], ['gem', 72, 44, 32], ['gem', 76, 70, 34], ['gem', 22, 74, 30]],
  gems_5500: [['crate', 50, 56, 66], ['gem', 34, 26, 30], ['gem', 66, 26, 30], ['gem', 50, 18, 34]],
  gems_9500: [['chest', 50, 56, 72], ['gem', 28, 30, 28], ['gem', 72, 30, 28], ['gem', 50, 20, 34]],
  gems_20000: [['chest', 50, 58, 76], ['crown', 50, 16, 34], ['gem', 22, 34, 28], ['gem', 78, 34, 28], ['gem', 36, 26, 24], ['gem', 64, 26, 24]],
};

const BOOSTS: { id: BoostId; icon: IconName; name: string; line: (minutes: number) => string }[] = [
  { id: 'staff', icon: 'person', name: 'Busy staff', line: (m) => `Staff work twice as fast for ${m} minutes` },
  { id: 'speed', icon: 'skate', name: 'Roller skates', line: (m) => `Walk 20% faster for ${m} minutes` },
  { id: 'carry', icon: 'box', name: 'Big tray', line: (m) => `Carry twice as much for ${m} minutes` },
  { id: 'fares', icon: 'double', name: 'Double fares', line: (m) => `Every fare doubled for ${m} minutes` },
];

const TRACKS: { id: ConductorTrack; icon: IconName; name: string }[] = [
  { id: 'speed', icon: 'shoe', name: 'Quick feet' },
  { id: 'fareBonus', icon: 'ticket', name: 'Better fares' },
  { id: 'capacity', icon: 'box', name: 'Strong arms' },
];

/** "for …" on the not-enough sheet: the spend's id (`Gems.spend`'s `what`, or a reward spot) in words. */
function spendWords(what: string, boost: (id: string) => string | undefined, track: (id: string) => string | undefined): string {
  const [kind, id = ''] = what.split(':');
  switch (kind) {
    case 'conductor': return track(id) ?? 'a conductor level';
    case 'boost': return boost(id) ?? 'a boost';
    case 'payRest': return 'finishing this';
    case 'instant': return 'cash now';
    case 'offline': return id ? 'a longer night shift' : 'double takings';
    case 'eventReroll': return 'a special stop';
    case 'livery': return 'a livery';
    case 'uniform': return 'a uniform';
    case 'mailTrain': return 'the mail parcel';
    case 'callVip': return 'a VIP';
    case 'hireSkip': return 'this hire';
    case 'levelUp': return 'the double';
    default: return '';
  }
}

export class GemsUi {
  /** The bubble over the tile the conductor stands on: "pay the rest", or the tile's own gem button. */
  readonly bubble: HTMLElement;
  readonly mailTrain: HTMLButtonElement;
  private bubbleKey = '';
  /** The tile a pay-the-rest offer was last counted for (one "offered" a showing). */
  private offeredFor = '';
  private mailKey = '';

  constructor(private readonly ui: Ui) {
    this.bubble = h('div.gem-bubble', { hidden: true });
    const ring = h('i.mt-ring');
    this.mailTrain = h('button.mail-train', { hidden: true, 'aria-label': 'The mail train: a parcel of cash', onclick: () => this.mailCard() }, ring, icon('carriage', 40));
  }

  private get game() {
    return this.ui.game;
  }

  /** The "+" on the HUD gem counter: tapping it opens the shop. */
  plusButton(): HTMLElement | null {
    return h('button.gem-plus', { 'aria-label': 'Get gems', onclick: (e: Event) => { e.stopPropagation(); this.game.audio.play('click'); this.shop('gems'); } }, '+');
  }

  // ─── One price style, one pair ────────────────────────────────────────────

  /**
   * A gem price: the gem icon and the number, the same button everywhere (§7). `onTap` does the buying (through
   * `Gems.spend`, which opens "not enough gems" when short). A price of `confirmFrom` or more asks first, when the
   * player can pay it; anything smaller is one tap.
   */
  gemButton(cost: number, onTap: () => void, label?: string, small = false, what = ''): HTMLButtonElement {
    return h(`button.gem-btn${small ? '.small' : ''}` as 'button', {
      'aria-label': `${label ? `${label} for ` : ''}${cost} gems`,
      onclick: (e: Event) => {
        e.stopPropagation();
        const g = this.game;
        g.audio.play('click');
        if (cost >= g.econ.gems.confirmFrom && g.wallet.get('gems') >= cost) this.confirm(cost, what || label || 'this', onTap);
        else onTap();
      },
    }, label ? h('span.gb-word', { text: label }) : null, icon('gem', small ? 18 : 22), h('b', { text: formatNumber(cost) }));
  }

  /** A Fares price (gems switched off): green when it can be paid, greyed when not. */
  cashButton(cost: number, onTap: () => void, label = ''): HTMLButtonElement {
    const g = this.game;
    return h(`button.gem-btn.cash-btn${g.wallet.get('cash') >= cost ? '' : '.short'}` as 'button', {
      'aria-label': `${label ? `${label} for ` : ''}${cost} Fares`,
      onclick: (e: Event) => { e.stopPropagation(); g.audio.play('click'); onTap(); },
    }, icon('cash', 22), h('b', { text: formatNumber(cost) }));
  }

  /** §7: a spend of 100 gems or more is confirmed once. */
  private confirm(cost: number, what: string, onYes: () => void): void {
    let close: () => void = () => undefined;
    close = this.ui.screens.sheet('Spend gems?', 'gem', [
      h('div.ne-short', {}, h('b', {}, icon('gem', 30), formatNumber(cost)), h('span', { text: `for ${what}` })),
      h('div.btn-row', {},
        h('button.btn', { onclick: () => close() }, 'Not now'),
        h('button.btn.green', { onclick: () => { close(); onYes(); } }, 'Spend'),
      ),
    ], { center: true, className: 'ne-sheet' });
  }

  /** The watch-or-pay pair (§8.3): the green FREE ad button first and bigger, the gem button beside it. */
  pair(spot: AdSpotId, gems: number, onAd: () => void, onGems: () => void, adNote?: string, gemNote?: string): HTMLElement {
    // Never a button that does nothing (§8): no ad ready (or the day's cap reached), only the gem price.
    const adReady = this.game.gems.adReady(spot);
    // Gems off (config `switches.gems`): the ad alone; with none loaded a quiet note says so.
    if (!this.game.gems.on) {
      return h('div.ad-pair.ad-only', {},
        // Session 85: with nothing to pay instead, "Free" said nothing the button did not; it reads "Watch ad" alone.
        adReady ? h('button.ad-free', { 'aria-label': 'Watch an ad, free', onclick: (e: Event) => { e.stopPropagation(); onAd(); } },
          icon('ad', 24), h('span.af-words', {}, h('b', { text: 'Watch ad' }), adNote ? h('small', { text: adNote }) : null))
          : h('span.ad-wait', { text: 'No ad right now' }));
    }
    const gemBtn = this.gemButton(gems, onGems);
    if (gemNote) {
      // The gem side buys something different (a longer boost): it says so under its price.
      const main = h('span.gb-main', {}, ...Array.from(gemBtn.childNodes));
      gemBtn.classList.add('noted');
      gemBtn.replaceChildren(main, h('small.gb-note', { text: gemNote }));
    }
    return h('div.ad-pair', {},
      adReady ? h('button.ad-free', { 'aria-label': 'Watch an ad, free', onclick: (e: Event) => { e.stopPropagation(); onAd(); } },
        icon('ad', 24), h('span.af-words', {}, h('b', { text: 'Free' }), h('small', { text: adNote ? `Watch ad · ${adNote}` : 'Watch ad' }))) : null,
      gemBtn,
    );
  }

  /**
   * A double on a screen the player already sees (§8.3): both amounts side by side, Collect under the smaller and the
   * pair under the bigger.
   */
  doubles(now: Node, doubled: Node, spot: AdSpotId, gems: number, pick: (choice: 'none' | 'ad' | 'gems') => void, collectWord = 'Collect'): HTMLElement {
    this.game.gems.offered(spot);
    // One 2×2 grid (owner: "completely misaligned"): the two amounts share a row, so they are the same height, and the
    // buttons share the row under them, each under its own amount. With no ad loaded the gem button fills its column.
    const pair = this.pair(spot, gems, () => pick('ad'), () => pick('gems'));
    const solo = !pair.querySelector('.ad-free');
    if (!this.game.gems.on) {
      // Gems off: with no ad loaded, Collect alone (the ad column is left out, not shown empty).
      if (solo) return h('div.doubles.single', {}, h('div.db-amt.big', {}, now), h('button.btn.db-collect', { onclick: (e: Event) => { e.stopPropagation(); pick('none'); } }, collectWord));
    } else if (solo) {
      pair.classList.add('solo');
      pair.querySelector('.gem-btn')?.prepend(h('span.gb-word', { text: '×2' }));
    }
    return h('div.doubles', {},
      h('div.db-amt', {}, now),
      h('div.db-amt.big', {}, doubled),
      h('button.btn.db-collect', { onclick: (e: Event) => { e.stopPropagation(); pick('none'); } }, collectWord),
      h('div.db-act.big', {}, pair),
    );
  }

  // ─── The shop ─────────────────────────────────────────────────────────────

  shop(tab: ShopTab = 'gems', from = 'hud'): void {
    const g = this.game;
    // Gems off (config `switches.gems`): no Gems tab and no gem balance; the shop is boosts and the conductor.
    let current: ShopTab = !g.gems.on && tab === 'gems' ? 'boosts' : tab;
    const tabList = ([['gems', 'gem', 'Gems'], ['boosts', 'bolt', 'Boosts'], ['conductor', 'conductor', 'Conductor']] as const).filter(([id]) => g.gems.on || id !== 'gems');
    const balance = g.gems.on
      ? h('div.shop-balance', {}, icon('gem', 26), h('b', { text: formatNumber(g.wallet.get('gems')) }))
      : h('div.shop-balance', {}, icon('cash', 26), h('b', { text: formatNumber(g.wallet.get('cash')) }));
    const body = h('div.shop-body');
    const tabs = h(`div.shop-tabs${tabList.length === 2 ? '.two' : ''}` as 'div', { role: 'tablist' });
    const draw = (): void => {
      tabs.replaceChildren(...tabList.map(([id, ic, word]) =>
        h(`button.shop-tab${id === current ? '.on' : ''}` as 'button', { role: 'tab', 'aria-selected': String(id === current), onclick: () => { current = id; g.audio.play('click'); draw(); } }, icon(ic, 24), h('span', { text: word }))));
      body.replaceChildren(...(current === 'gems' ? this.gemsTab(draw) : current === 'boosts' ? this.boostsTab(draw) : this.conductorTab(draw)));
      (balance.lastChild as HTMLElement).textContent = formatNumber(g.wallet.get(g.gems.on ? 'gems' : 'cash'));
    };
    draw();
    // Prices come from the store; a shop opened before it answered redraws once it has.
    if (!g.purchases.loaded) void g.purchases.refresh().then(() => { if (current === 'gems') draw(); });
    this.ui.screens.sheet('Shop', 'bag', [balance, tabs, body], { className: 'shop-sheet' });
    g.analytics.log('shop_opened', { from: `${from}:${tab}` });
  }

  private gemsTab(redraw: () => void): HTMLElement[] {
    const g = this.game;
    const packs = g.econ.gems.packs.map((p) =>
      h(`div.pack${p.badge ? `.${p.badge}` : ''}` as 'div', {},
        p.badge ? h('span.pack-badge', { text: p.badge === 'best' ? 'Best value' : 'Popular' }) : null,
        this.packArt(p.id),
        h('span.pack-name', { text: p.name }),
        h('div.pack-gems', {}, icon('gem', 22), h('b', { text: formatNumber(p.gems) })),
        (() => {
          const price = this.priceLabel(p.id);
          return h('button.pack-buy', { disabled: !price || price === '…', onclick: () => this.buyPack(p.id, 'shop', redraw) }, h('span', { text: price ?? 'Unavailable' }));
        })(),
      ));
    const cash = g.econ.gems.instantCash.map((c, i) =>
      h('div.shop-row', {},
        icon('cash', 40),
        h('div.sr-text', {}, h('b', { text: `+${formatNumber(g.gems.instantCashAmount(i))} Fares` }), h('span', { text: `${c.minutes} minutes of your takings` })),
        this.gemButton(c.gems, () => { if (g.gems.buyCash(i)) redraw(); }),
      ));
    return [h('div.pack-grid', {}, ...packs), h('div.section-title', { text: 'Cash now' }), ...cash];
  }

  private boostsTab(redraw: () => void): HTMLElement[] {
    const g = this.game;
    const cfg = g.econ.gems;
    const rows = BOOSTS.map((b) => {
      const def = cfg.boosts[b.id];
      const left = g.gems.boostLeft(b.id);
      return h(`div.shop-row.boost-row${left > 0 ? '.running' : ''}` as 'div', {},
        icon(b.icon, 40),
        h('div.sr-text', {}, h('b', { text: b.name }), h('span', { text: b.line(Math.round((g.gems.on ? def.gemSeconds : def.adSeconds) / 60)) }),
          left > 0 ? h('span.sr-clock', {}, icon('clock', 16), formatClock(left)) : null),
        this.pair('boost', def.gems,
          () => g.gems.reward('boost', 'ad', 0, (got) => { if (got !== 'none') { g.gems.startBoost(b.id, def.adSeconds); redraw(); } }),
          () => { if (g.gems.buyBoost(b.id)) redraw(); },
          `${Math.round(def.adSeconds / 60)} min`, `${Math.round(def.gemSeconds / 60)} min`),
      );
    });
    const vipLeft = g.gems.adsLeft('callVip');
    const vip = h('div.shop-row', {},
      icon('crown', 40),
      h('div.sr-text', {}, h('b', { text: 'Call a VIP' }), h('span', { text: 'A VIP boards at the next stop and tips big' }), vipLeft !== null ? h('small.sr-left', { text: `${vipLeft} left today` }) : null),
      this.pair('callVip', cfg.callVip, () => g.gems.reward('callVip', 'ad', cfg.callVip, (got) => { if (got !== 'none') { g.gems.callVip(); redraw(); } }), () => g.gems.reward('callVip', 'gems', cfg.callVip, (got) => { if (got !== 'none') { g.gems.callVip(); redraw(); } })),
    );
    const coming = g.stationEvents.nextForced;
    const reroll = h('div.shop-row', {},
      icon('flag', 40),
      h('div.sr-text', {}, h('b', { text: 'Special stop' }), h('span', { text: coming ? `Next stop: ${coming}` : 'Make the next stop a special one: a rush, a festival, a market…' })),
      coming ? h('span.sr-max', { text: 'Booked' }) : this.gemButton(cfg.eventReroll, () => { const title = g.gems.rerollEvent(); if (title) { g.ui.toast(title, 'flag'); redraw(); } }, undefined, false, 'a special stop'),
    );
    return g.gems.on ? [...rows, vip, reroll] : [...rows, vip];
  }

  private conductorTab(redraw: () => void): HTMLElement[] {
    const g = this.game;
    const c = g.econ.gems.conductor;
    const rows = TRACKS.map((t) => {
      const level = g.data.conductor[t.id];
      const cost = g.gems.nextCost(t.id);
      return h('div.shop-row.track', {},
        icon(t.icon, 40),
        h('div.sr-text', {},
          // The name on its own line; the level beside the pips (owner, 3 Dec: "make sure all the buttons are well
          // aligned": beside the name it squeezed "Quick feet" to "Quick fe…" on a 360 px phone).
          h('div.sr-head', {}, h('b', { text: t.name })),
          h('div.sr-pips', {}, h('div.pips10', {}, ...c.costs.map((_, i) => h(`i${i < level ? '.on' : ''}` as 'i'))), h('span.sr-lv', { text: `${level}/${c.costs.length}` })),
          h('span', { text: cost === null ? 'Top level' : `Next: ${nextLevelWords(t.id, level, c)}` })),
        cost === null ? h('span.sr-max', { text: 'Max' })
          : g.gems.on ? this.gemButton(cost, () => { if (g.gems.buyConductor(t.id)) redraw(); }, undefined, false, `${t.name} level ${level + 1}`)
            : this.cashButton(cost, () => { if (g.gems.buyConductor(t.id)) redraw(); }, `${t.name} level ${level + 1}`),
      );
    });
    const step = g.gems.nextOfflineStep();
    if (!g.gems.on) return rows;
    return [
      ...rows,
      h('div.shop-row', {}, icon('zzz', 40),
        h('div.sr-text', {}, h('b', { text: 'Longer night shift' }),
          h('span', { text: step ? `Staff earn while you're away for ${step.hours} hours (now ${g.gems.offlineHours()})` : `Staff earn while you're away for ${g.gems.offlineHours()} hours` })),
        step ? this.gemButton(step.gems, () => { if (g.gems.buyOfflineStep()) redraw(); }, undefined, false, 'a longer night shift') : h('span.sr-max', { text: 'Max' })),
      // Skins off (config `switches.skins`): no uniforms or liveries to buy.
      ...(g.econ.switches.skins ? [
        h('div.section-title', { text: 'Uniforms' }),
        this.ui.screens.wardrobe(redraw),
        h('div.section-title', { text: 'Liveries' }),
        this.ui.screens.paintShop(redraw),
      ] : []),
    ];
  }

  private buyPack(id: string, from: string, after?: () => void): void {
    void this.game.purchases.buy(id, from).then(() => after?.());
  }

  /** The store's own price for a pack ("…" while it answers; null when it cannot sell it). */
  private priceLabel(id: string): string | null {
    return this.game.purchases.available ? this.game.purchases.price(id) : null;
  }

  /** §7: how many gems are missing, the smallest pack that covers it, one button. Never the whole shop. */
  notEnough(missing: number, what = ''): void {
    const g = this.game;
    const pack = smallestCovering(g.econ.gems.packs, missing);
    const price = this.priceLabel(pack.id);
    const forWhat = spendWords(what, (id) => BOOSTS.find((b) => b.id === id)?.name, (id) => TRACKS.find((t) => t.id === id)?.name);
    let close: () => void = () => undefined;
    close = this.ui.screens.sheet('Not enough gems', 'gem', [
      h('div.ne-short', {}, h('span', { text: 'You need' }), h('b', {}, icon('gem', 30), formatNumber(missing)), h('span', { text: forWhat ? `more gems for ${forWhat}` : 'more gems' })),
      h('div.ne-pack', {}, h('span.ne-label', { text: 'Smallest pack that covers it' }), this.packArt(pack.id), h('span.pack-name', { text: pack.name }), h('div.pack-gems', {}, icon('gem', 22), h('b', { text: formatNumber(pack.gems) }))),
      price && price !== '…'
        ? h('button.btn.gold.ne-buy', { onclick: () => { close(); this.buyPack(pack.id, 'notEnough'); } }, `Get ${formatNumber(pack.gems)} for ${price}`)
        : h('button.btn.ne-buy', { disabled: true }, price === '…' ? 'Asking the store…' : 'Store unavailable'),
    ], { center: true, className: 'ne-sheet' });
  }

  /** The test store's purchase sheet (§6): the same flow as the real store, every outcome a button. */
  testPurchase(id: string, price: string): Promise<PurchaseOutcome> {
    const g = this.game;
    const pack = g.econ.gems.packs.find((p) => p.id === id);
    return new Promise((resolve) => {
      let answered = false;
      let close: () => void = () => undefined;
      const answer = (o: PurchaseOutcome): void => { answered = true; close(); resolve(o); };
      close = this.ui.screens.sheet('Test store', 'bag', [
        h('div.ne-pack', {}, this.packArt(id), h('div.pack-gems', {}, icon('gem', 22), h('b', { text: formatNumber(pack?.gems ?? 0) }))),
        h('p.test-note', { text: `${price}. A test purchase: nothing is charged.` }),
        h('button.btn.gold.ne-buy', { onclick: () => answer('purchased') }, 'Buy'),
        h('div.test-outcomes', {},
          h('button.btn', { onclick: () => answer('pending') }, 'Pending'),
          h('button.btn', { onclick: () => answer('failed') }, 'Fail'),
          h('button.btn', { onclick: () => answer('offline') }, 'No network'),
          h('button.btn', { onclick: () => answer('cancelled') }, 'Cancel'),
        ),
      ], { center: true, className: 'ne-sheet', onClose: () => { if (!answered) resolve('cancelled'); } });
    });
  }

  private packArt(id: string): HTMLElement {
    // The Blender picture (a gem, a heap, a velvet pouch, a crate, a chest, the crowned vault), drawn a little bigger
    // for each bigger pack so the art grows with it; the layered drawn icons stand in if the sheet failed to load.
    const packs = this.game.econ.gems.packs;
    const rank = Math.max(0, packs.findIndex((p) => p.id === id));
    const css = Math.round(58 + (rank / Math.max(1, packs.length - 1)) * 34);
    const px = Math.round(css * Math.min(3, Math.max(2, Math.ceil(window.devicePixelRatio || 1))));
    const art = document.createElement('canvas');
    art.width = px;
    art.height = px;
    art.className = 'pack-pic';
    art.style.width = `${css}px`;
    art.style.height = `${css}px`;
    const ctx = art.getContext('2d');
    ctx?.scale(px / 100, px / 100);
    if (ctx && drawUi3d(ctx, id.replace('gems_', 'pack_'))) return h('div.pack-art', {}, art);
    return h('div.pack-art', {}, ...(PACK_ART[id] ?? PACK_ART.gems_200).map(([ic, x, y, s]) => {
      const el = icon(ic, s);
      el.style.left = `${x}%`;
      el.style.top = `${y}%`;
      return el;
    }));
  }

  // ─── The mail train (§8.3) ────────────────────────────────────────────────

  mailCard(): void {
    const g = this.game;
    const amount = g.gems.mailCash();
    const left = g.gems.adsLeft('mailTrain');
    let close: () => void = () => undefined;
    const take = (): void => { close(); g.gems.takeMail(); };
    close = this.ui.screens.sheet('Mail train', 'carriage', [
      h('p.lead', { text: 'A parcel of fares for the Night Express' }),
      h('div.mail-amount', {}, icon('cash', 40), h('b', { text: `+${formatNumber(amount)}` })),
      this.pair('mailTrain', g.econ.gems.ads.mailTrain.gems, () => g.gems.reward('mailTrain', 'ad', 0, (got) => { if (got !== 'none') take(); }), () => g.gems.reward('mailTrain', 'gems', g.econ.gems.ads.mailTrain.gems, (got) => { if (got !== 'none') take(); })),
      left !== null ? h('small.left-today', { text: `${left} left today` }) : null,
    ], { center: true, className: 'mail-sheet' });
  }

  /** Gems flying into the counter from the middle of the screen (`in`), or out of it (`out`). */
  flyGems(count: number, dir: 'in' | 'out'): void {
    const root = this.ui.root;
    const pill = root.querySelector('.pill.gems')?.getBoundingClientRect();
    const r = root.getBoundingClientRect();
    if (!pill) return;
    const px = pill.left + 22 - r.left;
    const py = pill.top + pill.height / 2 - r.top;
    const cx = r.width / 2;
    const cy = r.height * 0.45;
    for (let i = 0; i < count; i++) {
      const gem = icon('gem', 26, 'ico gem-fly');
      const ang = (i / count) * Math.PI * 2 + 0.4;
      const spread = dir === 'in' ? 90 : 38;
      const midX = (dir === 'in' ? cx : px) + Math.cos(ang) * spread;
      const midY = (dir === 'in' ? cy : py + 40) + Math.sin(ang) * spread * 0.7;
      const [x0, y0, x1, y1] = dir === 'in' ? [cx, cy, px, py] : [px, py, midX, midY + 60];
      gem.style.left = `${x0}px`;
      gem.style.top = `${y0}px`;
      root.appendChild(gem);
      const frames = dir === 'in'
        ? [{ transform: 'translate(-50%, -50%) scale(0.3)', opacity: 0 }, { transform: `translate(calc(${midX - x0}px - 50%), calc(${midY - y0}px - 50%)) scale(1.1)`, opacity: 1, offset: 0.4 }, { transform: `translate(calc(${x1 - x0}px - 50%), calc(${y1 - y0}px - 50%)) scale(0.6)`, opacity: 0.9 }]
        : [{ transform: 'translate(-50%, -50%) scale(0.7)', opacity: 1 }, { transform: `translate(calc(${midX - x0}px - 50%), calc(${midY - y0}px - 50%)) scale(1)`, opacity: 1, offset: 0.45 }, { transform: `translate(calc(${x1 - x0}px - 50%), calc(${y1 - y0}px - 50%)) scale(0.4)`, opacity: 0 }];
      gem.animate(frames, { duration: (dir === 'in' ? 720 : 520) + i * 22, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = () => gem.remove();
    }
  }

  // ─── Per frame ────────────────────────────────────────────────────────────

  /** The mail train at the rail, and the HUD's running boosts (added to the boost key and layer by the Ui). */
  update(): void {
    const g = this.game;
    const left = g.gems.mailLeft;
    const show = left > 0;
    if (this.mailTrain.hidden === show) {
      this.mailTrain.hidden = !show;
      if (show) g.gems.offered('mailTrain');
    }
    if (show) {
      const key = (left / g.econ.gems.ads.mailTrainRule.seconds).toFixed(2);
      if (key !== this.mailKey) {
        this.mailKey = key;
        this.mailTrain.style.setProperty('--p', key);
      }
    }
  }

  /** The running boosts, as HUD badges with their countdown (§7). */
  boostBadges(): HTMLElement[] {
    const g = this.game;
    const nodes: HTMLElement[] = [];
    for (const b of BOOSTS) {
      const left = g.gems.boostLeft(b.id);
      if (left > 0) nodes.push(h('button.badge.gem-boost', { title: b.name, 'aria-label': `${b.name}: ${formatClock(left)} left`, onclick: () => this.shop('boosts') }, icon(b.icon, 24), h('span', { text: formatClock(left) })));
    }
    return nodes;
  }

  /** What the boost badges show, in whole seconds (the HUD redraws them only when it changes). */
  boostKey(): string {
    const g = this.game;
    let key = '';
    for (const b of BOOSTS) {
      const left = g.gems.boostLeft(b.id);
      if (left > 0) key += `${b.id}${Math.ceil(left)}`;
    }
    return key;
  }

  /**
   * The bubble over the tile the conductor stands on (§8.2): "pay the rest" when its rules hold (40% paid and the
   * wallet empty). Owner (1 Dec: "we do not need the finish button right there… put that in the menu"): tiles no
   * longer carry a gem button; gems buy cash in the shop instead. Null otherwise (the plain close-up label shows).
   */
  tileBubble(): { el: HTMLElement; x: number; z: number } | null {
    const g = this.game;
    const tile = g.tiles.standingTile();
    if (!tile) return this.hideBubble();
    const def = g.unlocks.defs.find((d) => d.id === tile.id);
    if (!def) return this.hideBubble();
    // §3, §8.1: a helper still being earned by hand can be made ready now (an ad, two a day, or 30 gems).
    if (def.kind === 'hire' && g.unlocks.workShort(def)) return g.gems.on || g.gems.adReady('hireSkip') ? this.skipBubble(tile, def.label) : this.hideBubble();
    const paidShare = Math.min(1, g.unlocks.paid(tile.id) / Math.max(1, def.price));
    const offer = g.gems.payRestOffer();
    if (!offer) return this.hideBubble();
    const ring = Math.max(0, 1 - g.gems.payRestAge / g.econ.gems.ads.payRestRule.ringSeconds);
    const key = `${tile.id}|${Math.ceil(offer.owed)}|${offer.free}|${paidShare.toFixed(2)}|${g.gems.adsLeft('payRest')}|${g.gems.adReady('payRest')}`;
    if (key !== this.bubbleKey) {
      this.bubbleKey = key;
      const bar = h('div.gb-bar', {}, h('i.gb-paid', { style: { width: `${(paidShare * 100).toFixed(1)}%` } }), h('i.gb-ghost', { style: { left: `${(paidShare * 100).toFixed(1)}%`, width: `${((1 - paidShare) * 100).toFixed(1)}%` } }));
      {
        if (!offer.free && this.offeredFor !== tile.id) { this.offeredFor = tile.id; g.gems.offered('payRest'); }
        const left = g.gems.adsLeft('payRest');
        const finish = (): void => g.gems.payRest(tile.id);
        this.bubble.className = 'gem-bubble payrest';
        this.bubble.replaceChildren(
          h('i.gb-ring'),
          h('div.gb-title', {}, h('b.gb-name', { text: `Finish ${tile.label}` })),
          bar,
          h('span.gb-sub', {}, icon('cash', 16), h('b', { text: formatNumber(Math.ceil(offer.owed)) }), ' still to pay'),
          offer.free
            ? h('div.ad-pair', {}, h('button.ad-free.first', { onclick: (e: Event) => { e.stopPropagation(); finish(); } }, h('span.af-words', {}, h('b', { text: 'Finish free' }), h('small', { text: 'First one’s on us' }))))
            : this.pair('payRest', g.econ.gems.ads.payRest.gems, () => g.gems.reward('payRest', 'ad', 0, (got) => { if (got !== 'none') finish(); }), () => g.gems.reward('payRest', 'gems', g.econ.gems.ads.payRest.gems, (got) => { if (got !== 'none') finish(); })),
          // In play the bubble stays short (the UI audit's text budget): the day's count shows only beside a gem price.
          h('small.left-today', { text: g.gems.on && !offer.free && left !== null ? `${left} left today` : '' }),
        );
      }
    }
    this.bubble.style.setProperty('--p', ring.toFixed(3));
    this.bubble.hidden = false;
    return { el: this.bubble, x: tile.x, z: tile.z };
  }

  /** The hire-skip bubble over a helper's tile while its hand-work count is still running. */
  private skipBubble(tile: { id: string; x: number; z: number }, label: string): { el: HTMLElement; x: number; z: number } {
    const g = this.game;
    const left = g.gems.adsLeft('hireSkip');
    const key = `skip|${tile.id}|${left}|${g.gems.adReady('hireSkip')}`;
    if (key !== this.bubbleKey) {
      this.bubbleKey = key;
      g.gems.offered('hireSkip');
      const cost = g.econ.gems.hireSkip;
      const skip = (got: 'none' | 'ad' | 'gems'): void => { if (got !== 'none') g.gems.skipHire(tile.id); };
      this.bubble.className = 'gem-bubble payrest skip';
      this.bubble.replaceChildren(
        h('div.gb-title', {}, h('b', { text: `${label} ready now` })),
        h('span.gb-sub', { text: 'Skip the count' }),
        this.pair('hireSkip', cost, () => g.gems.reward('hireSkip', 'ad', 0, skip), () => g.gems.reward('hireSkip', 'gems', cost, skip)),
        h('small.left-today', { text: g.gems.on && left !== null ? `${left} left today` : '' }),
      );
    }
    this.bubble.style.setProperty('--p', '1');
    this.bubble.hidden = false;
    return { el: this.bubble, x: tile.x, z: tile.z };
  }

  private hideBubble(): null {
    if (!this.bubble.hidden) this.bubble.hidden = true;
    this.bubbleKey = '';
    this.offeredFor = '';
    return null;
  }
}
