// Layout audit: stages the busiest moments the HUD can have (maxed currencies, the longest station name,
// the result ticket, a title card, a toast, an offer, a boost) and every menu, at several phone sizes,
// then fails if any two HUD elements overlap, any text is clipped, or anything leaves the screen.
// Usage: npm run build && node scripts/ui-audit.mjs
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node22/lib/node_modules/playwright'); }

const file = resolve('dist/index.html');
if (!existsSync(file)) { console.error('dist/index.html missing: run npm run build first.'); process.exit(1); }
// Phones from the smallest in use, plus the Claude desktop app's artifact panel (letterboxed, ~337×600).
const SIZES = process.env.SIZES ? process.env.SIZES.split(',').map((s) => s.split('x').map(Number)) : [[320, 568], [337, 600], [360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [768, 1024], [820, 1180], [1024, 1366]];

const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];

// Runs inside the page: checks the currently visible HUD for overlaps, clipping and escapes.
const auditPage = () => {
  // Zero clipping (§2E): with a large system font, every piece of text is drawn 30% bigger (sizes read first, then set,
  // so nested text is never scaled twice).
  if (window.__bigText) {
    const els = [...document.querySelectorAll('#ui *')].filter((e) => !e.dataset.big);
    const sizes = els.map((e) => parseFloat(getComputedStyle(e).fontSize));
    els.forEach((e, i) => { e.style.fontSize = `${sizes[i] * 1.3}px`; e.dataset.big = '1'; });
  }
  const root = document.getElementById('ui');
  const rootRect = root.getBoundingClientRect();
  const visible = (el) => {
    if (!el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) return false;
    // Opacity does not inherit in computed style: a button in a faded-out rail reads 1 on its own.
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) if (Number(getComputedStyle(p).opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const groups = {
    currency: '.hud-top .pill',
    level: '.hud-top .level',
    journey: '.hud-top .journey',
    // Direct children only: the boost badges in the rail are buttons too, and are checked as `boost`.
    rail: '.side > button',
    menu: '.hud-row .menu-btn',
    ticket: '.ticket',
    objective: '.objective',
    offer: '.offers .chip',
    toast: '.toasts .toast',
    banner: '.banner .sign, .banner .sub',
    celebrate: '.celebrate .card',
    boost: '.boost .badge',
    trainmap: '.trainmap',
    guide: '.guide',
    tiletag: '.tile-tag',
    gesture: '.gesture',
    rush: '.rush',
    rival: '.rivalbar',
  };
  const boxes = [];
  for (const [group, selector] of Object.entries(groups)) {
    document.querySelectorAll(selector).forEach((el, i) => {
      if (!visible(el)) return;
      // Ignore elements mid-animation out (tickets and toasts sliding away).
      if (el.classList.contains('out')) return;
      boxes.push({ group, name: `${group}#${i}`, r: el.getBoundingClientRect(), el });
    });
  }
  const issues = [];
  const pad = 1;
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    if (a.r.left < rootRect.left - pad || a.r.right > rootRect.right + pad || a.r.top < rootRect.top - pad || a.r.bottom > rootRect.bottom + pad) {
      issues.push(`${a.name} leaves the screen (${Math.round(a.r.left)},${Math.round(a.r.top)} ${Math.round(a.r.width)}×${Math.round(a.r.height)})`);
    }
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (a.group === 'banner' && b.group === 'banner') continue;
      // World labels may cross each other; they must never cross the HUD.
      const world = ['guide', 'tiletag', 'gesture', 'rush'];
      if (world.includes(a.group) && world.includes(b.group)) continue;
      const overlap = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > pad && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > pad;
      if (overlap) issues.push(`${a.name} overlaps ${b.name}`);
    }
  }
  // Clipped text: anything whose content is wider than its box.
  const textSelectors = '.livery .buy, .name-chip, .answer .say, .award .info b, .tile-tag b, .masthead .paper-name, .pill .val, .journey .clock, .chip .val, .chip button, .ticket h3, .objective .obj-text, .objective .obj-reward, .objective .obj-count, .ticket .rows span, .res-label, .res-value b, .res-cost, .res-bonus, .stamp-toast span, .banner .sign, .celebrate .big, .celebrate .small, .toast, .btn, .sheet header h2, .product .info b, .product .buy, .gem-card, .gem-card small, .quest .info, .quest button, .upgrade .info b, .postcard-blurb, .day, .toggle';
  document.querySelectorAll(textSelectors).forEach((el) => {
    if (!visible(el)) return;
    if (el.scrollWidth > el.clientWidth + 1) issues.push(`clipped text in ${el.className || el.tagName}: "${el.textContent.trim().slice(0, 40)}" (${el.scrollWidth}>${el.clientWidth})`);
  });
  document.querySelectorAll('.sheet').forEach((sheet) => {
    if (!visible(sheet)) return;
    // Session 69: a sheet still sliding in (`sheetIn`, 40 px up from below) is measured where it comes to rest. On a
    // busy machine the audit could land mid-slide and report the slide's start as a sheet leaving the screen, at a
    // different phone size from run to run. Its layout is what is checked, not a frame of its entrance.
    for (const a of sheet.getAnimations({ subtree: true })) if (a.effect?.getTiming().iterations !== Infinity) a.finish();
    const r = sheet.getBoundingClientRect();
    const title = sheet.getAttribute('aria-label') ?? sheet.querySelector('h2')?.textContent ?? '';
    if (r.left < rootRect.left - pad || r.right > rootRect.right + pad || r.top < rootRect.top - pad || r.bottom > rootRect.bottom + pad) issues.push(`sheet "${title}" leaves the screen (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)})`);
    sheet.querySelectorAll('.content > *').forEach((child) => {
      if (!visible(child)) return;
      const c = child.getBoundingClientRect();
      if (c.right > r.right + pad || c.left < r.left - pad) issues.push(`sheet content wider than the sheet: ${child.className}`);
    });
  });
  return issues;
};

/**
 * Waits for every entrance animation to finish (looping ones aside), so a slow software-rendered frame never
 * leaves a card mid-slide when the layout is measured (session 23: a 3 s SwiftShader frame froze the ticket
 * 23 px above its place, over the route line).
 */
const settle = (page) => page.waitForFunction(
  () => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
  null, { timeout: 8000 },
).catch(() => undefined);

// Zero clipping (§2E): the same busiest screens on a notched phone (safe areas at the top and bottom) and with the
// system's text at 130% (an Android "large font" setting), on top of every size above.
const VARIANTS = process.env.SIZES ? SIZES.map((s) => [...s, '']) : [...SIZES.map((s) => [...s, '']), [390, 844, 'notch'], [393, 852, 'notch'], [360, 640, 'bigtext'], [390, 844, 'bigtext']];
for (const [width, height, variant] of VARIANTS) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (variant === 'notch') await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const r = document.documentElement.style; r.setProperty('--safe-top', '47px'); r.setProperty('--safe-bottom', '34px'); }));
  await page.goto(`file://${file}`);
  await page.waitForTimeout(700);
  const tag = variant ? ` ${variant}` : '';
  const report = (label, issues) => { for (const issue of issues) problems.push(`${width}×${height}${tag} ${label}: ${issue}`); };

  // Boot (session 23: no title screen; the short story intro is back for a brand-new player): no splash and no
  // sheet over the intro; once it is skipped (or over) the game is playing with no caption left on screen.
  await page.waitForTimeout(500);
  report('boot', await page.evaluate(() => {
    const out = [];
    if (document.querySelector('.splash')) out.push('a title screen is showing');
    if (document.querySelector('.scrim')) out.push('a sheet opened over the intro');
    return out;
  }));
  await page.waitForFunction(() => !!window.nightExpress, null, { timeout: 90000 });
  await page.evaluate(() => window.nightExpress.skipIntro?.());
  await page.waitForTimeout(300);
  report('after the intro', await page.evaluate(() => {
    const out = [];
    const cap = document.querySelector('.cine-caption');
    if (cap && !cap.hidden && cap.getBoundingClientRect().width > 0) out.push('an intro caption is still showing');
    if (window.nightExpress.paused) out.push('the game is not playing');
    if (document.querySelector('.scrim')) out.push('a sheet opened over the opening');
    return out;
  }));

  // A large system font (130%): Android's WebView scales the page's text by the system's font size.
  if (variant === 'bigtext') await page.evaluate(() => { window.__bigText = true; });
  // Busiest HUD: maxed numbers, longest station name, everything that can share the screen at once.
  await page.evaluate(() => {
    const g = window.nightExpress;
    g.paused = true;
    g.wallet.add('cash', 9_999_999, 'audit');
    // Gems v2 (§7): a big gem number, and running boosts on the HUD.
    g.wallet.add('gems', 1_234_567, 'audit');
    g.gems.startBoost('staff', 540);
    g.gems.startBoost('fares', 200);
    g.gems.mailLeft = 20;
    g.devAddStars(120);
    for (const b of document.querySelectorAll('.scrim .btn')) if (b.textContent.trim() === 'Collect') b.click();
    g.journey.stationIndex = 7;
    g.data.monetization.speedBoostUntil = Date.now() + 120000;
    g.data.monetization.doubleFaresStop = g.journey.stopSerial + 1;
    g.monetization.offers = [{ id: 'holdTheTrain', icon: 'hold', label: '+15s', detail: 'Hold the train', gemCost: 5 }];
    g.ui.showResult({ stationName: 'Larkspur Halt', boarded: 7, waiting: 0, alighted: 6, tips: 1234, luggageLoaded: 12, luggageTotal: 12, stars: 99, clean: true, bonusCash: 999 });
    g.ui.toast('Quest done', 'quest');
    g.ui.stationBanner('Larkspur Halt', 'larkspur-halt');
    // A long train so the train map is up.
    for (const type of ['bathroom', 'supply', 'luggage', 'sleeper']) { g.train.coupleNext(type); g.simulate(3.5); }
  });
  await page.waitForTimeout(700);
  await settle(page);
  report('busy HUD', await page.evaluate(auditPage));
  // The coach line takes the ticket's slot once the ticket is gone.
  await page.evaluate(() => {
    const g = window.nightExpress;
    for (const el of document.querySelectorAll('.ticket')) el.remove();
    document.getElementById('ui').classList.remove('has-ticket');
    g.coach.enabled = false;
    g.coach.current = { id: 'audit', icon: 'towel', text: 'Restock', anchor: { world: { x: 0, z: 8 } } };
    // A long Rush streak under the conductor.
    g.rush.streak = 25;
    g.rush.timeLeft = 30;
  });
  await page.waitForTimeout(400);
  report('coach', await page.evaluate(auditPage));
  await page.evaluate(() => window.nightExpress.ui.celebrate('Sleeper Car II', null, 'carriage'));
  await page.waitForTimeout(3000);
  report('celebration with the train map', await page.evaluate(auditPage));
  await page.evaluate(() => { for (const el of document.querySelectorAll('.banner')) el.remove(); window.nightExpress.ui.celebrate('Sleeper Car II', null, 'carriage'); });
  await page.waitForTimeout(3000);
  report('celebration', await page.evaluate(auditPage));

  // Every menu.
  const menus = [
    // With monetization off (fix list 1) the shop is the Paint Shop, in the menu (session 26).
    ['shop', "const b = document.querySelector('.side button[aria-label=\"Shop\"]'); if (b) b.click(); else window.nightExpress.ui.screens.paintSheet();"],
    ['settings', 'window.nightExpress.ui.screens.settings()'],
    ['menu', 'window.nightExpress.ui.screens.menu()'],
    ['front page', "const g = window.nightExpress; g.data.press.trainName = 'The Moonlight Limited'; const item = g.press.edition('refurb3', { carriage: 'Sleeper Car II' }); g.ui.showFrontPage(item, { cash: 0, gems: 10 }, 10, () => {})"],
    ['upgrades', 'window.nightExpress.ui.screens.upgrades()'],
    ['daily', 'window.nightExpress.ui.screens.daily()'],
    ['album', 'window.nightExpress.ui.screens.album()'],
    ['first class', "window.nightExpress.ui.showFirstClassOffer(true, '$2.99', () => {}, () => {})"],
    ['level up', "window.nightExpress.ui.showLevelUp(8, { cash: 1200 }, 30, () => {})"],
    // Gems v2 (§7): every shop screen, with the longest prices a store returns (rupees, rupiah) and big gem numbers.
    ['shop gems', "const g = window.nightExpress; const long = ['₹ 8,900.00', 'Rp 1.599.000', '₹ 899.00', 'Rp 169.000']; g.econ.gems.packs.forEach((p, i) => g.purchases.prices.set(p.id, { id: p.id, price: long[i % long.length], micros: 1, currency: 'INR' })); g.purchases.loaded = true; g.ui.gemsUi.shop('gems')"],
    ['shop boosts', "window.nightExpress.ui.gemsUi.shop('boosts')"],
    ['shop conductor', "window.nightExpress.ui.gemsUi.shop('conductor')"],
    ['not enough gems', "const g = window.nightExpress; g.purchases.prices.set('gems_20000', { id: 'gems_20000', price: 'Rp 1.599.000', micros: 1, currency: 'IDR' }); g.ui.gemsUi.notEnough(1234567)"],
    ['test store', "window.nightExpress.ui.gemsUi.testPurchase('gems_20000', 'Rp 1.599.000')"],
    ['mail train', "window.nightExpress.ui.gemsUi.mailCard()"],
    ['offline', "window.nightExpress.ui.showOffline(123456, 7200, 10, () => {})"],
    ['dev', 'window.nightExpress.ui.screens.devPanel()'],
    // Zero clipping (§2E): two things at once.
    ['toast over a sheet', "const g = window.nightExpress; g.ui.screens.settings(); g.ui.toast('Quest done', 'quest'); g.ui.toast('Refund +1,234', 'cash')"],
    ['level up over a banner', "const g = window.nightExpress; g.ui.stationBanner('Larkspur Halt', 'larkspur-halt'); g.ui.showLevelUp(8, { cash: 999999 }, 30, () => {})"],
    ['offline with a toast', "const g = window.nightExpress; g.ui.showOffline(9876543, 7200, 10, () => {}); g.ui.toast('Quest done', 'quest')"],
    ['progress', 'window.nightExpress.ui.screens.progress()'],
    ['naming', "window.nightExpress.ui.showNaming(['The Night Owl', 'Silver Swallow', 'Moonlight Limited', 'The Dandelion', 'Lucky Clover', 'The Starling'], () => {})"],
    ['interview', "window.nightExpress.ui.showInterview({ level: 4, show: 'tv', question: 'The Orient Belle calls you \"a local line with ideas\". Your reply?', answers: [{ text: 'See you at the Golden Whistles.', perk: { kind: 'fareBonus', amount: 0.06, label: 'Fares +6%' } }, { text: 'Our passengers would disagree.', perk: { kind: 'tipBonus', amount: 0.08, label: 'Tips +8%' } }, { text: 'Local, and proud of it.', perk: { kind: 'speedBonus', amount: 0.06, label: 'Walk +6%' } }] }, 'The Moonlight Limited', () => {})"],
    ['gazette news', "window.nightExpress.ui.wire({ headline: 'The Night Owl Grows a Carriage!', icon: 'news', rival: null, reward: { cash: 60, gems: 0 }, tone: 'news', kicker: 'Late edition' })"],
    ['gazette interview', "window.nightExpress.ui.showInterview({ level: 0, show: 'gazette', question: 'A new sleeper on the country line! What makes a good night train?', answers: [{ text: 'Tea, served before you ask.', perk: { kind: 'tipBonus', amount: 0.06, label: 'Tips +6%' } }, { text: 'Fair fares for a fine bed.', perk: { kind: 'fareBonus', amount: 0.05, label: 'Fares +5%' } }, { text: 'A conductor who never stops moving.', perk: { kind: 'speedBonus', amount: 0.05, label: 'Walk +5%' } }] }, 'The Moonlight Limited', () => {})"],
    ['ceremony', "const a = [{ id: 'popular', name: 'People\\'s Favourite', hint: 'Carry 250 guests.', stat: 'guests', target: 250, reward: { gems: 25 } }, { id: 'sleeper', name: 'Sleeper Train of the Year', hint: 'Top the Countryside League.', stat: 'rankOne', target: 0, reward: { gems: 40 } }, { id: 'spotless', name: 'Spotless Service', hint: 'Make 6 perfect station stops.', stat: 'perfectStops', target: 6, reward: { gems: 15 } }]; window.nightExpress.ui.showCeremony({ level: 8, title: 'Golden Whistle: Grand Final', awards: a }, [{ award: a[0], won: true, fresh: true, have: 250, need: 250 }, { award: a[1], won: true, fresh: true, have: 1, need: 1 }, { award: a[2], won: false, fresh: false, have: 4, need: 6 }], 'The Moonlight Limited', () => {})"],
  ];
  for (const [label, script] of menus) {
    await page.evaluate((s) => {
      const g = window.nightExpress;
      g.data.meta.postcards = ['millbrook', 'hazelford', 'larkspur-halt'];
      new Function(s)();
    }, script);
    await page.waitForTimeout(label === 'ceremony' ? 3000 : label === 'front page' || label === 'gazette news' ? 1200 : 350);
    // Let entrance animations settle (a slow frame can leave a sheet mid-slide).
    await page.evaluate(() => Promise.race([
      Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))),
      new Promise((r) => setTimeout(r, 2000)),
    ]));
    report(label, await page.evaluate(auditPage));
    await page.evaluate(() => { for (const b of document.querySelectorAll('.sheet .close')) b.click(); for (const s of document.querySelectorAll('.scrim')) s.remove(); });
  }
  for (const e of errors) problems.push(`${width}×${height} page error: ${e}`);
  await page.close();
}

// Live play: the autopilot plays a few minutes in real time while world text (numbers, speech, labels,
// the head counter) is sampled against every visible HUD box. Catches overlaps no staged screen shows.
const liveCheck = () => {
  const vis = (el) => {
    if (!el.isConnected) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const hud = [...document.querySelectorAll('.hud-top .pill, .hud-top .level, .hud-top .journey, .hud-row .menu-btn, .side button, .boost .badge, .trainmap, .ticket, .objective, .offers .chip, .toasts .toast')].filter(vis);
  const world = [...document.querySelectorAll('.float, .speech, .guide, .tile-tag, .burst, .rush')].filter(vis);
  const out = [];
  for (const w of world) {
    // Fading in or out at the edge is fine: only count clearly visible text.
    if (Number(getComputedStyle(w).opacity) < 0.5) continue;
    const a = w.getBoundingClientRect();
    for (const hEl of hud) {
      const b = hEl.getBoundingClientRect();
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 2 && oy > 2) out.push(`${w.className.split(' ')[0]} "${w.textContent.trim().slice(0, 24)}" over ${hEl.className.split(' ')[0]}`);
    }
  }
  return out;
};
// Text budget (session 11: show, don't tell): words of two or more letters visible during play, cards
// excluded (a card is a deliberate pause). Numbers and icons are free.
const TEXT_BUDGET = { average: 3, max: 8 };
const wordsOnScreen = () => {
  if (document.querySelector('.scrim, .splash')) return null;
  const vis = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.05) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  };
  let words = 0;
  const texts = [];
  const walker = document.createTreeWalker(document.getElementById('ui'), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode.textContent.trim();
    const el = walker.currentNode.parentElement;
    if (!t || !el || !vis(el)) continue;
    // The news strip (session 20) is a deliberate moment like a card: a few words, a few seconds, for big news only.
    if (el.closest('.wire')) continue;
    const n = (t.match(/[A-Za-z][A-Za-z'’]+/g) ?? []).length;
    if (n) texts.push(t);
    words += n;
  }
  return { words, texts };
};
const budget = { samples: 0, total: 0, max: 0, worst: [] };
for (const [width, height] of [[337, 600], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(`file://${file}`);
  await page.waitForTimeout(700);
  await page.waitForFunction(() => !!window.nightExpress, null, { timeout: 90000 });
  await page.evaluate(() => window.nightExpress.skipIntro?.());
  await page.evaluate(() => { const g = window.nightExpress; g.setAutopilot(true); g.timeScale = 3; });
  const seen = new Set();
  for (let i = 0; i < 90; i++) {
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const choice = document.querySelector('.scrim [data-default]');
      if (choice) choice.click();
      else for (const b of document.querySelectorAll('.scrim .btn')) if (/^(Collect|Maybe later|Claim)$/.test(b.textContent.trim())) { b.click(); break; }
    });
    for (const issue of await page.evaluate(liveCheck)) seen.add(issue);
    const sample = await page.evaluate(wordsOnScreen);
    if (sample) {
      budget.samples++;
      budget.total += sample.words;
      if (sample.words > budget.max) {
        budget.max = sample.words;
        budget.worst = sample.texts;
      }
    }
  }
  for (const issue of seen) problems.push(`${width}×${height} live play: ${issue}`);
  await page.close();
}

await browser.close();
const average = budget.total / Math.max(1, budget.samples);
console.log(`Words on screen in play: ${average.toFixed(1)} on average, ${budget.max} at most (budget ${TEXT_BUDGET.average} / ${TEXT_BUDGET.max}; ${budget.samples} samples).`);
if (average > TEXT_BUDGET.average) problems.push(`too much text in play: ${average.toFixed(1)} words on average (budget ${TEXT_BUDGET.average})`);
if (budget.max > TEXT_BUDGET.max) problems.push(`too much text at once: ${budget.max} words (${budget.worst.join(' | ')})`);
if (problems.length) {
  console.log(`${problems.length} layout problem(s):\n  ${[...new Set(problems)].join('\n  ')}`);
  process.exit(1);
}
console.log(`UI audit passed at ${SIZES.map((s) => s.join('×')).join(', ')}.`);
