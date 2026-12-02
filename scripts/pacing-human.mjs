// The final audit's human playthroughs (owner: "build human player profiles on top of [the pacing bot] and play the
// entire game: Route 1 from the first second, the Grand Departure, then the whole Riviera to its end").
// Reached through the pacing simulator: node scripts/pacing.mjs --human=casual,average,engaged --seeds=1,2,3 [--out=docs/audit/runs/h]
//
// Each run is a person: the autopilot with a human layer (Autopilot.human: reaction delays, hesitation at new jobs,
// noticing late what is off screen or newly affordable, detours and wrong turns, a wobbly stick, buying the cheap thing
// instead of saving), popups read for a few seconds, and play in sessions on real days: the app closed and relaunched
// between them on Playwright's fake clock, so offline earnings and the return screen happen as they would for a player.
// Everything runs in lockstep (`?sim=1`), seeded, so a seed replays exactly.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node22/lib/node_modules/playwright'); }

/** The three people (owner's brief). Session lengths are minutes on the clock (play plus reading cards). */
export const PROFILES = {
  casual: {
    human: { react: [0.8, 1.5], hesitate: [3, 6], notice: [2, 6], noticeTile: [20, 120], missTile: 0.5, reactGap: 4, detour: 0.22, wrong: 0.15, wobble: 0.28, saveChance: 0.35 },
    idle: 0.45, session: [4, 8], perDay: [2, 3], read: [3, 4], acceptAfter: 5,
  },
  average: {
    human: { react: [0.5, 1.1], hesitate: [2, 4], notice: [1, 3], noticeTile: [8, 60], missTile: 0.35, reactGap: 6, detour: 0.12, wrong: 0.08, wobble: 0.16, saveChance: 0.6 },
    idle: 0.3, session: [8, 15], perDay: [3, 4], read: [2, 3.5], acceptAfter: 10,
  },
  engaged: {
    human: { react: [0.4, 0.7], hesitate: [1, 2], notice: [0.5, 1.5], noticeTile: [2, 12], missTile: 0.15, reactGap: 9, detour: 0.05, wrong: 0.03, wobble: 0.08, saveChance: 0.85 },
    idle: 0.12, session: [20, 30], perDay: [2, 3], read: [2, 3], acceptAfter: 15,
  },
};
/** The install: a Monday at noon (UTC, which the game's daily calendar uses). */
const START = Date.UTC(2026, 0, 5, 12, 0, 0);
const DAY = 24 * 3600 * 1000;
/** Calendar days count from the install day's midnight. */
const MIDNIGHT = START - 12 * 3600 * 1000;
const dayOf = (t) => Math.floor((t - MIDNIGHT) / DAY);
const CHUNK = 5;
const QUALITY = 'low';
/** Seconds a watched Grand Departure takes on the real path (the fast path skips it): hero 15, cards, lever, depot, tunnel, arrival, chest. */
const DEPARTURE_WATCH = 95;

export async function runHuman(args) {
  const names = String(args.human).split(',');
  const seeds = String(args.seeds ?? '1').split(',').map(Number);
  const out = args.out ?? 'docs/audit/runs/h';
  const maxDays = Number(args.days ?? 40);
  const parallel = Number(args.parallel ?? 3);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const jobs = names.flatMap((p) => seeds.map((s) => ({ p, s })));
  let next = 0;
  const results = [];
  await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, async (_, lane) => {
    await new Promise((r) => setTimeout(r, lane * 25000));
    while (next < jobs.length) {
      const j = jobs[next++];
      try { results.push(await person(browser, j.p, j.s, out, maxDays, args)); } catch (e) { console.log(`[${j.p} s${j.s}] FAILED: ${e.stack ?? e}`); }
    }
  }));
  await browser.close();
  for (const r of results) console.log(r.summary);
}

/** A small seeded random for the schedule (separate from the game's and the autopilot's). */
function rng(seed) {
  let st = (seed * 2654435761) >>> 0;
  return () => {
    st = (st + 0x6d2b79f5) >>> 0;
    let t = st;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function person(browser, name, seed, out, maxDays, args) {
  const prof = PROFILES[name];
  const rand = rng(seed * 101 + name.length);
  const span = (r) => r[0] + rand() * (r[1] - r[0]);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const rows = []; // the CSV
  const row = (...cols) => rows.push(cols.map((c) => (c == null ? '' : String(c).replace(/,/g, ';'))).join(','));
  row('type', 'route', 'active_min', 'day', 'session', 'clock', 'name', 'value', 'detail');
  const errors = new Map();
  const say = (s) => process.stderr.write(`[${name} s${seed}] ${s}\n`);

  let clock = START; // wall clock (ms)
  let day = 0, sessionNo = 0, sessionsToday = 0;
  let todayPlan = 2 + (rand() < 0.5 ? 1 : 0); // day 0: 2–3 sessions
  let done = false;
  let routeId = 'countryside';
  let routeCompleteAt = null; // active seconds
  let lastBuyActive = 0;
  let lastCash = 0, lastGems = 0, lastMiles = 0;
  let gemsIn = 0, gemsOut = 0, milesIn = 0, milesOut = 0;
  const curBy = new Map(); // `gems:+source` → amount
  const curDay = new Map(); // `day:gems` → amount earned that day
  const seenUnlocks = new Set();
  const seenStops = new Set();
  const milestones = {};
  let lastCarriages = 0, lastLevel = 0;
  let departureAt = null;
  let rivieraStart = null;
  const purchaseTimes = [];

  try {
  while (!done && day < maxDays) {
    sessionNo++;
    sessionsToday++;
    const length = (args.sessionSeconds ? Number(args.sessionSeconds) : span(prof.session) * 60); // wall seconds
    const page = await ctx.newPage();
    page.on('pageerror', (e) => say(`pageerror ${e.message}`));
    page.on('pageerror', (e) => errors.set(`pageerror: ${e.message}`, (errors.get(`pageerror: ${e.message}`) ?? 0) + 1));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const k = `${m.type()}: ${m.text().slice(0, 160)}`; errors.set(k, (errors.get(k) ?? 0) + 1); } });
    // Playwright's clock belongs to the context: installed once, then moved on to each session's start and let run.
    if (sessionNo === 1) await page.clock.install({ time: clock });
    else {
      await page.clock.pauseAt(clock);
      await page.clock.resume();
    }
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
    }, seed * 7919 + 13 + sessionNo);
    const boot = async () => {
      await page.waitForTimeout(500);
      await page.mouse.click(195, 700);
      for (let i = 0; ; i++) {
        const st = await page.evaluate(() => { const g = window.nightExpress; return g ? (g.booted ? 'booted' : `loading ${g.loading}`) : 'none'; }).catch((e) => `eval ${e.message}`);
        if (st === 'booted') break;
        if (i > 300) throw new Error(`boot stuck: ${st}`);
        if (i % 20 === 19) say(`boot waiting: ${st}`);
        await page.waitForTimeout(2000);
      }
      const loaded = await page.evaluate(() => Date.now());
      await page.clock.pauseAt(loaded + 1000);
      return page.evaluate(({ human, idle, auto, ads }) => {
        const g = window.nightExpress;
        window.__nxReseed();
        g.skipIntro?.();
        g.paused = true;
        g.setAutopilot(true);
        g.autopilot.idleShare = idle;
        g.autopilot.human = human;
        g.autopilot.seedWith(auto);
        // Gems v2 (§8.4): ADS=1 is a player who takes every capped reward ad on offer.
        g.autopilot.watchAds = ads;
        // Every analytics event worth a line in the audit, with the active time it happened at.
        window.__ev = [];
        // Gems and Rail Miles by source and sink (the gems-per-day table).
        window.__cur = window.__cur ?? [];
        if (!g.wallet.__tallied) {
          g.wallet.__tallied = true;
          const add = g.wallet.add.bind(g.wallet), spend = g.wallet.trySpend.bind(g.wallet);
          g.wallet.add = (k, a, s) => { if (k !== 'cash' && a > 0) window.__cur.push([k, s, a]); return add(k, a, s); };
          g.wallet.trySpend = (k, a, s) => { const ok = spend(k, a, s); if (ok && k !== 'cash' && a > 0) window.__cur.push([k, s, -a]); return ok; };
        }
        const keep = new Set(['offline_earnings', 'economy_stuck', 'station_watchdog', 'staff_hired', 'carriage_coupled', 'route_level_up', 'route_leave', 'route_unlock', 'session_start', 'interstitial_shown', 'error']);
        const orig = g.analytics.log.bind(g.analytics);
        g.analytics.log = (e, p) => { if (keep.has(e)) window.__ev.push({ t: g.lifetimeSeconds(), e, p }); return orig(e, p); };
        // What the boot itself logged before the hook (the offline return).
        for (const h of g.analytics.history) if (h.event === 'offline_earnings') window.__ev.push({ t: g.lifetimeSeconds(), e: h.event, p: h.params });
        return { route: g.route?.id ?? 'countryside' };
      }, { human: prof.human, idle: prof.idle, auto: seed * 1000 + sessionNo, ads: process.env.ADS === '1' });
    };
    await page.goto(`file://${resolve(process.env.PAGE ?? 'dist/index.html')}?seed=${seed}&sim=1&quality=${QUALITY}${process.env.EXTRA_QUERY ?? ''}`, { timeout: 300000 });
    let info = await boot();
    routeId = info.route;
    const startActive = await page.evaluate(() => window.nightExpress.lifetimeSeconds());
    row('session', routeId, (startActive / 60).toFixed(2), day, sessionNo, new Date(clock).toISOString(), 'start', length.toFixed(0), '');
    let wall = 0; // seconds of this session on the clock
    let reading = 0;
    let lastMinute = Math.floor(startActive / 60);
    while (wall < length) {
      const snap = await page.evaluate((c) => {
        const g = window.nightExpress;
        g.simulate(c);
        const scrim = document.querySelector('.scrim');
        let card = null;
        if (scrim) {
          card = (scrim.querySelector('.sheet')?.className ?? scrim.className).replace(/\s+/g, '.');
          // The golden ticket is handled by the harness (it decides when to leave); everything else: the default, or
          // the button a player taps to move on.
          if (!scrim.querySelector('.golden-ticket') && !scrim.querySelector('.gt-board')) {
            const choice = scrim.querySelector('[data-default]');
            if (choice) choice.click();
            else {
              let hit = false;
              for (const b of scrim.querySelectorAll('.btn')) if (/^(Collect|Maybe later|Claim|Continue|Nice!|OK|Great|Thanks)/i.test(b.textContent.trim())) { b.click(); hit = true; break; }
              if (!hit) scrim.querySelector('.close, .x, [aria-label="Close"]')?.click();
            }
          } else scrim.querySelector('.gt-stay')?.click();
        }
        const cash = g.wallet.get('cash');
        const u = g.unlocks;
        const open = u.defs.filter((d) => !u.isUnlocked(d.id));
        const listed = open.filter((d) => u.isAvailable(d.id));
        const cheapest = listed.sort((a, b) => u.remaining(a.id) - u.remaining(b.id))[0];
        const couple = g.tiles.coupling?.();
        const now = g.time;
        const reqs = g.guests.openRequests();
        const ev = window.__ev.splice(0);
        const cur = (window.__cur ?? []).splice(0);
        return {
          t: g.lifetimeSeconds(), cur, card, cash: Math.floor(cash), gems: g.wallet.get('gems'), miles: g.wallet.get('railMiles'),
          level: g.progression.level, stars: g.progression.stars, carriages: g.train.count, maxCarriages: g.route?.maxCarriages ?? 8,
          staff: g.staff.members.length, unlocked: g.data.route.unlocked.slice(),
          defs: u.defs.map((d) => ({ id: d.id, kind: d.kind, price: d.price, label: d.label })), open: open.length,
          cheapest: cheapest ? { id: cheapest.id, label: cheapest.label, left: Math.round(u.remaining(cheapest.id) - cash) } : null,
          couple: couple ? { id: couple.def.id, left: Math.round(u.remaining(couple.def.id) - cash) } : null,
          income: g.autopilot.incomeRate,
          complete: !!g.routeLine?.complete, route: g.route?.id ?? 'countryside',
          late: reqs.filter((x) => now - x.requestAt >= 18).length, requests: reqs.length,
          grumpy: g.guests.list.filter((x) => x.grumpy).length,
          reason: g.guidance.reason, idle: Math.round(g.idleSeconds), hes: Math.round(g.autopilot.hesitated), by: Object.entries(g.autopilot.pauseBy).map(([k, v]) => `${k} ${Math.round(v)}`).join(' '), det: Math.round(g.autopilot.detoured),
          phase: g.journey.phase, stops: g.station.stopLog.slice(-6), event: g.stationEvents?.active?.id ?? null, ev,
        };
      }, CHUNK);
      // Reading a card: the game is paused under it, the clock is not.
      let extra = 0;
      if (snap.card) { extra = span(prof.read); reading += extra; row('card', snap.route, (snap.t / 60).toFixed(2), day, sessionNo, '', snap.card, extra.toFixed(1), ''); }
      await page.clock.runFor((CHUNK + extra) * 1000);
      wall += CHUNK + extra;
      const a = snap.t;
      for (const e of snap.ev) row('event', snap.route, (e.t / 60).toFixed(2), day, sessionNo, '', e.e, JSON.stringify(e.p).replace(/,/g, ';'), '');
      const defs = Object.fromEntries(snap.defs.map((d) => [d.id, d]));
      for (const id of snap.unlocked) {
        const key = `${snap.route}:${id}`;
        if (seenUnlocks.has(key)) continue;
        seenUnlocks.add(key);
        const d = defs[id] ?? { kind: '?', price: 0, label: id };
        const gap = a - lastBuyActive;
        lastBuyActive = a;
        purchaseTimes.push(a);
        row('purchase', snap.route, (a / 60).toFixed(2), day, sessionNo, '', id, d.price, `${d.kind}|${d.label}|gap ${Math.round(gap)}s`);
      }
      if (snap.carriages !== lastCarriages) {
        if (snap.carriages > lastCarriages) for (let n = Math.max(lastCarriages + 1, 2); n <= snap.carriages; n++) { milestones[`${snap.route} carriage ${n}`] = a; row('milestone', snap.route, (a / 60).toFixed(2), day, sessionNo, '', `carriage ${n}`, '', ''); }
        lastCarriages = snap.carriages;
      }
      if (snap.level !== lastLevel) {
        if (snap.level > lastLevel) for (let n = Math.max(lastLevel + 1, 2); n <= snap.level; n++) { milestones[`${snap.route} level ${n}`] = a; row('milestone', snap.route, (a / 60).toFixed(2), day, sessionNo, '', `level ${n}`, '', ''); }
        lastLevel = snap.level;
      }
      for (const s of snap.stops) {
        const k = `${snap.route}:${s.stop}`;
        if (seenStops.has(k)) continue;
        seenStops.add(k);
        row('stop', snap.route, (a / 60).toFixed(2), day, sessionNo, '', s.station, s.seconds, `stars ${s.stars}|event ${s.event ?? '-'}|bell ${s.bell}|on ${s.boarded}|off ${s.alighted}|cars ${s.carriages}`);
      }
      for (const [k, src, a] of snap.cur ?? []) {
        const key = `${k}:${a > 0 ? '+' : '-'}${src}`;
        curBy.set(key, (curBy.get(key) ?? 0) + a);
        const dk = `${day}:${k}`;
        if (a > 0) curDay.set(dk, (curDay.get(dk) ?? 0) + a);
      }
      // Currencies in and out (sampled; a rise is earned, a fall is spent).
      if (snap.gems > lastGems) gemsIn += snap.gems - lastGems; else gemsOut += lastGems - snap.gems;
      if (snap.miles > lastMiles) milesIn += snap.miles - lastMiles; else milesOut += lastMiles - snap.miles;
      lastGems = snap.gems; lastMiles = snap.miles; lastCash = snap.cash;
      const minute = Math.floor(a / 60);
      if (minute > lastMinute) {
        lastMinute = minute;
        row('minute', snap.route, (a / 60).toFixed(2), day, sessionNo, '', 'state', snap.cash, `income ${snap.income.toFixed(2)}/s|gems ${snap.gems}|miles ${snap.miles}|lvl ${snap.level}|stars ${snap.stars}|cars ${snap.carriages}|open ${snap.open}|requests ${snap.requests}|late ${snap.late}|grumpy ${snap.grumpy}|reason ${snap.reason}|idle ${snap.idle}|hes ${snap.hes} (${snap.by})|det ${snap.det}|phase ${snap.phase}`);
      }
      // Route complete, the Grand Departure and the end.
      const allBought = snap.open === 0;
      if (snap.complete && routeCompleteAt == null) { routeCompleteAt = a; milestones[`${snap.route} route complete`] = a; row('milestone', snap.route, (a / 60).toFixed(2), day, sessionNo, '', 'route complete', '', ''); }
      if (allBought && snap.carriages >= snap.maxCarriages && !milestones[`${snap.route} everything bought`]) { milestones[`${snap.route} everything bought`] = a; row('milestone', snap.route, (a / 60).toFixed(2), day, sessionNo, '', 'everything bought', '', ''); }
      if (snap.route === 'countryside' && snap.complete && (allBought || a - routeCompleteAt >= prof.acceptAfter * 60)) {
        // Leaves for the Riviera: the line opens (the real game plays the Grand Departure; here its time is added to the clock).
        departureAt = a;
        row('milestone', snap.route, (a / 60).toFixed(2), day, sessionNo, '', 'grand departure', DEPARTURE_WATCH, `unbought ${snap.open}`);
        say(`Grand Departure at ${(a / 60).toFixed(1)} min (day ${day}, session ${sessionNo}), ${snap.open} unbought`);
        const nav = page.waitForEvent('load', { timeout: 900000 });
        await page.evaluate(() => window.nightExpress.routeLine.open());
        await page.clock.runFor(8000);
        await nav;
        // The clock was paused for the lockstep: the reloaded page needs it running to load (as a new session's does).
        await page.clock.resume();
        info = await boot();
        // The fast path skips the arrival's chest; a player gets it (config/lineTransition.ts: 150 gems since gems v2,
        // when Rail Miles went; was 120 gems and 10 Rail Miles).
        await page.evaluate(() => { const g = window.nightExpress; g.wallet.add('gems', 150, 'line'); });
        wall += DEPARTURE_WATCH;
        routeCompleteAt = null;
        lastCarriages = 0; lastLevel = 0;
        rivieraStart = await page.evaluate(() => window.nightExpress.lifetimeSeconds());
        row('milestone', 'riviera', (rivieraStart / 60).toFixed(2), day, sessionNo, '', 'riviera start', '', '');
        continue;
      }
      if (snap.route === 'riviera' && snap.complete && (allBought || a - routeCompleteAt >= 30 * 60)) { done = true; break; }
    }
    // The session ends: why would they come back? (what is nearly affordable, and how far off at their income)
    const end = await page.evaluate(() => {
      const g = window.nightExpress;
      const u = g.unlocks;
      const cash = g.wallet.get('cash');
      const listed = u.defs.filter((d) => !u.isUnlocked(d.id) && u.isAvailable(d.id)).map((d) => ({ label: d.label, kind: d.kind, left: Math.round(u.remaining(d.id) - cash) })).sort((a, b) => a.left - b.left);
      const couple = g.tiles.coupling?.();
      const r = { t: g.lifetimeSeconds(), cash: Math.floor(cash), income: g.autopilot.incomeRate, affordable: listed.filter((x) => x.left <= 0).length, next: listed.find((x) => x.left > 0) ?? null, couple: couple ? Math.round(u.remaining(couple.def.id) - cash) : null, level: g.progression.level, phase: g.journey.phase };
      // "Ads and tracking": every departure's forced-ad decision this session (the shadow rules: no real network here).
      r.ads = g.monetization.forcedLog.map((x) => ({ ...x }));
      g.toBackground();
      return r;
    });
    for (const d of end.ads) row('ad', routeId, (d.life / 60).toFixed(2), day, sessionNo, '', d.verdict === 'ok' && d.result !== 'playerBusy' ? 'shown' : 'skipped', d.session, `departure ${d.departure}|${d.verdict}${d.result ? `|${d.result}` : ''}`);
    row('session', routeId, (end.t / 60).toFixed(2), day, sessionNo, new Date(clock + wall * 1000).toISOString(), 'end', wall.toFixed(0), `reading ${reading.toFixed(0)}s|cash ${end.cash}|income ${end.income.toFixed(2)}/s|affordable now ${end.affordable}|next ${end.next ? `${end.next.label} in ${end.next.left}` : '-'}|coupling ${end.couple ?? '-'}|level ${end.level}|phase ${end.phase}`);
    await page.close();
    clock += wall * 1000;
    if (done) break;
    // The break: later the same day, or overnight to the next day's first session.
    if (sessionsToday >= todayPlan) {
      const lastEnd = clock;
      clock += span([8, 20]) * 3600 * 1000;
      day = dayOf(clock);
      sessionsToday = 0;
      todayPlan = day === 1 ? 2 : Math.round(span(prof.perDay));
      row('break', routeId, '', day, sessionNo, new Date(clock).toISOString(), 'overnight', ((clock - lastEnd) / 3600000).toFixed(1), 'hours');
    } else {
      const gap = span([1.5, 5]) * 3600 * 1000;
      clock += gap;
      const d = dayOf(clock);
      if (d !== day) { day = d; sessionsToday = 1; }
      row('break', routeId, '', day, sessionNo, new Date(clock).toISOString(), 'gap', (gap / 3600000).toFixed(1), 'hours');
    }
    say(`session ${sessionNo} done: day ${day}, ${(end.t / 60).toFixed(1)} active min, level ${end.level}`);
  }
  } catch (e) {
    // A harness failure keeps what was played so far (the CSV was only written at the end).
    for (const [k, n] of errors) row('error', '', '', '', '', '', k, n, '');
    row('error', routeId, '', day, sessionNo, '', 'harness failure', 1, String(e.message ?? e).replace(/[\n,]/g, ' ').slice(0, 200));
    writeFileSync(`${out}-${name}-s${seed}.csv`, rows.join('\n') + '\n');
    throw e;
  }
  await ctx.close();
  for (const [k, n] of errors) row('error', '', '', '', '', '', k, n, '');
  for (const [k, n] of [...curBy].sort()) row('currency', '', '', '', '', '', k, Math.round(n), '');
  for (const [k, n] of [...curDay].sort()) row('currencyDay', '', '', k.split(':')[0], '', '', k.split(':')[1], Math.round(n), '');
  writeFileSync(`${out}-${name}-s${seed}.csv`, rows.join('\n') + '\n');
  const fmt = (k) => (milestones[k] != null ? (milestones[k] / 60).toFixed(1) : '-');
  const summary = `[${name} s${seed}] ${sessionNo} sessions over ${day + 1} days; R1 complete ${fmt('countryside route complete')}, departure ${departureAt != null ? (departureAt / 60).toFixed(1) : '-'}, Riviera complete ${fmt('riviera route complete')}, everything ${fmt('riviera everything bought')}; gems +${gemsIn}/-${gemsOut}, miles +${milesIn}/-${milesOut}; ${errors.size} distinct errors/warnings`;
  return { summary };
}

/**
 * The final audit (Part 3): kill the app at chosen moments and check the save. The Average person plays; at each moment
 * the renderer is crashed outright (CDP Page.crash: no unload, no save on the way out, as an OS kill), the game is
 * launched again and compared with the save that was on disk and with what was in memory. Moments by kind: random play,
 * mid-station, mid-purchase (a tile part-paid), on the offline return card, during a coupling's roll-in and during a refit.
 * node scripts/pacing.mjs --kills=30 [--seed=1] [--out=docs/audit/kills]
 */
export async function runKills(args) {
  const seed = Number(args.seed ?? 1);
  const out = args.out ?? 'docs/audit/kills';
  const want = Number(args.kills ?? 30);
  const plan = ['random', 'station', 'purchase', 'offline', 'growing', 'random', 'station', 'purchase', 'growing', 'offline'];
  process.stderr.write('[kills] launching\n');
  const launchArgs = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };
  let browser = await playwright.chromium.launch(launchArgs);
  let ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  process.stderr.write('[kills] browser up\n');
  const prof = PROFILES.average;
  let clock = START;
  let first = true;
  const rows = ['n,kind,active_min,phase,detail,mem_cash,mem_unlocks,mem_level,mem_stars,saved_cash,saved_unlocks,saved_level,after_cash,after_unlocks,after_level,after_stars,lost_cash,lost_unlocks,lost_seconds,save_ok,plays_on,errors'];
  const say = (s) => process.stderr.write(`[kills] ${s}\n`);
  let page = null;
  const open = async () => {
    page = await ctx.newPage();
    page.__errors = [];
    page.on('pageerror', (e) => page.__errors.push(e.message));
    if (first) { await page.clock.install({ time: clock }); first = false; } else { await page.clock.pauseAt(clock); await page.clock.resume(); }
    say('opening the game');
    await page.goto(`file://${resolve(process.env.PAGE ?? 'dist/index.html')}?seed=${seed}&sim=1&quality=${QUALITY}`, { timeout: 300000 });
    await page.waitForTimeout(500);
    await page.mouse.click(195, 700);
    for (let i = 0; ; i++) {
      if (i % 20 === 19) say(`boot waiting ${i}`);
      const st = await page.evaluate(() => window.nightExpress?.booted ?? false).catch(() => false);
      if (st) break;
      if (i > 300) throw new Error('boot stuck');
      await page.waitForTimeout(2000);
    }
    const loaded = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(loaded + 1000);
    clock = loaded + 1000;
    await page.evaluate(({ human, idle }) => { const g = window.nightExpress; g.skipIntro?.(); g.paused = true; g.setAutopilot(true); g.autopilot.idleShare = idle; g.autopilot.human = human; }, { human: prof.human, idle: prof.idle });
    say('booted');
  };
  const state = () => page.evaluate(() => {
    const g = window.nightExpress;
    const u = g.unlocks;
    const part = u.defs.filter((d) => !u.isUnlocked(d.id)).reduce((a, d) => a + (d.price - u.remaining(d.id)), 0);
    return { t: g.lifetimeSeconds(), cash: Math.floor(g.wallet.get('cash')), part: Math.round(part), unlocks: g.data.route.unlocked.length, level: g.progression.level, stars: Math.round(g.progression.stars), phase: g.journey.phase, growing: g.train.growing, offline: !!document.querySelector('.scrim .offline, .scrim .offline-sheet') };
  });
  const saved = () => page.evaluate(() => {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith('nightexpress.save') && !k.endsWith('.bak') && !k.includes('backup'));
    const raw = localStorage.getItem(keys.sort((a, b) => a.length - b.length)[0]);
    const d = JSON.parse(raw);
    return { cash: Math.floor(d.wallet.cash + Object.values(d.route.partial ?? {}).reduce((a, b) => a + b, 0) + (d.route.floorCash ?? 0)), unlocks: d.route.unlocked.length, level: d.route.level, t: d.profile.lifetimePlaySeconds };
  });
  const step = (sec) => page.evaluate((c) => {
    const g = window.nightExpress;
    g.simulate(c);
    const scrim = document.querySelector('.scrim');
    if (scrim) { const c2 = scrim.querySelector('[data-default]') ?? [...scrim.querySelectorAll('.btn')].find((b) => /^(Collect|Maybe later|Claim|Continue|Nice!|OK)/i.test(b.textContent.trim())); c2?.click(); }
  }, sec).then(() => page.clock.runFor(sec * 1000));
  await open();
  let n = 0;
  let k = 0;
  let sinceKill = 0;
  while (n < want) {
    const kind = plan[k % plan.length];
    // Play until the moment for this kind of kill comes (at least a minute after the last one).
    let hit = null;
    for (let i = 0; i < 2400 && !hit; i++) {
      if (kind === 'offline') break;
      await step(1);
      sinceKill++;
      if (sinceKill % 30 === 0) say(`played ${sinceKill} s since the last kill`);
      if (sinceKill < 60) continue;
      const s = await state();
      if (kind === 'random' && Math.random() < 0.02) hit = s;
      if (kind === 'station' && s.phase === 'stationStop') hit = s;
      if (kind === 'purchase' && s.part > 0) hit = s;
      if (kind === 'growing' && s.growing) hit = s;
    }
    let detail = '';
    if (kind === 'offline') {
      // Away three hours, back to the offline card, killed with the money uncollected.
      await page.evaluate(() => window.nightExpress.toBackground());
      await page.close();
      clock += 3 * 3600 * 1000;
      await open();
      await page.waitForTimeout(500);
      hit = await state();
      detail = `offline card up: ${hit.offline}`;
    }
    if (!hit) { say(`no moment for ${kind}; skipped`); k++; continue; }
    n++;
    k++;
    const sv = await saved();
    // What is in localStorage at this instant is what a kill leaves (the game is paused in lockstep, so nothing writes
    // between this read and the crash). A crashed page's context will not open another page in Playwright, so the
    // relaunch is a fresh context given exactly that storage before any of the game's code runs.
    const disk = await page.evaluate(() => ({ ...localStorage }));
    const cdp = await ctx.newCDPSession(page);
    // Page.crash never answers (the page is gone): fire it and give the renderer a moment to die.
    cdp.send('Page.crash').catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    // The crash can take the whole headless browser down with it: start a new one (as the OS relaunching the app).
    await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 10000))]);
    browser = await playwright.chromium.launch(launchArgs);
    ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript((d) => { if (!sessionStorage.getItem('__nxRestored')) { localStorage.clear(); for (const [k, v] of Object.entries(d)) localStorage.setItem(k, v); sessionStorage.setItem('__nxRestored', '1'); } }, disk);
    first = true;
    clock += 20 * 1000;
    await open();
    await step(1);
    const after = await state();
    // Plays on: two more minutes, and a stop comes or the phase moves on.
    const phases = new Set([after.phase]);
    for (let i = 0; i < 24; i++) { await step(5); phases.add((await state()).phase); }
    const plays = phases.size > 1 && page.__errors.length === 0;
    const saveOk = after.unlocks >= sv.unlocks && after.level >= sv.level;
    const lost = { cash: hit.cash + hit.part - after.cash - after.part, unlocks: hit.unlocks - after.unlocks, seconds: Math.round(hit.t - after.t) };
    rows.push([n, kind, (hit.t / 60).toFixed(2), hit.phase, detail, hit.cash + hit.part, hit.unlocks, hit.level, hit.stars, sv.cash, sv.unlocks, sv.level, after.cash + after.part, after.unlocks, after.level, after.stars, lost.cash, lost.unlocks, lost.seconds, saveOk, plays, `"${page.__errors.join(' | ').replace(/"/g, "'")}"`].join(','));
    say(`${n} ${kind} at ${(hit.t / 60).toFixed(1)} min (${hit.phase}): save ${saveOk ? 'ok' : 'LOST'}, lost ${lost.cash} cash, ${lost.unlocks} unlocks, ${lost.seconds} s; plays on ${plays}`);
    sinceKill = 0;
    mkdirSync(out, { recursive: true });
    writeFileSync(`${out}/kills.csv`, rows.join('\n') + '\n');
  }
  await browser.close();
}

/**
 * The final audit (Part 1): the real-time check. One person (default Average, seed 1) plays one continuous session in
 * real time (no `?sim=1`, no fake clock: the page's own frame loop at a phone-sized viewport), sampled every 5 s; the
 * same person in lockstep (`--human=average --sessionSeconds=…`) gives the comparison. The game steps at a fixed 1/60 s
 * either way, so the milestones should match in game time.
 * node scripts/pacing.mjs --realtime=60 [--profile=average] [--seed=1] [--out=docs/audit/runs/realtime]
 */
export async function runRealtime(args) {
  const minutes = Number(args.realtime);
  const seed = Number(args.seed ?? 1);
  const name = args.profile ?? 'average';
  const prof = PROFILES[name];
  const out = args.out ?? 'docs/audit/runs/realtime';
  const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(args.dpr ?? 2) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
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
  }, seed * 7919 + 13 + 1);
  await page.goto(`file://${resolve(process.env.PAGE ?? 'dist/index.html')}?seed=${seed}&quality=${QUALITY}`, { timeout: 300000 });
  await page.waitForTimeout(500);
  await page.mouse.click(195, 700);
  await page.waitForFunction(() => window.nightExpress?.booted, null, { timeout: 600000, polling: 1000 });
  await page.evaluate(({ human, idle, auto }) => {
    const g = window.nightExpress;
    window.__nxReseed();
    g.skipIntro?.();
    g.setAutopilot(true);
    g.autopilot.idleShare = idle;
    g.autopilot.human = human;
    g.autopilot.seedWith(auto);
  }, { human: prof.human, idle: prof.idle, auto: seed * 1000 + 1 });
  const rows = ['real_s,active_min,carriages,level,unlocks,cash,fps,avg_ms,worst_ms,phase'];
  const t0 = Date.now();
  for (;;) {
    await page.waitForTimeout(5000);
    const s = await page.evaluate(() => {
      const g = window.nightExpress;
      const scrim = document.querySelector('.scrim');
      if (scrim && !scrim.querySelector('.golden-ticket')) {
        const c = scrim.querySelector('[data-default]') ?? [...scrim.querySelectorAll('.btn')].find((b) => /^(Collect|Maybe later|Claim|Continue|Nice!|OK|Great|Thanks)/i.test(b.textContent.trim()));
        c?.click();
      }
      const p = g.perfReport();
      return { t: g.lifetimeSeconds(), cars: g.train.count, level: g.progression.level, unlocks: g.data.route.unlocked.length, cash: Math.floor(g.wallet.get('cash')), fps: p.fps, avg: p.avgMs, worst: p.worstMs, phase: g.journey.phase };
    });
    rows.push([((Date.now() - t0) / 1000).toFixed(0), (s.t / 60).toFixed(2), s.cars, s.level, s.unlocks, s.cash, s.fps.toFixed(1), s.avg.toFixed(1), s.worst.toFixed(1), s.phase].join(','));
    if (rows.length % 12 === 1) process.stderr.write(`[realtime] ${((Date.now() - t0) / 60000).toFixed(1)} real min, ${(s.t / 60).toFixed(1)} active min, ${s.cars} carriages, level ${s.level}, ${s.fps.toFixed(0)} fps\n`);
    if (s.t >= minutes * 60) break;
  }
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(`${out}-${name}-s${seed}.csv`, rows.join('\n') + '\n');
  process.stderr.write(`[realtime] done; ${errors.length} page errors\n`);
  await browser.close();
}

/**
 * The final audit (Parts 4 and 5): a recording of a person's first minutes at phone size, frame by frame in lockstep
 * (`?capture=1`: each frame steps the game, the page's timers and its CSS by exactly 1/fps, then a screenshot), with
 * popups read for the profile's reading time before they are closed. Writes <dir>/frames/fNNNNN.jpg and <dir>/timeline.json;
 * ffmpeg makes the video.
 * node scripts/pacing.mjs --film=docs/audit/video/casual-first10 [--profile=casual] [--seed=1] [--minutes=10] [--fps=10]
 */
export async function runFilm(args) {
  const out = args.film;
  const name = args.profile ?? 'casual';
  const prof = PROFILES[name];
  const seed = Number(args.seed ?? 1);
  const fps = Number(args.fps ?? 10);
  const minutes = Number(args.minutes ?? 10);
  const dt = 1 / fps;
  mkdirSync(`${out}/frames`, { recursive: true });
  const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(args.dpr ?? 2) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: START });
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
    window.__stepCss = (ms) => {
      for (const a of document.getAnimations()) {
        if (a.playState === 'finished') continue;
        if (a.playState !== 'paused') a.pause();
        a.currentTime = (a.currentTime ?? 0) + ms;
      }
    };
  }, seed * 7919 + 13 + 1);
  await page.goto(`file://${resolve(process.env.PAGE ?? 'dist/index.html')}?seed=${seed}&capture=1&quality=${args.quality ?? 'medium'}`, { timeout: 300000 });
  await page.waitForTimeout(500);
  await page.mouse.click(195, 700);
  await page.waitForFunction(() => window.nightExpress?.booted, null, { timeout: 600000, polling: 1000 });
  const loaded = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(loaded + 1000);
  await page.evaluate(({ human, idle, auto }) => {
    const g = window.nightExpress;
    window.__nxReseed();
    g.skipIntro?.();
    g.setAutopilot(true);
    g.autopilot.idleShare = idle;
    g.autopilot.human = human;
    g.autopilot.seedWith(auto);
  }, { human: prof.human, idle: prof.idle, auto: seed * 1000 + 1 });
  const timeline = [];
  let cardSince = null;
  let readFor = 0;
  let rng = seed * 131 + 7;
  const rand = () => { rng = (rng * 1103515245 + 12345) & 0x7fffffff; return rng / 0x7fffffff; };
  const total = Math.round(minutes * 60 * fps);
  for (let f = 0; f < total; f++) {
    await page.clock.runFor(Math.round(dt * 1000));
    const st = await page.evaluate((d) => {
      const g = window.nightExpress;
      // A frame steps at most five 1/60 s steps (the catch-up cap), so a slower film simulates the rest first.
      const draw = Math.min(d, 5 / 60);
      if (d - draw > 1e-6) g.simulate(d - draw);
      g.captureFrame(draw);
      window.__stepCss(d * 1000);
      const scrim = document.querySelector('.scrim');
      return { t: g.lifetimeSeconds(), card: scrim ? (scrim.querySelector('.sheet')?.className ?? scrim.className) : null, level: g.progression.level, cars: g.train.count, cash: Math.floor(g.wallet.get('cash')), reason: g.guidance.reason, phase: g.journey.phase };
    }, dt);
    if (st.card && cardSince === null) { cardSince = f; readFor = prof.read[0] + rand() * (prof.read[1] - prof.read[0]); timeline.push({ frame: f, t: st.t, card: st.card }); }
    if (st.card && cardSince !== null && (f - cardSince) * dt >= readFor) {
      await page.evaluate(() => {
        const scrim = document.querySelector('.scrim');
        if (!scrim) return;
        if (scrim.querySelector('.golden-ticket')) { scrim.querySelector('.gt-stay')?.click(); return; }
        const c = scrim.querySelector('[data-default]') ?? [...scrim.querySelectorAll('.btn')].find((b) => /^(Collect|Maybe later|Claim|Continue|Nice!|OK|Great|Thanks)/i.test(b.textContent.trim()));
        if (c) c.click(); else scrim.querySelector('.close, .x, [aria-label="Close"]')?.click();
      });
      cardSince = null;
    }
    if (f % fps === 0) timeline.push({ frame: f, t: +st.t.toFixed(1), level: st.level, cars: st.cars, cash: st.cash, reason: st.reason, phase: st.phase });
    await page.screenshot({ path: `${out}/frames/f${String(f).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 85 });
    if (f % (fps * 30) === 0) process.stderr.write(`[film] ${(f / fps / 60).toFixed(1)} min filmed, level ${st.level}, ${st.cars} carriages\n`);
  }
  writeFileSync(`${out}/timeline.json`, JSON.stringify({ fps, profile: name, seed, errors, timeline }, null, 1));
  await browser.close();
}

/**
 * The final audit (Part 3): stability checks a phone goes through. Each opens the game from a played save (seed 1,
 * Average, 20 active minutes, route level 2 or more so the calendar and quests are on) and reports what happened:
 * background and resume (a call), the clock moved forward 30 days and back 2 days, the device date flipped between two
 * days (claiming the calendar each time), no network, a landscape rotation and back. node scripts/pacing.mjs --stability
 */
export async function runStability(args) {
  const out = args.out ?? 'docs/audit/stability';
  mkdirSync(out, { recursive: true });
  const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const results = [];
  const url = `file://${resolve(process.env.PAGE ?? 'dist/index.html')}?seed=1&sim=1&quality=${QUALITY}`;
  let storage = null;
  const say = (s) => process.stderr.write(`[stability] ${s}\n`);
  const open = async (time, opts = {}) => {
    const ctx = await browser.newContext({ viewport: opts.viewport ?? { width: 390, height: 844 }, offline: !!opts.offline });
    if (storage) await ctx.addInitScript((d) => { if (!sessionStorage.getItem('__nxR')) { localStorage.clear(); for (const [k, v] of Object.entries(d)) localStorage.setItem(k, v); sessionStorage.setItem('__nxR', '1'); } }, storage);
    const page = await ctx.newPage();
    page.__errors = [];
    page.on('pageerror', (e) => page.__errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') page.__errors.push(m.text().slice(0, 200)); });
    await page.clock.install({ time });
    await page.goto(url, { timeout: 300000 });
    await page.waitForTimeout(500);
    await page.mouse.click(195, 700);
    await page.waitForFunction(() => window.nightExpress?.booted, null, { timeout: 600000, polling: 1000 });
    const loaded = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(loaded + 1000);
    return { ctx, page };
  };
  const snap = (page) => page.evaluate(() => {
    const g = window.nightExpress;
    const scrim = document.querySelector('.scrim');
    return { t: Math.round(g.lifetimeSeconds()), cash: Math.floor(g.wallet.get('cash')), gems: g.wallet.get('gems'), miles: g.wallet.get('railMiles'), level: g.progression.level, unlocks: g.data.route.unlocked.length, card: scrim ? (scrim.querySelector('.sheet')?.className ?? scrim.querySelector('.wb-card')?.className ?? scrim.className) : null, loginDay: g.data.meta.login?.day ?? null, canClaim: g.meta.canClaimLogin(), phase: g.journey.phase };
  });
  const closeCards = (page) => page.evaluate(() => { for (let i = 0; i < 5; i++) { const s = document.querySelector('.scrim'); if (!s) break; (s.querySelector('[data-default]') ?? [...s.querySelectorAll('.btn')].find((b) => /^(Collect|Maybe later|Claim|Continue|Nice!|OK|Great|Thanks)/i.test(b.textContent.trim())) ?? s.querySelector('.close'))?.click(); } });
  const play = async (page, sec) => { for (let s = 0; s < sec; s += 5) { await page.evaluate(() => window.nightExpress.simulate(5)); await page.clock.runFor(5000); await closeCards(page); } };
  // A played save to start from.
  let clock = START;
  let { ctx, page } = await open(clock);
  await page.evaluate(() => { const g = window.nightExpress; g.skipIntro?.(); g.paused = true; g.setAutopilot(true); });
  await play(page, 20 * 60);
  const base = await snap(page);
  say(`base: ${JSON.stringify(base)}`);
  storage = await page.evaluate(() => { window.nightExpress.save.saveNow(); return { ...localStorage }; });
  clock = await page.evaluate(() => Date.now());
  // 1. Background and resume (a phone call): hidden 10 minutes, then back.
  await page.evaluate(() => window.nightExpress.toBackground());
  await page.clock.runFor(10 * 60 * 1000);
  await page.evaluate(() => window.nightExpress.toForeground());
  await page.waitForTimeout(300);
  const afterCall = await snap(page);
  await closeCards(page);
  await play(page, 60);
  const afterCallPlay = await snap(page);
  results.push({ check: 'background 10 min and resume', before: base, after: afterCall, playsOn: afterCallPlay.t > afterCall.t, errors: page.__errors.slice() });
  storage = await page.evaluate(() => { window.nightExpress.save.saveNow(); return { ...localStorage }; });
  clock = await page.evaluate(() => Date.now());
  await ctx.close();
  // 2. The clock moved forward 30 days.
  ({ ctx, page } = await open(clock + 30 * 86400 * 1000));
  const fwd = await snap(page);
  await closeCards(page);
  await play(page, 30);
  results.push({ check: 'clock +30 days', after: fwd, playsOnTo: (await snap(page)).t, errors: page.__errors.slice() });
  const fwdStorage = await page.evaluate(() => { window.nightExpress.save.saveNow(); return { ...localStorage }; });
  const fwdClock = await page.evaluate(() => Date.now());
  await ctx.close();
  // 3. Then back 2 days (before the last save).
  storage = fwdStorage;
  ({ ctx, page } = await open(fwdClock - 2 * 86400 * 1000));
  const back = await snap(page);
  await closeCards(page);
  await play(page, 30);
  results.push({ check: 'clock back 2 days', after: back, playsOnTo: (await snap(page)).t, errors: page.__errors.slice() });
  await ctx.close();
  // 4. The device date flipped between two days, claiming the login calendar each time (four opens).
  storage = fwdStorage;
  const claims = [];
  let st = fwdStorage;
  for (let i = 0; i < 4; i++) {
    storage = st;
    ({ ctx, page } = await open(fwdClock + (i % 2 === 0 ? 1 : 0) * 86400 * 1000 + i * 60000));
    const before = await snap(page);
    const got = await page.evaluate(() => window.nightExpress.meta.claimLogin(false));
    claims.push({ open: i, day: i % 2 === 0 ? 'tomorrow' : 'today', canClaim: before.canClaim, granted: got });
    st = await page.evaluate(() => { window.nightExpress.save.saveNow(); return { ...localStorage }; });
    await ctx.close();
  }
  results.push({ check: 'device date flipped between two days, the calendar claimed on each open', claims });
  // 5. No network.
  storage = fwdStorage;
  ({ ctx, page } = await open(fwdClock + 3600 * 1000, { offline: true }));
  await closeCards(page);
  await play(page, 60);
  results.push({ check: 'no network', after: await snap(page), errors: page.__errors.slice() });
  // 6. Rotation to landscape and back (the app is portrait-locked; a browser can still turn).
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => window.nightExpress.captureFrame?.(1 / 60));
  await page.screenshot({ path: `${out}/landscape.jpg`, type: 'jpeg', quality: 80 });
  await page.setViewportSize({ width: 390, height: 844 });
  await play(page, 10);
  await page.screenshot({ path: `${out}/portrait-again.jpg`, type: 'jpeg', quality: 80 });
  results.push({ check: 'landscape and back', after: await snap(page), errors: page.__errors.slice() });
  await ctx.close();
  writeFileSync(`${out}/stability.json`, JSON.stringify(results, null, 1));
  for (const r of results) say(JSON.stringify(r).slice(0, 400));
  await browser.close();
}
