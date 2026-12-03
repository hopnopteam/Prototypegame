// The analytics self-test ("Ads and tracking": "verify it, don't assume it"). Plays the real game with analytics in
// capture mode (`localStorage nightexpress.gaCapture = 1`: every event the game logs, what GameAnalytics would receive
// for it and the dimensions it would carry; nothing is sent) and checks that every event in the plan fired, once where
// it must, in order, with sane values:
//   A  a brand-new player's first 15 minutes on the autopilot (seeded, lockstep, test ads standing in for the network)
//   A2 the same player back three hours later (a return, offline earnings, no first-time beat sent again)
//   B  the finished Route 1 train: the grand station, the golden ticket, the lever, the tunnel, the reload onto the
//      Riviera, the chest, and a Riviera stop.
// Usage: node scripts/analytics-selftest.mjs [--minutes=15] [--out=dist/analytics-selftest.json]   (npm run audit:analytics)
// Exit code 1 on any failed check. PAGE=dist/god.html etc. picks another build.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node22/lib/node_modules/playwright'); }
const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const MINUTES = Number(args.minutes ?? 15);
const OUT = resolve(args.out ?? 'dist/analytics-selftest.json');
const PAGE = resolve(process.env.PAGE ?? 'dist/index.html');
const CLOCK_START = Date.UTC(2026, 0, 5, 12, 0, 0);
const SEED = 1;

const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const errors = [];
const storageWarnings = [];
/** A page with the capture flag, the seeded random and the error log (a new one for each launch, as a player's is). */
async function openPage() {
  const p = await context.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    if (/storage unavailable|Writing browser storage failed|unreadable/i.test(m.text())) storageWarnings.push(m.text().slice(0, 160));
  });
  await p.addInitScript((s0) => {
    try { localStorage.setItem('nightexpress.gaCapture', '1'); } catch { /* no storage on this document */ }
    let st = s0 >>> 0;
    window.__nxReseed = () => { st = s0 >>> 0; };
    Math.random = () => {
      st = (st + 0x6d2b79f5) >>> 0;
      let t = st;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, SEED * 7919 + 13);
  return p;
}
let page = await openPage();

/** Every captured event, tagged with its phase. */
const captured = [];
let phase = 'A';
const drain = async () => {
  const batch = await page.evaluate(() => (window.__gaCapture ?? []).splice(0)).catch(() => []);
  for (const e of batch) captured.push({ ...e, phase });
};

async function boot(url, { sim = true, round = true } = {}) {
  // The page needs its timers running to load (the clock is paused for the lockstep between boots).
  await page.clock.resume();
  await page.goto(url);
  await page.waitForTimeout(500);
  await page.mouse.click(195, 700);
  await page.waitForFunction(() => window.nightExpress?.booted, null, { timeout: 600000 });
  if (sim) {
    const loaded = await page.evaluate(() => Date.now());
    // A round time keeps phase A repeatable; the line change holds the clock at once (fast-forwarding a game that is
    // not yet in lockstep runs it for those seconds on its own frame loop).
    await page.clock.pauseAt(round ? Math.ceil((loaded + 1000) / 10000) * 10000 : loaded + 500);
  }
}

/** Plays `seconds` of game time on the autopilot in lockstep, the page's clock following, cards dismissed. */
async function playSim(seconds, until) {
  for (let t = 0; t < seconds; t += 5) {
    await page.evaluate(() => {
      const g = window.nightExpress;
      g.simulate(5);
      const choice = document.querySelector('.scrim [data-default]');
      if (choice) choice.click();
      else for (const b of document.querySelectorAll('.scrim .btn')) {
        if (/^(Collect|Maybe later|Claim|Continue|Nice!|OK|Send to press)$/.test(b.textContent.trim())) { b.click(); break; }
      }
    });
    await page.clock.runFor(5000);
    await drain();
    if (until && until()) return true;
  }
  return false;
}

const ONLY_B = args.only === 'B';
const ONLY_A = args.only === 'A';
let stateA = { log: [] };
// ─── A: a brand-new player's first minutes ──────────────────────────────────
await page.clock.install({ time: CLOCK_START });
if (!ONLY_B) {
// A fresh browser profile: no save, a brand-new player.
await boot(`file://${PAGE}?seed=${SEED}&sim=1&quality=low&ads=mock`);
await page.evaluate(() => {
  const g = window.nightExpress;
  window.__nxReseed();
  g.skipIntro?.();
  g.paused = true;
  g.setAutopilot(true);
  g.autopilot.watchAds = true;
});
await drain();
await playSim(MINUTES * 60);
stateA = await page.evaluate(() => { const g = window.nightExpress; g.save.saveNow(); return { gemsOn: g.econ.switches.gems, life: Math.round(g.lifetimeSeconds()), level: g.progression.level, carriages: g.train.count, departures: g.monetization.departures, log: g.monetization.forcedLog.map((r) => ({ ...r })) }; });
console.log('A', JSON.stringify({ ...stateA, log: undefined }), `${Math.round(performance.now() / 1000)} s`);

// ─── A2: back three hours later ─────────────────────────────────────────────
phase = 'A2';
const nowA = await page.evaluate(() => Date.now());
// The save's keys as the app closes (also gives the browser a moment to store the last write: closing the page in the
// same instant as the write lost it now and then, and the return came back as a new player).
console.log('A keys', JSON.stringify(await page.evaluate(() => Object.keys(localStorage).map((k) => `${k}:${(localStorage.getItem(k) ?? '').length}`))));
// The app closed: the page goes (its save written on the way out), three hours pass, a new launch.
await page.close();
page = await openPage();
await page.clock.pauseAt(nowA + 3 * 3600 * 1000 + 5 * 60 * 1000);
await boot(`file://${PAGE}?seed=${SEED}&sim=1&quality=low&ads=mock`);
const a2 = await page.evaluate(() => { const g = window.nightExpress; g.skipIntro?.(); g.paused = true; g.setAutopilot(true); return { life: Math.round(g.lifetimeSeconds()), sessions: g.data.profile.sessionCount, away: Math.round(g.save.secondsAwayOnLoad), outcome: g.save.outcome }; });
console.log('A2 loaded', JSON.stringify(a2));
await drain();
await playSim(90);
console.log('A2 done', `${Math.round(performance.now() / 1000)} s`);
}

// ─── B: the line change and a Riviera stop ──────────────────────────────────
phase = 'B';
let rivieraStop = false;
if (!ONLY_A) {
// A separate player: a fresh browser profile (its own storage) for the finished train.
await page.close();
await context.close();
context = await browser.newContext({ viewport: { width: 390, height: 844 } });
page = await openPage();
await page.clock.install({ time: CLOCK_START });
await boot(`file://${PAGE}?jump=8:3:s&quality=low`, { sim: false });
// The Debug train's own load (a fresh save) is not the player's: its events are left out.
await page.evaluate(() => (window.__gaCapture ?? []).splice(0));
const jumpInfo = await page.evaluate(() => {
  const g = window.nightExpress;
  g.lockstep = true;
  const d = g.data;
  d.route.level = 8;
  d.route.stars = 4700;
  d.profile.flags.coach_done = true;
  d.press.trainName = 'The Night Owl';
  g.save.saveNow();
  const keys = Object.keys(localStorage);
  const jumpKey = keys.find((k) => k.startsWith('nightexpress.save') && k.includes('jump') && !k.includes('backup'));
  localStorage.setItem('nightexpress.save', localStorage.getItem(jumpKey));
  localStorage.removeItem('nightexpress.jump');
  return { keys, jumpKey, carriages: g.train.count };
});
console.log('B jump', JSON.stringify(jumpInfo));
// The real save is now the finished train; launch it (checked: a launch that finds no save starts a new player).
let loadedB = null;
for (let attempt = 0; attempt < 3; attempt++) {
  await boot(`file://${PAGE}?capture=1&quality=low`, { round: false });
  loadedB = await page.evaluate(() => ({ outcome: window.nightExpress.save.outcome, carriages: window.nightExpress.train.count, keys: Object.keys(localStorage), len: (localStorage.getItem('nightexpress.save') ?? '').length }));
  console.log('B load', attempt, JSON.stringify(loadedB));
  if (loadedB.carriages >= 8) break;
  await page.evaluate((jumpKey) => { localStorage.setItem('nightexpress.save', localStorage.getItem(jumpKey)); }, jumpInfo.jumpKey);
}
await page.evaluate(() => { window.nightExpress.lockstep = true; window.nightExpress.skipIntro?.(); });
await drain();
// The sequence on the page's own flow, one game frame at a time (1/15 s: the beats run on game time), tapping each card
// as it comes and pulling the lever like a thumb; the reload in the tunnel's dark is followed onto the Riviera.
const DT = 1 / 15;
const state = () => page.evaluate((dt) => {
  const g = window.nightExpress;
  if (!g?.booted) return { loading: true };
  g.captureFrame(dt);
  const lt = g.lineTransition;
  return { beat: lt.beatName, s: lt.beatSeconds, route: g.data.route.id, sheet: !!document.querySelector('.scrim'), chest: !!document.querySelector('.gd-collect') };
}, DT).catch(() => ({ loading: true }));
const click = (selector, re) => page.evaluate(({ selector, re }) => {
  const r = re ? new RegExp(re) : null;
  const el = [...document.querySelectorAll(selector)].find((b) => !r || r.test(b.textContent ?? ''));
  if (el) el.click();
  return !!el;
}, { selector, re: re?.source ?? null }).catch(() => false);

if (loadedB.carriages < 8) throw new Error(`phase B: the finished train did not load (${JSON.stringify(loadedB)})`);
const startB = await page.evaluate(() => { const g = window.nightExpress; for (let i = 0; i < 120; i++) g.captureFrame(1 / 60); g.routeLine.grandStation(); return { life: Math.round(g.lifetimeSeconds()), carriages: g.train.count, complete: g.routeLine.complete }; });
console.log('B start', JSON.stringify(startB));
let pulled = false;
let reloaded = false;
let collected = false;
for (let i = 0; i < 15 * 240 && !collected; i++) {
  await page.clock.runFor(Math.round(DT * 1000));
  const st = await state();
  await drain();
  if (st.loading) {
    // The tunnel's dark: the page reloads onto the next line. Let it load, then step it again.
    if (!reloaded) {
      reloaded = true;
      phase = 'B2';
      await page.clock.resume();
      await page.waitForFunction(() => window.nightExpress?.booted, null, { timeout: 600000 });
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500));
      await page.evaluate(() => { window.nightExpress.lockstep = true; });
      await drain();
    }
    continue;
  }
  if (st.chest && st.s > 3) {
    collected = await click('.gd-collect');
    continue;
  }
  if (st.sheet && i % 5 === 0) {
    if (!(await click('.nextline-sheet .btn.primary'))) {
      await click('.scrim .btn', /Collect|Continue|Read/);
      await click('.scrim [data-default]');
    }
  }
  if (!pulled && st.beat === 'lever' && st.s > 1.6) {
    pulled = true;
    const box = await page.evaluate(() => {
      const el = document.querySelector('.gd-lever');
      const r = el?.getBoundingClientRect();
      return r ? { x: r.x + r.width / 2, y: r.y + r.height * 0.3, h: r.height } : { x: 200, y: 430, h: 240 };
    });
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) {
      const f = k / 12;
      await page.mouse.move(box.x, box.y + box.h * 0.75 * (f < 0.62 ? f * 0.7 : 0.434 + (f - 0.62) * 1.49));
      await page.clock.runFor(Math.round(DT * 1000));
      await state();
    }
    await page.mouse.up();
  }
}
console.log('B', JSON.stringify({ pulled, reloaded, collected }), `${Math.round(performance.now() / 1000)} s`);
for (let i = 0; i < 30; i++) { await page.clock.runFor(67); await state(); }
await drain();
// A Riviera stop: the autopilot rings the bell and rides to the next station.
await page.evaluate(() => { const g = window.nightExpress; g.paused = true; g.setAutopilot(true); });
rivieraStop = await playSim(8 * 60, () => captured.some((e) => e.phase === 'B2' && e.event === 'station_stop'));
await drain();
}

// ─── The checks ─────────────────────────────────────────────────────────────
const results = [];
const check = (ok, label) => { results.push({ ok: !!ok, label }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); };
const calls = captured.flatMap((e) => e.calls.map((c) => ({ ...c, event: e.event, dims: e.dims, phase: e.phase, life: e.life })));
const design = (phases) => calls.filter((c) => c.kind === 'design' && (!phases || phases.includes(c.phase)));
const ids = (phases, re) => design(phases).filter((c) => re.test(c.id));
const count = (phases, id) => design(phases).filter((c) => c.id === id).length;
const EVENT_ID = /^[A-Za-z0-9\s\-_.()!?]{1,64}(:[A-Za-z0-9\s\-_.()!?]{1,64}){0,4}$/;

// Every call valid; nothing unmapped; no "mock" network.
check(design().every((c) => EVENT_ID.test(c.id) && (c.value === undefined || Number.isFinite(c.value))), `every design id and value within GameAnalytics' rules (${design().length} design events)`);
const unmapped = design().filter((c) => c.id.startsWith('Other:'));
check(unmapped.length === 0, `no event without a mapping (${[...new Set(unmapped.map((c) => c.id))].join(', ') || 'none'})`);
check(calls.filter((c) => c.kind === 'ad').every((c) => c.sdk && c.sdk !== 'mock'), 'no ad event names the network "mock"');
{
  // No event floods the dashboard: 15 minutes of play sends no single design id more than a few hundred times.
  const per = {};
  for (const c of design()) per[c.id] = (per[c.id] ?? 0) + 1;
  const loud = Object.entries(per).filter(([, n]) => n > 300).map(([id, n]) => `${id} ×${n}`);
  check(loud.length === 0, `no event sent over 300 times (${loud.join(', ') || 'none'})`);
}
check(errors.length === 0, `no page errors (${errors.slice(0, 3).join(' | ') || 'none'})`);
check(storageWarnings.length === 0, `the save storage worked on every launch (${storageWarnings.slice(0, 2).join(' | ') || 'no warnings'})`);

// The funnel: every step once, in order.
const ftue = ids(['A', 'A2', 'B', 'B2'], /^FTUE:/);
const ftueA = ids(['A'], /^FTUE:/);
const order = ftueA.map((c) => c.id);
check(ftueA.length === 9 && new Set(order).size === 9, `the funnel: 9 steps, each once (${order.join(' ')})`);
check(order.every((id, i) => i === 0 || id > order[i - 1]), 'the funnel steps arrive in their numbered order');
check(ftueA.every((c, i) => c.value >= 0 && (i === 0 || c.value >= ftueA[i - 1].value)), `the funnel's seconds since first launch rise (${ftueA.map((c) => c.value).join(', ')})`);
check(ftue.length === ftueA.length, 'no funnel step sent again (the return, the line change)');

// Progression.
const prog = (p1, p2) => calls.filter((c) => c.kind === 'progression' && c.status === 'complete' && c.p1 === p1 && c.p2 === p2 && c.phase === 'A');
check(prog('Route1', 'Level01').length === 1, 'Route1:Level01 completed once (level 2)');
check(prog('Route1Train', 'Carriage02').length === 1, 'Route1Train:Carriage02 completed once (the second carriage)');
check(calls.filter((c) => c.kind === 'progression' && c.status === 'complete').every((c) => Number.isFinite(c.score) && c.score >= 0), 'progression carries active minutes');
const coupled = ids(['A'], /^Carriage:Coupled:/);
check(coupled.length >= 1 && new Set(coupled.map((c) => c.id)).size === coupled.length, `Carriage:Coupled once per type (${coupled.map((c) => c.id.split(':')[2]).join(', ')})`);
const bought = ids(['A'], /^Upgrade:Bought:/);
check(bought.length >= 5 && new Set(bought.map((c) => c.id)).size === bought.length, `Upgrade:Bought for each purchase, once each (${bought.length})`);
check(ids(['A'], /^Staff:Hired:/).length >= 1, `Staff:Hired (${ids(['A'], /^Staff:Hired:/).map((c) => c.id).join(', ')})`);

// Stations.
const stops = ids(['A'], /^Station:Stop:\d$/);
check(stops.length >= 3 && stops.every((c) => c.value > 0 && c.value < 600), `Station:Stop with the stop's seconds (${stops.length} stops: ${stops.map((c) => `${c.id.slice(-1)}★ ${c.value}s`).join(', ')})`);
check(ids(['A'], /^Station:Rating$/).every((c) => c.value >= 1 && c.value <= 5), 'Station:Rating between 1 and 5');

// Economy and gems.
const res = calls.filter((c) => c.kind === 'resource' && c.phase === 'A');
check(res.some((c) => c.currency === 'Fares' && c.flow === 'source') && res.some((c) => c.currency === 'Fares' && c.flow === 'sink'), 'Fares earned and spent as resource events');
// Owner (3 Dec): gems are switched off (config `switches.gems`); none are gained.
if (stateA.gemsOn) check(res.some((c) => c.currency === 'Gems' && c.flow === 'source'), `Gems gained as resource events (${res.filter((c) => c.currency === 'Gems').map((c) => `${c.flow}:${c.itemType}/${c.itemId}`).slice(0, 4).join(', ')})`);
check(res.every((c) => c.amount > 0), 'resource amounts positive');

// Forced ads (the test ad stands in for the network).
const skipped = ids(['A'], /^Ads:Forced:Skipped:/);
const shown = ids(['A'], /^Ads:Forced:Shown:/);
check(count(['A'], 'Ads:Forced:Skipped:newPlayerTime') >= 1, `a new player's departures in their first 5 minutes skipped as newPlayerTime (${skipped.map((c) => c.id.split(':')[3]).join(', ')})`);
check(shown.length >= 1 && shown.every((c) => c.id === 'Ads:Forced:Shown:departure' || c.id === 'Ads:Forced:Shown:ride'), `forced ads shown at the departure or on the ride (${shown.length}, session minutes ${shown.map((c) => c.value).join(', ')})`);
const firstShown = stateA.log.find((r) => r.verdict === 'ok');
check(stateA.log[0]?.departure === 1, `the first real stop's departure is departure 1 (${stateA.log[0]?.departure})`);
check(firstShown && (firstShown.life ?? firstShown.session) >= 300, `the first forced ad after 5 minutes of play: departure ${firstShown?.departure}, ${firstShown?.session} s into the session`);
const impressions = ids(['A'], /^Ads:Revenue:interstitial:/);
check(impressions.length === shown.length, `every forced ad's impression reported with its revenue (${impressions.length} impressions, ${shown.length} shown)`);
check(calls.filter((c) => c.kind === 'ad' && c.action === 'show' && c.adType === 'interstitial' && c.phase === 'A').length === shown.length, 'one GameAnalytics ad show per impression');
const would = stateA.log.filter((r) => r.verdict === 'ok');
check(would.every((r, i) => i === 0 || r.life - would[i - 1].life >= 60), 'forced ads at least 60 s apart');

// Reward ads.
const rewarded = ids(['A', 'A2'], /^Ads:Rewarded:/);
check(rewarded.some((c) => c.id.startsWith('Ads:Rewarded:Watched:')), `reward-ad spots reported (${[...new Set(rewarded.map((c) => c.id))].join(', ')})`);

// Health and sessions.
check(count(['A'], 'Health:Load') === 1 && count(['A2'], 'Health:Load') === 1, 'Health:Load once per launch');
check(ids(['A'], /^Health:Quality:/).length === 1, 'Health:Quality at the session start');
check(count(['A2'], 'Session:Return:03h') === 1, `Session:Return on the return (${ids(['A2'], /^Session:Return/).map((c) => c.id).join(', ')})`);
check(count(['A'], 'Session:Return:00h') === 0 && ids(['A'], /^Session:Return/).length === 0, 'no Session:Return on the first launch');
check(count(['A2'], 'Economy:Offline') === 1, 'Economy:Offline on the return');

// Dimensions.
const dimsA = captured.filter((e) => e.phase === 'A' && e.calls.length);
check(dimsA.every((e) => e.dims.route === 'countryside' && e.dims.player === 'new'), 'A: every event carries route countryside and player new');
check(captured.filter((e) => e.phase === 'A2' && e.calls.length).every((e) => e.dims.player === 'returning'), 'A2: player returning after the first session');
check(new Set(dimsA.map((e) => e.dims.level)).size >= 2, `the level dimension follows the route level (${[...new Set(dimsA.map((e) => e.dims.level))].join(', ')})`);

// The line change.
check(count(['B'], 'Route:Complete:countryside') <= 1, 'Route:Complete at most once (the Debug train reaches it while loading, before capture)');
check(count(['B'], 'Route:Offer:Shown:riviera') >= 1 && count(['B'], 'Route:Offer:Accepted:riviera') === 1, 'Route:Offer Shown, then Accepted once');
const beats = ids(['B', 'B2'], /^Transition:Beat:/);
check(beats.length >= 5 && new Set(beats.map((c) => c.id)).size === beats.length, `Transition:Beat once per beat (${beats.map((c) => c.id.split(':')[2]).join(', ')})`);
check(count(['B'], 'Transition:Lever') === 1, 'Transition:Lever once');
check(count(['B2'], 'Transition:Complete') === 1, 'Transition:Complete once, after the reload');
check(captured.filter((e) => e.phase === 'B2' && e.calls.length).every((e) => e.dims.route === 'riviera'), 'after the reload every event carries route riviera');
check(rivieraStop && ids(['B2'], /^Station:Stop:\d$/).length >= 1, `a Riviera stop reported (${ids(['B2'], /^Station:Stop:\d$/).map((c) => c.id).join(', ')})`);

const summary = {};
for (const c of design()) summary[c.id] = (summary[c.id] ?? 0) + 1;
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ results, stateA, summary, events: captured.length, calls: calls.length, phaseB: captured.filter((e) => e.phase !== 'A' && e.phase !== 'A2' && !e.event.startsWith('currency')).map((e) => `${e.phase} ${e.life} ${e.event} ${e.calls.map((c) => c.id ?? c.p2 ?? '').join(' ')}`) }, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed · ${captured.length} events · ${calls.length} GameAnalytics calls · ${Object.keys(summary).length} distinct design ids → ${OUT}`);
await browser.close();
process.exit(failed ? 1 : 0);
