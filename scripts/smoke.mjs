// Headless end-to-end check: boots the built game, lets the autopilot play the first session at
// accelerated speed, and fails (exit 1) if a §14 beat lands too late, an ad rule is broken, the save
// does not survive a reload, or the page logs an error. Usage: npm run build && npm run smoke [seconds=1080]
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node22/lib/node_modules/playwright'); }

const total = Number(process.argv[2] ?? 1080);
const file = resolve('dist/index.html');
if (!existsSync(file)) { console.error('dist/index.html missing: run npm run build first.'); process.exit(1); }

// Latest acceptable lifetime second for each beat. Looser than the §14 targets so autopilot variance
// does not flake the check; scripts/pacing.mjs is the tool for tuning toward the targets themselves.
// Session 22, the station start: the first ticket at the booth within seconds, the covered carriage opened within
// the first half-minute, the departure at about a minute (so the first station at about 1:45).
// Session 29: the attendant is earned by hand (6 rooms, 15 requests: about 8 minutes on the autopilot) and the second
// carriage waits for it (about 10 minutes).
// first_hire: the earned attendant lands 12:30–15:30 with the autopilot (before session 69 it varied with the clock; (session 39 measured 12:30, 12:51, 15:20, 15:26);
// session 55: 16:11–16:19 (the autopilot buys the posters and the Waiting Benches first, and those no longer add travellers).
const DEADLINES = { first_checkin: 15, first_cash: 20, first_unlock: 30, first_station: 125, first_hire: 1020, first_carriage: 390, second_carriage: 1020, route_level_2: 780 };

const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
// The trip debug log (session 22): one line on every guest phase change, read with dev logging on.
const tripLines = [];
page.on('console', (m) => { if (m.type() === 'log' && m.text().startsWith('[Trip]')) tripLines.push(m.text()); });
const failures = [];
const check = (ok, message) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${message}`); if (!ok) failures.push(message); };

// Session 69: repeatable, like the pacing simulator (scripts/pacing.mjs). The autopilot used to play on the page's
// own clock and Math.random, so which tiles it bought first moved from run to run (some runs bought carriages and
// no station upgrade by the end: a check that failed at random). Now the page runs seeded (`?seed=`, Math.random
// too) on Playwright's fake clock, paused once loaded and advanced by exactly what is simulated, in lockstep
// (`?sim=1`) on the Low tier: the same build and seed play the same game. SMOKE_SEED picks another seed.
const SEED = Number(process.env.SMOKE_SEED ?? 1);
const CLOCK_START = new Date('2026-06-01T09:00:00Z').getTime();
await page.clock.install({ time: CLOCK_START });
await page.addInitScript((s0) => {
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
await page.goto(`file://${file}?seed=${SEED}&sim=1&quality=low${process.env.SMOKE_QUERY ? `&${process.env.SMOKE_QUERY.replace(/^[?&]/, '')}` : ''}`);
await page.waitForFunction(() => !!window.nightExpress?.booted, null, { timeout: 120000 }).catch(() => undefined);
{
  const loaded = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(CLOCK_START + Math.ceil((loaded - CLOCK_START + 1000) / 10000) * 10000);
  await page.evaluate(() => window.__nxReseed?.());
}
// No title screen (session 12): a new player boots straight into the intro over the train.
check(await page.evaluate(() => !!window.nightExpress && !document.querySelector('.splash')), 'boots straight into the game (no title screen)');
// Tests drive the game themselves: skip the intro so it cannot unpause the game halfway through.
await page.evaluate(() => window.nightExpress.skipIntro?.());
await page.evaluate(() => { const g = window.nightExpress; g.data.settings.devTools = true; g.applySettings(); });

// Record the journey phase and lifetime at every interstitial, so the §12 rules can be verified after.
await page.evaluate(() => {
  const g = window.nightExpress;
  window.__interstitials = [];
  // Smart carrying: every item the player picks up must be something the train needs.
  window.__picks = { total: 0, unneeded: 0, returned: 0 };
  g.events.on('item.picked', ({ item, byPlayer }) => {
    if (!byPlayer) return;
    window.__picks.total++;
    if (g.player.stack.countOf(item) > g.demand.playerNeed(item)) window.__picks.unneeded++;
  });
  g.events.on('item.returned', ({ byPlayer }) => { if (byPlayer) window.__picks.returned++; });
  const log = g.analytics.log.bind(g.analytics);
  g.analytics.log = (event, params) => {
    if (event === 'interstitial_shown') window.__interstitials.push({ phase: g.journey.phase, life: g.lifetimeSeconds(), stop: g.journey.stopSerial });
    log(event, params);
  };
  g.paused = true;
  g.setAutopilot(true);
});

let snap;
let chooserSeen = false;
let comfortSeen = false;
let stationSeen = false;
for (let t = 0; t < total; t += 5) {
  snap = await page.evaluate(() => {
    const g = window.nightExpress;
    g.simulate(5);
    // Sheets that need an answer (naming, interviews, awards) mark their default choice.
    const choice = document.querySelector('.scrim [data-default]');
    if (choice) choice.click();
    else for (const b of document.querySelectorAll('.scrim .btn')) {
      if (/^(Collect|Maybe later|Claim)$/.test(b.textContent.trim())) { b.click(); break; }
    }
    const finite = (v) => Number.isFinite(v.x) && Number.isFinite(v.z);
    return {
      life: g.lifetimeSeconds(),
      cash: g.wallet.get('cash'),
      level: g.progression.level,
      carriages: g.train.count,
      staff: g.staff.members.length,
      unlocked: g.data.route.unlocked.length,
      ftue: g.data.profile.ftue,
      named: g.data.press.trainName,
      stories: g.data.press.items.length,
      debut: g.data.press.interviews.includes(0),
      taunts: g.data.press.rivals.taunted.length,
      switches: { ...g.econ.switches },
      rushPaid: g.rush.lastMilestone ?? 0,
      dailyTile: !!g.meta.loginUnlocked() || !!g.meta.questsUnlocked(),
      types: g.train.types.slice(),
      handWork: { ...g.data.profile.handWork },
      // Phase 4: the route's own carriage order and the lobby attendant's hand work (route data, config/routes.ts).
      order: g.route?.carriageOrder?.slice() ?? [],
      attendantWork: g.unlocks.get('c0.hire_attendant')?.work ?? {},
      chooser: !!document.querySelector('.chooser, .carriage-card'),
      rack: g.train.rackLevel,
      rackCapacity: g.train.luggageCapacity,
      rivalBar: !!document.querySelector('.rivalbar'),
      joystickShown: [...document.querySelectorAll('.joystick')].some((el) => getComputedStyle(el).display !== 'none'),
      coachDone: g.coach.walkthroughDone,
      tiers: g.train.tiers.slice(),
      station: g.data.route.unlocked.filter((id) => id.startsWith('st.')),
      objective: g.data.objectives.index,
      comforts: g.data.route.unlocked.filter((id) => id.includes('.comfort_')).length,
      comfortOnShow: [...g.tiles.entries.keys()].some((id) => id.includes('.comfort_')),
      stationOnShow: [...g.tiles.entries.keys()].some((id) => id.startsWith('st.')),
      openCabins: g.train.openCabinCount(),
      trip: { ...g.guests.audit, ...g.train.audit },
      positionsFinite: finite(g.player.pos) && g.guests.list.every((x) => finite(x.pos)) && g.staff.members.every((x) => finite(x.pos)),
    };
  });
  // The page's clock follows the game (cards closing, toasts, the news strip run for the same time).
  await page.clock.runFor(5000);
  if (snap.chooser) chooserSeen = true;
  if (snap.comfortOnShow) comfortSeen = true;
  if (snap.stationOnShow) stationSeen = true;
  if (!snap.positionsFinite || !Number.isFinite(snap.cash)) break;
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
check(snap.positionsFinite && Number.isFinite(snap.cash) && snap.cash >= 0, 'no NaN positions or negative cash');
for (const [beat, deadline] of Object.entries(DEADLINES)) {
  const at = snap.ftue[beat];
  check(at !== undefined && at <= deadline, `${beat} at ${at === undefined ? 'never' : fmt(at)} (deadline ${fmt(deadline)})`);
}
// Session 29: the third carriage (the café) comes at about 20 minutes and the porter is earned at about 17.
check(snap.carriages >= 2, `${snap.carriages} carriages after ${fmt(snap.life)} (want 2+)`);
check(snap.staff >= 1, `${snap.staff} staff after ${fmt(snap.life)} (want the earned attendant)`);
check(snap.coachDone, 'the four-step walkthrough completed');
// Owner (3 Dec): whole features behind `switches` (config/economy.ts); each check follows its switch.
if (snap.switches.gazette) {
  check(!!snap.named && snap.stories >= 3, `the train was named ("${snap.named}") and made the paper ${snap.stories} times`);
  check(snap.debut, 'the Gazette interviewed the conductor after the first stop');
} else {
  check(!snap.named && snap.stories === 0 && !snap.debut, `the Gazette is switched off (named ${snap.named ?? 'no'}, ${snap.stories} stories, interview ${snap.debut ? 'held' : 'none'})`);
}
if (!snap.switches.rush) check(snap.rushPaid === 0, `Rush is switched off (no streak bonus paid)`);
if (!snap.switches.dailyRewards) check(!snap.dailyTile, 'daily rewards are switched off (no calendar or quests)');
// Session 26: the rivals are switched off (RIVALS_ENABLED): no taunts, no Rival Watch bar; no Luggage Car (the lobby rack
// grows instead); no joystick drawn.
check(snap.taunts === 0 && !snap.rivalBar, `the rivals are switched off (taunts ${snap.taunts}, Rival Watch bar ${snap.rivalBar ? 'shown' : 'gone'})`);
check(!snap.types.includes('luggage'), `no Luggage Car joins the train (${snap.types.join(', ')})`);
// Session 29: carriages are a surprise, in the designed order (config: CARRIAGE_ORDER), and no chooser ever opens.
// Session 37: the Café Car first.
// Phase 1/4: the order is the route's (`carriageOrder`), read from the game.
check(snap.order.length > 0 && snap.types.every((t, i) => t === snap.order[i]), `carriages join in the designed order (${snap.types.join(', ')})`);
check(!chooserSeen, 'no carriage chooser ever opened');
// Phase 4: what the attendant asks is the route's (`hires.work`; Route 1: 4 rooms, 10 requests).
check((snap.handWork.rooms ?? 0) >= (snap.attendantWork.rooms ?? 0) && (snap.handWork.requests ?? 0) >= (snap.attendantWork.requests ?? 0) && (snap.attendantWork.rooms ?? 0) > 0, `the attendant was earned by hand (${snap.handWork.rooms ?? 0}/${snap.attendantWork.rooms} rooms, ${snap.handWork.requests ?? 0}/${snap.attendantWork.requests} requests)`);
check(snap.rackCapacity >= 4, `the lobby rack holds the bags (level ${snap.rack}, ${snap.rackCapacity} bags)`);
check(!snap.joystickShown, 'no joystick is drawn');
check(snap.tiers.some((t) => t >= 1), `at least one carriage refurbished (tiers ${snap.tiers.join(',')})`);
// Session 78: the busier train put the first station upgrade at 13–25 minutes on the pacing bot (it buys carriages
// first), so what is checked is that the workshop's tiles came up at a stop, as for the comforts.
check(snap.station.length >= 1 || stationSeen, `station upgrades on show at stops or bought (${snap.station.join(', ') || 'none bought'}, ${stationSeen ? 'seen' : 'never seen'})`);
if (snap.switches.goals) check(snap.objective >= 12, `the objective chain kept moving (${snap.objective} goals done)`);
else check(snap.objective === 0, `the goal chain is switched off (${snap.objective} goals done)`);
// Session 39 found comforts never on show (a dear refit held the spot). Final audit (B01): earned helpers are now
// hired as soon as earned, so the autopilot's first 18 minutes may spend on them first: on show is what is checked.
check(snap.comforts >= 1 || comfortSeen, `comforts on show or bought (${snap.comforts} bought, ${comfortSeen ? 'seen' : 'never seen'})`);
// One trip, one sleep (session 22).
const trip = snap.trip;
check(trip.trips >= 10 && trip.sleeps >= 5, `guests made whole trips (${trip.trips} boarded, ${trip.sleeps} lights out, ${trip.requests} requests)`);
check(trip.sleptTwice === 0, `no guest slept twice (${trip.sleptTwice})`);
check(trip.repeats === 0 && trip.misplaced === 0, `every request fits its part of the night and class, none repeated (${trip.repeats} repeated, ${trip.misplaced} out of place)`);
check(trip.turnarounds >= 5, `rooms tidied between guests (${trip.turnarounds} rooms)`);
check(trip.overstayed === 0, `every guest got off at their stop, whatever they were doing (${trip.overstayed} still aboard, ${trip.unhappy} left short of something)`);
check(trip.orphanShoes === 0, `no shoes left by a door after their guest had gone (${trip.orphanShoes})`);
const phases = ['settling in', 'lights out', 'wake-up', 'arrival'].map((p) => tripLines.filter((l) => l.includes(`→ ${p}`)).length);
check(phases.every((n) => n > 0), `a debug line on every guest phase change (settling in ${phases[0]}, lights out ${phases[1]}, wake-up ${phases[2]}, arrival ${phases[3]})`);

const picks = await page.evaluate(() => window.__picks);
check(picks.total > 10 && picks.unneeded === 0, `every pickup was needed (${picks.total} picked, ${picks.unneeded} unneeded, ${picks.returned} returned)`);

const ads = await page.evaluate(() => window.__interstitials);
// Forced ads (owner and publisher, "Ads and tracking"): one after every stop's departure, except a new player's first
// two, never in the first 3 minutes of the first session, at least 60 s apart. Without a real network (the web build)
// the same rules run as a shadow decision on every departure and nothing is shown, so the rules are checked on that.
const forced = await page.evaluate(() => window.nightExpress.monetization.forcedAds);
const decisions = await page.evaluate(() => window.nightExpress.monetization.forcedLog.map((r) => ({ ...r })));
const would = decisions.filter((d) => d.verdict === 'ok' && d.result !== 'playerBusy');
if (!forced) check(ads.length === 0 && would.length > 0, `no forced ads without a real ad network; the shadow rules place ${would.length} of ${decisions.length} departures`);
else check(ads.length > 0, `forced interstitials shown through the ad network (${ads.length})`);
check(decisions.every((d) => (d.spot === 'ride' ? d.phase === 'onTheMove' : d.phase === 'departing')), `every forced-ad decision at a departure or, as a catch-up, on the ride (${decisions.length}, ${decisions.filter((d) => d.spot === 'ride').length} on the ride)`);
// Owner (3 Dec): "ads like every 3 minutes or less": after the first, no gap much over `ads.maxGapSeconds` (180 s) while playing.
const gaps = would.slice(1).map((d, i) => d.life - would[i].life);
check(gaps.every((g) => g <= 240), `forced ads every 3 minutes or so (gaps ${gaps.map((g) => Math.round(g)).join(', ')} s)`);
// Owner (3 Dec): no forced ad in a new player's first 5 minutes of play (was: the first two departures and 3 minutes).
check(would.every((d) => d.life >= 300), `no forced ad in a new player's first 5 minutes (first at ${would[0] ? Math.round(would[0].life) : '-'} s)`);
check(would.every((d, i) => i === 0 || d.life - would[i - 1].life >= 60), 'forced ads at least 60 s apart');

// Standing in a doorway as the doors shut must never trap the conductor inside the wall.
const door = await page.evaluate(() => {
  const g = window.nightExpress;
  g.paused = true;
  g.setAutopilot(false);
  for (let i = 0; i < 800 && g.journey.phase !== 'stationStop'; i++) g.simulate(0.5);
  const d = g.map.doors()[0];
  for (let i = 0; i < 400 && g.journey.phase === 'stationStop'; i++) { g.player.pos.x = 2.15; g.player.pos.z = d.inside.z; g.simulate(0.25); }
  g.simulate(1);
  const before = { x: g.player.pos.x, z: g.player.pos.z };
  g.input.override = { x: -1, y: 0 };
  g.simulate(1);
  g.input.override = null;
  return { walkable: g.map.walk.isWalkable(g.player.pos.x, g.player.pos.z), moved: Math.hypot(g.player.pos.x - before.x, g.player.pos.z - before.z) };
});
check(door.walkable && door.moved > 0.5, `a doorway shutting never traps the conductor (walked ${door.moved.toFixed(2)} m after)`);

// The save must survive a reload with progress intact.
// Counted at the moment of saving: the doorway test above runs more of the sim, and a tile can finish in it.
const before = await page.evaluate(() => { const g = window.nightExpress; g.setAutopilot(false); g.save.saveNow(); return g.data.route.unlocked.length; });
// The reload is an ordinary launch (real time, not held in lockstep), so the draw-call check below sees play. It comes
// three hours later, as a returning player's does: the welcome back with its doubles is raised while the game starts
// (gems v2 shipped a crash there: the card asked the game for its ads before the UI knew the game).
const leftAt = await page.evaluate(() => Date.now());
await page.goto('about:blank');
await page.clock.pauseAt(leftAt + 3 * 3600e3);
await page.clock.resume();
await page.goto(`file://${file}`);
const booted = await page.waitForFunction(() => !!window.nightExpress?.data, null, { timeout: 30000 }).then(() => true, () => false);
check(booted, 'a returning player\'s launch, three hours later, boots');
if (!booted) {
  await browser.close();
  console.log(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
await page.waitForTimeout(300);
const after = await page.evaluate(() => ({ unlocked: window.nightExpress.data.route.unlocked.length, cabins: window.nightExpress.train.openCabinCount() }));
check(after.unlocked === before, `save survives a reload (${after.unlocked}/${before} unlocks)`);
check(after.cabins === snap.openCabins, `cabins bought are still open after a reload (${after.cabins}/${snap.openCabins})`);
// The welcome back waits behind the loading screen (sheets are held until the game is settled), so wait for that first.
await page.waitForFunction(() => window.nightExpress?.booted, null, { timeout: 180000 }).catch(() => undefined);
const offline = await page.evaluate(() => window.nightExpress.analytics.history.find((h) => h.event === 'offline_earnings')?.params?.amount ?? 0);
const welcome = await page.waitForSelector('.welcome-back .db-collect', { timeout: 60000 }).then(() => true, () => false);
const cashBefore = await page.evaluate(() => window.nightExpress.wallet.get('cash'));
if (welcome) await page.click('.welcome-back .db-collect');
await page.waitForTimeout(1500);
const cashAfter = await page.evaluate(() => window.nightExpress.wallet.get('cash'));
check(offline > 0 && welcome && cashAfter > cashBefore, `the welcome back shows and Collect pays (${offline} earned away, ${cashBefore} → ${cashAfter})`);

// Draw calls in play, not in the loading screen's warm-up (it draws every layer once, culling off, on purpose).
await page.waitForFunction(() => { const g = window.nightExpress; return !g.loading && !g.paused; }, null, { timeout: 30000 });
await page.waitForTimeout(2000);
const perf = await page.evaluate(() => ({ draws: window.nightExpress.stage.drawCalls }));
check(perf.draws < 200, `${perf.draws} draw calls (budget 200)`);
check(errors.length === 0, `no console errors${errors.length ? ':\n  ' + [...new Set(errors)].slice(0, 8).join('\n  ') : ''}`);

await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll smoke checks passed.');
process.exit(failures.length ? 1 : 0);
