#!/usr/bin/env python3
"""The final audit: the milestone table by profile (median, range, day) from docs/audit/part1.json (audit-analyse.py)."""
import json
d = json.load(open('docs/audit/part1.json'))
routes = [('countryside', 8), ('riviera', 9)]
keys = [f'{r} carriage {i}' for r, n in routes for i in range(2, n + 1)] + [f'{r} level {i}' for r, _ in routes for i in range(2, 9)]
keys += ['countryside grand departure', 'riviera route complete', 'riviera everything bought']
order = {k: i for i, k in enumerate(keys)}
prof = {}
for s in d:
    p = s['run'].split('-')[0]
    prof.setdefault(p, []).append({m['route'] + ' ' + m['name']: (m['min'], m['day']) for m in s['milestones']})
lines = ['| Milestone | Casual (median, range, day) | Average | Engaged |', '|---|---|---|---|']
for k in sorted(keys, key=lambda k: (k.split()[0] != 'countryside', 'level' in k, order[k])):
    cells = []
    for p in ['casual', 'average', 'engaged']:
        v = [m[k] for m in prof.get(p, []) if k in m]
        if not v:
            cells.append('–')
            continue
        mins = sorted(x[0] for x in v)
        days = sorted(x[1] for x in v)
        cells.append(f'{mins[len(mins) // 2]:.0f} ({mins[0]:.0f}–{mins[-1]:.0f}), day {days[len(days) // 2]}')
    lines.append(f'| {k} | ' + ' | '.join(cells) + ' |')
open('docs/audit/part1-milestones.md', 'w').write('# Milestones by profile (active minutes; measured, 3 seeds each)\n\n' + '\n'.join(lines) + '\n')
print('\n'.join(lines[:6]))
