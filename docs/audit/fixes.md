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
