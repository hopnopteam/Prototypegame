# Guardrails

Rules every change to Night Express keeps. Run the gate before pushing:

- **Fast gate** (every change): `npm run gate:fast`: typecheck, unit tests, build, the static geometry audit (both routes), a 3-minute dynamic clip run on a fresh game and the finished train.
- **Full gate** (before a release or a merge): `npm run gate:full`: the fast gate, the smoke run, the analytics self-test, the UI audit at every size and variant (notch, big text, two pop-ups at once), and the dynamic clip run on every scenario for 10 minutes.

## Never

- **Never change gameplay in a visual change.** The pacing simulator (`node scripts/pacing.mjs` with `--seed=1`, fast profile) must stay byte-identical: compare its log and CSV before and after. A visual fix may move how something is drawn (a figure's facing, a label's anchor, a model's size), never a position, a path, a timing or a random draw the game reads. If a fix needs a gameplay position to move, stop and show the owner the case first.
- **Never leave a clip.** Nothing passes through anything else. The detectors (below) must read zero; anything that shares space on purpose is on an allow-list with a written reason the owner approved.
- **Never skip, weaken or quarantine a detector or a test to get green.** Fix the cause.

## Don't repeat (root causes found by the zero-clipping pass)

1. **People placed by hand behind a counter.** A keeper's spot written as a number drifts out of step with the counter's model (a deeper model, a scaled one) and the keeper stands in it. Keepers are now fitted to their counter's own vertices (`PlatformView.fitTended`); a new counter or keeper goes through it.
2. **Strollers and other ambient people with no solids.** Background people who walk must avoid what stands on the platform and give way to people (`Strollers`, its solids getter and `othersLocal`).
3. **Effects spawned or flying inside solids.** Every particle is lifted out of a solid when it is emitted and dies when it enters one (`SolidField`, `Particles.solids`). A new effect kind that should pass through things (chimney smoke riding the scenery) says so with `rides`.
4. **World UI with no layout.** Labels (bubbles, badges, markers, chips, signs) never overlap, never sit under the HUD and never run off the screen: every label sprite is registered (`registerLabel`) with a priority in `LabelLayout`. A new kind of label gets a name and a priority, or it is not laid out.
5. **Props drawn floating or sunk.** A piece must rest on the floor, a floor covering or another piece (the resting audit in `geoaudit.ts`). Measure from the model, never guess a height.
6. **Slabs that end in another's face.** Two floor coverings whose ends share a plane flicker. Stop a covering a few millimetres short of the room's ends.
7. **A carried load pointing into a wall.** A helper standing still turns (drawing only) so a trolley or a tray clears the walls and furniture (`StaffMember.shownFacing`).
8. **A detector fooled by its own setup.** Exclude what is not a body (a soft floor shadow, `userData.noAudit`), what is off stage (pooled characters), and compare moving groups (the platform) in their own space.

## How to add things without clipping

- **A prop or fixture:** tag it with `GeoBuilder.object('kind:name')` (or `userData.object` on a group). Measure its footprint from the model (`modelEntry`, `fit`), rest it on the floor (`FLOOR_Y`) or on the top of what holds it. If it holds something on purpose (a counter and its till), add the pair to `HOLDS` in `geoaudit.ts`. Run `npm run audit:geo` (and `GEO_ROUTE=riviera`).
- **A floor covering:** stop it 5 mm short of the room's ends; lay layers as bands that do not overlap; never at the same height as another covering.
- **A person who stands still (a keeper, a clerk):** place them through the platform's `fitTended` or measure the counter's front; label the root `character:<name>`.
- **A walking person:** walk through `NavGraph` and `Walkable` (gameplay), or for background people through `Strollers` (visual).
- **A carried item:** give it a mesh and a height (`ItemMeshes`); run `tests/carryClip.test.ts`.
- **A label over the world:** make it with `makeSprite` (registered) and give it a name in `LabelLayout`'s `PRIORITY`.
- **An effect:** emit through `Particles`; it is kept out of solids. If it should pass through things, mark its kind `rides` and say why.
- **Then run the detectors:** `node scripts/clip-run.mjs --runs=new,full --minutes=3` (fast) or all runs for 10 minutes (full). Zero cases, or stop.
