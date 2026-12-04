// Zero clipping, the dynamic run (a debug tool, never shipped): plays the game with the autopilot in lockstep on
// Playwright's fake clock (as the pacing simulator does), and samples the read-only clip detector (?clip=1,
// src/debug/ClipDetector.ts) every `--every` seconds of game time: people and what they carry against walls, furniture
// and each other, world UI against itself, the HUD and the screen edge, the camera's near plane, effects in solids.
//
// Usage: npm run build && node scripts/clip-run.mjs [--runs=new,full,broken,riviera,riviera-new] [--minutes=6]
//        [--every=1] [--seed=1] [--out=dist/clip] [--quality=low]
// Writes <out>/<run>.json (every case: kind, the two things, depth, where, time, count) and <out>/shots/*.jpg (the
// worst of each case, ringed), and prints a table. Exits non-zero if any case is found (the gate's dynamic check).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node22/lib/node_modules/playwright'); }

const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? 'true']; }));
/** The runs: a fresh game, the finished and the run-down Countryside train, the finished and a fresh Riviera. */
const RUNS = {
  new: '',
  full: '&jump=8:3:s',
  broken: '&jump=8:0:s',
  mid: '&jump=5:2:s',
  riviera: '&route=riviera&jump=9:3:s',
  'riviera-new': '&route=riviera',
  'riviera-broken': '&route=riviera&jump=9:0:s',
  // The end of Route 1: level 8, the grand station and the line switch's opening beats (the camera on its paths).
  end: '&jump=end',
};
const runs = (args.runs ?? 'new,full,broken,riviera').split(',');
const minutes = Number(args.minutes ?? 6);
const every = Number(args.every ?? 1);
const seed = Number(args.seed ?? 1);
const out = resolve(args.out ?? 'dist/clip');
const quality = args.quality ?? 'low';
const CLOCK_START = Date.UTC(2026, 0, 5, 9, 0, 0);
mkdirSync(`${out}/shots`, { recursive: true });

const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let total = 0;
const summary = [];
for (const name of runs) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: CLOCK_START });
  await page.addInitScript((s0) => {
    let st = s0 >>> 0;
    window.__nxReseed = () => { st = s0 >>> 0; };
    Math.random = () => { st = (st + 0x6d2b79f5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    localStorage.clear();
  }, seed * 7919 + 13);
  await page.goto(`file://${resolve(process.env.PAGE ?? 'dist/index.html')}?seed=${seed}&sim=1&clip=1&quality=${quality}${RUNS[name] ?? name}`);
  await page.waitForTimeout(600);
  await page.mouse.click(195, 700);
  await page.waitForFunction(() => window.nightExpress?.booted && window.__clip, null, { timeout: 600000 });
  const loaded = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(CLOCK_START + Math.ceil((loaded - CLOCK_START + 1000) / 10000) * 10000);
  await page.evaluate(() => {
    const g = window.nightExpress;
    window.__nxReseed();
    g.skipIntro?.();
    g.paused = true;
    g.setAutopilot(true);
  });
  const t0 = Date.now();
  for (let t = 0; t < minutes * 60; t += 10) {
    await page.evaluate(({ every }) => {
      const g = window.nightExpress;
      // Cards are answered as the pacing simulator answers them (play stops behind a card otherwise).
      const answer = () => {
        const choice = document.querySelector('.scrim [data-default]');
        if (choice) { choice.click(); return; }
        for (const b of document.querySelectorAll('.scrim .btn')) if (/^(Collect|Maybe later|Claim|Continue|Nice!|OK)$/.test(b.textContent.trim())) { b.click(); break; }
      };
      for (let s = 0; s < 10; s += every) { g.simulate(every); window.__clip.sample(); answer(); }
    }, { every });
    await page.clock.runFor(10000);
  }
  const rep = await page.evaluate(() => window.__clip.report());
  rep.cases.forEach((c, i) => {
    if (c.shot) {
      const file = `${name}-${String(i + 1).padStart(3, '0')}-${c.kind}.jpg`;
      writeFileSync(`${out}/shots/${file}`, Buffer.from(c.shot.split(',')[1], 'base64'));
      c.shot = `shots/${file}`;
    }
  });
  // A look at where the run ended (a sanity check: the game still playing, people on screen).
  await page.screenshot({ path: `${out}/shots/${name}-end.jpg`, type: 'jpeg', quality: 70 }).catch(() => undefined);
  writeFileSync(`${out}/${name}.json`, JSON.stringify({ run: name, seed, minutes, every, errors, ...rep }, null, 1));
  const cases = rep.cases.length;
  total += cases;
  summary.push(`${name.padEnd(14)} ${String(rep.samples).padStart(5)} samples  ${String(cases).padStart(4)} cases  ${JSON.stringify(rep.byKind)} ${JSON.stringify(rep.stats)}  (${((Date.now() - t0) / 1000).toFixed(0)} s)${errors.length ? `  ERRORS: ${errors.slice(0, 2).join(' | ')}` : ''}`);
  console.log(summary[summary.length - 1]);
  for (const c of rep.cases.slice(0, Number(args.show ?? 40))) console.log(`   ${c.kind.padEnd(14)} ×${String(c.count).padStart(4)}  ${c.depth}  ${c.a}  ×  ${c.b}  @${c.where} t=${c.t}`);
  await page.close();
}
await browser.close();
console.log(`\n${summary.join('\n')}\n${total} case(s) in all.`);
process.exit(total ? 1 : 0);
