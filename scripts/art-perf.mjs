// Visual overhaul (Phase V1): render cost per quality tier and look, in three scenes (the Millbrook platform, a
// Countryside train of three carriages, the Riviera's lobby car at tier 3). Reports draw calls, triangles, textures and
// their GPU memory (estimated from each texture's size and format), geometry memory, JS heap and the median and 95th
// percentile frame time over 120 drawn frames. Frame times come from headless Chromium's software renderer
// (SwiftShader): useful only to compare looks and tiers with each other, not as a phone's frame rate.
// Usage: node scripts/art-perf.mjs [out.json] [PAGE=dist/index.html]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch, openGame } from './store-shots-lib.mjs';

const out = process.argv[2] ?? 'docs/art/perf.json';
const page0 = resolve(process.env.PAGE ?? 'dist/index.html');
const SCENES = [
  { name: 'station', query: '', js: 'g.simulate(2)' },
  { name: 'sleeper', query: 'jump=3:2:s', js: "g.simulate(40); const i=g.train.types.indexOf('sleeper'); window.__s.look(0, window.__s.carriageZ(i)+9, 1)" },
  { name: 'riviera', query: 'jump=8:3:s@riviera&route=riviera', js: 'g.simulate(40); window.__s.look(0, window.__s.carriageZ(0)+7, 1)' },
];
const browser = await launch();
const rows = [];
// The final audit (Part 3): the audit's scenes on every tier, at phone size, with Chrome's CPU throttling (AUDIT=1;
// THROTTLE=1,4,6). The GPU here is SwiftShader (software): these are throttled-desktop numbers, never a phone's.
// The final audit (Part 3): the game's own CPU work per frame (SIMCOST=1), apart from the software GPU here: the time
// of one 1/60 s simulation step, sampled over STEPS steps with the page's own drawing stopped, under CPU throttling.
if (process.env.SIMCOST) {
  const SCENES2 = [
    { name: 'opening', query: '', js: 'g.simulate(2)' },
    { name: 'route1-full', query: 'jump=end', js: 'g.simulate(40)' },
    { name: 'busy-station', query: 'jump=end', js: "for (let i = 0; i < 400 && g.journey.phase !== 'stationStop'; i++) g.simulate(1); g.simulate(6)" },
    { name: 'riviera-full', query: 'route=riviera&jump=9:3:s', js: 'g.simulate(40)' },
  ];
  const throttles = (process.env.THROTTLE ?? '1,4,6').split(',').map(Number);
  const STEPS = Number(process.env.STEPS ?? 240);
  for (const s of SCENES2) for (const rate of throttles) {
    const page = await openGame(browser, page0, `quality=low${s.query ? '&' + s.query : ''}`);
    const cdp = await page.context().newCDPSession(page);
    await page.evaluate((js) => { const g = window.nightExpress; window.__s.closeAll(); g.paused = false; new Function('g', js)(g); g.paused = true; }, s.js);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const r = await page.evaluate((STEPS) => {
      const g = window.nightExpress;
      const times = [];
      for (let i = 0; i < STEPS; i++) { const t = performance.now(); g.simulate(1 / 60); times.push(performance.now() - t); }
      const sorted = [...times].sort((a, b) => a - b);
      return { stepAvgMs: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2), stepP99Ms: +sorted[Math.floor(sorted.length * 0.99)].toFixed(2), stepMaxMs: +sorted[sorted.length - 1].toFixed(1), guests: g.guests.list.length, staff: g.staff.members.length };
    }, STEPS);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const row = { scene: s.name, throttle: rate, ...r };
    console.log(JSON.stringify(row));
    rows.push(row);
    await page.close();
  }
  await browser.close();
  writeFileSync(out, JSON.stringify(rows, null, 1));
  process.exit(0);
}
if (process.env.AUDIT) {
  const AUDIT_SCENES = [
    { name: 'opening', query: '', js: 'g.simulate(2)' },
    { name: 'route1-full', query: 'jump=end', js: 'g.simulate(40); window.__s.look(0, window.__s.carriageZ(3)+9, 1)' },
    { name: 'busy-station', query: 'jump=end', js: "for (let i = 0; i < 400 && g.journey.phase !== 'stationStop'; i++) g.simulate(1); g.simulate(6)" },
    { name: 'grand-departure', query: 'jump=end', js: 'g.simulate(10); g.lineTransition.hero(() => {})' },
    { name: 'pool-car', query: 'route=riviera&jump=9:3:s', js: "g.simulate(40); const i = g.train.types.indexOf('pool'); window.__s.look(0, window.__s.carriageZ(i)+9, 1)" },
    { name: 'riviera-full', query: 'route=riviera&jump=9:3:s', js: 'g.simulate(40); window.__s.look(0, window.__s.carriageZ(4)+9, 1)' },
  ];
  const throttles = (process.env.THROTTLE ?? '1,4,6').split(',').map(Number);
  const tiers = (process.env.TIERS ?? 'low,medium,high,ultra').split(',');
  const FRAMES = Number(process.env.FRAMES ?? 300);
  for (const tier of tiers) for (const s of AUDIT_SCENES) for (const rate of throttles) {
    const page = await openGame(browser, page0, `quality=${tier}${s.query ? '&' + s.query : ''}`);
    const cdp = await page.context().newCDPSession(page);
    await page.evaluate((js) => { const g = window.nightExpress; window.__s.closeAll(); g.paused = false; new Function('g', js)(g); }, s.js);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await page.waitForTimeout(2500);
    const r = await page.evaluate(async (FRAMES) => {
      const g = window.nightExpress;
      const times = [];
      let last = performance.now();
      await new Promise((done) => {
        const tick = (now) => { times.push(now - last); last = now; if (times.length < FRAMES) requestAnimationFrame(tick); else done(); };
        requestAnimationFrame(tick);
      });
      const sorted = [...times].sort((a, b) => a - b);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const low1 = sorted.slice(Math.floor(sorted.length * 0.99)).reduce((a, b) => a + b, 0) / Math.max(1, sorted.length - Math.floor(sorted.length * 0.99));
      const p = g.perfReport();
      return {
        fpsAvg: +(1000 / avg).toFixed(1), fps1Low: +(1000 / low1).toFixed(1), worstMs: +sorted[sorted.length - 1].toFixed(0),
        over50: times.filter((t) => t > 50).length, medianMs: +sorted[Math.floor(sorted.length / 2)].toFixed(1),
        drawCalls: p.calls, triangles: p.triangles, heapMB: p.heapMB ? +p.heapMB.toFixed(0) : null, pixelRatio: g.stage.renderer.getPixelRatio(),
      };
    }, FRAMES);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const row = { tier, scene: s.name, throttle: rate, ...r };
    console.log(JSON.stringify(row));
    rows.push(row);
    await page.close();
  }
  await browser.close();
  writeFileSync(out, JSON.stringify(rows, null, 1));
  process.exit(0);
}
for (const look of ['classic', 'new']) for (const tier of ['low', 'medium', 'high']) for (const s of SCENES) {
  const page = await openGame(browser, page0, `quality=${tier}&look=${look}${s.query ? '&' + s.query : ''}`);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.evaluate((js) => { const g = window.nightExpress; window.__s.closeAll(); new Function('g', js)(g); }, s.js);
  await page.waitForTimeout(3000);
  const r = await page.evaluate(async () => {
    const g = window.nightExpress;
    const times = [];
    let last = performance.now();
    await new Promise((done) => {
      const tick = (now) => { times.push(now - last); last = now; if (times.length < 120) requestAnimationFrame(tick); else done(); };
      requestAnimationFrame(tick);
    });
    times.sort((a, b) => a - b);
    const info = g.stage.renderer.info;
    // Texture memory: every texture the scene's materials and uniforms hold, by its size and format.
    const seen = new Set();
    let texBytes = 0;
    const add = (t) => {
      if (!t || seen.has(t) || !t.isTexture) return;
      seen.add(t);
      const img = t.image;
      const w = img?.width ?? 0, h = img?.height ?? 0, d = img?.depth ?? 1;
      const bpp = t.type === 1016 ? 8 : t.type === 1015 ? 16 : 4; // half float RGBA, float RGBA, else 8-bit RGBA
      texBytes += w * h * d * bpp * (t.generateMipmaps || t.minFilter === 1008 ? 4 / 3 : 1);
    };
    g.stage.scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) { for (const v of Object.values(m)) add(v); for (const u of Object.values(m.uniforms ?? {})) add(u?.value); }
    });
    const geo = new Set();
    let geoBytes = 0;
    g.stage.scene.traverse((o) => { if (o.geometry && !geo.has(o.geometry)) { geo.add(o.geometry); for (const a of Object.values(o.geometry.attributes)) geoBytes += a.array.byteLength; geoBytes += o.geometry.index?.array.byteLength ?? 0; } });
    return {
      drawCalls: g.stage.drawCalls ?? info.render.calls,
      triangles: info.render.triangles,
      textures: info.memory.textures,
      textureMB: +(texBytes / 1048576).toFixed(1),
      geometryMB: +(geoBytes / 1048576).toFixed(1),
      heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(0) : null,
      frameMedianMs: +times[60].toFixed(1),
      frameP95Ms: +times[114].toFixed(1),
      pixelRatio: g.stage.renderer.getPixelRatio(),
    };
  });
  const row = { look, tier, scene: s.name, ...r };
  console.log(JSON.stringify(row));
  rows.push(row);
  await page.close();
}
await browser.close();
writeFileSync(out, JSON.stringify(rows, null, 1));
