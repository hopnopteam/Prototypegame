# Night Express: the final gameplay audit

Build audited: the working branch at the end of session 71 (the Line Switch polish), both routes. Date: 29 November 2026.
**Updated 30 November 2026:** Must-fix 1–4 and the bugs have been fixed since, with one partly: memory (B06) is down
by 44% on the full Riviera train but still over the soak's budget. A twenty-first bug found while re-measuring (B21, a
stop that could stall for good) is fixed too. What changed and what it measures now is in "After the audit", right
after this summary; the rest of the report is the audit as run on the 29th. Still not done: the real-phone test.
Every number is marked **measured** (from a run, a log or a test), **observed** (seen in frames or screenshots) or
**estimated**. Nothing in the game was changed during the audit: no crash or soft-lock needed a fix. The only code that
changed is the test bot (a human layer on the autopilot) and one log line (stars, event and station added to the stop log).

## The summary (one page)

**Verdict.** The game is stable, generous and paced like an arcade idle game should be. In ~3,400 played minutes there
was no crash, no page error and no soft-lock, and there was never a ten-minute stretch without a purchase. Kills, clock
changes and an old live save all came through. What stands between it and the publisher targets is the first ten
minutes for a slow player, a performance cost on low-end phones that nothing here could measure on a real one, and a
content runway that ends on day 4–5 for an engaged player.

**How long it lasts** (measured, human-like profiles, 3 seeds each, sessions over real days)

| | Casual | Average | Engaged |
|---|---|---|---|
| Route 1 complete | 229 active min, day 12 | 146, day 4 | 134, day 2 |
| Riviera complete | 457, day 24 | 315, day 8 | 314, day 4 |
| Purchases | 242–264 of 284 | all 284 | all 284 |
| Longest wait for a purchase | under 8 min | 9.4 min (once, the Royal Suite) | under 8 min |

**What works** (measured unless marked)
- A purchase every 0.5–3 minutes of income; no empty ten-minute window in any run; every session ends with the next
  thing a few minutes away.
- Stops take a minute (median 56–81 s by profile); every special stop came up.
- The Riviera starts briskly after the Grand Departure: the first purchase in 12 s, 8–16 in the first 15 minutes.
- 30 hard kills: 30 saves loaded. The live build 1.0.68's save opens and plays on. No network, background, clock
  forward and back: fine.
- Geometry audits 0/0 on every look and route; the UI audit passes at 7 phone and 3 tablet sizes; smoke passes.
- A fresh-eyes reviewer (observed): "genuinely charming", "the repaired carriage is a clear and pleasant step up", "the
  attendant tile… is the clearest UI in the game".

**What the audit found** (19 bugs and one test artefact, `docs/audit/bugs.csv`; the top ones. All fixed since: see
"After the audit")
1. **B14: a slow player sees no upgrade for about 3 minutes after the opening**, with Cabin 2 affordable (measured,
   every Casual run; the tutorial holds every tile until the second passenger's tip).
2. **B01: the Riviera's Lifeguard takes 70–205 minutes to earn** (measured, 9 of 9 runs; every other helper takes
   minutes).
3. **B02: the login calendar and quests pay again on every date change** (measured: 4 claims in 4 opens).
4. **B03, B04: performance on low-end phones.** A busy stop freezes for 170–430 ms at 4× CPU throttle (measured,
   profiled to day riders built mid-stop); busy scenes draw 373k–611k triangles against a 250k budget, and page memory
   reaches about 375 MB on the full Riviera train, almost all binary buffers (measured). No phone was available: these
   are desktop numbers.
5. **The first ten minutes read poorly for a slow player** (observed, and the reviewer's quit point at minutes 5–6): no
   level-up (Casual level 2 at 12 min), night by minute 4, the rating, Rush and the bell icon unexplained.

**Economy** (measured): offline earnings pay 57–78% of a Casual player's Route 1; Rail Miles (102–123) and gems (up to
605) end with nothing to buy; staff training (11–12% of spend) shows nothing on screen; the Riviera's 22,000 last
coupling is the one real wait; real players finish the Riviera in 170–195 minutes, not the bot's 245.

**Retention** (estimated: no real player has played this build): D1 30–38%, D7 7–12% as it stands; 36–42% and 9–13%
with the first-session fixes. The publisher targets are 40% and 10%. The live build's GameAnalytics is the better source.

**Recommended before the final build (Must fix):** B14, B01, B02, B03, and a test on a real low-end Android. The
Should and Leave lists are in Part 6.7. **Done since:** B14, B01, B02, B03 and every other bug (B06 reduced, not closed); the phone test remains.

**Links.** The page with charts and screenshots: https://claude.ai/artifact/Tij5YHFxAwDie2Kuce77QF. Raw data: `docs/audit/`.
