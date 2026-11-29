#!/usr/bin/env python3
"""The final audit (Part 2): a verdict for every upgrade tile of both routes (Keep / Improve / Merge / Remove), from the
before/after review (docs/audit/upgrade-review-<route>.md, observed) and what each tile does (inventory), and the
repricing plan for the merges and removals: their price moved into the tile they join, so the route's total spend stays
the same. Estimates the purchase cadence after the plan from the Average seed 1 run (a merged tile bought when both its
parts would have been paid for). Writes docs/audit/upgrade-verdicts-<route>.csv, docs/audit/repricing-<route>.csv and
docs/audit/charts/cadence-plan-<route>.svg."""
import csv, os, re

OUT = 'docs/audit'

def rule(r):
    """(visible, worth it, verdict, how) for one tile."""
    k, label, eff, typ = r['kind'], r['label'], r['effect'], r['type']
    if k in ('open', 'cabin', 'bathroom', 'couple'):
        return 'yes', 'yes', 'Keep', ''
    if k == 'refurb':
        if typ == 'dome' and label in ('Bamboo Makeover', 'Tiki Luxury'):
            return 'small', 'yes', 'Improve', 'The Beach Lounge barely changes: give each tier a new floor or furniture set that reads at phone size.'
        if typ in ('cinema', 'bar'):
            return 'yes (dark at night)', 'yes', 'Keep', 'Light the room more at night so the refit reads (both are dark rooms by design).'
        return 'yes', 'yes', 'Keep', ''
    if k == 'hire':
        return 'yes (the helper at work)', 'yes', 'Keep', 'The Lifeguard: fix its hand work (see Part 1.9).' if 'Lifeguard' in label else ''
    if k == 'seat':
        if '+2' in eff:
            return ('yes' if label == 'Table' else 'small'), 'yes', 'Keep', ''
        return 'small', 'yes', 'Merge', 'Sell one-seat furniture in pairs (two stools, two armchairs, two loungers, two massage tables, two play corners): half the tiles, each a visible change.'
    if k == 'staffUpgrade':
        return 'no', 'yes (speed)', 'Improve', 'Show it: each training level changes the helper\'s uniform (the Expert Attendant already does) and a short speed puff; or fold Faster into the hire for helpers with one level.'
    if k == 'comfort' and r.get('_route') == 'riviera':
        return 'no', 'yes (tips)', 'Improve', 'Make them read: a glow and a pop on every room\'s lamp, TV, minibar or roses when bought (kept as tiles: on the Riviera they fill the last hour\'s gaps).'
    if k == 'comfort':
        return 'no', 'yes (tips)', 'Merge', 'Fold into the carriage\'s next refit (its tip bonus with it): a refit is the visible step, a lamp on a shelf is not.'
    if k == 'menu':
        if label == 'Premieres':
            return 'yes', 'yes', 'Keep', ''
        if label in ('Lobster Menu', 'Candy Bar'):
            return 'small', 'yes', 'Improve', 'Show the dish: the new item in the guests\' order bubbles and on the tables.'
        return 'no', 'yes (prices)', 'Merge', 'Fold into the venue\'s Makeover or Luxury refit.'
    if k == 'station':
        if label in ('Piano', 'Jukebox'):
            return 'yes', 'yes', 'Keep', ''
        if label == 'Speakers':
            return 'small', 'yes', 'Merge', 'Fold into the cinema\'s Luxury refit.'
        return 'no', 'yes (speed)', 'Merge', 'Fold the second machine into the venue\'s Luxury refit.'
    if k == 'shoes':
        return 'no (felt)', 'yes', 'Keep', 'Felt, not seen; the shoes on the conductor are too small to read: a short speed trail on the first steps after buying.'
    if k == 'rack':
        return 'small', 'yes', 'Keep', ''
    if k == 'marketing':
        if 'Band' in label:
            return 'yes', 'yes', 'Keep', ''
        return 'no (elsewhere)', 'yes (crowds)', 'Improve', 'Glide the camera to the posters or the billboard after buying, as the Train Works does for the train.'
    if k == 'platform':
        if label in ('Fruit Kiosk', 'Lemonade Stall', 'Surfboard Rack', 'Supply Porter'):
            return 'yes', 'yes', 'Keep', ''
        if label in ('Ticket Office', 'Ticket Kiosk'):
            return ('small' if label == 'Ticket Office' else 'no'), 'yes', 'Improve', 'Make the speed visible: a second clerk at the window.'
        if label in ('Waiting Benches', 'Waiting Chairs'):
            return 'small', 'low', 'Keep', 'Two more benches you can see; low value (patience ×2), but it fills a gap at 30–39 min that merging would open.'
        if label == 'Second Door':
            return 'no (elsewhere)', 'yes', 'Improve', 'Glide to the second gate when bought.'
    if k == 'exterior':
        return 'yes (on the train, the game glides there)', 'small (+5% each)', 'Keep', ''
    return '?', '?', 'Keep', ''


SHARE = float(os.environ.get('SHARE', '0.5'))


def target_refit(r, rows, when=None):
    """The tile a merged tile's price joins: the carriage's refit bought nearest in time to it (Average seed 1), or by price."""
    if when and r['id'] in when:
        refits = [x for x in rows if x['carriage'] == r['carriage'] and x['kind'] == 'refurb' and x['id'] in when]
        if r['kind'] in ('platform',) and r['label'].startswith('Waiting'):
            refits = [x for x in rows if x['label'] in ('Ticket Office', 'Ticket Kiosk')]
        if refits:
            return min(refits, key=lambda x: abs(when.get(x['id'], 1e9) - when[r['id']]))
    refits = [x for x in rows if x['carriage'] == r['carriage'] and x['kind'] == 'refurb']
    if r['kind'] in ('platform',) and r['label'].startswith('Waiting'):
        office = [x for x in rows if x['label'] in ('Ticket Office', 'Ticket Kiosk')]
        return office[0] if office else None
    if not refits:
        return None
    price = float(r['price'])
    later = [x for x in refits if float(x['price']) >= price]
    return (later or refits)[-1] if r['kind'] in ('station', 'menu') else (later or refits)[0]


def bars(path, title, a, b, labels):
    w, h = 760, 220
    n = max(len(a), len(b))
    top = max(a + b + [1])
    bw = (w - 60) / n / 2
    p = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h + 50}" font-family="sans-serif" font-size="10">',
         f'<text x="4" y="12" font-size="12" font-weight="bold">{title}</text>',
         f'<rect x="460" y="20" width="10" height="10" fill="#3B6EA8"/><text x="474" y="29">now</text><rect x="510" y="20" width="10" height="10" fill="#E0A030"/><text x="524" y="29">after the plan (estimated)</text>']
    for i in range(n):
        for j, (v, c) in enumerate(((a[i] if i < len(a) else 0, '#3B6EA8'), (b[i] if i < len(b) else 0, '#E0A030'))):
            bh = (h - 40) * v / top
            x = 50 + i * bw * 2 + j * bw
            p.append(f'<rect x="{x:.1f}" y="{h - bh:.1f}" width="{max(1, bw - 0.5):.1f}" height="{bh:.1f}" fill="{c}"/>')
        if i % 2 == 0:
            p.append(f'<text x="{50 + i * bw * 2:.1f}" y="{h + 12}">{labels[i]}</text>')
    p.append(f'<text x="4" y="44">{top}</text><line x1="48" y1="{h}" x2="{w}" y2="{h}" stroke="#999"/><text x="300" y="{h + 34}">active minutes (Average, seed 1)</text></svg>')
    open(path, 'w').write('\n'.join(p))


os.makedirs(f'{OUT}/charts', exist_ok=True)
for route in ('countryside', 'riviera'):
    rows = list(csv.DictReader(open(f'{OUT}/inventory-{route}.csv')))
    run = list(csv.DictReader(open(f'{OUT}/runs/h-average-s1.csv')))
    when = {x['name']: float(x['active_min']) for x in run if x['type'] == 'purchase' and x['route'] == route}
    verdicts = []
    for r in rows:
        r['_route'] = route
        vis, worth, verdict, how = rule(r)
        verdicts.append({**{k: r[k] for k in ('id', 'kind', 'label', 'price', 'type', 'effect')}, 'visible': vis, 'worth': worth, 'verdict': verdict, 'how': how})
    with open(f'{OUT}/upgrade-verdicts-{route}.csv', 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(verdicts[0].keys()))
        w.writeheader()
        w.writerows(verdicts)
    # The plan: merges (comforts, menus and second machines into refits; one-seat furniture in pairs; benches into the office).
    plan = []
    merged_into = {}
    seats = {}
    for r, v in zip(rows, verdicts):
        if v['verdict'] != 'Merge':
            continue
        if r['kind'] == 'seat':
            seats.setdefault((r['carriage'], r['label']), []).append(r)
            continue
        t = target_refit(r, rows, when)
        if t is None:
            continue
        merged_into[r['id']] = t['id']
        plan.append({'tile': r['id'], 'label': r['label'], 'price': r['price'], 'action': f"fold into {t['label']} ({t['id']})", 'new_price_of_target': ''})
    pairs = {}
    for key, group in seats.items():
        group.sort(key=lambda x: float(x['price']))
        # The first of each kind stays on its own (it opens the venue's first seat and fills an early gap).
        for i in range(1, len(group) - 1, 2):
            a, b = group[i], group[i + 1]
            merged_into[a['id']] = b['id']
            pairs[b['id']] = a['id']
            plan.append({'tile': a['id'], 'label': a['label'], 'price': a['price'], 'action': f"sold with {b['id']} as a pair ({b['label']} ×2)", 'new_price_of_target': ''})
    added = {}
    moved = 0.0
    for src, dst in merged_into.items():
        price = float(next(r['price'] for r in rows if r['id'] == src))
        share = 1.0 if dst in pairs else SHARE
        added[dst] = added.get(dst, 0) + price * share
        moved += price * (1 - share)
    kept_total = sum(float(r['price']) for r in rows if r['id'] not in merged_into)
    kmul = 1 + moved / kept_total
    for p in plan:
        dst = merged_into[p['tile']]
        base = float(next(r['price'] for r in rows if r['id'] == dst))
        p['new_price_of_target'] = f"{dst} {int(base)} → {int((base + added[dst]) * kmul)}"
    with open(f'{OUT}/repricing-{route}.csv', 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=['tile', 'label', 'price', 'action', 'new_price_of_target'])
        w.writeheader()
        w.writerows(plan)
    # The cadence before and after (estimated from Average seed 1): a merged tile disappears; the tile it joins is bought
    # at the later of its own time and the merged tile's time, plus the extra price at the player's income then.
    run = list(csv.DictReader(open(f'{OUT}/runs/h-average-s1.csv')))
    times, income = {}, []
    for x in run:
        if x['type'] == 'purchase' and x['route'] == route:
            times[x['name']] = float(x['active_min'])
        if x['type'] == 'minute' and x['route'] == route:
            m = re.search(r'income ([\d.]+)', x['detail'])
            if m:
                income.append((float(x['active_min']), float(m.group(1)) * 60))
    def inc_at(t):
        prior = [i for (a, i) in income if a <= t and i > 0]
        return sorted(prior[-5:])[len(prior[-5:]) // 2] if prior else 60
    after = {}
    for tid, t in times.items():
        if tid in merged_into:
            continue
        srcs = [s for s, d in merged_into.items() if d == tid and s in times]
        if srcs:
            t = max([t] + [times[s] for s in srcs]) + added[tid] / inc_at(t) * 0.5
        own = float(next((r['price'] for r in rows if r['id'] == tid), 0))
        after[tid] = t + own * (kmul - 1) / inc_at(t) * 0.5
    start = min(times.values())
    end = max(max(times.values()), max(after.values()))
    nb = int((end - start) // 10) + 1
    b0 = [0] * nb
    b1 = [0] * nb
    for t in times.values():
        b0[int((t - start) // 10)] += 1
    for t in after.values():
        b1[int((t - start) // 10)] += 1
    bars(f'{OUT}/charts/cadence-plan-{route}.svg', f'{route.capitalize()}: purchases per 10 minutes, now and after the merge plan (estimated)', b0, b1, [str(int(start + i * 10)) for i in range(nb)])
    gaps0 = sorted(b - a for a, b in zip(sorted(times.values()), sorted(times.values())[1:]))
    gaps1 = sorted(b - a for a, b in zip(sorted(after.values()), sorted(after.values())[1:]))
    counts = {}
    for v in verdicts:
        counts[v['verdict']] = counts.get(v['verdict'], 0) + 1
    print(f"{route}: {len(rows)} tiles; verdicts {counts}; plan merges {len(merged_into)} tiles → {len(rows) - len(merged_into)} tiles; "
          f"purchases {len(times)} → {len(after)}; longest gap {gaps0[-1]:.1f} → {gaps1[-1]:.1f} min; gaps over 5 min {sum(g > 5 for g in gaps0)} → {sum(g > 5 for g in gaps1)}; "
          f"last purchase {max(times.values()):.1f} → {max(after.values()):.1f}; kept tiles ×{kmul:.3f}")
