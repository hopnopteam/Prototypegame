// The first-person experiment: plays a brand-new game's opening by hand-scripted input (a mouse drag on the right of
// the screen to turn toward the guide, W held to walk), logs each tutorial step as it completes and screenshots the
// way. Usage: node scripts/fps-opening.mjs <outdir> [maxSeconds]   (PAGE=dist/fps.html by default)
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { launch } from './store-shots-lib.mjs';

const out = resolve(process.argv[2] ?? 'dist/fps-opening');
const limit = Number(process.argv[3] ?? 180);
mkdirSync(out, { recursive: true });
const file = resolve(process.env.PAGE ?? 'dist/fps.html');
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
page.setDefaultTimeout(300000);
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto(`file://${file}?quality=low`);
await page.waitForFunction(() => window.nightExpress && !window.nightExpress.loading, null, { timeout: 180000 });
await page.waitForTimeout(1500);
const STEPS = ['walk', 'tickets', 'cash', 'tile', 'key', 'room', 'serve', 'tip', 'key2', 'serve2', 'tip2'];
const state = () => page.evaluate((steps) => {
  const w = window.nightExpress;
  const f = w.guidance.focus;
  return {
    t: w.time, x: w.player.pos.x, z: w.player.pos.z, h: w.stage.rig.heading,
    focus: f ? { x: f.x, z: f.z } : null,
    // The way there (the planner a player's own eyes stand in for): the first waypoint not already reached.
    next: f ? (() => {
      const tr = w.player.travel;
      tr.go(w.player.pos, f);
      const p = tr.path.find((q) => Math.hypot(q.x - w.player.pos.x, q.z - w.player.pos.z) > 0.35) ?? f;
      tr.stop();
      return { x: p.x, z: p.z, last: w.map.playerWalk.lineClear(w.player.pos.x, w.player.pos.z, f.x, f.z) };
    })() : null,
    done: steps.filter((s) => w.flag(`coach_${s}`)),
    cash: Math.round(w.wallet.get('cash')),
    carrying: w.player.stack.count,
    tutorial: w.coach.tutorial,
    working: w.zones.playerWorking,
    reason: w.guidance.reason ?? w.guidance.current?.reason ?? '',
  };
}, STEPS);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let seen = new Set();
let shots = 0;
let stuckAt = '';
let iter = 0;
const t0 = Date.now();
let simT = 0;
while (simT < limit) {
  const s = await state();
  for (const d of s.done) if (!seen.has(d)) {
    seen.add(d);
    console.log(`${simT.toFixed(1)} s (game ${s.t.toFixed(1)}): step "${d}" done, cash ${s.cash}`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/step-${String(++shots).padStart(2, '0')}-${d}.png` });
  }
  if (!s.tutorial && s.done.length === STEPS.length) break;
  if (++iter % 25 === 0) console.log(`  … ${simT.toFixed(1)} s at ${s.x.toFixed(2)},${s.z.toFixed(2)} focus ${JSON.stringify(s.focus)} next ${JSON.stringify(s.next)} carrying ${s.carrying} working ${s.working} reason ${s.reason}`);
  if (!s.focus) {
    await page.evaluate(() => { for (let i = 0; i < 2; i++) window.nightExpress.simulate(0.5); });
    simT += 1;
    continue;
  }
  const aim = s.next.last ? s.focus : s.next;
  const dx = aim.x - s.x, dz = aim.z - s.z;
  const dist = Math.hypot(s.focus.x - s.x, s.focus.z - s.z);
  const want = Math.atan2(dx, dz);
  const turn = wrap(s.h - want);
  if (Math.abs(turn) > 0.08) {
    // Drag on the right half: heading −= dx × lookPerPixel.
    const px = turn / 0.0062;
    const steps = Math.max(1, Math.ceil(Math.abs(px) / 120));
    await page.mouse.move(300, 500);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(300 + (px * i) / steps, 500);
    await page.mouse.up();
    await page.waitForTimeout(120);
  }
  // Close to the job (its badge floats over furniture): stand and let the ring fill, as a player would.
  if (dist > 1.1 || (dist > 0.6 && !s.working && stuckAt !== `${s.x.toFixed(1)},${s.z.toFixed(1)}`)) {
    stuckAt = `${s.x.toFixed(1)},${s.z.toFixed(1)}`;
    await page.keyboard.down('w');
    await page.evaluate((d) => { const w = window.nightExpress; for (let i = 0; i < 4; i++) w.simulate(Math.min(0.15, d / 12)); }, dist);
    await page.keyboard.up('w');
    simT += 0.6;
  } else {
    await page.evaluate(() => { for (let i = 0; i < 2; i++) window.nightExpress.simulate(0.5); });
    simT += 1;
  }
}
const s = await state();
console.log(`end: ${simT.toFixed(1)} s, steps ${s.done.join(',')}, cash ${s.cash}, tutorial ${s.tutorial}, wall ${(Date.now() - t0) / 1000}s`);
await page.screenshot({ path: `${out}/end.png` });
await browser.close();
