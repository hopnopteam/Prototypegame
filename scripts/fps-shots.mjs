// The first-person experiment's screenshots (CAMERA_STYLE=fps): phone portrait 390×844 at 2×.
// Usage: node scripts/fps-shots.mjs <outdir> [steps]   (PAGE=dist/fps.html by default)
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { launch } from './store-shots-lib.mjs';

const out = resolve(process.argv[2] ?? 'dist/fps-shots');
const only = (process.argv[3] ?? '').split(',').filter(Boolean);
mkdirSync(out, { recursive: true });
const file = resolve(process.env.PAGE ?? 'dist/fps.html');
const browser = await launch();

async function open(query) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page.setDefaultTimeout(300000);
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${file}?quality=${process.env.Q ?? 'medium'}${query ? `&${query}` : ''}`);
  await page.waitForFunction(() => window.nightExpress && !window.nightExpress.loading, null, { timeout: 180000 });
  await page.evaluate(() => window.nightExpress.skipIntro?.());
  return page;
}
const g = (page, fn, arg) => page.evaluate(fn, arg);
/** Faces a point (train x, z) and a tilt (degrees). */
const face = (page, x, z, pitch = -12) => g(page, ([x, z, p]) => {
  const w = window.nightExpress;
  const rig = w.stage.rig;
  rig.heading = Math.atan2(x - w.player.pos.x, z - w.player.pos.z);
  rig.lookPitch = (p * Math.PI) / 180;
}, [x, z, pitch]);
const put = (page, x, z) => g(page, ([x, z]) => { const p = window.nightExpress.player; p.pos.x = x; p.pos.z = z; }, [x, z]);
const sim = (page, s, auto = true) => g(page, ([s, a]) => {
  const w = window.nightExpress;
  w.setAutopilot(a);
  for (let t = 0; t < s; t += 0.5) w.simulate(0.5);
  w.setAutopilot(false);
  for (const b of document.querySelectorAll('.sheet .close')) b.click();
}, [s, auto]);
const shot = async (page, name, wait = 2500) => {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log('shot', name);
};
const want = (n) => only.length === 0 || only.includes(n);

if (want('opening')) {
  const page = await open('');
  await shot(page, '01-opening', 3000);
  await face(page, 6, 4, -8);
  await shot(page, '01b-opening-train', 1500);
  await page.close();
}

if (want('play')) {
  // A Debug train: three carriages Repaired with helpers, played on the autopilot a while.
  const page = await open('jump=6:2:s');
  await sim(page, 120);
  const s = await g(page, () => { const w = window.nightExpress; return w.train.views.map((v) => ({ z: v.group.position.z, type: v.layout.type })); });
  console.log(JSON.stringify(s));
  const z = (type) => s.find((c) => c.type === type)?.z ?? 0;
  // A corridor of the sleeper, looking along it.
  // Both thumbs used once, so the controls hint has gone.
  await page.keyboard.press('q');
  await page.mouse.move(100, 600); await page.mouse.down(); await page.mouse.move(100, 560); await page.mouse.up();
  const corr = await g(page, (i) => window.nightExpress.train.views[i].layout.nodes.filter((n) => /^corr_\d+$/.test(n.id)).map((n) => ({ x: n.x, z: n.z })), s.findIndex((c) => c.type === 'sleeper'));
  await put(page, corr[0].x, z('sleeper') + corr[0].z - 0.4);
  await face(page, corr.at(-1).x, z('sleeper') + corr.at(-1).z + 3, -6);
  await shot(page, '02-corridor');
  // Inside a cabin.
  const cab = await g(page, (i) => { const w = window.nightExpress; const v = w.train.views[i]; const c = v.layout.cabins[0]; return c && c.center ? { x: c.center.x, z: c.center.z, x1: c.room.x1, bx: (c.bed.x0 + c.bed.x1) / 2, bz: (c.bed.z0 + c.bed.z1) / 2, rz0: c.room.z0, rz1: c.room.z1, rx0: c.room.x0 } : null; }, s.findIndex((c) => c.type === 'sleeper'));
  if (cab) {
    await put(page, cab.rx0 + 0.45, z('sleeper') + (cab.bz < cab.z ? cab.rz1 - 0.4 : cab.rz0 + 0.4));
    await face(page, cab.bx + 0.3, z('sleeper') + cab.bz, -22);
    await shot(page, '03-cabin');
  }
  await put(page, 0.1, z('cafe') + 2);
  await face(page, 0.1, z('cafe') + 10, -14);
  await shot(page, '04-cafe');
  await put(page, 0.1, z('dining') + 2);
  await face(page, 0.1, z('dining') + 10, -14);
  await shot(page, '05-dining');
  await put(page, 0.3, z('lobby') + 3);
  await face(page, -1, z('lobby') + 8, -14);
  await shot(page, '06-lobby');
  // A station stop: play on until the doors open, then the platform and the ticket stand.
  await g(page, () => {
    const w = window.nightExpress;
    w.setAutopilot(true);
    for (let t = 0; t < 400 && !w.journey.doorsOpen; t += 0.5) w.simulate(0.5);
    for (let t = 0; t < 4; t += 0.5) w.simulate(0.5);
    w.setAutopilot(false);
    for (const b of document.querySelectorAll('.sheet .close')) b.click();
  });
  const gz = await g(page, () => window.nightExpress.station.view.group.position.z);
  await put(page, 5.3, gz + 0.6);
  await face(page, 4.3, gz - 2.4, -10);
  await shot(page, '07-ticket-stand');
  await put(page, 7.4, gz + 7);
  await face(page, 3.0, gz - 2, -6);
  await shot(page, '08-station');
  await page.close();
}
await browser.close();
