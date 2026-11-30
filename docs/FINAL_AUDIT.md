# Night Express: the final gameplay audit

Build audited: the working branch at the end of session 71 (the Line Switch polish), both routes. Date: 29 November 2026.
**Updated 30 November 2026:** Must-fix 1–4 and the bugs have been fixed since, with one partly: memory (B06) is down
by 44% on the full Riviera train but still over the soak's budget. A twenty-first bug found while re-measuring (B21, a
stop that could stall for good) is fixed too. What changed and what it measures now is in "After the audit", right
after this summary; the rest of the report is the audit as run on the 29th. Still not done: the real-phone test.
Every number is marked **measured** (from a run, a log or a test), **observed** (seen in frames or screenshots) or
**estimated**. Nothing in the game was changed during the audit: no crash or soft-lock needed a fix. The only code that
changed is the test bot (a human layer on the autopilot) and one log line (stars, event and station added to the stop log).

## The summary (one page)

**Verdict.** The game is stable, generous and paced like an arcade idle game should be. In ~3,400 played minutes there
was no crash, no page error and no soft-lock, and there was never a ten-minute stretch without a purchase. Kills, clock
changes and an old live save all came through. What stands between it and the publisher targets is the first ten
minutes for a slow player, a performance cost on low-end phones that nothing here could measure on a real one, and a
content runway that ends on day 4–5 for an engaged player.

**How long it lasts** (measured, human-like profiles, 3 seeds each, sessions over real days)

| | Casual | Average | Engaged |
|---|---|---|---|
| Route 1 complete | 229 active min, day 12 | 146, day 4 | 134, day 2 |
| Riviera complete | 457, day 24 | 315, day 8 | 314, day 4 |
| Purchases | 242–264 of 284 | all 284 | all 284 |
| Longest wait for a purchase | under 8 min | 9.4 min (once, the Royal Suite) | under 8 min |

**What works** (measured unless marked)
- A purchase every 0.5–3 minutes of income; no empty ten-minute window in any run; every session ends with the next
  thing a few minutes away.
- Stops take a minute (median 56–81 s by profile); every special stop came up.
- The Riviera starts briskly after the Grand Departure: the first purchase in 12 s, 8–16 in the first 15 minutes.
- 30 hard kills: 30 saves loaded. The live build 1.0.68's save opens and plays on. No network, background, clock
  forward and back: fine.
- Geometry audits 0/0 on every look and route; the UI audit passes at 7 phone and 3 tablet sizes; smoke passes.
- A fresh-eyes reviewer (observed): "genuinely charming", "the repaired carriage is a clear and pleasant step up", "the
  attendant tile… is the clearest UI in the game".

**What the audit found** (19 bugs and one test artefact, `docs/audit/bugs.csv`; the top ones. All fixed since: see
"After the audit")
1. **B14: a slow player sees no upgrade for about 3 minutes after the opening**, with Cabin 2 affordable (measured,
   every Casual run; the tutorial holds every tile until the second passenger's tip).
2. **B01: the Riviera's Lifeguard takes 70–205 minutes to earn** (measured, 9 of 9 runs; every other helper takes
   minutes).
3. **B02: the login calendar and quests pay again on every date change** (measured: 4 claims in 4 opens).
4. **B03, B04: performance on low-end phones.** A busy stop freezes for 170–430 ms at 4× CPU throttle (measured,
   profiled to day riders built mid-stop); busy scenes draw 373k–611k triangles against a 250k budget, and page memory
   reaches about 375 MB on the full Riviera train, almost all binary buffers (measured). No phone was available: these
   are desktop numbers.
5. **The first ten minutes read poorly for a slow player** (observed, and the reviewer's quit point at minutes 5–6): no
   level-up (Casual level 2 at 12 min), night by minute 4, the rating, Rush and the bell icon unexplained.

**Economy** (measured): offline earnings pay 57–78% of a Casual player's Route 1; Rail Miles (102–123) and gems (up to
605) end with nothing to buy; staff training (11–12% of spend) shows nothing on screen; the Riviera's 22,000 last
coupling is the one real wait; real players finish the Riviera in 170–195 minutes, not the bot's 245.

**Retention** (estimated: no real player has played this build): D1 30–38%, D7 7–12% as it stands; 36–42% and 9–13%
with the first-session fixes. The publisher targets are 40% and 10%. The live build's GameAnalytics is the better source.

**Recommended before the final build (Must fix):** B14, B01, B02, B03, and a test on a real low-end Android. The
Should and Leave lists are in Part 6.7. **Done since:** B14, B01, B02, B03 and every other bug (B06 reduced, not closed); the phone test remains.

**Links.** The page with charts and screenshots: https://claude.ai/artifact/Tij5YHFxAwDie2Kuce77QF. Raw data: `docs/audit/`.

---

## After the audit: what was fixed (30 November 2026)

The owner asked for Must-fix 1–4 and every bug in the table (B01–B20) to be fixed; Must-fix 5, the real-phone test, is
left for now. All are fixed except one only in part: memory (B06) is 44% lower but still over the soak's budget. Everything below is in the working branch. Each number is **measured** the same way as in the audit
(same scripts, same seeds, same machine: a 4-core container drawing through SwiftShader, so still no phone figure).
Two of the audit's causes were wrong and are corrected here (B01, B04).

### What changed, and what it measured

| # | Bug | What was wrong (found while fixing) | Before → after (measured) |
|---|---|---|---|
| B14 | No upgrade for ~3 min after the opening (slow player) | The tutorial held every tile until the *second* passenger's tip | The next tile (Cabin 3) shows at the first passenger's tip: **79–83 s** instead of 193–246 s (Casual, 3 seeds) |
| B01 | The Lifeguard took 70–205 min | Three faults, not the one the audit named: swimmers were set down "seated" and never finished a swim (so no towel was ever asked for); the skimmer's badge vanished part-way through a skim; and, once a helper's work was done, its tile joined the ordinary queue (two tiles, one per carriage, cheapest first), where the Lifeguard (2,285 in play, the dearest early helper since the Pool Car became the Riviera's third carriage) lost to cheaper tiles for an hour. Swimmers now swim, a started skim finishes, earned helpers keep a lane of their own until hired, and the Lifeguard costs 300 before the route's scale (was 520) and follows the first lounger (was the second) | Pool Car → Lifeguard on the Riviera, human profiles: **Casual 26–33 min** (was 128–205), **Average 16** (was 70–97), **Engaged 22** (was 72–75) |
| B02 | Calendar and quests paid on every date change | Days compared only for equality | A day pays once, and only when the date moves past the last day paid: back-and-forth gives nothing (unit tests) |
| B03 | 170–430 ms freezes at a busy stop (4× CPU) | A day rider's figure was built the moment they spawned | Every passenger look is built ahead of time, one piece a frame, and the vertex weld behind each figure is a numeric hash instead of text keys (same output, tested). Busy station at 4× CPU throttle: worst step **168 → 11.5 ms**, average 6.2 → 2.0 ms; at 6×, worst 363 → 69 ms |
| B04 | 373k–611k triangles in busy scenes | Not mainly the people: the platform's gardens and flower beds were one 155k-triangle mesh drawn whole whenever any of it was in view | The platform is cut into 20 m lengths that are culled; figures 10.6k → 7.7k triangles (simplified hands and shoes, a lighter head). Busy station **197k–233k** (was 373k–432k); Pool Car 244k–304k (was 461k–517k); full Riviera 235k–279k (was 444k–487k). Low and Medium are at or under 250k in play; High adds the lake's mirror pass |
| B05 | The clearance solve, a fifth of the simulation | It ran for figures nobody could see | Skipped for anyone not drawn this frame (part of the busy station's average step falling from 6.2 to 2.0 ms at 4×, with B03) |
| B06 | ~375 MB of page memory on the full Riviera train | Geometry stored as 32-bit floats with every corner repeated per triangle; 24.6 MB of texture pixels kept after upload | Merged meshes store shared corners once and in smaller numbers (16-bit normals, half-float colours); the detail texture lets go of its pixels on the GPU. Buffers after a forced collection: full Riviera train **345 → 193 MB**; opening 159 → 100 MB; full Route 1 train 126 MB. Page memory before collection 378 → 249 MB. Still over the soak's budget (below) |
| B07 | Over 200 draw calls in the Grand Departure | The audit sampled one early frame (205); measured beat by beat (every frame at 10 fps), the hero shot's worst frame was **427** on High. The lakeside's onlookers were drawn outside the people's batch (made before it existed), every venue seat group was its own draw, and the plants were one draw a kind *per 24 m stretch*, all drawn again by the lake's mirror | Hero shot's worst frame **427 → 215** on High (201 on Low and Medium, which have no post-processing, at that one moment of the crane); burst 203 → 93, arrival 147 → 88, chest 140 → 74, every other beat 57–118 |
| B08 | "Observation Dome Now Open!" on the coast | The headline used the type's catalogue name | "Beach Lounge Now Open!" (the route's name for it) |
| B09 | A coupling undone by a kill within 1.5 s | Saves were batched | Saved the moment any purchase completes |
| B10 | Cards on top of a coupling's roll-in | The press only waited for the calm after a departure | Press cards wait while a carriage rolls in or a reveal plays, and 2.5 s after |
| B11 | Off-screen tutorial target: only an icon at the edge | The coach line folded away with the target | The line stays up beside the edge pointer, which points sideways for a target to the side |
| B12 | Night by minute 3–4 | `duskSeconds` 150 | Countryside holds golden hour for 10 minutes of play (600) |
| B13 | The audio audit's 3 timing checks (test only) | Page timers on a slow renderer | The audit waits on the audio clock and reads the fade the engine recorded: **passes** |
| B15 | The bell icon a brown blob | | A gold hand bell with a wooden handle, knob and clapper |
| B16 | "Nice!" faint grey | | The gold praise word with the ink outline |
| B17 | Tip bills crossing the lake read as a glitch | | Bills shrink as they fly and carry a white halo: they read as UI going to the counter |
| B18 | The arrow covering a tile's name | | Over a tile, the arrow rises above its marker |
| B19 | The Rush chip on the conductor's face | | Above the cap (1.95 m, was 1.62) |
| B20 | Coal a black slab at night | | More, larger lumps in lighter tones, glossy enough to catch the lamps |

### Found while re-measuring, and fixed
- **B21 (Major): a stop could stall for good when the conductor was sent through furniture.** Route 1's pacing run
  (fast bot, seed 2) held a stop for over five minutes at 121 min: the Cinema's floor plan linked its last back-row seat
  straight to the corridor's end across the back row and the back room's corner, so the planner sent the conductor
  into the furniture, they turned back and were sent again, for ever. Quick travel uses the same planner, so a player
  dashing there could hit it too. It was there before the fixes; the changed purchase order walked into it. Four plans
  had a link through furniture (the Cinema at every tier, its front cross-link grazing the first seats by 1.5 cm, the
  lobby's desk link, the Family Sleeper's door link). Each now goes round, and a new test checks every link of every
  plan at every tier against the furniture as the player's radius sees it (`tests/navEdges.test.ts`, 49 plans).

### What the fixes changed elsewhere (measured)
- **Pacing.** B14 and B01 change what the player can buy and when: earned helpers are now offered as soon as their work
  is done on both routes (the café's Barista, for example, is hired inside the first 18 minutes on the smoke seed; it
  had sat unseen). The pacing simulator, fast bot, two seeds per route on the fixed build: **Route 1 complete at 148.2 and
  149.4 min** (156.2 and 150.5 on the build before), stops median 62–63 s and never over 158 s; **the Riviera at 226.6
  and 234.4 min** (target 210–240), stops never over 77 s; on both, every helper hired, everything bought, no watchdog,
  no soft-lock.
- **The smoke check on comforts** now asks that a comfort is on show or bought (the autopilot's first 18 minutes now
  spend on the earned Barista first; the comfort is on show).
- **The line switch's wide shots** draw the plants of the stretches in view as one mesh a kind (thinning grass tufts,
  flowers and reeds more than 70 m from the camera, where they are under a pixel) and keep the sky's reflection on the
  lake instead of the mirror pass. Nothing changes in play.
- **Not changed:** the Beach Lounge's Host is still hired 56–66 min after its carriage on the Average and Engaged
  profiles (41–132 in the audit); it is gated on the first bought row like the other venues, so this is price and
  earning time, not a fault. Left for the owner's call (Part 6.2).

### Checks on the fixed build (measured)
- Unit tests: 773 pass (49 new: no nav link through furniture, every plan and tier; plus the new weld, warm-up and
  daily-reward tests). Geometry audits 0 overlaps and 0 clippings on the classic look, the new look and the Riviera.
- Smoke: every check passes. UI audit: passes at the 7 phone sizes and the 3 tablets (0.8 words on screen on average,
  5 at most). Audio audit: passes, the three timing checks included.
- Stability (`docs/audit/perf/after/stability.json`): background, clock forward 30 days and back 2, no network,
  landscape: fine; the date flip pays once in 4 opens. Kill test, 10 hard kills (`kills.csv`): 10/10 saves loaded, no
  purchase lost, play went on.
- Soak, 30 game minutes on the autopilot (`soak.log`): no growth over time; textures, shader programs (55) and page
  elements flat; draw calls 45–70, triangles 161k–201k. **Its heap line still fails:** 143–172 MB with one carriage
  and 187–210 MB with four (peaks of 282 MB before a collection), against its budget of 89 and 131 MB. That budget was
  set in session 24 for a 1.6 MB page; today's page is 15 MB. Lower than the audit's 168 MB at one carriage and 246–313
  MB at five, but B06 is reduced, not closed: the phone test (Must 5) decides whether it matters.
- The visual change of welding and compaction checked shot for shot against the build before it (every carriage of
  Route 1 at every tier, close and wide, every station): the same pictures.
- Still not run: anything on a phone.

---

## Part 1. Human-like playthroughs

**How it was measured.** The pacing bot with a human layer (`Autopilot.human`, `scripts/pacing-human.mjs`): reaction pauses
of 0.4–1.5 s on each new job, hesitation the first time a mechanic appears, late noticing of what is off screen (a real
camera-frustum test) and of newly affordable tiles, detours and wrong turns, a wobbly stick, buying the cheap thing instead
of saving now and then, popups read for 2–4 s, and play in sessions on real days on Playwright's fake clock: the app is
closed between sessions and relaunched hours later, so the offline return screen and its earnings happen as for a player.
Three profiles × three seeds, the whole game: Route 1 from the first second, the Grand Departure (fast path: the reload and
the line chest), the whole Riviera. All runs in lockstep, seeded (a seed replays exactly). Raw rows:
`docs/audit/runs/h-<profile>-s<seed>.csv`; milestones: `docs/audit/runs/milestones-*.csv`, `docs/audit/part1-milestones.md`.

| Profile | Session length | Sessions a day | Reaction | Reading | Saves for big things |
|---|---|---|---|---|---|
| Casual | 4–8 min | 2–3 | 0.8–1.5 s | 3–4 s | 35% of the time |
| Average | 8–15 min | 3–4 (day 1: 2) | 0.5–1.1 s | 2–3.5 s | 60% |
| Engaged | 20–30 min | 2–3 | 0.4–0.7 s | 2–3 s | 85% |

### 1.1 The headline numbers (measured; median of 3 seeds, range in brackets)

| | Casual | Average | Engaged |
|---|---|---|---|
| Route 1 complete (active min) | 229 (222–235) | 146 (142–156) | 134 (134–134) |
| ... on day | 12 (10–14) | 4 | 2 |
| Riviera complete (active min) | 457 (436–459) | 315 (312–330) | 314 (310–320) |
| ... on day | 24 (21–26) | 8 (7–8) | 4 |
| The whole game, sessions / days | 84 / 28, 75 / 23, 84 / 26 | 30 / 9, 29 / 8, 30 / 9 | 14 / 5, 14 / 5, 14 / 6 |
| Purchases | 242–264 (left 10–17 unbought on Route 1) | 284 (everything) | 284 (everything) |

Route 1 alone is about 2½ hours of active play for an Average player and lasts four days; the whole game is 5¼ hours and
lasts eight to nine days. A Casual player gets three and a half weeks out of it; an Engaged player five days.

### 1.2 Milestones
The full table is `docs/audit/part1-milestones.md`. Route 1 for the Average player: carriage 2 at 4, 3 at 15, 4 at 22, 5 at
28, 6 at 69, 7 at 79, 8 at 92 min; levels 2 at 6, 3 at 18, 4 at 32, 5 at 54, 6 at 78, 7 at 105, 8 at 146. The Riviera:
level 2 five minutes after arriving, carriage 9 at 168 minutes after arriving.

### 1.3 Purchase cadence (measured)
- No profile has a gap between purchases over 8 minutes except two Average seeds once each (9.4 and 9.2 min, saving for the
  Route 1 Royal Suite, 4,320, at the very end of the route). Gaps over 5 minutes: Casual 9 a run, Average 2–3, Engaged 2–4.
- What the long gaps are for: the last couplings (5,250, 11,000, 22,000 on the Riviera; 3,100 and 6,200 on Route 1), the
  Royal Suite and the Tiki Suites (13,280).
- Almost every tile costs 1–2 minutes of the player's income at the moment it is bought (couplings 4.7 min on Route 1,
  6.6 on the Riviera): the next thing is always close. That is MPH's rhythm.
- Charts: `docs/audit/charts/cadence-<run>.svg` (purchases per 10 active minutes; red: a ten-minute bin with none, amber:
  the Grand Departure).

### 1.4 Where the climb is long (measured)
The level 7 → 8 climb is the longest stretch on both routes:

| | Casual | Average | Engaged |
|---|---|---|---|
| Route 1, level 7 → 8 | 55–56 min | 40–43 min | 40–41 min |
| Riviera, level 7 → 8 | 83–89 min | 67–71 min | 66–68 min |

On the Riviera it is a stretch with little left to buy but the last two couplings and the Tiki refits; `Economy:Stuck`
(3+ minutes with nothing affordable) fired only there: 1–2 times per Average run, 2–3 per Engaged run, every time saving
for the 22,000 last coupling, for 3.5–6 minutes. That is the one place the game turns from "grindy" to "waiting".

### 1.5 Session endings (measured: each session's last row)
Every session in every run ended with something to come back for within a few minutes of income: typically 0–23 things
affordable already, the next tile 1–3 minutes of income away, the coupling in reach within a session or two. No run ever
ended a session with nothing listed. (The session lengths are the profile's, not a choice the game forced.)

### 1.6 Dead time and overwhelm (measured, sampled each active minute)
- Dead minutes (the guide had nothing to point at): Casual 1–5, Average 1–2, Engaged 0–6 over the whole game. Fine.
- Overwhelmed minutes (two or more late deliveries or grumpy travellers at once): Casual 24–33 (of ~470), Average 9–17
  (of ~330), Engaged 5–7. They cluster at the busiest stops on long trains. Fine for Average and Engaged; the Casual
  player is late a lot, as expected of a slow player.

### 1.7 Stops (measured: every stop's length, stars and event)
- Median 62–65 s (Average), 56–58 s (Engaged), 79–81 s (Casual); the longest 128–164 s (Average), 192–264 s (Casual).
  The station watchdog fired once in nine runs (Casual seed 2, 74 min, travellers).
- Stars: Average 3★ 37–43 of 104 stops, 2★ 59–67, 1★ 0–2. Engaged a little lower on 3★ (30–33): faster stops leave
  more travellers grumpy or bags behind. Casual's 3★ is higher (73–81 of ~130): its trains are shorter for longer.
- Every special stop came up in at least one run (rush hour, festival, lost and found, VIP, delayed, market, harvest
  fair, sheep, beach party, surf contest, heatwave).

### 1.8 Currencies (measured)
- Gems earned: 431–605 over the whole game; spent: 0 (the bot buys no cosmetics; the only gem sinks with monetization off
  are four liveries and three outfits, 1,090 in all). A player has 290–435 gems on arriving at the Riviera.
- Rail Miles earned 140–161; spent 35–38 (the bot buys two of the three conductor tracks to 3; all three cost 57); 102–123
  left at the end with nothing to buy.
- Offline earnings, as a share of everything spent on the route: **Casual 57–78% on Route 1**, 20–21% on the Riviera;
  Average 16–19% / 7–8%; Engaged 8% / 3–4%.

### 1.9 The Pool's Lifeguard (measured: the clearest economy fault)
The Lifeguard's hand work ("look after swimmers", 5) barely happens. Minutes from the Pool Car coupling to the Lifeguard's
hire: Casual 128, 205, 138; Average 97, 70, 90; Engaged 75, 72, 74. Every other helper is hired within minutes of its
venue's opening in the same runs. In the fast bot's Riviera runs it was never hired (280 min, twice).

### 1.10 The real-time run (could not be done here)
The machine has no GPU: Chromium renders through SwiftShader at 1–3 fps at phone size, so 60 active minutes in real time
would take about 10 hours, and a 10-minute check was cut off by a machine restart. The fixed 1/60 s simulation step was
already proven identical at 30 and 60 fps (Phase 4c, 15 minutes, every checkpoint). A real-time run needs a phone (or a
machine with a GPU): see "What could not be tested".

## Part 2. Economy and upgrades
(inventory tables: docs/audit/inventory-<route>-timed.csv; the review pairs: docs/audit/tiles/<route>/; verdicts below)

### 2.1 The inventory (measured from the game's own unlock plan; `docs/audit/inventory-<route>-timed.csv` lists all 284 tiles with price, effect, requirement, hand work, when each Average seed bought it and what it cost in minutes of that player's income)

| Kind | Route 1 tiles | Route 1 spend | Riviera tiles | Riviera spend | Minutes of income at purchase (median, R1 / Riviera) |
|---|---|---|---|---|---|
| Refits (repair, makeover, luxury, classes) | 26 | 38,180 (31%) | 27 | 97,995 (29%) | 1.8 / 1.7 |
| Seats (tables, stools, loungers…) | 30 | 19,395 (16%) | 37 | 60,190 (18%) | 1.2 / 1.0 |
| Staff training | 11 | 13,575 (11%) | 13 | 39,735 (12%) | 1.2 / 1.1 |
| Couplings | 7 | 12,370 (10%) | 8 | 50,425 (15%) | 4.7 / 6.6 |
| Menus | 5 | 6,325 (5%) | 6 | 16,495 (5%) | 2.0 / 1.3 |
| Hires | 10 | 5,250 (4%) | 11 | 17,215 (5%) | 1.9 / 1.3 |
| Comforts | 10 | 5,225 (4%) | 8 | 13,120 (4%) | 1.4 / 0.9 |
| Venue stations | 5 | 4,800 (4%) | 2 | 2,910 (1%) | 1.5 / 2.6 |
| Shoes | 3 | 3,760 (3%) | 3 | 9,400 (3%) | 0.8 / 0.8 |
| Exterior (Train Works) | 5 | 3,660 (3%) | 5 | 8,910 (3%) | 3.2 / 1.8 |
| Platform (station shops) | 5 | 2,800 (2%) | 5 | 5,400 (2%) | 2.3 / 1.6 |
| Cabins | 13 | 2,789 (2%) | 13 | 8,586 (3%) | 0.9 / 0.7 |
| Marketing | 3 | 1,460 (1%) | 3 | 3,600 (1%) | 1.4 / 1.9 |
| Racks, washrooms, open | 7 | 1,848 (2%) | 3 | 3,063 (1%) | – |
| **All** | **140** | **121,437** | **144** | **337,044** | |

Conductor upgrades: 3 tracks × 3 levels, 3 + 6 + 10 Rail Miles each (57 in all), carried over. Gem items: 4 liveries (570) and 3 outfits (520).

### 2.2 Cadence: purchases per 10 minutes
Measured for every run (`docs/audit/charts/cadence-<run>.svg`): purchases per ten active minutes, median 8–9 (Average), 8–9 (Engaged), 5 (Casual); maximum 16–17 (the first ten minutes after a coupling or the Grand Departure: the new carriage's cabins and tables). **No ten-minute window without a purchase in any run.** The thinnest windows (1–2 purchases): Average at 130 min (the end of Route 1, saving for the Royal Suite) and 300–330 min (the Riviera's last coupling), Engaged at 300–310, Casual at 40, 80–110, 190 and 310. No drought; the floods are the welcome kind (a new carriage).

### 2.3 The upgrade review (observed: a before/after pair for every tile, the normal camera at phone size, the after shot framed on the tile; `docs/audit/tiles/<route>/`, contact sheets in `sheets/`; notes per tile in `docs/audit/upgrade-review-<route>.md`; the verdict for every tile in `docs/audit/upgrade-verdicts-<route>.csv`)

What reads at a glance (Keep): every room's lid coming off, every coupling, every refit (the biggest visual steps: Comfort's teal, First Class and the Royal Suite, the café's terracotta carpet, the dining car's claret, the bar's ochre velvet, the cinema's picture palace; the Riviera's Sea View teal and Tiki suites), every two-seat table, the hires (the helper walks on and gets to work), the Band, the Piano, the Jukebox, the Premieres' red carpet, the Fruit Kiosk, the Lemonade Stall, the Surfboard Rack, the Supply Porter. The train's exterior upgrades are not at their tile, but the game glides to the train and shows them (Keep).

What does not (strict: "if you have to look twice"):

| What | Tiles (R1 / Riviera) | Spend | Visible | Verdict | How |
|---|---|---|---|---|---|
| Staff training (Faster X, Expert X) | 11 / 13 | 11–12% of each route | no | Improve | Each level changes the helper's uniform (the Expert Attendant already does) and a speed puff; or fold "Faster" into the hire for one-level helpers. |
| Comforts (Lamps, TVs, Minibars, Soaps, Towel Rails, Roses) | 10 / 8 | 4% | no | Merge (R1) / Improve (Riviera) | R1: fold into the carriage's refit nearest in time. Riviera: keep as tiles (they fill the last hour's gaps) but make them pop in every room. |
| Menus with no visible dish (Pastries, Cocktails, Gelato, Sundaes, Cabanas, Hot Stones, Puppet Show) | 2 / 5 | 3–4% | no | Merge | Into the venue's Makeover or Luxury refit. Lobster Menu and Candy Bar (small): Improve, show the dish in the orders. |
| Second machines (Coffee Machine, Second Stove, Second Blender, Second Grill, Speakers) | 3 / 2 | 3% / 1% | no | Merge | Into the venue's Luxury refit. |
| One-seat furniture (stools, armchairs, dining tables, loungers, massage tables, play corners) | 16 / 26 | ~8% | small | Merge | Sold in pairs (the first of each stays single). |
| Posters, Billboards, Second Door | 3 / 2 | 2% | not at the tile | Improve | Glide the camera to them, as the Train Works does. |
| Ticket Office / Kiosk | 1 / 1 | <1% | small / no | Improve | A second clerk at the window. |
| The Beach Lounge's Bamboo and Tiki refits | 0 / 2 | 3% | small | Improve | A new floor or furniture set per tier. |
| Shoes (3 pairs) | 3 / 3 | 3% | no (felt) | Keep | A short speed trail after buying. |

Remove: nothing outright. Every invisible tile does something the economy relies on (tips, prices, speed); the problem is that the player cannot see it.

### 2.4 The repricing plan (estimated: `docs/audit/repricing-<route>.csv`, `scripts/audit-verdicts.py`; cadence charts `docs/audit/charts/cadence-plan-<route>.svg`)
- Each folded tile moves half its price onto the refit it joins (pairs move the whole price onto the pair); the other half is spread over every remaining tile (Route 1 ×1.042, the Riviera ×1.024), so each route's total spend is unchanged and route-complete stays where it is.
- Route 1: 140 → 119 tiles; the Average player's purchases 140 → 119; longest gap 4.6 → 4.7 min; gaps over 5 min 0 → 0. Waiting Benches stays (merging it opened an 8.5-minute gap at 30–39 min).
- Riviera: 144 → 128 tiles; longest gap 6.0 → 6.4 min; gaps over 5 min 3 → 4 (the last hour loses some filler).
- These are estimates from one run's timeline; the plan must be measured with the human profiles before it is accepted.

### 2.5 Other weak, overpriced or underpriced upgrades (measured: minutes of income at purchase, Average)
- Nothing is overpriced against the player's income: every non-coupling tile costs 0.5–3 minutes of income when bought.
- The couplings carry the waits: Route 1's 3,100 and 6,200 (the 7th and 8th carriages) and the Riviera's 11,000 and 22,000 cost 5–7 minutes of income each; the 22,000 is the only purchase that ever triggered `Economy:Stuck`.
- The Lifeguard (2,285) is cheap but cannot be earned for 70–200 minutes (Part 1.9): its gate is wrong, not its price.
- Underpriced for what they do: the Route 1 Cabin tiles (13–395) and the Repair refits (65–520) are bought within a minute of appearing and change the most on screen; they are fine as the cheap, satisfying first steps.

### 2.6 The grind check (measured)
Where the game turns from "grindy" to "boring wait": the Riviera's level 7 → 8 climb (67–71 minutes for Average; 83–89 Casual), and inside it the 3.5–6 minute saves for the 22,000 last coupling with every cheaper tile bought (`Economy:Stuck` 1–3 times a run, all there, at about 300–330 active min). On Route 1 the closest is the Royal Suite (4,320) at the very end (9.2–9.4 min gaps in two Average seeds). Nowhere else does a player wait more than 5 minutes with nothing to buy.

### 2.7 Arriving on the Riviera (measured, the first 15 minutes after the Grand Departure)
Average: 12–13 purchases, the first in 12 seconds, the second carriage at 2.9–3.7 min, level 2 at 5–6, the fourth carriage by 10–13. Engaged: 12–16 purchases, carriage 2 at 2.4–4.6. Casual: 8–9 purchases, carriage 2 at 5.8–6.2. The economy resets cleanly and the new route starts as briskly as Route 1 did. Players arrive with 290–435 gems and 100+ Rail Miles they cannot spend (2.8).
**The Riviera then goes faster than its tuning:** an Average player finishes it in 168–173 minutes, against 210–240 targeted and the fast bot's 245–265 from a fresh Riviera save. The conductor's carried-over upgrades alone do not explain it (the fast bot with them took 264.6). The Average profile from a fresh Riviera save (seed 1, no Route 1 behind it): Riviera complete at 191.6 active minutes, everything bought at 205.7 (17 sessions over 5 days). So (measured): **arriving from Route 1 saves about 20 minutes** (the conductor's upgrades plus the press perks kept in `meta`, 192 → 168–173), and **the human-profile player is about 50 minutes quicker than the fast pacing bot on a fresh Riviera** (192 against 245–265). On Route 1 the two agree (Average 142–156 against the fast bot's 150–160). Estimated causes of the Riviera difference: the pacing bot plays one continuous session (no offline earnings: 7–8% of the Riviera's spend for Average) and its sticky saving rule holds back purchases on a route of dear couplings. **The Riviera's 210–240 target was tuned on the pacing bot; real players will finish it in about 170–195 active minutes.**

### 2.8 Gems and Rail Miles (measured sources, sinks read from the code)
- Gems in: 431–605 over the whole game (front pages, objectives, quests, the login calendar, the line chest's 120). Gem sinks while monetization is off: 4 liveries and 3 outfits, 1,090 in all, cosmetic. The shop's gem → cash exchange is hidden while monetization is off.
- Rail Miles in: 140–161 (levels 3–12 each, 48 a route; the calendar; quests; the chest's 10). Sink: the conductor, 57 in all. **The Average player has every conductor upgrade the bot buys by about 2 hours (near the end of Route 1); from then Rail Miles only pile up: 38 on arriving at the Riviera, 102–123 at the end, with nothing to buy.** (The bot skips the speed track; buying it too would take 19 of them.)
- Both currencies need a sink before Phase 5 (2.9).

### 2.9 My Perfect Hotel, where it matters (estimated, from the published MPH design and its store reviews)
- Cadence: MPH's next unlock is 20–60 s away early and a few minutes late; ours is 0.5–3 minutes of income throughout and never an empty ten minutes. Comparable or better.
- Offline: MPH's offline income is small and capped, and its idle earnings sit in a manager you must visit; ours pays 25% of automated income for up to 3 hours on every return, which for a Casual player pays for most of Route 1 (57–78%). Much more generous than MPH, and it undercuts the active loop for exactly the players most likely to churn.
- Hard currency: MPH's gems skip any rewarded ad and buy managers, boosts and cosmetics; ours buy only cosmetics today.
- Session ending: MPH leaves a near-affordable upgrade in view at every exit; so does ours (1.5).

## Part 3. Performance and stability

**What this machine is.** A cloud container with 4 CPU cores and no GPU: Chromium renders through SwiftShader (software).
There is no `/dev/kvm`, so no Android emulator can run, and the Android SDK's download host is blocked. **No number here
comes from a phone or an emulator.** Draw calls, triangles, the JS heap and the simulation's own CPU time are measured;
frame rates are not meaningful (1–3 fps on every tier: the software renderer, not the game) and are not reported as
the game's.

### 3.1 Per tier (measured: `docs/audit/perf/perf-tiers.json`, phone viewport 360×640 at DPR 3, capped by the tier)

| Scene | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Opening (draws / triangles / heap) | 51 / 253k / 190 MB | 51 / 253k / 190 MB | 81 / 311k / 159 MB | 81 / 311k / 150 MB |
| Full Route 1 train | 52 / 186k / 273 MB | 52 / 168k / 290 MB | 88 / 271k / 257 MB | 96 / 242k / 242 MB |
| Busy station, full train | 46 / 373k / 307 MB | 47 / 382k / 290 MB | 76 / 432k / 273 MB | 77 / 421k / 368 MB |
| Grand Departure (hero shot) | 133 / 422k / 273 MB | 131 / 420k / 273 MB | **205** / 611k / 273 MB | **202** / 608k / 273 MB |
| Pool Car | 49 / 462k / 415 MB | 49 / 461k / 415 MB | 79 / 517k / 391 MB | 79 / 506k / 391 MB |
| Full Riviera train | 53 / 444k / 415 MB | 53 / 444k / 391 MB | 83 / 487k / 415 MB | 83 / 487k / 441 MB |

Against the game's own soak budgets (≤ 200 draw calls, ≤ 250k triangles, heap ≤ 75 MB + 14 MB a carriage):
- **Triangles are over budget in every busy scene on every tier** (373k–611k). The people are the bulk: about 10k
  triangles a figure since the character overhaul (sessions 61–68), and a busy station shows 25–40 of them.
  *(Corrected while fixing: the bulk was the platform's dressing, its gardens and flower beds one 155k-triangle mesh
  drawn whole whenever any of it was in view; see "After the audit", B04.)*
- **Draw calls go over 200 only in the Grand Departure on High and Ultra** (202–205). *(Measured beat by beat while
  fixing, the hero shot's worst frame was 427 on High; see "After the audit", B07.)*
- **Page memory reaches about 375 MB with the full Riviera train** (the soak's budget is 201 MB for nine carriages).
  Measured again in a fresh browser with a forced garbage collection (`docs/audit/perf/heap.json`): the live JavaScript
  heap is only 24–29 MB; the rest is ArrayBuffer storage, 159 MB at the opening and 345 MB on the full Riviera train.
  It is not garbage. Estimated cause: geometry kept in JavaScript arrays after upload, plus the decoded models and
  textures. On a 2–3 GB phone this is the likeliest reason the system would kill the app (B06).

### 3.2 The simulation's CPU cost (measured: `docs/audit/perf/simcost.json`; one 1/60 s step, average / 99th / worst ms)

| Scene | 1× | 4× throttle | 6× throttle |
|---|---|---|---|
| Opening | 0.35 / 1.1 / 1.3 | 1.6 / 5.6 / 6.9 | 2.6 / 8.8 / 18 |
| Full Route 1 train (between stops) | 0.5 / 4.8 / 10 | 1.9 / 13.5 / 28 | 2.7 / 16.8 / 48 |
| **Busy station, full train** | 1.3 / 3.8 / 49 | **6.2 / 19.7 / 168** | **10.1 / 20.3 / 363** |
| Full Riviera train (22 guests, 11 staff) | 1.6 / 4.6 / 9.6 | 7.7 / 14.9 / 20 | 9.6 / 20.2 / 309 |

A low-end Android phone's CPU is about 4–6× slower than this desktop core (estimated). There, the game logic alone takes
6–10 ms of a 16.7 ms frame on a full train, before the renderer, and a busy stop has steps of 170–360 ms (visible
freezes).

**What the spikes are (a CPU profile of the busy station at 4×):** four steps over 50 ms in 8 seconds (175, 427, 55,
203 ms). The samples inside them are day riders spawning mid-stop: `Station.spawnDayRider` → `CharacterPool.take` →
`CharacterView.reset` → `setLook`, which builds the figure's geometry (`blendLast`) on the spot, followed by native
work (garbage collection). The steadiest cost over the whole run is the figures' per-frame clearance solve (session 67:
`keepClear` → `armDepth` → `solidRadius`), about a fifth of the simulation's time, run for the platform's townsfolk as
well as guests and staff.

### 3.3 Memory over time, load times, size
- **Memory over time (measured: the soak, 30 game minutes on the autopilot, a sample every 2 minutes;
  `docs/audit/part4/soak.log`):** no leak. Once the train had five carriages (from minute 14), page memory moved between
  246 and 313 MB with no upward trend, and geometries (252–280), textures (43–47), shader programs (55) and page
  elements (240–300) stayed flat. Draw calls 38–71. **The soak still fails, on its budgets:** memory is over budget from
  the first sample (168 MB with one carriage against 89; the session 32 soak started at 52 MB), so the base has grown
  about threefold since then (estimated: the models, textures and character work of sessions 49–69); triangles went over
  250k in 4 of 16 samples (up to 331k); one simulation sample took 4.2 ms a frame (budget 3), during the opening.
- Cold start to play on this machine: 15–17 s (mostly compiling shaders through the software GPU; not a phone figure).
- Download: one HTML file of 15.4 MB (6.2 MB gzipped); the models are 6.5 MB of it.
- The tunnel reload (the Grand Departure): measured inside the profile runs as a normal boot (no failure in 9 departures).

### 3.4 Stability (measured)
- **The kill test, 30 hard kills** (a renderer crash at random moments, mid-station, mid-purchase, on the offline return
  and during a carriage's roll-in or rebuild; `docs/audit/kills/kills.csv`): **30 / 30 saves loaded, the game played on,
  no page errors.** Money: the wallet and part-payments came back exactly in 28 / 30; floor cash is in the save and
  comes back in the lobby pile. **Two kills inside the 1.5 s save batch after buying a coupling undid it and refunded it
  in full** (320 and 6,200; `minSecondsBetweenWrites`): the player buys it again. Minor.
- Background 10 minutes and back (a call): the return card, play goes on. Fine.
- Clock forward 30 days: the return card capped at 3 h of earnings. Fine. Clock back 2 days: no negative earnings. Fine.
- **Device date flipped between two days: the login calendar paid on every open, 4 claims in 4 opens**, and the daily
  quests re-roll the same way (`DailyLogin.canClaim`, `ensureTodayQuests` in `src/sim/meta.ts` compare day strings).
- No network: boots and plays. Fine.
- Landscape and back: the HUD lays out and returns; the 3D view was not drawn in that check (unverified). Low memory:
  not testable here.
- **Save migration:** the live build 1.0.68's save (branch `legacy-version`, 31.5 minutes, level 4, 4 carriages) opens in
  today's build at save version 8 with everything kept and plays on. The migration tests (a v1 save, a v3 save, the v5 route migration, the v7
  conductor cap, the v8 carry-over: `tests/save.test.ts`, `routeMigration`, `phase3`, `phase4`) pass, 30 of 30. Fine.
- Console: **no page error and no console error in ~3,400 active minutes of play**; the only warnings are this machine's
  software GPU. The station watchdog fired once (Casual seed 2, 74 min, "travellers"). `Economy:Stuck` fired 13 times,
  every one saving for the Riviera's 22,000 last coupling.

## Part 4. Bugs

### 4.1 How they were looked for
- **The game's own audits (measured, `docs/audit/part4/*.log`):** the geometry audit 0 overlaps and 0 clippings on the classic
  look, the new look and the Riviera; the UI audit passed at 320×568, 337×600, 360×640, 375×667, 390×844, 412×915, 430×932
  and the tablets 768×1024, 820×1180, 1024×1366 (words on screen in play 0.6–0.7 on average, 4 at most); the smoke run
  passed every check. The audio audit: see 4.3. The soak (30 game minutes on the autopilot): see Part 3.3.
- **Notches:** Headless browsers report no safe-area insets, so the game's own safe-area values were set to an iPhone's (47 px top,
34 px bottom) at 390×844 and every visible HUD box was checked against those bands in the opening, mid-game and on the
Riviera, in play and with a sheet open (`docs/audit/part4/notch.log`, screenshots `notch-*.jpg`). In play the top row
starts below the notch and the bottom strip ends above the home bar; the only boxes reported in the bands were icons
parked off screen or in flight (not visible) and the rows inside a sheet's scrolling list, which the sheet clips. Fine
(observed). A real notch on a real phone was not tested.
- **Frame review (observed):** the Casual player's first ten minutes frame by frame (2,400 frames; a still every 20 s read
  by me and by a fresh-eyes agent, Part 5), 284 before/after pairs of every upgrade on both routes (Part 2.3), and the
  Grand Departure from sessions 70–71.
- **Exploratory:** 450 random taps and drags (70% taps) over the whole 360×640 screen on three saves (Route 1 mid-game, the Riviera
mid-game, the end of Route 1), with the game running between them and any sheet left open closed at the end
(`docs/audit/part4/monkey.log`, screenshots `monkey-*.jpg`): no page error, no console error, play went on in all three
(91–93 s played after the taps). Fine (measured).
- **Kills, clock changes, background, no network, rotation, an old save:** Part 3.4.
- **The ~3,400 active minutes of the profile runs:** no page error and no console error (only this machine's software
  GPU warnings); every run's stops, stuck events and watchdog firings are in its CSV.

### 4.2 The bug table
Severity: **Major** hurts many players or blocks a target; **Minor** a few players or a little; **Cosmetic** looks only.
Full rows with repro steps, evidence paths and likely causes in `docs/audit/bugs.csv`.

| # | Severity | Bug | Area | How often | Status (30 Nov) |
|---|---|---|---|---|---|
| B01 | Major | The Pool's Lifeguard is earned 70–205 minutes after the Pool Car arrives | economy / Riviera | Every human run (9/9: 70–205 min); never in the fast bot's 280-minute Riviera runs (2/2) | Fixed |
| B02 | Major (once there is a shop) | The login calendar and the daily quests pay again whenever the device date changes | meta / save | 4 claims in 4 opens (measured) | Fixed |
| B03 | Major | A busy station freezes for 170–430 ms on a slow CPU | performance | 4 steps over 50 ms in 8 s at 4× (measured, profiled) | Fixed |
| B04 | Major | Triangles over budget in every busy scene on every tier | performance | 373k–611k triangles against the 250k budget (measured) | Fixed |
| B06 | Major | Memory grows to about 375 MB of page memory with the full Riviera train, almost all of it binary buffers | performance / memory | Measured in a fresh browser: live JS heap 24 MB → 29 MB, ArrayBuffer storage 159 MB (opening) → 345 MB (full Riviera train); not garbage (a forced collection frees almost nothing); the 30-minute soak: no growth over time, but 168 MB with one carriage (budget 89; session 32 started at 52) | Reduced (44% less buffer memory); still over the soak budget |
| B14 | Major | For a slow player no upgrade shows for about 3 minutes after the opening, with Cabin 2 affordable | onboarding / economy | Every Casual run: next purchase at 3.4–4.3 min (3/3); Average 2.6–3.0 (3/3); Engaged 0.9–1.1 (measured) | Fixed |
| B21 | Major | A stop can stall for good when the conductor is sent along a floor plan link that runs through furniture | navigation | 1 of 2 fast seeds after the fixes (found in the re-measure; latent before) | Fixed |
| B05 | Minor | The figures' clearance solve costs about a fifth of the simulation every frame | performance | Every frame (measured, profiled) | Fixed |
| B07 | Minor | The Grand Departure goes over 200 draw calls on High and Ultra | performance | 202–205 draw calls (measured) | Fixed (201 on Low and Medium, 215 on High at the hero shot's widest frame) |
| B08 | Minor | The Gazette headline for the Beach Lounge reads "Observation Dome Now Open!" | text / Riviera | Every time (observed) | Fixed |
| B09 | Minor | A coupling bought less than 1.5 s before the app is killed is undone (refunded) | save | 2 of 6 kills during a roll-in (measured) | Fixed |
| B10 | Minor | Two cards land on top of a coupling's roll-in (the Gazette interview, a front page) | UX | Observed twice in the tile pass | Fixed |
| B11 | Minor | A tutorial step with its target off screen points with only a small icon at the screen's edge | UX / onboarding | Observed (Casual film 0:55–2:00) | Fixed |
| B15 | Minor | The station bell icon on the route line reads as a brown blob | UI / icons | Every stop with the bell (observed; the fresh-eyes reviewer read it as a poop emoji) | Fixed |
| B16 | Minor | The coach's "Nice!" over the conductor is faint grey and hard to read | UI | Every time (observed) | Fixed |
| B18 | Minor | The guide arrow covers a tile marker's name ("RE?IR") | UI | Observed (t260) | Fixed |
| B19 | Minor | The Rush chip sits on the conductor's head and hides their face | UI | Every Rush (observed) | Fixed |
| B12 | Cosmetic | Night falls within about 3 minutes and the interiors read dark at phone size | art / readability | Every new game (observed) | Fixed |
| B17 | Cosmetic | Tip bills flying to the cash counter cross the lake and read as a glitch | juice | Every collection (observed; the reviewer called it a bug) | Fixed |
| B20 | Cosmetic | The tender's coal reads as a flat black slab at night | art | Every night frame (observed) | Fixed |
| B13 | Test only | The audio audit fails 3 timing checks on this machine (a repeated chime, a coin burst, the first-touch fade): a test artefact | audio | 3 runs of 3, quiet machine included (measured) | Fixed (the test) |

### 4.3 Audio
The audio audit (it plays the built game with sound and records the output) failed three timing checks in all three runs:
a repeated purchase chime was not dropped, a burst of coins was not merged into one run of ticks, and the first-touch
fade had finished before it was read. Everything else passed: no clipping, every reward cue rings out whole, cue levels on the
ladder, no overlaps, no errors. On a quiet machine the same checks failed again (`audio-quiet.log`), so it is not load. Measured cause: with the game
drawing through the software GPU each frame takes 300–600 ms, and the audit's timers wait on frames: its 30 coin calls
"10 ms apart" took 11.6 s and its 400 ms pause took 0.74 s, longer than the 0.52 s purchase chime it is meant to land
inside. Read from the code, the engine's rules for both are correct (a coin within 0.05 s of the last is skipped; a
reward is dropped while its own copy rings). B13 is a test artefact here; one run on a GPU machine or a phone closes it.

## Part 5. The first-time experience

### 5.1 The Casual player's first 10 minutes, minute by minute
**Source.** One continuous 10-minute session of the Casual profile (seed 1), captured frame by frame from the real game
at 390×844 on Medium (every 20th second as a still in `docs/audit/part5/`). Times, cash, phases and what the guide
pointed at are measured; what is on screen is observed in the frames. The Casual profile's own first session is
shorter (4.5–6 min) and its second starts hours later; this capture plays on so the first ten minutes can be read in
one piece. (The findings below are the build the audit tested; what has been fixed since is in "After the audit".)

| Minute | What happens (measured) | What it looks like (observed) |
|---|---|---|
| 0–1 | Both Millbrook tickets sold by 0:09 (cash 30); Open carriage and Cabin 1 bought by 0:18; check-in from 0:24; the train leaves at 0:55. | A clear start: the arrow on the ticket stand, the tarp reveal. Then the player walks off along the platform during "Check in" (0:40) and the guide points from the screen's edge (B11). |
| 1–2 | The first request (a blanket) fetched at 1:05 and delivered at 1:16 (+11); shoes shone at 1:19; stop 1 from 1:43. | "Nice!" is faint (B16); tip bills fly across the lake to the counter (B17). The locked third room is in view with **no price on it**, though the player can afford it (B14). |
| 2–3 | Stop 1: tidying, two travellers boarded, the bell rung at 2:33, leaves at 2:49 (66 s). The naming card at 2:55. | The rating "★ 3.0" appears under the level star, unexplained. The bell icon reads as a brown blob (B15). |
| 3–4 | On the move. **The first tile since 0:18 appears at 3:28** (the tutorial has just ended); Rush ×2. | Dusk turns to night (the grass purple by 4:20, B12). |
| 4–5 | Cabin 2 bought at 4:14 (21). Stop 2 from 4:32: the first bags, the first restock. | The Repair tile (100) in view at 4:20; the guide arrow covers its name ("RE?IR", B18). |
| 5–6 | Stop 2 ends 5:40 (68 s). The Gazette interview card at 5:46. | A busy night platform: travellers with no room, bags, Rush ×4. The fresh-eyes reviewer's most likely quit point. |
| 6–7 | Repair (100) and the first coupling (60) at about 6:17; the Café rolls in at 6:20. | The tarp roll-in, then the bottom strip appears with Lobby and Café. Reads as real progress. |
| 7–8 | The Café's first table at 7:32 (70); stop 3 from 7:53. | The Attendant tile with its two bars ("Tidy rooms 3/4, Serve guests 3/10"): the clearest goal on screen. The Broken café at night is dark and nearly empty. |
| 8–9 | Stop 3: bags, restock, the bell at 8:39. A postcard toast. | The same loop again: ticket, key, tidy, scoop. |
| 9–10 | Leaves at 9:13 (80 s stop); a news strip at 9:18; a 120 tile bought at 9:40; the first gems. | **The level star still reads 1** (Casual level 2 comes at 12 minutes, 12–14). |

Seven purchases in ten minutes; the longest gap 3 min 56 s (0:18 → 4:14), all of it the tutorial's tile hold (B14).
Three stops of 66, 68 and 80 s. No page error.

### 5.2 A fresh pair of eyes (unedited)
An agent that knew nothing about the game was shown the 30 stills and asked ten questions as a player from an ad. Its
answers are in `docs/audit/part5/fresh-eyes.md`, word for word; each specific claim is checked in
`docs/audit/part5/checks.md` (13 of 15 confirmed as seen on screen, 2 partly). The short version, in its words:
- What it is: "You're the conductor of a run-down old sleeper train: you sell tickets on the platform, check passengers
  in at a desk, tidy their rooms, bring them things, pick up the cash, and spend it on repairs and new carriages."
- Good: "the toy-like characters are cute and readable. The diorama cut-away train… is genuinely charming… The repaired
  carriage… is a clear and pleasant step up… The attendant tile with progress bars is the clearest UI in the game."
- Quit point: "Around t300–t360 (minutes 5–6). The second station at night gets dark and busy… and the level star still
  at 1. It felt like chores without a payoff. The new carriage arriving at t380–t400 is what would have kept me."
- Tomorrow: "a maybe… I don't have a clear big goal or anything I'm excited to come back for, other than 'finish the
  attendant'."
- What it could not read: the rating ("★ 3.0"), Rush, "+4", the bell icon, the route line, smiling faces on problem
  bubbles, the white and blue pins.

### 5.3 Retention estimate (estimated: no real player has played this build)
**Read this first:** the live Play build (1.0.68) has GameAnalytics on. Its dashboard's real D1/D7 for that build
outweighs any estimate here; it is an older game (before Phases 1–4), but its first ten minutes are similar.

| | Estimate as it stands | With the first-session fixes (6.1) | Publisher target |
|---|---|---|---|
| D1 | 30–38% | 36–42% | 40%+ |
| D3 | 15–22% | 18–25% | |
| D7 | 7–12% | 9–13% | 10%+ |

How it was reached (all estimated): hybrid-casual arcade idle games that publishers scale show about D1 35–45% and D7
8–15% (public benchmarks; MPH is reported near the top). For us, measured in favour: a reward in 9 s, the first carriage at
4–7 min, never a 10-minute window without a purchase in any run, every session ending with the next purchase a few
minutes away. Against: a slow player sees no upgrade for about 3 minutes after the opening (B14), no level-up in the
first 10 minutes for a Casual player, night and dark run-down rooms by minute 3–4, half a dozen unexplained HUD signs,
and the reviewer's "maybe" for tomorrow.

### 5.4 Content runway (measured, Part 1)
- The whole game is about 5¼ hours of active play for an Average player, over **8–9 days**; Casual 3½ weeks; Engaged
  **5 days**.
- After the Riviera there is nothing: **completing the Riviera has no ending beat at all** (read from the code: with no
  next route, `RouteLine` shows no grand station, front page or offer; the route map says "Coming soon"). Gems
  (290–605) and Rail Miles (102–123) pile up with nothing to buy.
- So D7 is safe for Average and Casual players (still on the Riviera), but **an Engaged player has finished everything by
  day 4–5**: D7 for the best players depends on Route 3 or an endless layer. D14 and D30 depend on it for everyone but
  the Casual player.

### 5.5 Every mechanic: clear, fun or repetitive
Evidence: (m) measured in the runs, (o) observed in the frames and the fresh-eyes review, (e) estimated.

| Mechanic | Clear | Fun | Repetitive | Note |
|---|---|---|---|---|
| Selling tickets at the stand | Yes (o: the reviewer's first step was clear) | Yes, early | By minute 8 (o) | |
| Keys at the desk | Mostly (o) | Fine | Yes, it is every guest | |
| Tidying rooms | Yes (o) | Yes: the sweep, the litter and "Spotless" | Yes, late (e) | Helpers take it over (m: attendant at 12–20 min) |
| Requests | Yes (o) | Yes: speed tiers, praise | Medium | The smiling face on a waiting bubble reads as "no problem" (o) |
| Shoe shine | Yes, with its label (o) | "A cute idea" (o) | No | |
| Scooping cash | Yes | Yes: "satisfying" (o) | No | Tip bills over the lake read as a glitch (B17) |
| Unlock tiles | Yes | Yes | No | Hidden for 3 min after the opening for slow players (B14); the arrow can cover a name (B18) |
| Stops and the bell | Partly: the bell icon is unreadable (B15) | Yes | No | Stops 56–81 s median (m) |
| Bags | Yes | Fine | Medium | |
| Restock | Yes (o: one coach line) | Neutral | Low | |
| Rush | **No** (o: "I didn't know what it does or what breaks it") | Unknown | | |
| Train Rating (★ 3.0) | **No** (o) | | | Never explained on screen |
| Stop stars and the card | Yes | Yes | No | |
| Hiring helpers by hand work | **Yes, the clearest UI** (o) | Yes | No | The Lifeguard takes 70–205 min (B01) |
| A carriage under its tarp | Yes | Yes: "felt like real progress" (o) | No | The roll-in tarp is a flat grey slab (o) |
| Refits and classes | Yes | Yes: "a clear and pleasant step up" (o) | No | |
| Route 1 venues (café, dining, bar, cinema) | Yes | Yes (e) | Medium | A Broken venue at night is very dark (B12) |
| Riviera venues | Kids, Spa, Honeymoon: not judged on screen here; the Pool's helper is barely earnable (B01) | | | |
| Station upgrades | Yes ("Tickets 2× faster" read clearly, o) | Fine | No | |
| Postcards, the Gazette | Fine | Mild | No | |
| Level-ups | | | | **None in a Casual player's first 10 minutes** (m) |

### 5.6 Does the Grand Departure land?
Observed from the session 71 recordings and the Stage B film, and measured for when it comes (Part 1): it comes on day 2
(Engaged), day 4 (Average) or day 12 (Casual), at 134–234 active minutes. It is the game's best moment: a calm hero shot
of the whole train, a lever the player throws, the depot, the tunnel, a coast that is visibly new, a chest and a
postcard. It lands. Three things weaken it:
- A Casual player reaches it with 10–17 upgrades unbought (m), so the first thing it says is a warning.
- The new line starts from zero cash; measured, that is fine (the first purchase 12 s after arriving, 8–16 in the first
  15 minutes, carriage 2 at 2.4–6.2 min).
- It promises a next line it cannot keep: the Riviera ends with nothing (5.4).

## Part 6. Suggestions
Only what follows from a finding in Parts 1–5. Effort: S (under a day), M (1–3 days), L (a week or more). Risk: what it
could break. Nothing here has been changed; each needs your go-ahead.

### 6.1 The first ten minutes (the D1 lever)
| # | Suggestion | From | Effort | Risk |
|---|---|---|---|---|
| 1 | Let the upgrade tiles show once the first passenger's loop is done (after `tip`), not the second's (`tip2`); or show Cabin 2 as soon as it is affordable. | B14 (a slow player sees no upgrade for ~3 min) | S | Low: the tutorial's quiet screen is shorter; re-run the tutorial checks |
| 2 | Bring level 2 inside a Casual player's first ten minutes (it lands at 12; Average 6). Lower its threshold (40 stars) or pay the first stop's stars sooner; measure with the profiles. | 5.1, the reviewer ("the star '1' is the biggest thing on the HUD and it never changes") | S | Low: level 2 opens the calendar, quests and the soft cues a little earlier |
| 3 | Hold golden hour for the whole first session (`duskSeconds` 150 → about 600) so the first ten minutes are not spent at night in the darkest rooms. | B12, the reviewer's quit point (a dark night platform at 5–6 min) | S | Low: visual only |
| 4 | One coach line, once each, for the Train Rating ("★ 3.0"), Rush and the bell; a clearer bell icon (handle and clapper); "Nice!" in the HUD's outlined style. | B15, B16; 5.5 (Rush and the rating were "unknown" to the reviewer) | S | Low |
| 5 | Keep the coach line on screen while its target is off screen, beside the edge arrow. | B11 | S | Low |
| 6 | Move the Rush chip above the conductor's cap; move a tile marker's name clear of the guide arrow. | B18, B19 | S | Low |

### 6.2 Economy (measure each with the human profiles before accepting)
| # | Suggestion | From | Effort | Risk |
|---|---|---|---|---|
| 7 | Fix the Lifeguard's gate: count every swimmer seen out (a swim finished) rather than towels and skims, or ask 2 instead of 5. | B01 (70–205 min to hire) | S | Low |
| 8 | Lower offline earnings for long absences (25% for 3 h pays 57–78% of a Casual player's Route 1). Something like 15% and 2 h; or keep the rate and make the ×2 the rewarded offer in Phase 5. | 1.8, 2.9 | S | Medium: a Casual player's Route 1 gets longer; re-measure Casual |
| 9 | Make invisible upgrades visible (staff uniforms by level, comforts popping in every room, the camera glide for posters and billboards) and fold the rest per the repricing plan (Route 1 140 → 119 tiles, the Riviera 144 → 128). | 2.3, 2.4 | M | Medium: cadence must be re-measured (the plan's estimate: no new gap over 5 min on Route 1, one more on the Riviera) |
| 10 | Shorten the Riviera's end: the 22,000 last coupling is the only `Economy:Stuck` trigger (3.5–6 min waits). Either lower it or put the Tiki refits behind it. | 1.4, 2.6 | S | Low |
| 11 | Re-set the Riviera's pacing target from human profiles: players finish it in 170–195 active minutes (the bot's 245). Keep the prices if 3 hours is fine; otherwise add late content, not price. | 2.7 | S (decision) | None |
| 12 | Give Rail Miles and gems something to buy before Phase 5: a fourth conductor track (e.g. tips, or staff speed), more liveries and outfits, or gems for time skips. | 2.8 (102–123 Rail Miles and up to 605 gems idle) | M | Medium: a new power sink changes pacing |

### 6.3 Performance (phones)
| # | Suggestion | From | Effort | Risk |
|---|---|---|---|---|
| 13 | Build day riders' figures before the stop (warm the pool's looks on the move) and spread their spawns over a few frames. | B03 (170–430 ms freezes at busy stops, 4× throttle) | M | Low |
| 14 | A lower-detail figure for people far from the camera and for the platform's townsfolk; skip the clearance solve for figures that are not walking near anything. | B04 (373–611k triangles), B05 (a fifth of the simulation) | M–L | Medium: visual, and the clip tests must hold |
| 15 | Release geometry arrays once they are on the GPU and check what else holds the 345 MB of buffers on the full Riviera train; re-measure with a forced collection. | B06 (live heap 29 MB, buffers 159 → 345 MB) | M | Medium: a released array cannot be rebuilt from, so rebuilds must keep their own copy |
| 16 | Test on a real low-end Android (2–3 GB) before Phase 5: fps, heat, the stop freezes, memory kills. | Part 3 (nothing here is a phone number) | S with a phone | None |

### 6.4 Robustness
| # | Suggestion | From | Effort | Risk |
|---|---|---|---|---|
| 17 | Daily rewards against the save's last-active time, not just the date string. | B02 (4 claims in 4 opens) | S | Low |
| 18 | Save at once after a coupling (and any purchase over a set price). | B09 | S | Low |
| 19 | Hold press cards while a carriage rolls in. | B10 | S | Low |
| 20 | Use the route's dressed name in Gazette headlines. | B08 | S | Low |

### 6.5 After the Riviera
| # | Suggestion | From | Effort | Risk |
|---|---|---|---|---|
| 21 | An ending beat for the last line: a front page and a "more lines coming" card instead of silence. | 5.4 (the Riviera ends with nothing) | S | None |
| 22 | Route 3, or an endless layer (rotating station events, a weekly challenge), before the game is judged on D7: an Engaged player has finished by day 4–5. | 5.4 | L | – |

### 6.6 Phase 5 prep: ads and offers
What the data says about where ads fit (measured unless marked):
- **Departures** come once every 3.3 active minutes (Average: 104 stops in 343 minutes). With the current cap (one interstitial
  per 3 minutes) a player could see one at nearly every departure: about 100 over the game. Suggested: at least 6 minutes
  apart, none in the first 10 lifetime minutes (that is a Casual player's first two sessions), none on the departure
  after a perfect stop or a coupling (estimated: the moments the player feels best should not end on an ad).
- **Hold the train** (+15 s at a station) no longer means anything: since Phase 2 every stop waits for the bell
  (read from the code and the design). Drop it from the rewarded list.
- **Where players are short** (measured): the last couplings (3,100 and 6,200 on Route 1; 11,000 and 22,000 on the
  Riviera) cost 5–7 minutes of income, and the Riviera's 22,000 is the only `Economy:Stuck` trigger. A rewarded cash
  stash offered when a coupling is within about 30% is the natural place.
- **Offline ×2** on the return screen: worth offering, but only after suggestion 8; at today's rate a ×2 would pay for
  most of a Casual player's route.
- **Gems against ads:** a player holds 290–605 gems with nothing to buy, and a rewarded ad costs 5–10 gems to skip, so
  each player could skip 30–120 ads. Decide the gem economy (12) before ads go on.
- **The level-up ×2** is a good placement (a moment of reward); a Casual player meets the first one at 12 minutes.
- The break hooks (`gameplay/Breaks.ts`) are already in place: departure, arrival, the stop's card closed, the level-up
  closed, a reveal ended.

### 6.7 The lists

*(30 November: items 1–4 of the Must list and every bug named in these lists are fixed; see "After the audit". The
suggestions that are not bugs (level 2 sooner, offline earnings, the Riviera's end, sinks for Rail Miles and gems,
upgrade visibility, an ending beat) are unchanged and still need your decision.)*

**Must fix before the final build**
1. B14: upgrades hidden for ~3 minutes after the opening for a slow player (6.1 #1).
2. B01: the Lifeguard cannot be earned in reasonable time (6.2 #7).
3. B02: the calendar and quests pay again on a date change (6.4 #17); must be closed before any shop or gem value.
4. B03: stop freezes on a slow phone (6.3 #13).
5. A real-phone test (6.3 #16): nothing in this report is a phone number. Watch memory above all (B06: 375 MB of page memory on the full Riviera train).

**Should fix**
- First-session readability: level 2 sooner, golden hour for the first session, one line each for the rating, Rush and
  the bell, the bell icon, "Nice!", the edge pointer, the Rush chip, the arrow over a marker's name (6.1 #2–6;
  B11, B12, B15, B16, B18, B19).
- B04, B05, B06: the triangle budget, the clearance solve, memory (6.3 #14–15). If the phone test (Must 5) shows the app being killed or stuttering, these move to Must.
- Offline earnings for long absences (6.2 #8).
- The Riviera's last coupling (6.2 #10) and its pacing target (6.2 #11).
- Sinks for Rail Miles and gems (6.2 #12), before Phase 5.
- Upgrade visibility and the repricing plan (6.2 #9).
- B08, B09, B10 (6.4 #18–20).
- An ending beat after the Riviera (6.5 #21).

**Leave**
- B07: over 200 draw calls in the Grand Departure on High and Ultra (phones run Low and Medium; it lasts seconds).
- B13: the audio audit's three timing checks (a test artefact of the software GPU, measured; rerun once on a GPU machine or phone).
- B17: tip bills over the lake (by design; cosmetic).
- B20: the coal at night (cosmetic).
- Smiling faces on waiting bubbles (a design choice; they turn red when it matters).
- Route 1's level 7 → 8 climb (40–56 min): the end of a route, with purchases all the way.

## Appendix

### A. What could not be tested, and what it needs
| What | Why not here | What it needs |
|---|---|---|
| Frame rate, heat, battery, memory kills on a phone | This machine has no GPU (Chromium draws through SwiftShader at 1–3 fps) and no `/dev/kvm`, so no Android emulator; the Android SDK's download host is blocked | A real low-end Android (2–3 GB) with the test APK, or a machine with a GPU for Chrome's device emulation; 30 minutes of play with `?perf=1` |
| A 60-minute run in real time | At 1–3 fps it would take about 10 hours; a 10-minute attempt was cut off by a machine restart | The same phone or GPU machine. The fixed 1/60 s step is already proven identical at 30 and 60 fps (Phase 4c) |
| Low memory | Headless Chromium cannot simulate the OS reclaiming memory | A phone with other apps open |
| A real phone call, notches with real insets, rotation lock | No device | A phone (the notch check here overrides the game's safe-area values) |
| Real retention | No player has played this build | GameAnalytics on the live build 1.0.68 (D1/D7 by cohort), or a soft-launch test |
| Real ads | Monetization is off; no SDK in the web build | Phase 5, on the APK |

### B. Fixes made during the audit
None to the game during the audit itself (the fixes that followed are in "After the audit"). No crash or soft-lock blocked a test. Changes to test tools only (each its own commit): the human
player layer on the autopilot (`Autopilot.human`), the stop log's stars, event and station (`Station.stopLog`, logging
only), the harness (`scripts/pacing-human.mjs`: sessions over days, kills, stability, film, real time), the perf
script's per-tier and simulation-cost modes, the UI audit's `SIZES=`.

### C. The raw data (`docs/audit/`)
| Path | What |
|---|---|
| `runs/h-<profile>-s<seed>.csv` | Every purchase, minute sample, stop, card, event, milestone and session of the nine profile runs |
| `runs/milestones-*.csv`, `part1-milestones.md`, `part1.json` | Milestones by profile |
| `charts/` | Purchases per ten minutes and cash for every run; the repricing plan before and after |
| `inventory-<route>.csv`, `inventory-<route>-timed.csv` | All 284 tiles, with when each Average seed bought them and their cost in minutes of income |
| `tiles/<route>/`, `upgrade-review-<route>.md`, `upgrade-verdicts-<route>.csv`, `repricing-<route>.csv` | The before/after pair for every tile, the notes and the verdicts |
| `perf/perf-tiers.json`, `perf/simcost.json`, `perf/heap.json` | Draw calls, triangles, heap per tier; the simulation's cost per step; buffers after a forced collection (the audit's build) |
| `perf/after/` | The same measurements after the fixes (30 November), and the line switch's draw calls beat by beat |
| `kills/kills.csv`, `stability/stability.json` | The kill test and the stability checks |
| `part4/` | The audit logs, the exploratory test and the notch check |
| `part5/` | The 30 stills, the fresh-eyes answers (unedited) and their checks |
| `notes.md` | Working notes |
| `bugs.csv` | The bug table |

The scripts: `scripts/pacing-human.mjs` (`--human`, `--kills`, `--stability`, `--film`, `--realtime`, through
`scripts/pacing.mjs`), `scripts/audit-analyse.py`, `scripts/audit-milestones.py`, `scripts/audit-verdicts.py`,
`scripts/audit-sheets.py`, `scripts/audit-inventory.mjs`, `scripts/art-perf.mjs` (`AUDIT=1`, `SIMCOST=1`).
