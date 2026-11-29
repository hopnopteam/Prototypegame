# Final audit: working notes (raw findings as they land; the report is docs/FINAL_AUDIT.md)

## Part 3, stability
- **Save migration from the live 1.0.68 build (measured):** build 68 (branch `legacy-version`, commit fea5e8d) played 31.5 min on its autopilot (level 4, 4 carriages: lobby, café, sleeper, washroom; 33 unlocks; save version 4). Opened by today's build: save version 8, cash 259, level 4, 33 unlocks, the same 4 carriages; 4 more minutes of play: level 5, 37 unlocks, no page errors. Fine.

## Part 2, currencies (read from the code)
- **Gem sinks with monetization off (read from the code):** the Paint Shop's 4 liveries (120, 120, 150, 180 = 570) and the wardrobe's 3 outfits (120, 150, 250 = 520): 1,090 gems in all, then nothing. The gem → Fares exchange (20 gems) sits in the Shop, which is hidden while `MONETIZATION_ENABLED` is false. No rewarded ad to skip.
- **Gem sources:** the login calendar (10 + 20 + 50 a week), daily quests, objectives, front pages, the line-complete chest (120).
- **Rail Miles sink:** the conductor's 3 tracks × (3 + 6 + 10) = 57 in all, then nothing. Sources: route levels (3+4+5+6+8+10+12 = 48 per route), the calendar (2 + 4 + 5 a week), quests, the chest (10).

## Part 1/2, the Pool's Lifeguard (to verify)
- **Observed in the Riviera tile run (fast seed 1, with screenshots):** the Lifeguard's hand work ("Look after swimmers 0/5") stayed at 0 for 280 minutes; the bot (`Guidance.earningVenues` → `Venues.playerJob`, which does offer the pool's towels and skimmer) never did one. Swimmers were in the pool in the shots. Session 69's pass had every seed hire all eleven helpers, so this may be one run's path; checking the profile runs' purchase lists for `hire_lifeguard`.

## Part 1, Casual profile (measured: docs/audit/runs/h-casual-s{2,3}.csv; seed 1 lost to a harness timeout at 68 min, to be rerun)
- Route 1 complete 222.3 / 229.0 active min (day 10 / day 12); Grand Departure 227.4 / 234.1 (10 / 17 unbought, left 5 min after completing); Riviera complete 435.6 / 458.8 (day 21 / 24); 75 / 84 sessions over 23 / 26 days.
- The level 7 → 8 climb is the longest stretch: Route 1 55 / 56 min, the Riviera 89 / 83 min.
- **The Lifeguard (measured): hired at 444.4 / 401.4 active min, 205 / 138 minutes after the Pool Car coupled (239.6 / 263.8).** Its hand work ("look after swimmers", 5) barely happens by hand. In the screenshot run it never did (280 min).
- Gaps between purchases: none over 8 min; 9 and 9 over 5 min; 53 and 62 over 3 min.
- Watchdog: once (s2, 74 min, stop 21: travellers). `Economy:Stuck`: never.
- Gems +473 / +453, spent 0 (the bot never buys cosmetics); Rail Miles +155 / +155, spent 38 (the bot buys two of the three conductor tracks), 117 left.

## Part 1, Engaged profile (measured: docs/audit/runs/h-engaged-s{1,2,3}.csv)
- 14 sessions over 5 / 5 / 6 days. Route 1 complete 134.0 / 133.5 / 133.9 active min (day 2); Grand Departure 138.5 / 136.0 / 135.8 (0 unbought); Riviera complete 319.8 / 310.4 / 314.5 (day 4); everything bought 334.7 / 327.2 / 328.2.
- Level 7 → 8: Route 1 40 / 41 / 40 min; the Riviera 66 / 68 / 67 min.
- **The Lifeguard: hired 75 / 72 / 74 min after the Pool Car coupled** (every other helper within minutes of its venue's opening in these runs).
- Gaps: none over 8 min; 4 / 2 / 3 over 5 min; the longest are the last couplings (5250, 11,000, 22,000) and the Tiki Suites (13,280).
- **`Economy:Stuck` fired 2 / 3 / 2 times, all in the Riviera's last 15 minutes (232–354 s with nothing affordable)**: saving for the 22,000 last coupling and the 13,280 Tiki Suites with every cheaper tile bought. The watchdog never fired.
- Stops: median 57 / 58 / 56 s, max 162 / 141 / 135 s.
- Gems +489 / +569 / +605, spent 0; Rail Miles +145 / +158 / +161, spent 35–38.
