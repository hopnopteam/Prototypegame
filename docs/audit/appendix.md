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

### B. Videos
- **The first ten minutes** (Casual profile, one continuous session, real time, 4 fps, 360 wide):
  `docs/audit/video/casual-first10-small.mp4`; full size `casual-first10.mp4` (local, 29 MB, not committed).
  0:09 tickets sold · 0:18 Open carriage and Cabin 1 · 0:40 wandering on the platform during check-in (B11) ·
  1:43 the first stop · 2:33 the bell · 2:55 the naming card · 3:28 the first upgrade tile since 0:18 (B14) ·
  4:14 Cabin 2 · 4:32 the second stop, the first bags · 5:46 the Gazette interview · 6:17 Repair and the first coupling ·
  6:20 the Café rolls in · 7:32 the Café's first table · 7:53 the third stop · 9:40 the last purchase; level still 1.
- **The first four minutes in slow motion** (game time at 42%, an early recording): `docs/audit/video/casual-first4-slow/`.
- **The Grand Departure:** the Stage B film and its ad cuts, https://claude.ai/artifact/F1d3VNhLfLLtLt3CvEu79N (session 68;
  session 71's polish is on the Line Switch build, https://claude.ai/artifact/VEefw4wG4Zf9vkNE2CYmFJ).

### C. Fixes made during the audit
None to the game. No crash or soft-lock blocked a test. Changes to test tools only (each its own commit): the human
player layer on the autopilot (`Autopilot.human`), the stop log's stars, event and station (`Station.stopLog`, logging
only), the harness (`scripts/pacing-human.mjs`: sessions over days, kills, stability, film, real time), the perf
script's per-tier and simulation-cost modes, the UI audit's `SIZES=`.

### D. The raw data (`docs/audit/`)
| Path | What |
|---|---|
| `runs/h-<profile>-s<seed>.csv` | Every purchase, minute sample, stop, card, event, milestone and session of the nine profile runs |
| `runs/milestones-*.csv`, `part1-milestones.md`, `part1.json` | Milestones by profile |
| `charts/` | Purchases per ten minutes and cash for every run; the repricing plan before and after |
| `inventory-<route>.csv`, `inventory-<route>-timed.csv` | All 284 tiles, with when each Average seed bought them and their cost in minutes of income |
| `tiles/<route>/`, `upgrade-review-<route>.md`, `upgrade-verdicts-<route>.csv`, `repricing-<route>.csv` | The before/after pair for every tile, the notes and the verdicts |
| `perf/perf-tiers.json`, `perf/simcost.json` | Draw calls, triangles, heap per tier; the simulation's cost per step |
| `kills/kills.csv`, `stability/stability.json` | The kill test and the stability checks |
| `part4/` | The audit logs, the exploratory test and the notch check |
| `part5/` | The 30 stills, the fresh-eyes answers (unedited) and their checks |
| `video/` | The films |
| `notes.md` | Working notes |
| `bugs.csv` | The bug table |

The scripts: `scripts/pacing-human.mjs` (`--human`, `--kills`, `--stability`, `--film`, `--realtime`, through
`scripts/pacing.mjs`), `scripts/audit-analyse.py`, `scripts/audit-milestones.py`, `scripts/audit-verdicts.py`,
`scripts/audit-sheets.py`, `scripts/audit-inventory.mjs`, `scripts/art-perf.mjs` (`AUDIT=1`, `SIMCOST=1`).
