# The fresh-eyes claims, checked against the frames and the code

Each claim from `fresh-eyes.md` that names something specific, checked by looking at the still (observed) or the
code and the run data (measured). "Confirmed" means the claim is right about what is on screen; the cause is ours.

| Claim (still) | Check | Verdict |
|---|---|---|
| The locked room has a padlock but nothing says how to unlock it or what it costs (t100, t120) | At t100 the player holds 28 and Cabin 2 costs 21; the room is in full view and no tile or marker shows. `Tiles.ts:175-176` holds every upgrade tile until the first-passengers tutorial is over. In this run the first upgrade showed at 3:28 (the guide's first "tile" target). In the human runs, after the opening's two purchases at 0:20 the next is at 3.4–4.3 min (Casual), 2.6–3.0 (Average), 0.9–1.1 (Engaged) (measured, `runs/h-*.csv`). | **Confirmed, a bug (B14)** |
| The level star never left 1 in 10 minutes | Level 2 comes at 12 min (12–14) for the Casual profile, 6 for Average, 4 for Engaged (measured, `part1-milestones.md`). | **Confirmed** (a pacing finding, 6.1) |
| The brown blob at the route line's end looks like a poop emoji (t160, t320, t540) | It is the station bell icon (`ui/icons.ts` `bell`), drawn about 20 px tall in brass and brown at the line's end; at that size its silhouette is a rounded brown dome. | **Confirmed (B15)** |
| "NICE!" is faint grey, nearly invisible (t080) | The coach's "Nice!" over the conductor is pale grey text with no outline over the dark run-down boards. | **Confirmed (B16)** |
| Green cash floating over the lake looked like a glitch (t080) | The bills are the intended flight from a tip to the cash counter (top left); the counter sits over the lake, so they cross it. | **Confirmed as read; the effect is by design** (B17, cosmetic) |
| The arrow overlaps the Repair label ("RE?IR"); the price shows twice (t260) | The guide arrow points down onto the marker's name; the marker and the plate both carry the price (session 67 put the price back on the plate). | **Confirmed (B18)** |
| A smiling face on "no room" and "waiting for a clean room" bubbles reads as "no problem" (t140, t180, t300, t540) | By design (session 38b): a waiting guest smiles until 18 s (requests) or their patience runs out (platform), then turns red. | **Confirmed as read; a design question** (6.2) |
| The key badge is cut off at the left edge (t040) | At t040 the key badge is at the left edge but whole; the conductor has walked away from the train during "Check in" (the Casual profile's wander). | **Partly**: in view, at the edge. Same as B11 |
| The camera is so close that badges and arrows sit at or past the edge (t040, t080, t140, t220) | The guide points with an edge arrow when its target is off screen (t080, t160). | **Confirmed** (B11) |
| The tarp-covered carriage is a flat grey slab (t380) | The roll-in tarp is one grey cloth with ropes; the wrapped-present teaser (session 64) is the one behind the train, not the one that rolls in. | **Confirmed** (cosmetic, 6.2) |
| The café is dark and empty with one table (t460) | The Café arrives Broken; its first table is a 70 tile (bought at 7:32 here). At night the Broken venue is the darkest room. | **Confirmed** (B12) |
| Two coffee badges stacked at the café, no customer visible (t580) | The white pin is a seated guest's order, the blue one the table's job; the guest's figure is hidden behind the café's front wall at this angle. | **Confirmed as read** (the wall hides the guest) |
| Gems appear at 9:40 with no explanation | The gem counter shows from the first gem (B3, De-Slop B); the first gems were a goal's reward. | **Confirmed** (fine by design; noted) |
| The tutorial doesn't teach stations, luggage or the bell | The first-passengers tutorial covers the ticket, the fare, Open, check-in, the room, a request and the tip. Stations, bags, restock and the bell each get a one-time coach line when first due ("Load bags", "Restock", "All aboard!") with the guide arrow. | **Partly**: they are taught by a coach line and the arrow; the reviewer saw only stills, which miss most coach lines |
| Night falls and the platform turns flat purple-grey (t300–t540) | The day cycle fades golden hour into night over `duskSeconds` 150 (measured: purple by t260). | **Confirmed** (B12) |
