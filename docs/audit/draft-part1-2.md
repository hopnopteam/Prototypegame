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
