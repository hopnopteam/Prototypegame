# Draft: Part 6 (merged into docs/FINAL_AUDIT.md at the end)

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
