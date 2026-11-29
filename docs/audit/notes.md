# Final audit: working notes (raw findings as they land; the report is docs/FINAL_AUDIT.md)

## Part 3, stability
- **Save migration from the live 1.0.68 build (measured):** build 68 (branch `legacy-version`, commit fea5e8d) played 31.5 min on its autopilot (level 4, 4 carriages: lobby, café, sleeper, washroom; 33 unlocks; save version 4). Opened by today's build: save version 8, cash 259, level 4, 33 unlocks, the same 4 carriages; 4 more minutes of play: level 5, 37 unlocks, no page errors. Fine.

## Part 2, currencies (read from the code)
- **Gem sinks with monetization off (read from the code):** the Paint Shop's 4 liveries (120, 120, 150, 180 = 570) and the wardrobe's 3 outfits (120, 150, 250 = 520): 1,090 gems in all, then nothing. The gem → Fares exchange (20 gems) sits in the Shop, which is hidden while `MONETIZATION_ENABLED` is false. No rewarded ad to skip.
- **Gem sources:** the login calendar (10 + 20 + 50 a week), daily quests, objectives, front pages, the line-complete chest (120).
- **Rail Miles sink:** the conductor's 3 tracks × (3 + 6 + 10) = 57 in all, then nothing. Sources: route levels (3+4+5+6+8+10+12 = 48 per route), the calendar (2 + 4 + 5 a week), quests, the chest (10).

## Part 1/2, the Pool's Lifeguard (to verify)
- **Observed in the Riviera tile run (fast seed 1, with screenshots):** the Lifeguard's hand work ("Look after swimmers 0/5") stayed at 0 for 280 minutes; the bot (`Guidance.earningVenues` → `Venues.playerJob`, which does offer the pool's towels and skimmer) never did one. Swimmers were in the pool in the shots. Session 69's pass had every seed hire all eleven helpers, so this may be one run's path; checking the profile runs' purchase lists for `hire_lifeguard`.

## Part 1, Casual profile (measured: docs/audit/runs/h-casual-s{1,2,3}.csv; seed 1 rerun after a harness timeout)
- Seed 1: Route 1 complete 234.8 (day 14), departure 239.9, the Riviera complete 457.2 (day 26), 84 sessions over 28 days; the Lifeguard 128 min after the Pool Car; no gap over 8 min.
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

## Part 1, Average profile (measured: docs/audit/runs/h-average-s{1,2,3}.csv)
- 30 / 29 / 30 sessions over 9 / 8 / 9 days. Route 1 complete 155.8 / 141.5 / 145.6 active min (day 4); everything bought and the Grand Departure within 1.6 min of it; the Riviera complete 329.6 / 312.5 / 315.0 (day 7–8), everything 343.8 / 328.7 / 330.9.
- Route 1 carriages (s1/s2/s3): 2 at 4.2/4.2/3.6, 3 at 15.2/20.9/6.2, 4 at 15.8/21.9/24.0, 5 at 19.6/35.2/28.4, 6 at 43.8/68.6/69.8, 7 at 82.5/74.0/78.9, 8 at 95.8/89.8/92.2. Levels 2 at 5.9/7.2/5.7, 3 at 13.3/18.2/17.8, 4 at 30.6/34.8/32.3, 5 at 53.9/52.8/53.7, 6 at 82.2/72.8/78.3, 7 at 113.0/101.1/104.6, 8 at 155.8/141.5/145.6.
- Level 7 → 8: Route 1 43 / 40 / 41 min; the Riviera 71 / 69 / 67 min (the longest climb in the game; little left to buy but the last couplings and Tiki refits).
- The Riviera took 173 / 169 / 168 active min, against the 210–240 target and the fast bot's 245–254 (which starts the Riviera from scratch). The difference: the carry-over (the conductor's fares +15% and carry +3 bought with Rail Miles on Route 1) and offline earnings. **The Riviera's pacing as measured so far does not describe a player who arrives from Route 1.**
- Lifeguard: hired 97 / 70 / 90 min after the Pool Car.
- Gaps: one over 8 min in s2 and s3 (9.4 / 9.2 min, saving for the Royal Suite 4320 at the end of Route 1); 3 / 2 / 3 over 5 min.
- `Economy:Stuck`: 2 / 1 / 1, all saving for the 22,000 last coupling. Watchdog: never.
- Stops: median 62 / 63 / 64.5 s, max 164 / 135 / 128 s; stars 3★ 37 / 40 / 43, 2★ 67 / 63 / 59, 1★ 0 / 1 / 2 of 104 stops.

## Part 2, offline earnings (measured from the runs' offline_earnings events)
- Offline earnings as a share of everything spent on the route: **Casual 57% / 78% on Route 1** (32–34 returns), 21% / 20% on the Riviera; Average 16–19% / 7–8%; Engaged 8% / 3–4%. A Casual player's Route 1 is mostly paid for while away (25% of automated income for up to 3 h, Phase 3). Owner's session 30 rule was "don't hand out big rewards for being away".

## Part 3, the kill test (measured: docs/audit/kills/kills.csv, 30 hard kills by CDP Page.crash, Average profile, seed 1, 0–125 active min)
- Moments: 6 random, 6 mid-station, 6 with a tile part-paid, 6 during a coupling's roll-in or a refit's rebuild, 6 on the return from 3 h away. Each relaunched from exactly the storage at the kill, then played 2 more minutes.
- **30 / 30: the save loaded, level and stars kept, the game played on (a stop or a phase change within 2 min), no page errors.**
- Money: the wallet and part-payments after the relaunch equal those before the kill in 28 / 30; the save also holds the cash lying on the floor (`route.floorCash`), put back in the lobby's pile, so the "differences" the raw columns show are that floor cash, not a loss.
- **2 / 6 roll-in kills undid the coupling just bought (kill 5: 320, kill 25: 6,200), refunded in full: the player buys it again.** Cause: writes are batched 1.5 s after a change (`minSecondsBetweenWrites`, SaveSystem.ts), and these kills landed inside that window. Minor (no loss; a kill within 1.5 s of a purchase).
- Harness note: the offline kills' "card up" column reads false because the check looked for the wrong class (the return card is `.wb-card`); the kills themselves happened on the return as planned.

## Part 3, performance (measured on this machine: no GPU, Chromium on SwiftShader, 4 CPU cores; never a phone)
- Frame rates here are 1–3 fps at phone size on every tier (the software renderer), so fps, 1% lows and frame-time spikes **cannot be measured here**; draw calls, triangles, heap and the simulation's own CPU cost can. `docs/audit/perf/perf-tiers.json`, `simcost.json`.
- Draw calls / triangles (Low · Medium · High · Ultra): opening 51 / 253k · 51 / 253k · 81 / 311k · 81 / 311k; full Route 1 train 52 / 186k · 52 / 168k · 88 / 271k · 96 / 242k; busy station (full train) 46 / 373k · 47 / 382k · 76 / 432k · 77 / 421k; **Grand Departure 133 / 422k · 131 / 420k · 205 / 611k · 202 / 608k**; Pool Car 49 / 462k · 49 / 461k · 79 / 517k · 79 / 506k; full Riviera train 53 / 444k · 53 / 444k · 83 / 487k · 83 / 487k. The soak budget (`scripts/soak.mjs`) is ≤ 200 draw calls and ≤ 250k triangles: **triangles are over it in every busy scene on every tier (the people: ~10k each), draw calls over it on High and Ultra in the Grand Departure.**
- JS heap: 150–190 MB at the opening; 242–307 MB with the full Route 1 train; **391–441 MB with the full Riviera train** (the soak's budget: 75 + 14 per carriage = 201 MB for nine). Measured per scene in one browser; to be confirmed in a fresh one.
- Simulation CPU per 1/60 s step (ms, average / 99th percentile / worst), CPU throttled 1× · 4× · 6×: opening 0.35 / 1.1 / 1.3 · 1.6 / 5.6 / 6.9 · 2.6 / 8.8 / 18; full Route 1 train 0.5 / 4.8 / 10 · 1.9 / 13.5 / 28 · 2.7 / 16.8 / 48; **busy station 1.3 / 3.8 / 49 · 6.2 / 19.7 / 168 · 10.1 / 20.3 / 363**; full Riviera train 1.6 / 4.6 / 9.6 · 7.7 / 14.9 / 20 · 9.6 / 20.2 / 309. At 4–6× (a cheap phone's CPU, estimated) the game logic alone takes 40–60% of a 60 fps frame on a full train, before any drawing.
- **The spikes (CPU profile, busy station at 4×):** steps of 175, 427, 55 and 203 ms in 8 s. The samples inside them: day riders spawning mid-stop (`Station.spawnDayRider` → `CharacterPool.take` → `reset` → `setLook` → building the figure's geometry, `blendLast`), then native work (garbage collection). The steadiest cost over the whole run: the figures' clearance solve every frame (`keepClear` → `armDepth` → `solidRadius`, session 67), about a fifth of the simulation time, for the townsfolk as well as guests and staff.

## Part 3, stability checks (measured: docs/audit/stability/stability.json; from a 20-minute save, level 3)
- Background 10 min and back (a call, the home button): the offline return card, then play goes on; no errors. Fine.
- Clock moved forward 30 days: the return card (capped at 3 h of earnings), play goes on; no errors. Fine.
- Clock moved back 2 days (before the last save): no return card, no negative earnings, play goes on. Fine.
- **Device date flipped between two days: the login calendar paid on every open (4 claims in 4 opens: 150 cash, 10 gems, 2 Rail Miles, 375 cash).** `DailyLogin.canClaim` only checks that today differs from the last claim's day (`src/sim/meta.ts`), so moving the phone's date back and forth claims without limit; the daily quests re-roll the same way (`ensureTodayQuests`). With gems and Rail Miles only cosmetic today it costs little; with a shop it is an exploit. Offline earnings are bounded (3 h a return) but also follow the device clock.
- No network: boots and plays; no errors. Fine (the build is one self-contained file; GameAnalytics queues).
- Landscape and back: the HUD lays itself out in a portrait column and comes back; the 3D view was not drawn in this check (lockstep does not draw), so rotation of the scene itself is unverified here. The apps are portrait-locked.
- Low memory: not testable without a device.

## Part 3, console errors and warnings (measured: every console error and warning in the nine profile runs and the fresh-Riviera run, ~3,400 active minutes in all)
- **No page error and no console error in any run.** Warnings: `KHR_parallel_shader_compile extension not supported` (400, once per page load: this machine's software GPU), `GPU stall due to ReadPixels` (16: SwiftShader, the screenshot path), and one `[Station] watchdog: stop 21 held 90 s with no progress; settled travellers` (Casual seed 2, 74 min). The first two are this environment, not the game.
- Watchdog firings: 1 in ~3,400 active minutes (travellers). `Economy:Stuck`: 11 in the nine runs (Average 4, Engaged 7, Casual 0) and 2 in the fresh-Riviera run, every one saving for the Riviera's 22,000 last coupling.

## Part 4, the audits (measured; docs/audit/part4/*.log)
- Geometry audit: 0 coplanar overlaps, 0 object clippings on the classic look, the new look and the Riviera. Fine.
- UI audit: passed at 320×568, 337×600, 360×640, 375×667, 390×844, 412×915, 430×932; words on screen in play 0.6 on average, 4 at most (budget 3 / 8). Fine. Tablet sizes 768×1024, 820×1180, 1024×1366: passed. Safe-area insets (notches) come from CSS env() and cannot be emulated here.
- Smoke run: all checks passed.
- Audio audit: 3 of its checks failed under heavy CPU load (the film recording in parallel): a repeated purchase chime not dropped (2 played), 30 coins in a third of a second not merged into a run (30 sounded), the first-touch fade (0.60 → 0.60). All three are timing checks; to be rerun on a quiet machine before they count.
