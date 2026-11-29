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
  const seenUnlocks = new Set();
  const seenStops = new Set();
  const milestones = {};
  let lastCarriages = 0, lastLevel = 0;
  let departureAt = null;
  let rivieraStart = null;
  const purchaseTimes = [];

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
      return page.evaluate(({ human, idle, auto }) => {
        const g = window.nightExpress;
        window.__nxReseed();
        g.skipIntro?.();
        g.paused = true;
        g.setAutopilot(true);
        g.autopilot.idleShare = idle;
        g.autopilot.human = human;
        g.autopilot.seedWith(auto);
        // Every analytics event worth a line in the audit, with the active time it happened at.
        window.__ev = [];
        const keep = new Set(['offline_earnings', 'economy_stuck', 'station_watchdog', 'staff_hired', 'carriage_coupled', 'route_level_up', 'route_leave', 'route_unlock', 'session_start', 'interstitial_shown', 'error']);
        const orig = g.analytics.log.bind(g.analytics);
        g.analytics.log = (e, p) => { if (keep.has(e)) window.__ev.push({ t: g.lifetimeSeconds(), e, p }); return orig(e, p); };
        // What the boot itself logged before the hook (the offline return).
        for (const h of g.analytics.history) if (h.event === 'offline_earnings') window.__ev.push({ t: g.lifetimeSeconds(), e: h.event, p: h.params });
        return { route: g.route?.id ?? 'countryside' };
      }, { human: prof.human, idle: prof.idle, auto: seed * 1000 + sessionNo });
    };
    await page.goto(`file://${resolve(process.env.PAGE ?? 'dist/index.html')}?seed=${seed}&sim=1&quality=${QUALITY}`);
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
        return {
          t: g.lifetimeSeconds(), card, cash: Math.floor(cash), gems: g.wallet.get('gems'), miles: g.wallet.get('railMiles'),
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
        info = await boot();
        // The fast path skips the arrival's chest; a player gets it (config/lineTransition.ts).
        await page.evaluate(() => { const g = window.nightExpress; g.wallet.add('gems', 120, 'line'); g.wallet.add('railMiles', 10, 'line'); });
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
      g.toBackground();
      return r;
    });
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
  await ctx.close();
  for (const [k, n] of errors) row('error', '', '', '', '', '', k, n, '');
  writeFileSync(`${out}-${name}-s${seed}.csv`, rows.join('\n') + '\n');
  const fmt = (k) => (milestones[k] != null ? (milestones[k] / 60).toFixed(1) : '-');
  const summary = `[${name} s${seed}] ${sessionNo} sessions over ${day + 1} days; R1 complete ${fmt('countryside route complete')}, departure ${departureAt != null ? (departureAt / 60).toFixed(1) : '-'}, Riviera complete ${fmt('riviera route complete')}, everything ${fmt('riviera everything bought')}; gems +${gemsIn}/-${gemsOut}, miles +${milesIn}/-${milesOut}; ${errors.size} distinct errors/warnings`;
  return { summary };
}
