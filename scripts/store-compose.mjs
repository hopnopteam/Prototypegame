// Google Play screenshots, step 2 (session 85): grades the raw shots from `store-play.mjs` (a little more colour and
// snap, as a phone's display would), adds a short caption in the game's own display face, and builds the
// before/after pairs, at 1080×1920. Session 87 (owner, with Clash of Clans and My Perfect Hotel store shots): each one
// has a character of its own (the owner's painted art, store/characters/cut). Session 87c (owner: "too confusing…
// don't cut off the gameplay… the fast travel option shouldn't appear"): the character peeks over the frame from
// behind it, the caption beside it, and the frame shows the middle of each shot (no HUD bar, no quick-travel strip).
// Usage: node scripts/store-compose.mjs <rawdir> <outdir> [store/characters/cut] (the list is below).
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

/** The ten, in store order: a raw shot (or a before/after pair), its caption, its kicker and its character. */
const SHOTS = [
  { file: 'c-station-wide', head: 'Your own\nsleeper train', kicker: 'Stations and crowds', char: 'conductor', side: 'right' },
  { pair: ['b-cafe', 'a-cafe'], head: 'From wreck\nto wonder', kicker: 'Restore every carriage', char: 'attendant', side: 'left' },
  { file: 'c-cafe', head: 'Coffee and\ncroissants', kicker: 'A café on rails', char: 'barista', side: 'right' },
  { file: 'c-dining', head: 'Dinner is\nserved', kicker: 'The dining car', char: 'chef', side: 'left' },
  { file: 'c-bar', view: 880, head: 'Happy Hour\nat the bar', kicker: 'Cocktails and tips', char: 'bartender', side: 'right' },
  { file: 'c-cinema', head: 'Movie night\non board', kicker: 'Your own cinema', char: 'projectionist', side: 'left' },
  { pair: ['b-sleeper', 'a-sleeper'], head: 'Upgrade to\nRoyal Suites', kicker: 'Berths to luxury', char: 'royal', side: 'right' },
  { file: 'c-train-mid', head: 'Grow your\ntrain', kicker: 'Carriage by carriage', char: 'porter', side: 'left' },
  { file: 'r-smoothie', head: 'Ride on to\nthe Riviera', kicker: 'A whole new line', char: 'surfer', side: 'right' },
  { file: 'r-beach', head: 'Beach lounge\non wheels', kicker: 'Pool, spa and more', char: 'lifeguard', side: 'left' },
];

/**
 * Each character peeks over the top of the gameplay frame from behind it, so it never covers play. Measured on the
 * owner's art (store/characters/cut, 768 x 1376): `top` is the y of the head (hat included), `feet` where the feet are
 * or would be below the art's crop, `mirror` turns it to face into the frame.
 */
const CAST = {
  conductor: { top: 44, feet: 1332 }, attendant: { top: 150, feet: 1400 }, barista: { top: 102, feet: 1480 },
  chef: { top: 131, feet: 1760, mirror: true }, bartender: { top: 148, feet: 1700 }, porter: { top: 300, feet: 1310, lift: 150 },
  surfer: { top: 110, feet: 1275 }, lifeguard: { top: 117, feet: 1229 },
};
const FIGURE = 1060; // head to feet on the screenshot, px
const HEAD_Y = 215; // where the top of every head sits
const CARD = { x: 40, y: 760, w: 1000, h: 1120 };

const font = (w) => readFileSync(resolve(`node_modules/@fontsource/fredoka/files/fredoka-latin-${w}-normal.woff2`)).toString('base64');
const C = CARD;
// The raw shots are 1080 x 1920; the frame shows a centred 1080 x (1080 * h / w) band of each, which leaves out the
// HUD's top bar and the quick-travel strip at the bottom. A before/after pair shows the centre band of each in half.
const BAND = Math.round(1080 * C.h / C.w);
const CSS = `
@font-face { font-family: F; font-weight: 600; src: url(data:font/woff2;base64,${font(600)}) format('woff2'); }
@font-face { font-family: F; font-weight: 700; src: url(data:font/woff2;base64,${font(700)}) format('woff2'); }
* { margin: 0; box-sizing: border-box; }
html, body { width: 1080px; height: 1920px; overflow: hidden; background: #2a1840; }
.grade { filter: saturate(1.12) contrast(1.05) brightness(1.03); }
/* The backdrop: the same scene, blurred and warmed, so each card sits in its own colours. */
.bg { position: absolute; inset: -60px; background-size: cover; background-position: center; filter: blur(28px) saturate(1.3) brightness(.62); }
.wash { position: absolute; inset: 0; background: linear-gradient(rgba(58,31,69,.9) 0%, rgba(58,31,69,.6) 34%, rgba(58,31,69,.35) 70%, rgba(58,31,69,.6) 100%); }
.dots { position: absolute; inset: 0; background-image: radial-gradient(rgba(255,226,168,.13) 3px, transparent 3.5px); background-size: 46px 46px; }
.card { position: absolute; left: ${C.x}px; top: ${C.y}px; width: ${C.w}px; height: ${C.h}px; border-radius: 46px; overflow: hidden; box-shadow: 0 0 0 10px #fff3dc, 0 0 0 16px #3a1f45, 0 30px 60px rgba(0,0,0,.55); background: #000; z-index: 2; }
.shot { position: absolute; inset: 0; background-repeat: no-repeat; background-size: ${C.w}px ${Math.round(1920 * C.w / 1080)}px; background-position: 0 ${-Math.round((1920 - BAND) / 2 * C.w / 1080)}px; }
.half { position: absolute; left: 0; width: ${C.w}px; height: ${C.h / 2}px; background-repeat: no-repeat; background-size: ${C.w}px ${Math.round(1920 * C.w / 1080)}px; background-position: 0 ${-Math.round((1920 - BAND / 2) / 2 * C.w / 1080)}px; }
.half.top { top: 0; } .half.bot { top: ${C.h / 2}px; }
.divider { position: absolute; left: 0; right: 0; top: ${C.h / 2 - 9}px; height: 18px; background: linear-gradient(#ffe2a8, #f6a43c); box-shadow: 0 0 0 5px #3a1f45, 0 8px 20px rgba(0,0,0,.45); }
.arrow { position: absolute; left: 50%; top: ${C.h / 2}px; width: 118px; height: 118px; margin: -59px 0 0 -59px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #ffd98a, #f39a2d 70%); box-shadow: 0 0 0 7px #3a1f45, 0 10px 26px rgba(0,0,0,.5); display: grid; place-items: center; }
.arrow svg { width: 62px; height: 62px; }
.tag { position: absolute; padding: 12px 30px 14px; border-radius: 36px; font: 700 40px/1 F; letter-spacing: 2px; color: #fff; -webkit-text-stroke: 8px #3a1f45; paint-order: stroke fill; box-shadow: 0 0 0 5px #3a1f45, 0 8px 20px rgba(0,0,0,.4); }
.tag.before { left: 28px; top: 28px; background: linear-gradient(#a3a9b6, #6b7180); }
.tag.after { left: 28px; top: ${C.h / 2 + 40}px; background: linear-gradient(#7fd36b, #3ea83a); }
/* The caption shares the band above the frame with the character, on the other side. */
.caption { position: absolute; top: 0; height: ${C.y - 10}px; width: 500px; display: flex; flex-direction: column; justify-content: center; }
.caption.left { left: 46px; align-items: flex-start; text-align: left; } .caption.right { right: 46px; align-items: flex-end; text-align: right; }
.kicker { display: inline-block; padding: 12px 26px 14px; border-radius: 34px; background: linear-gradient(#ffcf6e, #f39a2d); font: 700 30px/1 F; letter-spacing: 2px; text-transform: uppercase; color: #3a1f45; box-shadow: 0 0 0 5px #3a1f45, 0 6px 14px rgba(0,0,0,.35); white-space: nowrap; }
.head { margin-top: 26px; font: 700 96px/1.02 F; color: #fff; white-space: pre; -webkit-text-stroke: 15px #3a1f45; paint-order: stroke fill; text-shadow: 0 9px 0 #3a1f45, 0 16px 28px rgba(0,0,0,.45); }
.hero { position: absolute; z-index: 1; filter: drop-shadow(0 0 2px rgba(30,12,40,.7)) drop-shadow(0 18px 30px rgba(30,12,40,.6)); }
.glow { position: absolute; z-index: 0; top: 120px; width: 640px; height: 640px; border-radius: 50%; background: radial-gradient(rgba(255,214,140,.5), rgba(255,214,140,0) 65%); }
`;

const uri = (f) => `data:image/png;base64,${readFileSync(`${raw}/${f}.png`).toString('base64')}`;
const ARROW = '<svg viewBox="0 0 24 24"><path d="M12 4v13M5.5 11.5 12 18l6.5-6.5" fill="none" stroke="#3a1f45" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The character: scaled so head to feet is FIGURE, its head at HEAD_Y, centred over its side of the frame. */
function hero(name, side) {
  const c = CAST[name];
  const file = chars && `${chars}/${name}.png`;
  if (!c || !file || !existsSync(file)) return '';
  const s = FIGURE / (c.feet - c.top);
  const w = 768 * s, h = 1376 * s;
  const cx = side === 'right' ? 820 : 260;
  const top = HEAD_Y + (c.lift ?? 0) - c.top * s;
  const flip = c.mirror ? 'transform: scaleX(-1);' : '';
  return `<div class="glow" style="left:${cx - 320}px"></div>
    <img class="hero" src="data:image/png;base64,${readFileSync(file).toString('base64')}" style="left:${cx - w / 2}px;top:${top}px;width:${w}px;height:${h}px;${flip}">`;
}

/** A shot that keeps the HUD's side buttons (the bar's Happy Hour) shows only its left `view` px of width. */
function shotView(view) {
  if (!view) return '';
  const k = C.w / view, h = 1920 * k, band = C.h / k;
  return `background-size:${1080 * k}px ${h}px;background-position:0 ${-(1920 - band) / 2 * k}px;`;
}

const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
let n = 0;
for (const s of SHOTS) {
  n++;
  const files = s.pair ?? [s.file];
  if (!files.every((f) => existsSync(`${raw}/${f}.png`))) { console.log('missing', files.join(',')); continue; }
  const inner = s.pair
    ? `<div class="half top grade" style="background-image:url(${uri(s.pair[0])})"></div>
       <div class="half bot grade" style="background-image:url(${uri(s.pair[1])})"></div>
       <div class="divider"></div><div class="arrow">${ARROW}</div>
       <div class="tag before">BEFORE</div><div class="tag after">AFTER</div>`
    : `<div class="shot grade" style="background-image:url(${uri(s.file)});${shotView(s.view)}"></div>`;
  const bgFile = s.pair ? s.pair[1] : s.file;
  const name = String(n).padStart(2, '0');
  const capSide = s.side === 'right' ? 'left' : 'right';
  await page.setContent(`<html><head><style>${CSS}</style></head><body>
    <div class="bg" style="background-image:url(${uri(bgFile)})"></div><div class="wash"></div><div class="dots"></div>
    ${hero(s.char, s.side)}
    <div class="caption ${capSide}"><div class="kicker">${s.kicker}</div><div class="head">${s.head}</div></div>
    <div class="card">${inner}</div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  // Shrink the headline until it fits its column.
  await page.evaluate(() => {
    const h = document.querySelector('.head'); let size = 96;
    while (h.scrollWidth > 490 && size > 56) { size -= 2; h.style.fontSize = size + 'px'; }
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${out}/${name}.png` });
  // The plain version: the graded shot alone, full frame (for a listing without captions).
  if (!s.pair) {
    await page.setContent(`<html><head><style>${CSS} .full { position:absolute; inset:0; background-size: cover; }</style></head><body><div class="full grade" style="background-image:url(${uri(s.file)})"></div></body></html>`);
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${out}/plain/${name}.png` });
  }
  console.log('composed', name, files.join(' + '));
}
await browser.close();
