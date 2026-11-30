## Part 4. Bugs

### 4.1 How they were looked for
- **The game's own audits (measured, `docs/audit/part4/*.log`):** the geometry audit 0 overlaps and 0 clippings on the classic
  look, the new look and the Riviera; the UI audit passed at 320×568, 337×600, 360×640, 375×667, 390×844, 412×915, 430×932
  and the tablets 768×1024, 820×1180, 1024×1366 (words on screen in play 0.6–0.7 on average, 4 at most); the smoke run
  passed every check. The audio audit: see 4.3. The soak (30 game minutes on the autopilot): see Part 3.3.
- **Notches:** {NOTCH}
- **Video review (observed):** the Casual player's first ten minutes frame by frame (2,400 frames; a still every 20 s read
  by me and by a fresh-eyes agent, Part 5), the first four minutes again in slow motion, 284 before/after pairs of every
  upgrade on both routes (Part 2.3), and the Grand Departure recordings from sessions 70–71.
- **Exploratory:** {MONKEY}
- **Kills, clock changes, background, no network, rotation, an old save:** Part 3.4.
- **The ~3,400 active minutes of the profile runs:** no page error and no console error (only this machine's software
  GPU warnings); every run's stops, stuck events and watchdog firings are in its CSV.

### 4.2 The bug table
Severity: **Major** hurts many players or blocks a target; **Minor** a few players or a little; **Cosmetic** looks only.
Full rows with repro steps, evidence paths and likely causes in `docs/audit/bugs.csv`.

{BUGTABLE}

### 4.3 Audio
The audio audit (it plays the built game with sound and records the output) failed three timing checks in all three runs:
a repeated purchase chime was not dropped, a burst of coins was not merged into one run of ticks, and the first-touch
fade had finished before it was read. Everything else passed: no clipping, every reward cue rings out whole, cue levels on the
ladder, no overlaps, no errors. {AUDIO}
