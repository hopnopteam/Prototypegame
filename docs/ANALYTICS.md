# Night Express: analytics events

Everything the game sends to GameAnalytics, for the publisher. The mapping from the game's own event names to these is
`src/services/gaMapping.ts` (pure, unit-tested in `tests/gameanalytics.test.ts`). The self-test `npm run audit:analytics`
plays a new player's first 15 minutes, a return three hours later, the route change and a Riviera stop with analytics
in capture mode, and checks each of these fired, once where it must, in order, with sane values.

## Switched off in this build

These features are off by their Remote Config switch (`switches.*` in `src/config/economy.ts`), so their events do not
fire until a switch is turned on: gems and the shop (`Gems:*`, `Shop:*`, the `Gems` resource, business events,
`Ads:Rewarded:PaidGems`), daily rewards (`Daily:*`), the Gazette, its critic and awards (`Press:*`, `Critic:*`,
`Award:*`), Rush, the goal chain (`Objective:*`) and the mail train (the `mailTrain` reward spot). Everything else below
is live.

## Setup

| What | Where | Notes |
|---|---|---|
| SDK | GameAnalytics JavaScript SDK 5.0.0 (`gameanalytics` on npm) | Runs inside the app's web view, on Android and the web. |
| Keys | The build reads `GA_GAME_KEY` and `GA_SECRET_KEY` from the environment (the GitHub Actions secrets of the same name), or the two constants at the top of `src/config/analytics.ts` | Moving to the publisher's organization: change the two secrets (or paste the two keys). Nothing else changes. Settings → Debug → Ads & analytics shows the keys masked and the SDK's status. |
| Build | GameAnalytics' own build field: `android 1.0.<CI run>` (the APK's versionName), `web 1.0.local` locally | On every event, so any chart splits by release. |
| Sends | Never from automated browsers (tests, the simulator), the god build or a Debug train | `?ga=1` forces sending in a browser, `?ga=0` stops it. |
| Remote Config | GameAnalytics Remote Configs override any value in `src/config/economy.ts` by its dotted path (`ads.cooldownSeconds`, `gems.ads.payRest.perDay`); `__` works as the separator; a key `economy` may hold a JSON object of paths | Fetched values apply live and from the next launch; the local value is the fallback. Debug → Economy lists every value with its source (local, remote, remote · next launch). |

## Dimensions (on every event)

| Slot | Name | Values | Why |
|---|---|---|---|
| Custom 01 | Route | `countryside`, `riviera` | Every chart split by line. |
| Custom 02 | Player | `new` (the player's first session), `returning` | First-session behaviour apart from the rest. |
| Custom 03 | Level | `L1` … `L8` (the route level) | How far along the player is. |
| (built in) | Build | `android 1.0.<run>` | Not a custom dimension: a dimension's values must be declared in advance (20 at most) and builds are unbounded; GameAnalytics carries the build on every event itself. |

The graphics tier, the old third dimension, is now the `Health:Quality:<tier>` event at each session start.

## Events

Value is the number GameAnalytics sums and averages. "Active minutes" are minutes of play on the route (not time on
the clock).

### Sessions

| Event | When it fires | Value | Why |
|---|---|---|---|
| Sessions, session length, retention, new and returning users, country, device | GameAnalytics itself, from the session the SDK opens on launch and closes when the app goes to the background | | Day-1, Day-7 retention and playtime: the publisher's go/no-go numbers. |
| `Session:Return:<NNh>` (`00h` … `12h`, `12plus`) | A new session after at least a minute away (not on the first launch, nor on a reload) | Hours away | How long players stay away, and what brings them back. |

### First-time funnel

One design event per beat of the first ten minutes, numbered so the dashboard sorts them top to bottom. Each is sent
once in the player's life (not again after a reload, a return or the route change). Saves from before the funnel
existed have the beats they had already passed marked as sent.

| Event | When it fires | Value |
|---|---|---|
| `FTUE:01_first_ticket` | The first ticket sold at the stand (Millbrook) | Seconds of play since the first launch |
| `FTUE:02_carriage_opened` | The tarp comes off the first carriage | ″ |
| `FTUE:03_first_departure` | The train leaves Millbrook | ″ |
| `FTUE:04_first_served` | The first request brought to a guest by the player | ″ |
| `FTUE:05_first_purchase` | The first upgrade bought (after Open carriage) | ″ |
| `FTUE:06_first_stop` | The first real station stop | ″ |
| `FTUE:07_second_carriage` | The second carriage couples on | ″ |
| `FTUE:08_level_2` | Route level 2 | ″ |
| `FTUE:09_first_hire` | The first helper hired | ″ |

The order is the order a player meets them (the self-test's new player: 1, 9, 18, 33, 37, 66, 125, 197 and 260 s of
play). A player may meet two of them the other way round (serve a guest before Millbrook's departure, say): each step is
still sent once, with its own seconds.

### Progression

| Event | When it fires | Value | Why |
|---|---|---|---|
| Progression `Route1:LevelNN` (Complete, then `Start` of the next) | Each route level reached (`Route2` on the Riviera) | Active minutes (the progression score) | Level funnel per route. |
| Progression `Route1Train:CarriageNN` | Each carriage coupled | Active minutes | Train-size funnel per route. |
| `Carriage:Coupled:<type>` | A carriage type joins the train (first time per save) | Active minutes | Which carriage, when. |
| `Carriage:Tier:<type>:<1-3>` | A carriage reaches refit tier 1, 2 or 3 (first time per type) | Active minutes | The refit ladder. |
| `Upgrade:Bought:<id>` | Every tile bought (rooms, refits, comforts, staff, couplings, station upgrades `st.<id>`) | Active minutes | Purchase order and timing. |
| `Staff:Earned:<role>` | A helper's hand-work count completes | Active minutes | How long players work by hand. |
| `Staff:Hired:<role>` | A helper is hired | Active minutes | Automation timing. |
| `Objective:NN_<id>` | A goal in the chain is met | Active minutes | Goal funnel. |

### The route change (the Grand Departure)

| Event | When it fires | Value |
|---|---|---|
| `Route:Complete:<route>` | Every carriage coupled and the route's last level | Active minutes on the route |
| `Route:Offer:Shown:<next>` | The golden ticket opens (the first time and each time it is brought back) | Upgrades left unbought |
| `Route:Offer:Accepted:<next>` | The player boards the next line | Upgrades left unbought |
| `Route:Offer:NotYet:<next>` | The ticket closed without boarding ("Not yet", "Stay a while") | Upgrades left unbought |
| `Transition:Beat:<beat>` | Each beat of the sequence starts (hero, offer, lever, depot, tunnel, dark, burst, arrival, chest, postcard) | Seconds since the sequence started |
| `Transition:Lever` | The lever is thrown | Seconds the pull took |
| `Transition:Skipped:<beat>` | Skip pressed (`tunnelOut` for the old tunnel card) | Seconds since the start |
| `Transition:Complete` | The sequence ends (after the reload, on the new line) | Seconds |
| `Postcard:Opened` | A line postcard opened | |
| `Route:Migrated` | A save rebuilt for the Countryside Express was refunded (once) | Fares refunded |

### Stations

| Event | When it fires | Value |
|---|---|---|
| `Station:Stop:<0-3>` | Each stop ends (its stars) | The stop's seconds |
| `Station:Boarded`, `Station:Earned`, `Station:Rating` | Each stop ends | Travellers boarded; Fares earned; the Train Rating (1–5) |
| `Station:Missed`, `Station:BagsLeft` | A stop ends with travellers missed or bags left | How many |
| `Station:Restock` | The supply cupboard is restocked | Boxes |
| `Station:Bell` | The bell is rung | Seconds into the stop |
| `Station:Event:<id>:Start` / `:Complete` | A special stop (rush hour, festival, VIP, sheep…) begins and ends | Its reward |
| `Station:GrumpyGuests` | A stop ends with grumpy travellers | How many |
| `Station:Watchdog:<reason>` | The soft-lock guard frees a stuck stop | Seconds it was stuck |
| `Critic:Board`, `Critic:Review:<great|mixed|poor>` | The critic boards; the review prints | Carriages; the score |
| `Kids:Noise:<bucket>`, `Spa:Massage`, `Honeymoon:DND:<respected|ignored>`, `Pool:Skim` | The Riviera's own jobs | Seconds loud; the fee; —; 1 |

### Economy

| Event | When it fires | Value |
|---|---|---|
| Resource `Fares` Source / Sink, item type and id | Every Fare earned and spent, summed per source or sink and sent every 30 s and when the app goes to the background | Amount. Item types: Tickets, Tips, Venues, StationBonus, Objective, LevelUp, Daily, Press, Offline, Rush, Refund, Unlock, Penalty… |
| `Economy:Stuck:<180|300|600|900|1800plus>` | A stretch of 3+ minutes of play with nothing affordable ends | Seconds |
| `Economy:Offline` | Offline earnings collected on a return | Fares |
| `Daily:Login:DayNN`, `Daily:Quest:<kind>`, `Daily:Chest` | The calendar, a quest, the chest | —; —; Fares |
| `Press:<trigger>`, `Award:<id>`, `Perk:<earned|offered|used>:<perk>` | A front page, a Golden Whistle, an earned perk | |

### Gems and the shop

| Event | When it fires | Value |
|---|---|---|
| Resource `Gems` Source / Sink | Every gem gained (level-ups, calendar, quests, stops, packs…) and spent (boosts, conductor, shop, ads' gem buttons) | Amount, by source or sink |
| `Gems:NotEnough:<for>` | The not-enough-gems sheet opens | Gems missing |
| `Shop:Opened:<from>` | The shop opens (from the menu, the HUD, a not-enough sheet…) | |
| `Shop:PackTapped:<pack>` | A gem pack's buy button | |
| `Shop:Purchase:<outcome>:<pack>` | The store's answer: purchased, pending, cancelled, failed, offline | |
| Business `Gems` / `<pack>` / cart `Shop` | A real purchase delivered (with the store's own currency and price) | Price in cents |
| `Shop:Bought:<item>` | A livery or uniform bought with gems | Gems |

### Reward ads (per spot: payRest, mailTrain, callVip, hireSkip, offline, levelUp, boost, eventReroll)

| Event | When it fires |
|---|---|
| `Ads:Rewarded:Offered:<spot>` | The offer comes on screen (once a showing) |
| `Ads:Rewarded:Watched:<spot>` + GameAnalytics ad event RewardReceived | Watched to the end: the reward is given (only on the network's reward callback) |
| `Ads:Rewarded:PaidGems:<spot>` | The gem button used instead |
| `Ads:Rewarded:Ignored:<spot>` | The plain choice taken |
| `Ads:Rewarded:CapReached:<spot>` | The day's cap stopped it |
| `Ads:Rewarded:NoFill:<spot>` + GameAnalytics ad event FailedShow (no fill) | No ad to show |
| `Ads:Rewarded:ClosedEarly:<spot>` | Closed before the reward: nothing given |

### Forced ads (the departure only)

| Event | When it fires | Value |
|---|---|---|
| `Ads:Forced:Shown:departure` | A forced ad played to the end at a departure | Minute of the session |
| `Ads:Forced:Skipped:<reason>` | A departure without an ad: `newPlayerStops`, `grace`, `cooldown`, `afterRewarded`, `sessionCap`, `opening`, `transition`, `screenOpen`, `purchase`, `adShowing`, `notReady`, `playerBusy` | The player's departure count |
| `Ads:Forced:Failed:<result>` + GameAnalytics ad event FailedShow | The network failed to show it | |

### Ad revenue (every impression, forced and reward)

| Event | When it fires | Value |
|---|---|---|
| GameAnalytics ad event Show (ad type, the real network's name as the SDK, the placement) | MAX reports a paid impression | |
| `Ads:Revenue:<interstitial|rewarded>:<network>:<placement>` | The same impression | Revenue in USD, as MAX reports it |

The same impression goes to Adjust as ad revenue (source `applovin_max_sdk`, USD, network, ad unit, placement) from the
native side. GameAnalytics' JavaScript SDK has no impression-revenue call (its "Ad revenue" dashboards are fed by the
native SDKs' MAX hook), so the revenue is a design event's value: sum it in a custom dashboard or the Explore tool.

### Health

| Event | When it fires | Value |
|---|---|---|
| Errors (GameAnalytics error events) | Any uncaught error or rejected promise, once per message, at most 10 a session | |
| `Health:Load` | Each launch, when the game is playable | Seconds from opening the app |
| `Health:Quality:<low|medium|high|ultra>` | Each session start | |
| `Health:FPS:<tier>` | Each session's end | The session's average frames a second |
| `Health:Recovery:<reason>` | The game restarts itself from the save after a lost GPU context or a frozen frame loop | |
| `Station:Watchdog:<reason>` | (above) | |
| `Settings:<setting>:<value>` | A setting changed; `Settings:Privacy:opened` | |

### Not sent (carried by another event, or retired)

`carriage_joined` (→ Carriage:Coupled), `route_leave` and `route_unlock` (→ Route:Offer:Accepted),
`route_transition_skipped` (→ Transition:Skipped), `station_upgrade` (→ Upgrade:Bought:st.<id>), `pay_rest`
(→ Ads:Rewarded), `perf_sample` (→ Health:FPS), `break_point` (an internal hook), `route_map_opened` (the route map is
gone). Retired names: `Unlock:<kind>:<id>` (now `Upgrade:Bought`), `Train:Coupled:NN_<type>` (the progression event),
`Station:Result:<n>star` and `Station:Perfect` (`Station:Stop`), `Station:Event:Start:<id>` (now `Station:Event:<id>:Start`),
`Rewarded:*` (now `Ads:Rewarded:*`), `Offline:Return` and `Session:Offline` (now `Session:Return` and `Economy:Offline`),
`Perf:FPS` (now `Health:FPS`), the old FTUE steps (`first_cash`, `first_key`, `session_12min`…). Rail Miles are gone
(gems v2), so no `RailMiles` resource events.
