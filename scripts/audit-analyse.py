#!/usr/bin/env python3
"""The final audit (Part 1 and 2): reads the human playthroughs (docs/audit/runs/h-<profile>-s<seed>.csv, written by
scripts/pacing.mjs --human=...) and writes the numbers and charts the report uses: docs/audit/part1.json, per-run
milestone CSVs and SVG charts in docs/audit/charts/. No dependencies (the charts are plain SVG).
Usage: python3 scripts/audit-analyse.py [runs_dir] [out_dir]"""
import csv, glob, json, os, re, statistics, sys

RUNS = sys.argv[1] if len(sys.argv) > 1 else 'docs/audit/runs'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'docs/audit'
CHARTS = os.path.join(OUT, 'charts')
os.makedirs(CHARTS, exist_ok=True)


def load(path):
    rows = list(csv.DictReader(open(path)))
    for r in rows:
        r['a'] = float(r['active_min']) if r['active_min'] else None
    return rows


def detail(s):
    out = {}
    for part in (s or '').split('|'):
        m = re.match(r'(\w[\w ]*?) (-?[\d.]+)', part.strip())
        if m:
            out[m.group(1)] = float(m.group(2))
    return out


def analyse(path):
    name = os.path.basename(path)[2:-4]
    rows = load(path)
    res = {'run': name, 'milestones': [], 'purchases': [], 'gaps': [], 'sessions': [], 'stops': [], 'minutes': [], 'cards': {}, 'events': {}, 'errors': []}
    session_start = {}
    for r in rows:
        t = r['type']
        if t == 'milestone':
            res['milestones'].append({'route': r['route'], 'name': r['name'], 'min': r['a'], 'day': int(r['day']), 'session': int(r['session'])})
        elif t == 'purchase':
            kind, label, gap = (r['detail'].split('|') + ['', '', ''])[:3]
            res['purchases'].append({'route': r['route'], 'id': r['name'], 'price': float(r['value'] or 0), 'kind': kind, 'label': label, 'min': r['a'], 'day': int(r['day']), 'session': int(r['session'])})
        elif t == 'session' and r['name'] == 'start':
            session_start[r['session']] = {'min': r['a'], 'day': int(r['day']), 'clock': r['clock'], 'planned_s': float(r['value'])}
        elif t == 'session' and r['name'] == 'end':
            d = r['detail']
            res['sessions'].append({'session': int(r['session']), 'day': int(r['day']), 'route': r['route'], 'start_min': session_start.get(r['session'], {}).get('min'), 'end_min': r['a'], 'wall_s': float(r['value']), 'end_state': d})
        elif t == 'stop':
            dd = {k: v for k, v in (p.split(' ', 1) for p in r['detail'].split('|') if ' ' in p)}
            res['stops'].append({'route': r['route'], 'min': r['a'], 'station': r['name'], 'seconds': float(r['value']), 'stars': int(dd.get('stars', '0')), 'event': dd.get('event', '-'), 'bell': dd.get('bell')})
        elif t == 'minute':
            d = detail(r['detail'].replace('/s', ''))
            d['cash'] = float(r['value'])
            d['min'] = r['a']
            d['route'] = r['route']
            m = re.search(r'reason (\w+)', r['detail'])
            d['reason'] = m.group(1) if m else ''
            res['minutes'].append(d)
        elif t == 'card':
            k = r['name'].split('.')[1] if '.' in r['name'] else r['name']
            res['cards'][k] = res['cards'].get(k, 0) + 1
        elif t == 'event':
            res['events'][r['name']] = res['events'].get(r['name'], 0) + 1
            if r['name'] in ('economy_stuck', 'station_watchdog'):
                res.setdefault('stuck', []).append({'min': r['a'], 'event': r['name'], 'params': r['value']})
            if r['name'] == 'offline_earnings':
                res.setdefault('offline', []).append({'min': r['a'], 'day': int(r['day']), 'params': r['value']})
        elif t == 'error':
            res['errors'].append({'what': r['name'], 'count': r['value']})
    # Gaps between purchases (active minutes), with what came next (what the player was saving for).
    ps = sorted(res['purchases'], key=lambda p: p['min'])
    prev = 0.0
    for p in ps:
        g = p['min'] - prev
        res['gaps'].append({'from': prev, 'to': p['min'], 'gap': g, 'next': f"{p['label']} ({p['kind']}, {int(p['price'])})", 'route': p['route']})
        prev = p['min']
    # Dead time and overwhelm, per active minute sampled.
    mins = res['minutes']
    res['dead_minutes'] = sum(1 for m in mins if m.get('reason') == 'none')
    res['overwhelmed_minutes'] = sum(1 for m in mins if m.get('late', 0) >= 2 or m.get('grumpy', 0) >= 2)
    return res


def bars(path, title, values, labels, color='#3B6EA8', unit='', w=760, h=220, marks=None):
    """A plain SVG bar chart."""
    n = max(1, len(values))
    top = max(values + [1])
    bw = (w - 60) / n
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h + 40}" font-family="sans-serif" font-size="10">',
             f'<text x="4" y="12" font-size="12" font-weight="bold">{title}</text>']
    for i, v in enumerate(values):
        bh = (h - 30) * v / top
        x = 50 + i * bw
        c = (marks or {}).get(i, color)
        parts.append(f'<rect x="{x:.1f}" y="{h - bh:.1f}" width="{max(1, bw - 1):.1f}" height="{bh:.1f}" fill="{c}"/>')
        if n <= 40 or i % max(1, n // 20) == 0:
            parts.append(f'<text x="{x:.1f}" y="{h + 12}" transform="rotate(45 {x:.1f} {h + 12})">{labels[i]}</text>')
    parts.append(f'<text x="4" y="{h - (h - 30) + 4}">{top:g}{unit}</text><line x1="48" y1="{h}" x2="{w}" y2="{h}" stroke="#999"/>')
    parts.append('</svg>')
    open(path, 'w').write('\n'.join(parts))


def main():
    runs = [analyse(p) for p in sorted(glob.glob(os.path.join(RUNS, 'h-*.csv')))]
    summary = []
    for r in runs:
        ms = {f"{m['route']} {m['name']}": m for m in r['milestones']}
        ps = r['purchases']
        gaps = r['gaps']
        stops = [s for s in r['stops']]
        last = r['minutes'][-1] if r['minutes'] else {}
        s = {
            'run': r['run'],
            'sessions': len(r['sessions']), 'days': (r['sessions'][-1]['day'] + 1) if r['sessions'] else 0,
            'active_min_total': last.get('min'),
            'r1_complete': ms.get('countryside route complete', {}).get('min'), 'r1_complete_day': ms.get('countryside route complete', {}).get('day'),
            'r1_everything': ms.get('countryside everything bought', {}).get('min'),
            'departure': ms.get('countryside grand departure', {}).get('min'), 'departure_day': ms.get('countryside grand departure', {}).get('day'),
            'riviera_complete': ms.get('riviera route complete', {}).get('min'), 'riviera_complete_day': ms.get('riviera route complete', {}).get('day'),
            'riviera_everything': ms.get('riviera everything bought', {}).get('min'),
            'purchases': len(ps),
            'gaps_over_3': sum(1 for g in gaps if g['gap'] > 3), 'gaps_over_5': sum(1 for g in gaps if g['gap'] > 5), 'gaps_over_8': sum(1 for g in gaps if g['gap'] > 8),
            'longest_gaps': sorted(gaps, key=lambda g: -g['gap'])[:6],
            'stops': len(stops), 'stop_median_s': statistics.median([x['seconds'] for x in stops]) if stops else None,
            'stop_p90_s': sorted(x['seconds'] for x in stops)[int(len(stops) * 0.9)] if stops else None, 'stop_max_s': max((x['seconds'] for x in stops), default=None),
            'stars': {k: sum(1 for x in stops if x['stars'] == k) for k in range(4)},
            'events': sorted({x['event'] for x in stops if x['event'] not in ('-', 'null')}),
            'dead_minutes': r['dead_minutes'], 'overwhelmed_minutes': r['overwhelmed_minutes'],
            'gems_end': last.get('gems'), 'miles_end': last.get('miles'),
            'stuck': r.get('stuck', []), 'offline': r.get('offline', []), 'cards': r['cards'], 'errors': r['errors'],
            'milestones': r['milestones'], 'sessions_detail': r['sessions'],
        }
        summary.append(s)
        # Purchases per 10 active minutes over the whole game.
        if ps:
            end = max(p['min'] for p in ps)
            bins = [0] * (int(end // 10) + 1)
            for p in ps:
                bins[int(p['min'] // 10)] += 1
            dep = s['departure']
            marks = {i: '#C0504D' for i, v in enumerate(bins) if v == 0}
            if dep is not None:
                marks[int(dep // 10)] = '#E0A030'
            bars(os.path.join(CHARTS, f"cadence-{r['run']}.svg"), f"Purchases per 10 active minutes: {r['run']} (red: none, amber: the Grand Departure)", bins, [str(i * 10) for i in range(len(bins))], marks=marks)
        # The cash curve (cash in hand at each minute).
        if r['minutes']:
            pts = r['minutes'][::max(1, len(r['minutes']) // 120)]
            bars(os.path.join(CHARTS, f"cash-{r['run']}.svg"), f"Cash in hand (sampled each active minute): {r['run']}", [p['cash'] for p in pts], [f"{p['min']:.0f}" for p in pts], color='#4E8B5F')
        # Milestones per run as their own CSV.
        with open(os.path.join(OUT, 'runs', f"milestones-{r['run']}.csv"), 'w') as f:
            f.write('route,milestone,active_min,day,session\n')
            for m in r['milestones']:
                f.write(f"{m['route']},{m['name']},{m['min']:.2f},{m['day']},{m['session']}\n")
            for p in ps:
                f.write(f"{p['route']},purchase {p['id']} ({p['kind']} {int(p['price'])}),{p['min']:.2f},{p['day']},{p['session']}\n")
    json.dump(summary, open(os.path.join(OUT, 'part1.json'), 'w'), indent=1, default=str)
    for s in summary:
        print(f"{s['run']}: {s['sessions']} sessions / {s['days']} days, active {s['active_min_total']}, R1 complete {s['r1_complete']} (day {s['r1_complete_day']}), departure {s['departure']}, Riviera complete {s['riviera_complete']} (day {s['riviera_complete_day']}), purchases {s['purchases']}, gaps >3/5/8: {s['gaps_over_3']}/{s['gaps_over_5']}/{s['gaps_over_8']}, stops {s['stops']} median {s['stop_median_s']} max {s['stop_max_s']}, dead {s['dead_minutes']} overwhelmed {s['overwhelmed_minutes']}")


main()


def inventory_timed():
    """Part 2: every tile of both routes with when each Average seed bought it and what it cost in minutes of that
    player's income at the time (price ÷ income per minute, the minute sample just before). Writes
    docs/audit/inventory-<route>-timed.csv."""
    runs = {}
    for p in sorted(glob.glob(os.path.join(RUNS, 'h-average-s*.csv'))):
        rows = load(p)
        bought, income, pend = {}, [], None
        for r in rows:
            if r['type'] == 'minute':
                m = re.search(r'income ([\d.]+)', r['detail'])
                if m:
                    income.append((r['a'], r['route'], float(m.group(1))))
            elif r['type'] == 'purchase':
                bought[(r['route'], r['name'])] = r['a']
        runs[os.path.basename(p)[2:-4]] = (bought, income)
    for route in ('countryside', 'riviera'):
        path = os.path.join(OUT, f'inventory-{route}.csv')
        if not os.path.exists(path):
            continue
        inv = list(csv.DictReader(open(path)))
        cols = list(inv[0].keys()) + [f'{k}_min' for k in runs] + ['median_min', 'income_per_min', 'minutes_of_income']
        with open(os.path.join(OUT, f'inventory-{route}-timed.csv'), 'w') as f:
            f.write(','.join(cols) + '\n')
            for t in inv:
                times = []
                cells = [f'"{t[c]}"' for c in inv[0].keys()]
                for k, (bought, income) in runs.items():
                    at = bought.get((route, t['id']))
                    times.append(at)
                    cells.append('' if at is None else f'{at:.1f}')
                got = sorted(x for x in times if x is not None)
                med = got[len(got) // 2] if got else None
                inc = None
                if med is not None:
                    k0 = list(runs)[0]
                    prior = [i for (a, r, i) in runs[k0][1] if r == route and a <= med and i > 0]
                    inc = statistics.median(prior[-5:]) * 60 if prior else None
                cells += ['' if med is None else f'{med:.1f}', '' if inc is None else f'{inc:.0f}', '' if not inc else f'{float(t["price"]) / inc:.1f}']
                f.write(','.join(cells) + '\n')


inventory_timed()
