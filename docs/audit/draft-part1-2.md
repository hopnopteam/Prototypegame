# Draft: Parts 1 and 2 (merged into docs/FINAL_AUDIT.md at the end)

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
