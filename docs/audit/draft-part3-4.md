# Draft: Parts 3 and 4 (merged into docs/FINAL_AUDIT.md at the end)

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
- Memory over time: (the 40-minute soak, `npm run soak`: to be run when the machine is quiet).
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
(the table: docs/audit/bugs.csv)
