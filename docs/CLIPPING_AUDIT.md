# Zero clipping audit

What passes through what in Night Express, how it was found, why it happened, what fixed it, and what the detectors
still cannot see. Rules for new work: `docs/GUARDRAILS.md`.

## The detectors

| | What it checks | How | Where |
|---|---|---|---|
| **A. Static** | Every carriage at every tier (both routes, both looks, part-bought trains), the locomotive, the rear deck, the exterior dressing, the platform with every upgrade: faces sharing a plane (flicker), tagged objects passing through each other or a wall, pieces floating or sunk | Geometry audit | `npm run audit:geo`, `GEO_ROUTE=riviera`, `GEO_LOOK=classic` (`src/geoaudit.ts`) |
| **B. People and carry** | The conductor, staff, guests, children, strollers, keepers and townsfolk (and everything they carry) against walls, furniture and each other, every second of play | Dynamic clip detector in lockstep bot runs | `node scripts/clip-run.mjs` (`src/debug/ClipDetector.ts`, `?clip=1`) |
| **C. Camera** | The near plane cutting into geometry | Same run | same |
| **D. World UI** | Bubbles, badges, markers, chips and signs over each other, under the HUD or cut by the screen's edge | Same run (after the label layout pass) | same |
| **E. Screens** | Sheets, cards and the HUD at 7 phones and 3 tablets, a notch, big system text, two pop-ups at once, long text and big numbers | UI audit | `npm run audit:ui` (`scripts/ui-audit.mjs`) |
| **F. Effects** | Particles and flying bills inside solid things | Same dynamic run | same |
| **Characters** | Every look, gesture, carry and seat, frame by frame | Unit tests | `tests/classicClip.test.ts`, `tests/carryClip.test.ts`, `tests/walkSmooth.test.ts` |

The dynamic runs: the autopilot plays in lockstep on the fake clock (as the pacing simulator does), seed 1, Low tier,
390×844, sampling every second of game time, on seven scenarios: a new game (`new`), the finished Countryside train
(`full`, `jump=8:3:s`), the run-down one (`broken`, `jump=8:0:s`), a mid-game train (`mid`, `jump=5:2:s`), the
finished Riviera (`riviera`), a new Riviera game (`riviera-new`) and the run-down Riviera (`riviera-broken`).
Repro of any case: `node scripts/clip-run.mjs --runs=<scenario> --minutes=10` and read `<out>/<scenario>.json`
(each case has the time `t` in seconds of play, where, the depth and a ringed proof shot in `<out>/shots/`).

## Tolerances (for approval)

| Check | Counts as a clip when | Why this number |
|---|---|---|
| Person or carried item into a wall | deeper than **1 cm** | below 1 cm the overlap is under a pixel at the gameplay camera |
| Person into furniture or another person | deeper than **1 cm**, measured against the object's own shape (convex hulls in 12 cm height bands, part by part) | as above; bands follow a counter's or a chair's real profile |
| Effect inside a solid | deeper than **3 cm** | a particle is a soft dot about 4 cm across: 3 cm in is its middle inside |
| Floor dressing (rugs, litter, puddles) | ignored below **4.5 cm** tall | walked over by design |
| Label over label | more than **12%** of the smaller one covered | a label's soft rim and pointer may touch |
| Label under the HUD | more than **12%** of it under a bar or the rail | same |
| Label cut by the screen's edge | more than **2 px** cut | |
| Coplanar faces (flicker) | any overlap of two faces of different paint in one plane | z-fighting shows at any size |
| Floating | a piece's bottom **8 mm–9 cm** over the floor with nothing (floor covering included) under it | |
| Sunk | a piece's bottom more than **3 cm** under the floor | |

## Allow-list (approved by the owner, 4 Dec; each pair shares space by design)

| Pair | Why |
|---|---|
| A body sitting × its seat (chairs, stools, sofas, benches, banquettes, recliners, poufs, thrones…) | the body rests on and in its cushion |
| A sleeper × their bed (mattress, pillow, blanket, bunk, berth, cot, massage table) | lying in bed under the covers |
| A sunbather × their lounger, deckchair, cabana or daybed (a swimmer resting on their pool lounger too) | lying on it |
| A swimmer × the pool or lagoon water | in the water |
| A child playing × their play corner (`prop:play`: the sandpit, the ball pit, the toys on the mat) | the child sits in the sand or among the balls; only while their parent is seated at the play car (pose `play`) |
| A guest sitting on the edge of their bed while settling in | the sit pose's seat is the bed |
| The tutorial's ripple ring (`guide-ring`) × the badge or arrow it rings, and the screen's edge | a thin ring with a clear middle that grows round the badge it points at and fades as it goes |
| A container × what it holds (`HOLDS` in `geoaudit.ts`: a counter and its till, a booking office round its counter and clerk, an umbrella over its barrow) | built to hold it |
| Hung inside a window opening (a cabin's blind); the opening's tarp draped over the whole carriage | by design |
| Floor dressing for the resting audit (mess, wear, rugs, carpets, holes, debris, puddles, pools, lagoons) | lies on or in the floor |

## Before (first run, 4 minutes a scenario)

205 cases (2,198 samples) over the seven scenarios: 74 effects in solids (669), 48 labels cut by the edge (440), 33
labels under the HUD (172), 25 labels over labels (219), 19 people in objects (671), 6 people in walls (27). The
static audit: 0 flicker and 0 object clips on the Countryside, 3 floating pieces; the Riviera 9 floating.

## Root causes and fixes

Counts are cases (samples) in the first run; *after* is the final run.

1. **No layout for world labels** (ui-edge 48, ui-hud 33, ui-ui 25). Every label drew where its owner was, whatever
   was there. *Fix:* one layout pass before each frame (`world/LabelLayout.ts`): labels in order of importance, a label
   that would cover one already placed is stacked just above it, one under the HUD or a pop-up moves clear, one cut by
   the edge is nudged inside, one that cannot be placed readably is held back that frame. It moves a label by its
   sprite's anchor and holds one by its render layer, nothing the game reads.
2. **Effects with no idea of solids** (fx 74). Particles spawned inside furniture and flew through walls; flying bills
   arced through an umbrella. *Fix:* `world/SolidField.ts`, a coarse grid of every tagged object's box, the layouts'
   walls and instanced stock, rebuilt when the meshes change; a particle emitted inside a solid is lifted to its top,
   one that enters a solid dies at once (`Particles.solids`). The fruit kiosk's takings fly low under its umbrella
   (`CashView.pileArc`).
3. **Keepers placed by number behind counters of other depths** (person-object: painter, news vendor, coffee keeper).
   *Fix:* each keeper is fitted to the counter's own vertices (`PlatformView.fitTended`), including whole named meshes
   (the newsstand). A rebuilt platform now places its keepers only when its new shops are in (they stood in empty
   bays beside a bench meanwhile), and each shop keeps its own keeper (keepers were reused by order: a barista could
   mind the parcels office).
4. **Market umbrellas lower than a head** (a stroller under the bakery's umbrella, 37 cm). The canopy's rim hung at
   0.95 m, a grown-up's head is up to 1.27 m. *Fix:* the pole is drawn 55 cm longer, the canopy rides up whole
   (`GeoBuilder.liftLast`, `umbrella()` in `StationShops.ts`).
5. **Strollers with no solids** (extras in lamp posts, benches, the gate, the surf rack). *Fix:* the strollers walk round
   everything standing on the platform (including the fruit barrow and the surf rack, a list of their own so the
   gameplay walking grid is untouched) and give way to the travellers and staff there.
6. **A carried load pointing into a wall** (the porter's trolley in the lobby's end wall, 7.7 cm; an attendant's tray in a
   partition, 3–6 cm; a waiter's plate in the pass). *Fix:* a helper standing still is drawn turned to the nearest way
   their load clears the walls and furniture across its width (`StaffMember.shownFacing`); their gameplay facing,
   position and path are untouched.
7. **The supplies box tossed through a wall** (caught through the lobby door from the platform cart). *Fix:* the toss
   arcs over the 1.1 m walls (`SUPPLY_TOSS_TOP`).
8. **Props built floating, sunk or sharing faces.** Recliner arms 5 cm off the floor, candy-cart wheels in the floor,
   the premiere carpet floating; then the recliner's gold edging and the premiere carpet sharing end faces with the
   arm and the room's carpet (flicker); a guest's sock or litter sunk into a rag rug. *Fix:* measured heights, edging
   a hair wider, coverings stopped 6 mm short of the room's ends, mess laid on the rug.
9. **People standing too close for their bodies** (person-person on platforms, at the desk queue, in venue aisles). The
   crowd's spacing is play (positions the pacing simulator replays), and it lets two middles stand 0.52 m apart while
   arms and coats reach further. *Fix:* the drawing keeps standing figures apart (`world/PersonalSpace.ts`): each is
   drawn up to 32 cm off its spot, away from anyone nearer than 0.64 m and out of furniture and walls (the conductor
   never moves, everyone else makes way); the platform's strollers join it in their own sliding space. Play positions,
   paths and the walking grid are untouched.
10. **A child drawn where the parent's spot left no room** (a child in a bunk or a bed, at the desk). *Fix:* a child is
    drawn behind, beside or further back from the parent, wherever their whole body clears furniture and walls, and
    jumps there rather than easing through a bed on the way.
11. **Seated hands reaching into the table** (diners, bar stools). *Fix:* a seated figure is drawn 20 cm back from the
    table, never back into a wall.
12. **Fixtures built into a guest's spot.** The shower tray stood 6 cm tall where a guest stands to shower (now a 1 cm
    walk-in tray); the cubicle door's leaf brushed a guest at the loo (it opens further, just past flat); the rain head hung where a showering guest's head is (it hangs by the wall); the parcels
    office's counter left its keeper no room (12 cm shallower); a beach parasol's canopy hung through the guests lying
    under it (a longer pole); a swimmer resting on a pool lounger had their head over the coping (drawn 12 cm up it).
13. **Cash stacks fitted once.** A tip waiting in a room was fitted round the furniture as its first bill landed; a
    nightstand bought later stood in it. *Fix:* a stack is fitted again whenever the solids round it change
    (`SolidField.version`).
14. **Solid boxes left behind when a build is moved.** Comforts (nightstands, lamps, televisions) and beds are built
    in place and then shifted to a pivot, but the boxes the effects and the cash stacks read stayed where they were
    built: effects passed into beds, and tip stacks stood in nightstands they could not see. *Fix:* the boxes move with
    the geometry (`shiftObjectBoxes` in `geo.ts`, a regression test).
15. **A stack's footprint sampled too sparsely.** Corner-and-middle points let a 28 cm nightstand stand between them.
    *Fix:* the whole footprint on a 12 cm grid; a compact (two by two) and a narrow (one bill wide, its height capped,
    the bills over the cap kept but not drawn) layout for rooms that are mostly bed; a stack refits only when its own
    spot stops being clear.
16. **Spacing that could not act.** Figures already tight against a stall or a desk could not be pushed at all, a
    single file of walkers had no room to spread along its line, and platform walkers were checked with the strollers'
    wider browsing margin. *Fix:* from a tight spot a figure may still be drawn apart (kept out of the thing itself);
    walkers one behind the other are drawn side by side; platform figures use a body's own margin; the strollers walk
    on from where play left them (their drawn offset had piled up into their walk, behind a bench).
17. **Shower and washroom fittings at head height.** The curtain rail ran right across the shower's open sides at
    1 m, and washing guests faced the way they walked in (their hands in the cubicle's side panel or the curtain).
    *Fix:* stubs of rail over the gathered curtain on one post, washing guests face the fixtures, a wider cubicle
    doorway.
18. **Detector artefacts** (found and fixed in the detector, not the game): a figure's soft floor shadow counted as its
   body (keepers "in" their counters at floor level), pooled characters parked off stage, the sliding platform
   compared in the wrong space, the camera culling people the detector needed, pieces on a carpet or sand counted
   as floating; in lockstep runs no frame is drawn, so the characters' matrices were stale (now composed by the
   detector); a platform that had left the station is a detached tree whose strollers still read as visible, in its own
   space (they appeared to stand in the lobby; now only what is attached to the scene counts).

## After (so far: not zero yet)

Static: the geometry audit reads **0 flicker and 0 object clipping** on the Countryside, the Riviera, the classic look and
the classic Riviera (every carriage, every tier, part-bought trains, the platform with every upgrade), now with no cap
that can hide an overlap. UI audit: passes at every size and variant. Character tests (`classicClip`, `carryClip`,
`walkSmooth`): 0. Store screenshots: every still passes the clip detector (`scripts/store-play.mjs` refuses one that
does not, and tries the conductor a little elsewhere first). Pacing: byte-identical after every change.

Dynamic, samples (one a second of play) by scenario, 5 minutes each:

| Scenario | 4 Dec | 5 Dec (r10) | People | Objects | Walls |
|---|---|---|---|---|---|
| new | 8 | 5 | 3 | 2 | 0 |
| full | 324 | 123 | 79 | 34 | 9 |
| end | 343 | 112 | 69 | 28 | 15 |
| broken | 229 | 112 | 99 | 12 | 1 |
| mid | 116 | 73 | 36 | 32 | 5 |
| riviera | 438 | 200 | 124 | 28 | 47 |
| riviera-new | 41 | 1 | 0 | 1 | 0 |
| riviera-broken | 451 | 297 | 196 | 48 | 53 |

Fixed on 5 Dec (each a root cause, drawing only): a counter gesture (stamping a ticket) went on while walking past the
desk, the arm through the wall; an idle flourish next to a wall; a load pressed against a counter, or carried past one,
not turned clear; an item in flight read its carrier's position a frame (in test runs, a sample) late and swung through
the linen cupboard; back-to-back diners at neighbouring café tables both drawn back into each other; the platform's
main bench missing from the solids children and strollers avoid (a child stood in it for 41 s); the Riviera's ticket
kiosk drawn 16 cm wider than its counter; the shower's riser beside a showering guest's head; a sleeper's feet at the
foot wall of the Riviera's short cabana beds. Since r10: the sleeper case and half the Riviera's wall samples gone
(riviera walls 47 → 23 in a check run).

What remains, largest first (samples over all eight scenarios, r10):

| What | Samples | Status |
|---|---|---|
| People standing close in crowds: travellers getting off together on the platform, the lobby's desk line, café loungers, groups walking to a venue | ~600 | the drawing parts standing figures up to 32 cm; in a crowd with no free floor it cannot. The lobby's desk line is G2 below (needs your call) |
| Guests passing a washroom cubicle (1.7 cm, constant) | ~45 | the panels were drawn in by 3.5 cm and the stub removed, and the depth did not change: the shape the detector reads there is still to find |
| Riviera: guests walking past the pool's edge, a lifeguard among swimmers, diners' backs at the dining car's outer wall | ~90 | to look at |
| An attendant carrying past the lobby's outer wall | 19 | to look at |
| Children walking with a parent past a wall (3–4 cm) | ~20 | to look at |

## Hidden by the audit's own cap (found and fixed 4 Dec)

The coplanar check stopped ray-testing a pair of labels after four hidden hits, and labels are shared by many unnamed
meshes (`mesh/… part 6`), so a real overlap could stay unreported behind four hidden ones elsewhere. The cap is now per
pair of parts and per metre (`audit` in `src/geoaudit.ts`), and the two it had hidden are fixed: the Family Sleeper's
painted footboard band (classic look, tiers 2–5) sat level with the bunk frame's top (now 1 cm under it), and a crack
branching off a run-down wall's hole climbed past the wall's cap (both ends of a crack now stay on the plaster). Every
variant reads 0 again: Countryside, Riviera, classic look, classic Riviera.

## Gameplay positions for the owner's decision (§4)

Each moves where play puts someone, so each waits for approval.

| Case | What happens | Proposed fix | Measured effect |
|---|---|---|---|
| **G1. The Family Sleeper's desk line** (approved, built 4 Dec) | The desk has two places in line; a third guest and on waited in a group worked out from the carriage's door (`Guests.slotPosition`), which in the Family Sleeper is where the desk stands, so the third and fourth guests stood inside it (17–19 cm deep). | The desk now has its own overflow places (`SIDE_QUEUE_OVERFLOW` in `layout.ts`, `CarriageLayout.queueOverflow`, `Guests.overflowSlots`): the lounge's open corner on the lake side, off every walkway, each reached in a straight line from the door clear of the desk (tested in `tests/zeroClip.test.ts`). The lobby is unchanged. | Fast seed 1: identical until the Family Sleeper couples (carriage 7 at 91 min); route complete 163.7 → 162.2 min, the eighth carriage 129.0 → 130.7, level 8 130.7 → 131.8, the longest stop 131 → 108 s. |
| **G2. The lobby's desk line on a busy stop** (proposed, not built) | The lobby desk holds six in two rows 72 cm apart (`QUEUE_SLOTS`); a seventh guest and on wait in a group worked out from the door, packed round the rug with the conductor in among them. On the Riviera's busy stops this is the largest single source of people standing in each other (15–20 samples a run). The drawing cannot part them: there is no free floor within its 32 cm reach. | Overflow places of the lobby's own on open floor (the same treatment as G1), or a wider second row. Either moves where play puts a waiting guest, so it waits for the owner. | Not measured yet. |

## What the detectors cannot catch

- **Textures.** A texture's own picture (a printed shadow, a stretched pattern) is not geometry.
- **Between samples.** The dynamic runs sample once a second of game time; a clip shorter than a second can be missed
  (each scenario samples 600 seconds, so anything that happens often is caught).
- **What the autopilot never does.** A route through the train or a combination of upgrades no run reaches.
- **Convex shapes.** A piece's shape is hulled per 12 cm band and per part: a person standing inside an L-shaped
  counter's notch, or under an arch, can read as inside it (we check every such case by its proof shot).
- **Real devices.** Fonts, notches and system text sizes are emulated (Chromium, SwiftShader); a phone's own WebView
  may lay text out a pixel differently.
- **Quality tiers.** The runs are on Low; geometry is the same on every tier (only post-processing and resolution
  differ), so a clip on Low is a clip everywhere and vice versa.
