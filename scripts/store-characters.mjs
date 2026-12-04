// Store art, step 1 (session 87): exports the game's own figures, posed for each Play screenshot, as world-space
// meshes with their vertex colours (dist/lineup.html's __export). Step 2 renders them in Blender
// (art/blender/store_characters.py), step 3 puts them on the screenshots (scripts/store-compose.mjs).
// Usage: node scripts/store-characters.mjs <outdir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node22/lib/node_modules/playwright'); }

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
/** One figure per screenshot: who, what they do, what they hold, and how many 1/60 s frames into the move. */
export const CHARACTERS = [
  { name: 'conductor', who: 'conductor', act: 'wave', frames: 15 },
  { name: 'attendant', who: 'attendant', items: 'towel,towel', frames: 30 },
  { name: 'barista', who: 'barista', items: 'latte', frames: 30 },
  { name: 'chef', who: 'chef', items: 'meal', frames: 30 },
  { name: 'bartender', who: 'bartender', items: 'cocktail', frames: 30 },
  { name: 'projectionist', who: 'projectionist', items: 'popcorn', frames: 30 },
  { name: 'royal', who: 'royal', act: 'wave', frames: 15 },
  { name: 'porter', who: 'porter', items: 'luggage,luggage', frames: 30 },
  { name: 'surfer', who: 'surfer', act: 'wave', frames: 15 },
  { name: 'lifeguard', who: 'lifeguard', act: 'wave', frames: 15 },
];
const only = process.argv[3]?.split(',');
// Trying poses: EXTRA='name:who:act:frames;…' adds figures for a look.
for (const e of (process.env.EXTRA ?? '').split(';').filter(Boolean)) {
  const [name, who, act, frames, items] = e.split(':');
  CHARACTERS.push({ name, who, act: act || undefined, frames: Number(frames), items: items || undefined });
}
const browser = await playwright.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 600, height: 800 } });
for (const c of CHARACTERS) {
  if (only && !only.includes(c.name)) continue;
  const q = new URLSearchParams({ who: c.who, manual: '1', face: '0', quality: 'low' });
  if (c.act) q.set('act', c.act);
  if (c.items) q.set('items', c.items);
  await page.goto(`file://${resolve('dist/lineup.html')}?${q}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.evaluate((n) => window.__frame(n), c.frames);
  const meshes = await page.evaluate(() => window.__export());
  writeFileSync(`${out}/${c.name}.json`, JSON.stringify(meshes));
  await page.screenshot({ path: `${out}/${c.name}-preview.png` });
  console.log(c.name, meshes.length, 'meshes', meshes.reduce((a, m) => a + m.position.length / 3, 0), 'verts');
}
await browser.close();
