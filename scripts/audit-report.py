#!/usr/bin/env python3
"""Assembles docs/FINAL_AUDIT.md from the audit's section drafts and the bug table (docs/audit/)."""
import csv, json, re, sys
from pathlib import Path

A = Path('docs/audit')

def body(name):
    text = (A / name).read_text()
    return re.sub(r'^# Draft:.*\n+', '', text)

def bug_table():
    rows = list(csv.DictReader(open(A / 'bugs.csv')))
    order = {'Major': 0, 'Major (once there is a shop)': 0, 'Major (to confirm)': 1, 'Minor': 2, 'Cosmetic': 3, 'Unconfirmed': 4, 'Test only': 5}
    rows.sort(key=lambda r: (order.get(r['severity'], 5), int(r['id'][1:])))
    out = ['| # | Severity | Bug | Area | How often | Status (30 Nov) |', '|---|---|---|---|---|---|']
    for r in rows:
        out.append(f"| {r['id']} | {r['severity']} | {r['title']} | {r['area']} | {r['frequency']} | {r.get('status', '')} |")
    return '\n'.join(out)

def fill(text, key, value):
    return text.replace('{' + key + '}', value)

part4 = body('draft-part4b.md')
part4 = fill(part4, 'BUGTABLE', bug_table())
for key in ('NOTCH', 'MONKEY', 'AUDIO'):
    f = A / f'fill-{key.lower()}.md'
    part4 = fill(part4, key, f.read_text().strip() if f.exists() else '(pending)')

part34 = body('draft-part3-4.md')
part34 = part34.split('## Part 4. Bugs')[0].rstrip() + '\n'
soak = A / 'fill-soak.md'
if soak.exists():
    part34 = re.sub(r'- Memory over time: \(the 40-minute soak.*\n', soak.read_text().strip() + '\n', part34)

doc = '\n\n'.join([
    (A / 'summary.md').read_text().rstrip(),
    '---',
    (A / 'fixes.md').read_text().rstrip(),
    '---',
    body('draft-part1-2.md').rstrip(),
    part34.rstrip(),
    part4.rstrip(),
    body('draft-part5.md').rstrip(),
    body('draft-part6.md').rstrip(),
    (A / 'appendix.md').read_text().rstrip(),
]) + '\n'
Path('docs/FINAL_AUDIT.md').write_text(doc)
print('docs/FINAL_AUDIT.md', len(doc.splitlines()), 'lines', 'pending' if '(pending)' in doc else 'complete')
