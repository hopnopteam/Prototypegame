# Final audit: working notes (raw findings as they land; the report is docs/FINAL_AUDIT.md)

## Part 3, stability
- **Save migration from the live 1.0.68 build (measured):** build 68 (branch `legacy-version`, commit fea5e8d) played 31.5 min on its autopilot (level 4, 4 carriages: lobby, café, sleeper, washroom; 33 unlocks; save version 4). Opened by today's build: save version 8, cash 259, level 4, 33 unlocks, the same 4 carriages; 4 more minutes of play: level 5, 37 unlocks, no page errors. Fine.

## Part 2, currencies (read from the code)
- **Gem sinks with monetization off (read from the code):** the Paint Shop's 4 liveries (120, 120, 150, 180 = 570) and the wardrobe's 3 outfits (120, 150, 250 = 520): 1,090 gems in all, then nothing. The gem → Fares exchange (20 gems) sits in the Shop, which is hidden while `MONETIZATION_ENABLED` is false. No rewarded ad to skip.
- **Gem sources:** the login calendar (10 + 20 + 50 a week), daily quests, objectives, front pages, the line-complete chest (120).
- **Rail Miles sink:** the conductor's 3 tracks × (3 + 6 + 10) = 57 in all, then nothing. Sources: route levels (3+4+5+6+8+10+12 = 48 per route), the calendar (2 + 4 + 5 a week), quests, the chest (10).

## Part 1/2, the Pool's Lifeguard (to verify)
- **Observed in the Riviera tile run (fast seed 1, with screenshots):** the Lifeguard's hand work ("Look after swimmers 0/5") stayed at 0 for 280 minutes; the bot (`Guidance.earningVenues` → `Venues.playerJob`, which does offer the pool's towels and skimmer) never did one. Swimmers were in the pool in the shots. Session 69's pass had every seed hire all eleven helpers, so this may be one run's path; checking the profile runs' purchase lists for `hire_lifeguard`.
