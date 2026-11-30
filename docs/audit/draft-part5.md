# Draft: Part 5 (merged into docs/FINAL_AUDIT.md at the end)

## Part 5. The first-time experience

### 5.1 The Casual player's first 10 minutes, minute by minute
**Source.** One continuous 10-minute session of the Casual profile (seed 1), captured frame by frame from the real game
at 390×844 on Medium (every 20th second as a still in `docs/audit/part5/`). Times, cash, phases and what the guide
pointed at are measured; what is on screen is observed in the frames. The Casual profile's own first session is
shorter (4.5–6 min) and its second starts hours later; this capture plays on so the first ten minutes can be read in
one piece. (The findings below are the build the audit tested; what has been fixed since is in "After the audit".)

| Minute | What happens (measured) | What it looks like (observed) |
|---|---|---|
| 0–1 | Both Millbrook tickets sold by 0:09 (cash 30); Open carriage and Cabin 1 bought by 0:18; check-in from 0:24; the train leaves at 0:55. | A clear start: the arrow on the ticket stand, the tarp reveal. Then the player walks off along the platform during "Check in" (0:40) and the guide points from the screen's edge (B11). |
| 1–2 | The first request (a blanket) fetched at 1:05 and delivered at 1:16 (+11); shoes shone at 1:19; stop 1 from 1:43. | "Nice!" is faint (B16); tip bills fly across the lake to the counter (B17). The locked third room is in view with **no price on it**, though the player can afford it (B14). |
| 2–3 | Stop 1: tidying, two travellers boarded, the bell rung at 2:33, leaves at 2:49 (66 s). The naming card at 2:55. | The rating "★ 3.0" appears under the level star, unexplained. The bell icon reads as a brown blob (B15). |
| 3–4 | On the move. **The first tile since 0:18 appears at 3:28** (the tutorial has just ended); Rush ×2. | Dusk turns to night (the grass purple by 4:20, B12). |
| 4–5 | Cabin 2 bought at 4:14 (21). Stop 2 from 4:32: the first bags, the first restock. | The Repair tile (100) in view at 4:20; the guide arrow covers its name ("RE?IR", B18). |
| 5–6 | Stop 2 ends 5:40 (68 s). The Gazette interview card at 5:46. | A busy night platform: travellers with no room, bags, Rush ×4. The fresh-eyes reviewer's most likely quit point. |
| 6–7 | Repair (100) and the first coupling (60) at about 6:17; the Café rolls in at 6:20. | The tarp roll-in, then the bottom strip appears with Lobby and Café. Reads as real progress. |
| 7–8 | The Café's first table at 7:32 (70); stop 3 from 7:53. | The Attendant tile with its two bars ("Tidy rooms 3/4, Serve guests 3/10"): the clearest goal on screen. The Broken café at night is dark and nearly empty. |
| 8–9 | Stop 3: bags, restock, the bell at 8:39. A postcard toast. | The same loop again: ticket, key, tidy, scoop. |
| 9–10 | Leaves at 9:13 (80 s stop); a news strip at 9:18; a 120 tile bought at 9:40; the first gems. | **The level star still reads 1** (Casual level 2 comes at 12 minutes, 12–14). |

Seven purchases in ten minutes; the longest gap 3 min 56 s (0:18 → 4:14), all of it the tutorial's tile hold (B14).
Three stops of 66, 68 and 80 s. No page error.

### 5.2 A fresh pair of eyes (unedited)
An agent that knew nothing about the game was shown the 30 stills and asked ten questions as a player from an ad. Its
answers are in `docs/audit/part5/fresh-eyes.md`, word for word; each specific claim is checked in
`docs/audit/part5/checks.md` (13 of 15 confirmed as seen on screen, 2 partly). The short version, in its words:
- What it is: "You're the conductor of a run-down old sleeper train: you sell tickets on the platform, check passengers
  in at a desk, tidy their rooms, bring them things, pick up the cash, and spend it on repairs and new carriages."
- Good: "the toy-like characters are cute and readable. The diorama cut-away train… is genuinely charming… The repaired
  carriage… is a clear and pleasant step up… The attendant tile with progress bars is the clearest UI in the game."
- Quit point: "Around t300–t360 (minutes 5–6). The second station at night gets dark and busy… and the level star still
  at 1. It felt like chores without a payoff. The new carriage arriving at t380–t400 is what would have kept me."
- Tomorrow: "a maybe… I don't have a clear big goal or anything I'm excited to come back for, other than 'finish the
  attendant'."
- What it could not read: the rating ("★ 3.0"), Rush, "+4", the bell icon, the route line, smiling faces on problem
  bubbles, the white and blue pins.

### 5.3 Retention estimate (estimated: no real player has played this build)
**Read this first:** the live Play build (1.0.68) has GameAnalytics on. Its dashboard's real D1/D7 for that build
outweighs any estimate here; it is an older game (before Phases 1–4), but its first ten minutes are similar.

| | Estimate as it stands | With the first-session fixes (6.1) | Publisher target |
|---|---|---|---|
| D1 | 30–38% | 36–42% | 40%+ |
| D3 | 15–22% | 18–25% | |
| D7 | 7–12% | 9–13% | 10%+ |

How it was reached (all estimated): hybrid-casual arcade idle games that publishers scale show about D1 35–45% and D7
8–15% (public benchmarks; MPH is reported near the top). For us, measured in favour: a reward in 9 s, the first carriage at
4–7 min, never a 10-minute window without a purchase in any run, every session ending with the next purchase a few
minutes away. Against: a slow player sees no upgrade for about 3 minutes after the opening (B14), no level-up in the
first 10 minutes for a Casual player, night and dark run-down rooms by minute 3–4, half a dozen unexplained HUD signs,
and the reviewer's "maybe" for tomorrow.

### 5.4 Content runway (measured, Part 1)
- The whole game is about 5¼ hours of active play for an Average player, over **8–9 days**; Casual 3½ weeks; Engaged
  **5 days**.
- After the Riviera there is nothing: **completing the Riviera has no ending beat at all** (read from the code: with no
  next route, `RouteLine` shows no grand station, front page or offer; the route map says "Coming soon"). Gems
  (290–605) and Rail Miles (102–123) pile up with nothing to buy.
- So D7 is safe for Average and Casual players (still on the Riviera), but **an Engaged player has finished everything by
  day 4–5**: D7 for the best players depends on Route 3 or an endless layer. D14 and D30 depend on it for everyone but
  the Casual player.

### 5.5 Every mechanic: clear, fun or repetitive
Evidence: (m) measured in the runs, (o) observed in the frames and the fresh-eyes review, (e) estimated.

| Mechanic | Clear | Fun | Repetitive | Note |
|---|---|---|---|---|
| Selling tickets at the stand | Yes (o: the reviewer's first step was clear) | Yes, early | By minute 8 (o) | |
| Keys at the desk | Mostly (o) | Fine | Yes, it is every guest | |
| Tidying rooms | Yes (o) | Yes: the sweep, the litter and "Spotless" | Yes, late (e) | Helpers take it over (m: attendant at 12–20 min) |
| Requests | Yes (o) | Yes: speed tiers, praise | Medium | The smiling face on a waiting bubble reads as "no problem" (o) |
| Shoe shine | Yes, with its label (o) | "A cute idea" (o) | No | |
| Scooping cash | Yes | Yes: "satisfying" (o) | No | Tip bills over the lake read as a glitch (B17) |
| Unlock tiles | Yes | Yes | No | Hidden for 3 min after the opening for slow players (B14); the arrow can cover a name (B18) |
| Stops and the bell | Partly: the bell icon is unreadable (B15) | Yes | No | Stops 56–81 s median (m) |
| Bags | Yes | Fine | Medium | |
| Restock | Yes (o: one coach line) | Neutral | Low | |
| Rush | **No** (o: "I didn't know what it does or what breaks it") | Unknown | | |
| Train Rating (★ 3.0) | **No** (o) | | | Never explained on screen |
| Stop stars and the card | Yes | Yes | No | |
| Hiring helpers by hand work | **Yes, the clearest UI** (o) | Yes | No | The Lifeguard takes 70–205 min (B01) |
| A carriage under its tarp | Yes | Yes: "felt like real progress" (o) | No | The roll-in tarp is a flat grey slab (o) |
| Refits and classes | Yes | Yes: "a clear and pleasant step up" (o) | No | |
| Route 1 venues (café, dining, bar, cinema) | Yes | Yes (e) | Medium | A Broken venue at night is very dark (B12) |
| Riviera venues | Kids, Spa, Honeymoon: not judged on screen here; the Pool's helper is barely earnable (B01) | | | |
| Station upgrades | Yes ("Tickets 2× faster" read clearly, o) | Fine | No | |
| Postcards, the Gazette | Fine | Mild | No | |
| Level-ups | | | | **None in a Casual player's first 10 minutes** (m) |

### 5.6 Does the Grand Departure land?
Observed from the session 71 recordings and the Stage B film, and measured for when it comes (Part 1): it comes on day 2
(Engaged), day 4 (Average) or day 12 (Casual), at 134–234 active minutes. It is the game's best moment: a calm hero shot
of the whole train, a lever the player throws, the depot, the tunnel, a coast that is visibly new, a chest and a
postcard. It lands. Three things weaken it:
- A Casual player reaches it with 10–17 upgrades unbought (m), so the first thing it says is a warning.
- The new line starts from zero cash; measured, that is fine (the first purchase 12 s after arriving, 8–16 in the first
  15 minutes, carriage 2 at 2.4–6.2 min).
- It promises a next line it cannot keep: the Riviera ends with nothing (5.4).
