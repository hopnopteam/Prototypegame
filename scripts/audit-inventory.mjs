// The final audit (Part 2): every upgrade tile on both routes as the game itself builds them (the finished train's unlock
// plan), with its price, what it gives, what it needs first and its hand work. Writes docs/audit/inventory-<route>.csv.
// Usage: node scripts/audit-inventory.mjs [outdir]
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch } from './store-shots-lib.mjs';

const outDir = process.argv[2] ?? 'docs/audit';
mkdirSync(outDir, { recursive: true });
const browser = await launch();
for (const [route, query] of [['countryside', 'jump=end'], ['riviera', 'route=riviera&jump=9:3:s']]) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`file://${resolve(process.env.PAGE ?? 'dist/index.html')}?${query}&quality=low`);
  await page.waitForTimeout(500);
  await page.mouse.click(195, 700);
  await page.waitForFunction(() => window.nightExpress?.booted || (window.nightExpress && !window.nightExpress.loading), null, { timeout: 600000 });
  const rows = await page.evaluate(() => {
    const g = window.nightExpress;
    const types = g.train.types ?? [];
    return g.unlocks.defs.map((d) => ({
      id: d.id, kind: d.kind, label: d.label, price: d.price, stars: d.stars, carriage: d.carriage, type: types[d.carriage] ?? (d.id.startsWith('st.') ? 'station' : ''),
      tier: d.tier ?? '', comfort: d.comfort ?? '', role: d.role ?? '', effect: d.effect, requires: d.requires.join(' '), flags: (d.flags ?? []).join(' '),
      work: d.work ? Object.entries(d.work).map(([k, v]) => `${k} ${v}`).join(' ') : '',
    }));
  });
  const cols = ['id', 'kind', 'label', 'price', 'stars', 'carriage', 'type', 'tier', 'comfort', 'role', 'effect', 'requires', 'flags', 'work'];
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => `"${String(r[c] ?? '').replace(/"/g, "'")}"`).join(','))].join('\n');
  writeFileSync(`${outDir}/inventory-${route}.csv`, csv + '\n');
  const byKind = {};
  for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
  console.log(`${route}: ${rows.length} tiles, ${rows.reduce((a, r) => a + r.price, 0)} total price; by kind ${JSON.stringify(byKind)}`);
  await page.close();
}
await browser.close();
