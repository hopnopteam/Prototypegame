// Google Play screenshots (session 85, owner: "10 would suffice, not glitched… good activity, show differences and
// upgrades… different carriages… people know this game is big and fun"). Raw 1080×1920 shots of real play on the
// Ultra tier, staged on Debug trains (`?jump=`): the finished Countryside train, the same train run-down (for the
// before/after pairs) and the finished Riviera. `scripts/store-compose.mjs` grades them and adds the captions.
// Usage: npm run build && node scripts/store-play.mjs <outdir> [countryside|broken|riviera]...
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch, openGame, play, settle } from './store-shots-lib.mjs';

const out = resolve(process.argv[2] ?? 'store-play');
const want = process.argv.slice(3);
mkdirSync(out, { recursive: true });
const browser = await launch();

// Medium is what phones draw (no bloom, so white tablecloths never blow out); its pixel cap is lifted to the full
// 1080×1920 for the shoot.
const QUALITY = process.env.QUALITY ?? 'medium';
const CLOSE = 0.8;
const MEDIUM = 0.98;

/**
 * Opens a Debug train. With `drop`, the jump's save is rewritten without those unlock ids (refits taken back: Comfort
 * sleepers keep six rooms, so the train carries a crowd) and reopened as an ordinary save.
 */
async function open(jump, { drop = null, quality = QUALITY, route = null } = {}) {
  const r = route ? `&route=${route}` : '';
  let page = await openGame(browser, resolve('dist/night-express.html'), `quality=${quality}&clip=1&jump=${jump}${r}`);
  if (drop) {
    await page.evaluate((d) => {
      const g = window.nightExpress;
      const data = JSON.parse(JSON.stringify(g.data));
      data.route.unlocked = data.route.unlocked.filter((id) => !d.some((x) => new RegExp(x).test(id)));
      localStorage.removeItem('nightexpress.jump');
      localStorage.setItem('nightexpress.save', JSON.stringify(data));
      window.__noSave = true;
    }, drop);
    await page.goto(`file://${resolve('dist/night-express.html')}?quality=${quality}&clip=1`);
    await page.waitForFunction(() => window.nightExpress && !window.nightExpress.loading, null, { timeout: 180000 });
    await page.evaluate(() => Object.assign(window.nightExpress.econ.service, { impatientSeconds: 1e6, lateSeconds: 1e6, noTipSeconds: 1e6 }));
  }
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await ev(() => { const st = window.nightExpress.stage; st.settings.pixelRatio = 3; st.settings.maxMegapixels = 2.1; st.resize(); });
  const shot = async (name, { hud = false, wait = 2600, keepTiles = false } = {}) => {
    await ev(([h, k]) => {
      const s = window.__s;
      s.clean(!h);
      const game = window.nightExpress;
      game.guidance.enabled = false;
      game.coach.enabled = false;
      s.calm(true);
      s.worldUi(true);
      s.hideTiles(!k);
      s.hideJobs(true);
      s.tidyCash();
      s.closeAll();
      window.nightExpress.train.chips.group.visible = false;
      for (const el of document.querySelectorAll('.ticket, .toast, .wire, .aboard-nudge, .guide, .coach')) el.remove();
      if (!document.getElementById('store-css')) {
        const st = document.createElement('style');
        st.id = 'store-css';
        // A store shot shows play, not lessons: no tile close-up labels, coach lines or nudges.
        st.textContent = '.tile-tag, .guide, .coach, .aboard-nudge, .toast, .wire { display: none !important; }';
        document.head.appendChild(st);
      }
      // Travellers waiting for a room hold up their ticket instead of the broom (their room is being made up as we shoot).
      const anyGuest = window.nightExpress.guests.list[0];
      const proto = anyGuest && Object.getPrototypeOf(anyGuest.view);
      if (proto && !proto.__store) {
        proto.__store = true;
        const mood = proto.showMood;
        proto.showMood = function (m, icon, height) { return mood.call(this, m, icon === 'broom' || icon === 'noroom' ? 'ticket' : icon, height); };
        for (const g of window.nightExpress.guests.list) if (/broom|noroom/.test(g.view.bubbleKey ?? '')) g.view.showBubble('ticket', 'request', 1.85);
      }
      if (h) { const w = window.nightExpress.wallet; w.add('cash', 18640 - w.get('cash'), 'staging'); }
    }, [hud, keepTiles]);
    await settle(page, wait);
    if (await ev(() => { const o = !!document.querySelector('.scrim, .sheet'); window.__s.closeAll(); return o; })) await settle(page, 1200);
    const hidden = await ev(declutter);
    await settle(page, 400);
    // Zero clipping (owner: "NO CLIP INS… NOTHING CLIPPING AT ALL"): the clip detector reads the still; anyone in a
    // case is staged out (never the conductor), and a still that still has a case is not saved.
    const verdict = await ev(verifyStill);
    if (verdict.cases.length) {
      console.log(`  REFUSED ${name}: ${JSON.stringify(verdict.cases)}`);
      if (!retrying) refused.push({ name, cases: verdict.cases });
      return false;
    }
    if (verdict.staged) await settle(page, 300);
    await page.screenshot({ path: `${out}/${name}.png` });
    checked.push({ name, staged: verdict.staged });
    console.log('  hidden', JSON.stringify(hidden));
    console.log('shot', name);
    return true;
  };
  // Tries each staging in turn (the conductor a little elsewhere) until the clip detector passes the still.
  let retrying = false;
  const shotTry = async (name, stagings, opts) => {
    for (let i = 0; i < stagings.length; i++) {
      retrying = i < stagings.length - 1;
      await stagings[i]();
      const ok = await shot(name, opts);
      retrying = false;
      if (ok) return true;
    }
    return false;
  };
  const look = (x, z, zoom) => ev(([a, b, c]) => window.__s.look(a, b, c), [x, z, zoom]);
  const until = (phase, from = 0, to = 1, limit = 400) => ev(([p, a, b, l]) => window.__s.until(p, a, b, l), [phase, from, to, limit]);
  const conductor = (spot, face, items = [], dx = 0.35, dz = 0.35) =>
    ev(([s, f, it, ox, oz]) => { window.__s.place(s.x + ox, s.z + oz, f?.x ?? s.x, f?.z ?? s.z - 1); window.__s.carry(it); }, [spot, face, items, dx, dz]);
  const busyVenue = async (carriage, max = 14) => {
    await until('onTheMove', 0.1, 0.26);
    const n = await ev(([c, m]) => {
      window.__s.emptyWallet();
      const n = window.__s.seatVenue(c, m);
      window.nightExpress.simulate(1.2);
      window.__s.closeAll();
      return n;
    }, [carriage, max]);
    console.log('seated', carriage, n);
    return ev((c) => window.__s.venueSpots(c), carriage);
  };
  const populate = async (stops = 2) => {
    await ev(() => { const e = window.nightExpress.econ.guests; e.extraBoarders = [4, 6]; e.maxBoarders = 16; });
    for (let i = 0; i < stops; i++) {
      await until('stationStop', 0, 1, 400);
      await until('onTheMove', 0.05, 0.12);
    }
  };
  return { page, ev, shot, shotTry, look, until, conductor, busyVenue, populate };
}
/** Every still's verdict from the clip detector (written next to the shots). */
const checked = [];
const refused = [];

/**
 * Runs the clip detector on the staged still: people in a case (but the conductor) are hidden and the still read
 * again, up to four times. Effects are hidden on store stills (`declutter`), so only flying bills count there.
 */
function verifyStill() {
  const c = window.__clip;
  if (!c) return { cases: [{ kind: 'no-detector', a: '', b: '', depth: 0 }], staged: 0 };
  const conductor = window.nightExpress.player.view.root;
  let staged = 0;
  for (let round = 0; round < 5; round++) {
    const cases = c.still().filter((k) => !/^effect:(?!bill)/.test(k.a));
    const people = [...c.offenders].filter((r) => r !== conductor);
    if (!cases.length) return { cases: [], staged };
    if (round === 4 || !people.length) return { cases, staged };
    for (const r of people) { r.visible = false; (window.__hidRoots ??= new Set()).add(r); staged++; }
  }
  return { cases: [], staged };
}

const busyMid = (v) => {
  const b = v?.busy;
  if (!b?.length || !v.seats) return v?.seats;
  return { x: v.seats.x, z: b.reduce((a, s) => a + s.z, 0) / b.length };
};

/**
 * No clip-ins on a store shot (owner): on screen, nobody may overlap anybody else and no bubble may overlap another
 * bubble or someone else. The conductor is kept, then staff, then guests nearest the camera; whoever would overlap is
 * hidden (kept hidden by a frame loop until the next shot), and a bubble that would is taken off.
 */
function declutter() {
  const g = window.nightExpress;
  const cam = g.stage.rig.camera;
  const v = g.stage.rig.target.clone();
  const W = innerWidth, H = innerHeight;
  const at = (obj, dy = 0) => { obj.getWorldPosition(v); v.y += dy; v.project(cam); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, z: v.z }; };
  const inter = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const area = (a) => (a.x1 - a.x0) * (a.y1 - a.y0);
  // Clear what the last shot hid.
  for (const r of window.__hidRoots ?? []) r.visible = true;
  window.__hidRoots = new Set(); window.__hidBubbles = new Set();
  const people = [];
  const add = (view, rank) => {
    if (!view?.root?.visible) return;
    const f = at(view.root, 0), h = at(view.root, 1.2 * view.root.scale.y);
    if (f.z > 1 || f.x < -200 || f.x > W + 200 || f.y < -200 || f.y > H + 200) return;
    const tall = Math.abs(f.y - h.y), w = tall * 0.42;
    people.push({ view, rank, depth: f.y, body: { x0: f.x - w / 2, x1: f.x + w / 2, y0: Math.min(f.y, h.y), y1: Math.max(f.y, h.y) }, px: tall / 1.2 });
  };
  add(g.player.view, 0);
  for (const m of g.staff.members) add(m.view, 1);
  for (const gu of g.guests.list) add(gu.view, 2);
  // Children stand beside a parent who sits, in the aisle or between seats: kept out of store shots.
  for (const gu of g.guests.list) if (gu.child?.root.visible) { gu.child.root.visible = false; window.__hidRoots.add(gu.child.root); }
  // Floating particles (hearts, sparkles) read as specks on a still.
  g.particles.points.visible = false;
  people.sort((a, b) => a.rank - b.rank || b.depth - a.depth);
  const kept = [];
  let bodies = 0, bubbles = 0;
  for (const p of people) {
    const hit = kept.some((k) => inter(k.body, p.body) > 0.12 * Math.min(area(k.body), area(p.body)));
    if (hit && p.rank > 0) { p.view.root.visible = false; window.__hidRoots.add(p.view.root); bodies++; continue; }
    kept.push(p);
  }
  const boxes = [];
  for (const p of kept) {
    const b = p.view.bubble;
    if (!b || !b.visible) continue;
    const c = at(b), r = b.scale.x * p.px * 0.55;
    const box = { x0: c.x - r, x1: c.x + r, y0: c.y - r, y1: c.y + r };
    const hit = boxes.some((o) => inter(o, box) > 0) || kept.some((o) => o !== p && inter(o.body, box) > 0.15 * area(box));
    if (hit) { b.visible = false; window.__hidBubbles.add(b); bubbles++; continue; }
    boxes.push(box);
  }
  if (!window.__declutterLoop) {
    window.__declutterLoop = true;
    const tick = () => { window.nightExpress.particles.points.visible = false; for (const r of window.__hidRoots) r.visible = false; for (const b of window.__hidBubbles) b.visible = false; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  return { people: people.length, bodies, bubbles };
}

const scenes = {
  async countryside() {
    const s = await open('8:3:s', { drop: ['^c[02]\\.refurb_[45]$'] });
    await play(s.page, 20);
    console.log(JSON.stringify(await s.ev(() => window.__s.state())));
    await s.populate(2);
    console.log(JSON.stringify(await s.ev(() => window.__s.state())));
    // The station: a full platform, the queue at the ticket stand, the conductor selling.
    await s.until('stationStop', 0, 1, 400);
    await s.ev(() => { window.nightExpress.simulate(2.5); window.__s.closeAll(); });
    await s.ev(() => { window.__s.carry([]); window.__s.place(6.15, -1.9, 4.2, -1.9); });
    await s.look(4.8, -2.2, MEDIUM);
    await s.shot('c-station', { hud: true });
    await s.look(3.0, 2.0, 1.9);
    await s.shot('c-station-wide');
    // The whole train at the platform, pulled far back.
    { const zm = await s.ev(() => window.__s.carriageZ(3) + 9);
      await s.look(-0.4, zm, 4.4); await s.shot('c-train-wide', { wait: 3500 });
      await s.look(1.6, zm - 20, 2.6); await s.shot('c-train-mid', { wait: 3500 }); }
    await s.until('onTheMove', 0.12, 0.2);
    // Café (carriage 1).
    { const v = await s.busyVenue(1); const m = busyMid(v);
      if (m) { await s.conductor(m, v.busy?.[0] ?? m, ['latte', 'croissant'], 0.9, 0.5); await s.look(m.x + 0.4, m.z, CLOSE); await s.shot('c-cafe'); await s.shot('c-cafe-hud', { hud: true }); } }
    // Dining (5).
    { const v = await s.busyVenue(5); const m = busyMid(v);
      if (m) { const at = v.busy?.[1] ?? m;
        await s.shotTry('c-dining', [[0.8, 0.3], [0.9, 0.5], [0.95, 0.1], [0.7, 0.6], [1.0, 0.35]].map(([dx, dz]) => async () => { await s.conductor(at, at, ['meal'], dx, dz); await s.look(m.x + 0.3, m.z, CLOSE); })); } }
    // Bar at Happy Hour (4).
    { await s.ev(() => window.__s.happyHour()); const v = await s.busyVenue(4); await s.ev(() => window.__s.happyHour()); const m = busyMid(v);
      if (m) { const at = v.busy?.[0] ?? m;
        await s.shotTry('c-bar', [[0.9, 0.4, 0.3], [0.9, 0.4, 0.6], [0.8, 0.6, 0.5], [1.0, 0.2, 0.8]].map(([dx, dz, lx]) => async () => { await s.conductor(at, at, ['cocktail', 'cocktail'], dx, dz); await s.look(m.x + lx, m.z, CLOSE); }), { hud: true }); } }
    // Cinema with the film on (7).
    { const v = await s.busyVenue(7, 16);
      await s.ev(() => {
        window.__s.film(7);
        window.nightExpress.simulate(2);
        const venue = window.nightExpress.venues.byCarriage(7);
        let asks = 0;
        for (const seat of venue.seats) { if (!seat.guest) continue; seat.views = 1; if (seat.order && asks < 2) asks++; else seat.order = null; seat.guest.view.showMood(null); }
      });
      const m = busyMid(v);
      if (m) { await s.conductor(m, m, ['popcorn', 'popcorn'], 1.2, 0.8); await s.look(m.x, m.z, MEDIUM); await s.shot('c-cinema'); } }
    // The Royal Suite in the sleeper (2) and the lobby.
    { const z2 = await s.ev(() => window.__s.carriageZ(2));
      await s.conductor({ x: -0.9, z: z2 + 6 }, { x: 1, z: z2 + 6 }, ['champagne'], 0, 0);
      await s.look(0.2, z2 + 6.5, MEDIUM); await s.shot('c-royal');
      await s.look(0.2, z2 + 6.5, MEDIUM); await s.shot('c-royal-b', { wait: 1500 });
      const z6 = await s.ev(() => window.__s.carriageZ(6));
      await s.shotTry('c-family', [[-0.9, 8], [-0.9, 7.6], [-0.8, 8.4], [-0.95, 7.2]].map(([x, dz]) => async () => { await s.conductor({ x, z: z6 + dz }, { x: 1, z: z6 + dz }, ['snack'], 0, 0); await s.look(0.2, z6 + 8, MEDIUM); }));
      const desk = await s.ev(() => window.__s.zoneSpot('desk'));
      if (desk) { await s.conductor(desk, { x: desk.x - 1, z: desk.z }, [], 0, 0); await s.look(desk.x - 0.4, desk.z + 0.3, MEDIUM); await s.shot('c-lobby'); } }
    // Café and sleeper again at the same framing as the run-down train, for the pairs.
    await s.page.close();
  },
  /** The before/after framings: the same spot of the café and the sleeper, run-down and finished. */
  async broken() { await pairs('8:0', 'b'); },
  async royal() { await pairs('8:3:s', 'a'); },
  async riviera() {
    const s = await open('9:3:s@riviera', { route: 'riviera' });
    await play(s.page, 20);
    await s.populate(2);
    console.log(JSON.stringify(await s.ev(() => window.__s.state())));
    // The Pool Car (2) and the Beach Lounge (3), the Smoothie Bar (1), the Kids' Play Car (7), the Spa (6).
    for (const [c, name, items] of [[2, 'r-pool', ['towel']], [3, 'r-beach', ['smoothie']], [1, 'r-smoothie', ['smoothie', 'icecream']], [7, 'r-kids', ['icecream']], [6, 'r-spa', ['robe']]]) {
      const v = await s.busyVenue(c, 14);
      const m = busyMid(v) ?? (await s.ev((k) => ({ x: 0, z: window.__s.carriageZ(k) + 9 }), c));
      await s.conductor(m, v?.busy?.[0] ?? m, items, 0.9, 0.5);
      await s.look(m.x - 0.5, m.z, MEDIUM);
      await s.shot(name);
    }
    await s.page.close();
  },
};
/** Fixed framings shared by the run-down and finished trains, so a pair lines up. */
async function pairs(jump, prefix) {
  const s = await open(jump);
  await play(s.page, 10);
  await s.until('onTheMove', 0.2, 0.3);
  for (const [c, dz, name, items] of [[1, 9, 'cafe', ['latte']], [2, 6, 'sleeper', ['champagne']], [0, 11, 'lobby', []], [5, 9, 'dining', ['meal']], [4, 9, 'bar', ['cocktail']]]) {
    const z = await s.ev((k) => window.__s.carriageZ(k), c);
    await s.conductor({ x: -0.5, z: z + dz }, { x: 1, z: z + dz }, prefix === 'b' ? [] : items, 0, 0);
    await s.look(0.1, z + dz, MEDIUM);
    await s.shot(`${prefix}-${name}`);
  }
  await s.page.close();
}
for (const name of want.length ? want : Object.keys(scenes)) await scenes[name]();
await browser.close();
(await import('node:fs')).writeFileSync(`${out}/clip-verdicts.json`, JSON.stringify({ checked, refused }, null, 1));
console.log(`${checked.length} still(s) passed the clip detector, ${refused.length} refused.`);
if (refused.length) process.exit(1);
