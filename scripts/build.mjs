// Builds the game into self-contained HTML: dist/index.html (full page, playable offline from disk) and
// dist/night-express.html (a body fragment for publishing as an Artifact, which adds its own skeleton), and
// dist/app/index.html (the page the iOS and Android apps load; see capacitor.config.ts and NATIVE.md).
import { build, context } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');
const entry = process.env.ENTRY ?? 'src/main.ts';

const options = {
  entryPoints: [resolve(root, entry)],
  bundle: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  // MINIFY=0 keeps names readable (profiling: MINIFY=0 OUT=profile.html).
  minify: !watch && process.env.MINIFY !== '0',
  sourcemap: false,
  write: false,
  legalComments: 'none',
  // Session 31: the GameAnalytics keys can come from the environment (GitHub secrets) instead of src/config/analytics.ts.
  define: { 'process.env.NODE_ENV': '"production"', __GA_GAME_KEY__: JSON.stringify((process.env.GA_GAME_KEY ?? '').replace(/\s+/g, '')), __GA_SECRET_KEY__: JSON.stringify((process.env.GA_SECRET_KEY ?? '').replace(/\s+/g, '')), __GOD_MODE__: JSON.stringify(process.env.GOD_MODE === '1'), __STORE__: JSON.stringify(process.env.STORE === '1'), __CAMERA_STYLE__: JSON.stringify(process.env.CAMERA_STYLE ?? ''), __LOOK__: JSON.stringify(process.env.LOOK_DEFAULT ?? ''), __START_JUMP__: JSON.stringify(process.env.START_JUMP ?? ''), __GA_BUILD__: JSON.stringify(process.env.GITHUB_RUN_NUMBER ? `1.0.${process.env.GITHUB_RUN_NUMBER}` : '') },
  logLevel: 'warning',
  // Sound samples ride inside the one HTML file.
  loader: { '.mp3': 'base64', '.jpg': 'base64', '.bin': 'base64', '.png': 'base64', '.webp': 'base64' },
};

function emit(result) {
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const css = readFileSync(resolve(root, 'src/ui/styles.css'), 'utf8');
  const body = readFileSync(resolve(root, 'src/ui/body.html'), 'utf8');
  // Jost (a Futura-style geometric sans, OFL) is embedded so the game looks the same offline and on
  // first paint, with no font request at all.
  const jost = readFileSync(resolve(root, 'node_modules/@fontsource-variable/jost/files/jost-latin-wght-normal.woff2')).toString('base64');
  // Playfair Display (a Didone serif, OFL) letters the postcards like a vintage stamp (session 43), in two weights.
  const playfair = (weight, style = 'normal') => readFileSync(resolve(root, `node_modules/@fontsource/playfair-display/files/playfair-display-latin-${weight}-${style}.woff2`)).toString('base64');
  // The Gazette (2 Dec): a real italic for decks, captions and replies (the body turns off synthesised styles, so it
  // set upright without one) and the black weight for the masthead.
  const serifFace = (weight, style = 'normal') => `@font-face { font-family: 'Playfair Display'; font-style: ${style}; font-weight: ${weight}; font-display: block; src: url(data:font/woff2;base64,${playfair(weight, style)}) format('woff2'); }`;
  // Visual overhaul: Fredoka (OFL), the display face of the new look's HUD numbers and titles (only used under body.look-new).
  const fredoka = readFileSync(resolve(root, 'node_modules/@fontsource/fredoka/files/fredoka-latin-600-normal.woff2')).toString('base64');
  const fontFace = `@font-face { font-family: 'Jost'; font-style: normal; font-weight: 100 900; font-display: block; src: url(data:font/woff2;base64,${jost}) format('woff2'); }\n${serifFace(400)}\n${serifFace(700)}\n${serifFace(900)}\n${serifFace(400, 'italic')}\n@font-face { font-family: 'Fredoka'; font-style: normal; font-weight: 600; font-display: swap; src: url(data:font/woff2;base64,${fredoka}) format('woff2'); }`;
  // The loading screen's painted art (owner, 5 Dec): inlined so it is part of the very first paint, plus a tiny copy
  // that blurs into the backdrop where the screen is wider than the picture.
  const art = (file) => `url(data:image/webp;base64,${readFileSync(resolve(root, 'assets/loading', file)).toString('base64')})`;
  const loaderArt = `:root { --loader-art: ${art('loading.webp')}; --loader-art-blur: ${art('loading-blur.webp')}; }`;
  const head = `<title>Night Express</title>\n<style>\n${fontFace}\n${loaderArt}\n${css}\n</style>\n`;
  const script = `<script>\n${js}\n</script>\n`;
  // The Artifact skeleton already pads :root by the safe-area insets, so the fragment must not add them again.
  const artifactFit = '<style>:root { --safe-top: 0px; --safe-bottom: 0px; } html { box-sizing: border-box; }</style>\n';
  const fragment = `${head}${artifactFit}${body}\n${script}`;
  const page =
    '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">\n' +
    '<meta name="theme-color" content="#1C2740">\n' +
    `${head}</head>\n<body>\n${body}\n${script}</body>\n</html>\n`;
  mkdirSync(resolve(root, 'dist'), { recursive: true });
  // OUT=preview.html writes a single full page (used with ENTRY=src/preview.ts for art iteration).
  if (process.env.OUT) {
    writeFileSync(resolve(root, 'dist', process.env.OUT), page);
    console.log(`Built dist/${process.env.OUT}`);
    return;
  }
  writeFileSync(resolve(root, 'dist/index.html'), page);
  writeFileSync(resolve(root, 'dist/night-express.html'), fragment);
  // The iOS and Android apps (Capacitor, capacitor.config.ts) load this folder: the same single page.
  mkdirSync(resolve(root, 'dist/app'), { recursive: true });
  writeFileSync(resolve(root, 'dist/app/index.html'), page);
  const kb = (Buffer.byteLength(page) / 1024).toFixed(0);
  console.log(`Built dist/index.html and dist/night-express.html (${kb} KB)`);
}

if (watch) {
  const ctx = await context({ ...options, plugins: [{ name: 'emit', setup: (b) => b.onEnd((r) => r.errors.length === 0 && emit(r)) }] });
  await ctx.watch();
  console.log('Watching for changes…');
} else {
  emit(await build(options));
}
