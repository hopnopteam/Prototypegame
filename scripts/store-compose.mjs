// Google Play screenshots, step 2 (session 85): grades the raw shots from `store-play.mjs` (a little more colour and
// snap, as a phone's display would), adds a short caption in the game's own display face, and builds the
// before/after pairs, at 1080×1920. Session 87 (owner, with Clash of Clans and My Perfect Hotel store shots): each one
// has a character of its own standing big in a bottom corner (painted art, placed by scripts/store-heroes.py;
// the Blender path is scripts/store-characters.mjs and art/blender/store_characters.py).
// Usage: node scripts/store-compose.mjs <rawdir> <outdir> [<characters dir>] (the list is below).
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node22/lib/node_modules/playwright'); }

const raw = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
const chars = process.argv[4] ? resolve(process.argv[4]) : null;
mkdirSync(out, { recursive: true });
mkdirSync(`${out}/plain`, { recursive: true });

/** The ten, in store order: a raw shot (or a before/after pair), its caption and its kicker. */
const SHOTS = [
  { file: 'c-station-wide', head: 'Run your own\nsleeper train', kicker: 'Stations, crowds, tickets', char: 'conductor', side: 'right' },
  { pair: ['b-cafe', 'a-cafe'], head: 'From wreck\nto wonder', kicker: 'Restore every carriage', char: 'attendant', side: 'left' },
  { file: 'c-cafe-hud', head: 'Serve coffee\nand croissants', kicker: 'A café on rails', char: 'barista', side: 'right' },
  { file: 'c-dining', head: 'Dinner is\nserved', kicker: 'The dining car', char: 'chef', side: 'left' },
  { file: 'c-bar', head: 'Happy Hour\nat the bar', kicker: 'Cocktails and tips', char: 'bartender', side: 'right' },
  { file: 'c-cinema', head: 'Movie night\non board', kicker: 'Your own cinema car', char: 'projectionist', side: 'left' },
  { pair: ['b-sleeper', 'a-sleeper'], head: 'Upgrade to\nRoyal Suites', kicker: 'Basic berths to luxury', char: 'royal', side: 'right' },
  { file: 'c-train-mid', head: 'Your train grows\ncarriage by carriage', kicker: 'Build the whole train', char: 'porter', side: 'left' },
  { file: 'r-smoothie', head: 'Ride on to\nthe Riviera', kicker: 'A whole new line', char: 'surfer', side: 'right' },
  { file: 'r-beach', head: 'Beach lounge\non wheels', kicker: 'Pool, spa and more', char: 'lifeguard', side: 'left' },
];

const font = (w) => readFileSync(resolve(`node_modules/@fontsource/fredoka/files/fredoka-latin-${w}-normal.woff2`)).toString('base64');
const CSS = `
@font-face { font-family: F; font-weight: 600; src: url(data:font/woff2;base64,${font(600)}) format('woff2'); }
@font-face { font-family: F; font-weight: 700; src: url(data:font/woff2;base64,${font(700)}) format('woff2'); }
* { margin: 0; box-sizing: border-box; }
html, body { width: 1080px; height: 1920px; overflow: hidden; background: #2a1840; }
.grade { filter: saturate(1.12) contrast(1.05) brightness(1.03); }
/* The backdrop: the same scene, blurred and warmed, so each card sits in its own colours. */
.bg { position: absolute; inset: -60px; background-size: cover; background-position: center; filter: blur(28px) saturate(1.3) brightness(.62); }
.wash { position: absolute; inset: 0; background: linear-gradient(rgba(58,31,69,.9) 0%, rgba(58,31,69,.55) 26%, rgba(58,31,69,.25) 60%, rgba(58,31,69,.55) 100%); }
.dots { position: absolute; inset: 0; background-image: radial-gradient(rgba(255,226,168,.13) 3px, transparent 3.5px); background-size: 46px 46px; }
.card { position: absolute; left: 117px; top: 336px; width: 846px; height: 1504px; border-radius: 46px; overflow: hidden; box-shadow: 0 0 0 10px #fff3dc, 0 0 0 16px #3a1f45, 0 30px 60px rgba(0,0,0,.55); background: #000; }
.shot { position: absolute; inset: 0; background-size: cover; background-position: center; }
.half { position: absolute; left: 0; width: 846px; height: 752px; background-size: 846px 1504px; }
.half.top { top: 0; } .half.bot { top: 752px; }
.divider { position: absolute; left: 0; right: 0; top: 743px; height: 18px; background: linear-gradient(#ffe2a8, #f6a43c); box-shadow: 0 0 0 5px #3a1f45, 0 8px 20px rgba(0,0,0,.45); }
.arrow { position: absolute; left: 50%; top: 752px; width: 118px; height: 118px; margin: -59px 0 0 -59px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #ffd98a, #f39a2d 70%); box-shadow: 0 0 0 7px #3a1f45, 0 10px 26px rgba(0,0,0,.5); display: grid; place-items: center; }
.arrow svg { width: 62px; height: 62px; }
.tag { position: absolute; padding: 12px 30px 14px; border-radius: 36px; font: 700 40px/1 F; letter-spacing: 2px; color: #fff; -webkit-text-stroke: 8px #3a1f45; paint-order: stroke fill; box-shadow: 0 0 0 5px #3a1f45, 0 8px 20px rgba(0,0,0,.4); }
.tag.before { left: 28px; top: 640px; background: linear-gradient(#a3a9b6, #6b7180); }
.tag.after { right: 28px; top: 806px; background: linear-gradient(#7fd36b, #3ea83a); }
.caption { position: absolute; left: 0; right: 0; top: 46px; text-align: center; }
.kicker { display: inline-block; padding: 12px 30px 14px; border-radius: 34px; background: linear-gradient(#ffcf6e, #f39a2d); font: 700 32px/1 F; letter-spacing: 3px; text-transform: uppercase; color: #3a1f45; box-shadow: 0 0 0 5px #3a1f45, 0 6px 14px rgba(0,0,0,.35); }
.hero { position: absolute; bottom: -330px; width: 780px; height: 1200px; background-size: contain; background-repeat: no-repeat; background-position: bottom center; filter: drop-shadow(0 18px 26px rgba(30,12,40,.55)) drop-shadow(0 0 2px rgba(30,12,40,.6)); }
.hero.right { right: -110px; } .hero.left { left: -110px; }
.glow { position: absolute; bottom: -120px; width: 620px; height: 620px; border-radius: 50%; background: radial-gradient(rgba(255,214,140,.55), rgba(255,214,140,0) 65%); }
.glow.right { right: -60px; } .glow.left { left: -60px; }
.head { margin-top: 22px; font: 700 92px/1.0 F; color: #fff; white-space: pre-line; -webkit-text-stroke: 15px #3a1f45; paint-order: stroke fill; text-shadow: 0 9px 0 #3a1f45, 0 16px 28px rgba(0,0,0,.45); }
`;

const uri = (f) => `data:image/png;base64,${readFileSync(`${raw}/${f}.png`).toString('base64')}`;
const ARROW = '<svg viewBox="0 0 24 24"><path d="M12 4v13M5.5 11.5 12 18l6.5-6.5" fill="none" stroke="#3a1f45" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
let n = 0;
for (const s of SHOTS) {
  n++;
  const files = s.pair ?? [s.file];
  if (!files.every((f) => existsSync(`${raw}/${f}.png`))) { console.log('missing', files.join(',')); continue; }
  const inner = s.pair
    ? `<div class="half top grade" style="background-image:url(${uri(s.pair[0])});background-position:0 -376px"></div>
       <div class="half bot grade" style="background-image:url(${uri(s.pair[1])});background-position:0 -376px"></div>
       <div class="divider"></div><div class="arrow">${ARROW}</div>
       <div class="tag before">BEFORE</div><div class="tag after">AFTER</div>`
    : `<div class="shot grade" style="background-image:url(${uri(s.file)})"></div>`;
  const bgFile = s.pair ? s.pair[1] : s.file;
  const name = String(n).padStart(2, '0');
  const heroFile = chars && s.char ? `${chars}/${s.char}.png` : null;
  const hero = heroFile && existsSync(heroFile)
    ? `<div class="glow ${s.side}"></div><div class="hero ${s.side}" style="background-image:url(data:image/png;base64,${readFileSync(heroFile).toString('base64')})"></div>`
    : '';
  await page.setContent(`<html><head><style>${CSS}</style></head><body>
    <div class="bg" style="background-image:url(${uri(bgFile)})"></div><div class="wash"></div><div class="dots"></div>
    <div class="caption"><div class="kicker">${s.kicker}</div><div class="head">${s.head}</div></div>
    <div class="card">${inner}</div>${hero}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${out}/${name}.png` });
  // The plain version: the graded shot alone, full frame (for a listing without captions).
  if (!s.pair) {
    await page.setContent(`<html><head><style>${CSS}</style></head><body><div class="shot grade" style="background-image:url(${uri(s.file)})"></div></body></html>`);
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${out}/plain/${name}.png` });
  }
  console.log('composed', name, files.join(' + '));
}
await browser.close();
