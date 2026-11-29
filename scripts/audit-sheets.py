#!/usr/bin/env python3
"""The final audit (Part 2): lays the upgrade before/after shots (scripts/pacing.mjs --tileshots) out as review sheets,
four pairs a sheet, each pair labelled with its tile, price and effect. Writes <dir>/sheets/sheet-NN.jpg.
Usage: python3 scripts/audit-sheets.py docs/audit/tiles/countryside"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

src = sys.argv[1]
per = int(sys.argv[2]) if len(sys.argv) > 2 else 4
index = json.load(open(os.path.join(src, 'index.json')))
out = os.path.join(src, 'sheets')
os.makedirs(out, exist_ok=True)
W, H = 195, 422  # half the phone shot
try:
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 13)
except OSError:
    font = ImageFont.load_default()
pairs = []
for t in index:
    stem = f"{t['n']}-{t['id'].replace('.', '_')}"
    b, a = os.path.join(src, f'{stem}-before.jpg'), os.path.join(src, f'{stem}-after.jpg')
    if os.path.exists(b) and os.path.exists(a):
        pairs.append((t, b, a))
for s in range(0, len(pairs), per):
    chunk = pairs[s:s + per]
    sheet = Image.new('RGB', (W * 2 * 2 + 30, (H + 40) * ((len(chunk) + 1) // 2)), 'white')
    d = ImageDraw.Draw(sheet)
    for i, (t, b, a) in enumerate(chunk):
        x, y = (i % 2) * (W * 2 + 30), (i // 2) * (H + 40)
        sheet.paste(Image.open(b).resize((W, H)), (x, y + 36))
        sheet.paste(Image.open(a).resize((W, H)), (x + W, y + 36))
        d.text((x + 2, y + 2), f"{t['n']} {t['label']} ({t['kind']}, {t['price']}) @{t['minute']}m", fill='black', font=font)
        d.text((x + 2, y + 18), f"{t['effect']}   [before | after]", fill='#555', font=font)
    sheet.save(os.path.join(out, f'sheet-{s // per + 1:02d}.jpg'), quality=82)
print(f'{len(pairs)} pairs, {(len(pairs) + per - 1) // per} sheets in {out}')
