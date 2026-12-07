"""Splits a built page's biggest embedded string (the model data) into a script of its own, so the page and the data
each fit an Artifact's 16 MB per-file limit. Usage: python3 scripts/split-page.py dist/fps.html dist/fps-split [data.js]
TITLE=… sets the page's title. Writes <dir>/index.html and <dir>/<data.js>; the data script runs first and sets window.__nxb0."""
import os, re, sys

src, out = sys.argv[1], sys.argv[2]
name = sys.argv[3] if len(sys.argv) > 3 else 'nx-data.js'
title = os.environ.get('TITLE')
s = open(src, encoding='utf-8').read()
m = max(re.finditer(r'"[A-Za-z0-9+/=]{1000000,}"', s), key=lambda m: m.end() - m.start())
os.makedirs(out, exist_ok=True)
open(os.path.join(out, name), 'w', encoding='utf-8').write('window.__nxb0=' + m.group(0) + ';\n')
page = s[:m.start()] + 'window.__nxb0' + s[m.end():]
if title: page = re.sub(r'<title>[^<]*</title>', f'<title>{title}</title>', page, count=1)
page = page.replace('<script>', f'<script src="{name}"></script><script>', 1)
open(os.path.join(out, 'index.html'), 'w', encoding='utf-8').write(page)
print('page', len(page), 'data', m.end() - m.start())
