import { applyFraming, CAMERA_STYLE } from './cameraStyle';
import type { ServiceNeed } from './classes';
import { GEMS_ECON } from './gems';
import { ACTIVE_ROUTE, type RouteEconomy } from './routes';

/**
 * The one switch for every ad, offer, store and real-money purchase (fix list after the 1.3-hour playtest:
 * "everything must be unlockable through play"). Off: no forced or rewarded ads, no offer chip, no store, no ×2
 * buttons, no First Class Ticket; what used to need an ad or a purchase is earned instead (`perks` below). The code
 * stays so it can come back: set this to true. Analytics and retention tracking run either way.
 */
export const MONETIZATION_ENABLED = false;

/**
 * Session 46 (owner: "Only interstitial"): forced interstitials run on their own while the rest of monetization stays
 * off (no rewarded ads, offers, store or ×2 prompts). Every §12 rule still applies (AdPolicy: Departing only, never
 * before minute 10, three minutes apart, never mid-task). Only real ads count: in the Android app that is AppLovin
 * MAX (`services/maxAds.ts`); the web build has none, so the Artifact never shows a fake ad (`?ads=mock` shows the
 * mock for testing). False turns forced ads off again.
 */
export const FORCED_ADS_ENABLED = true;

/**
 * THE balance sheet. Every number a designer tunes lives here (prices and unlock order live in content.ts).
 * Remote config can override any leaf by its dotted path, e.g. "ads.minIntervalSeconds".
 * Times are seconds, distances metres, money in Fares unless noted.
 */
/** When a feature joins the flow: all the conditions given must hold. */
export interface FlowGate {
  stops?: number;
  carriages?: number;
  seconds?: number;
  /** Route level reached. */
  level?: number;
}

export const ECONOMY = {
  /**
   * Whole features on or off (owner, 3 Dec: "remove the gazette… remove rush… remove mood emoji… turn off daily
   * rewards, skins"; partner: "each one of these features should be AB tested"). Nothing is deleted: true brings a
   * feature back, and each is a Remote Config key (`switches.gazette` …), so it can be tested on a share of players.
   */
  switches: {
    /** The Rail Gazette: naming the train, interviews, front pages, the news strip, Golden Whistle ceremonies. */
    gazette: false,
    /** Rush streaks over the conductor and their cash bonus. */
    rush: false,
    /** The drawn faces in passengers' bubbles (smiling, cross, heart-eyed) and the hearts they throw. */
    moodFaces: false,
    /** The daily login calendar and the daily quests. */
    dailyRewards: false,
    /** Cosmetics: the Paint Shop's liveries and the conductor's outfits and uniforms. */
    skins: false,
    /**
     * Gems (owner, 3 Dec: "remove the gems currency entirely, everything is money based only"). Off: no gem counter,
     * packs, gem prices or gem rewards; every reward is an ad (the ad button alone) and the conductor's levels are
     * bought with Fares (`gems.conductor.cashCosts`).
     */
    gems: false,
    /**
     * The goal chain (owner, 3 Dec: "remove goal chain"). Off: the chain never wakes, pays nothing, and the menu has no
     * Goal tile.
     */
    goals: false,
    /** The mail train's parcel of cash for an ad in the right rail (owner, 3 Dec: "remove mail train"). */
    mailTrain: false,
  },
  journey: {
    /**
     * First leg is short so the first station lands at ~1:00 (§14), counting the boarding at Millbrook and the
     * departure (session 17: 36 s, was 48, now that the game opens standing at the platform).
     */
    firstLegMoveSeconds: 36,
    /**
     * Session 16 (owner: "the second ride… is either too fast or too slow"): the rides grow instead of jumping from
     * 48 s to 150 s. The second ride (90 s) holds one arc: Repairs early, then saving for the first new carriage,
     * which couples about as the second station comes into view to fill it; the third is a little longer again.
     */
    earlyLegSeconds: [90, 120] as number[],
    moveSeconds: 120,
    arrivingSeconds: 6,
    stationSeconds: 40,
    /**
     * Phase 2 (owner: "remove the 40 s timer and the teleport… the train never leaves on its own"): every stop waits
     * at the platform with no clock until the conductor rings the bell, which is ready once everyone waiting is
     * aboard. `stationSeconds` is only the old timed stop (false here brings it back).
     */
    heldStops: true,
    departingSeconds: 6,
    /**
     * Session 44: a relaunch comes back on the move this many seconds from the next station. Passengers are not
     * saved, so the train comes back empty; it pulls in at once to a full platform instead of a minute of nothing.
     */
    resumeSeconds: 10,
    holdTheTrainSeconds: 15,
    /** Scenery scroll speed while cruising. */
    cruiseSpeed: 14,
    /** How long before the doors close the "last call" chime and hold-the-train offer appear. */
    lastCallSeconds: 12,
    /**
     * Fix list 4.3, the station clock: big on the route line during a stop, yellow from `yellowAt` seconds left,
     * red and pulsing from `redAt`, and a soft tick every second from `tickFrom`.
     */
    // Session 29 (partner: "never fatiguing"): soft ticks only for the last 5 seconds (was 10) and no warning whistle
    // (the last call's gentle bell is the warning).
    timer: { yellowAt: 20, redAt: 10, tickFrom: 5 },
    /** Legs per full day→dusk→night→dawn cycle. */
    legsPerDayCycle: 4,
  },

  /**
   * Session 20 (owner: "the movement… a bit more inspired by My Perfect Hotel, not entirely"): MPH moves at one
   * brisk pace the moment you push, turns on the spot and stops dead. Ours now does nearly that: full speed at
   * half a throw, near-instant start and stop, a quick turn; a light stride stays for the long corridors.
   */
  player: {
    // Session 37 (owner: "reduce the speed of the player movement… start normal, a little slow even, but as we grow it
    // gets faster"): 4.6 (was 5.6); each pair of shoes bought in the lobby adds `shoes.perLevel` (four pairs: ×1.48).
    // Phase 3: these come from the route's economy (config/routes.ts `economy`, `applyRouteEconomy` below).
    moveSpeed: 4.2,
    shoes: { perLevel: 0.12 },
    /** Phase 3: the conductor's top speed, as a multiple of `moveSpeed` (shoes, conductor, perks, boosts and stride). */
    speedCap: 2.2,
    acceleration: 70,
    /** Stopping and turning back are firmer than starting, so the conductor stops where you let go. */
    braking: 110,
    /**
     * Stick response: full speed at `fullSpeedAt` of the throw (half: a short push is enough), linear below it
     * (`stickCurve` 1), so a nudge still makes a careful step.
     */
    fullSpeedAt: 0.5,
    stickCurve: 1.0,
    /**
     * Walking into a wall within this far of an opening slides you into it (doorways, gangways, props). A push
     * within about 20° of head-on tries this before sliding along the wall (session 15).
     */
    doorAssist: 0.45,
    /**
     * Gliding along a wall keeps pace: a push up to ~50° off the wall slides along it at full speed (more
     * than that slows gradually), so corridors on the diagonal train never feel sticky. 1 = plain sliding.
     */
    wallGlide: 1.6,
    /** Everyone's collision radius (session 15, was 0.3): about the size of a body, so passages feel roomy. */
    radius: 0.26,
    /**
     * How far the conductor's centre keeps off walls (owner, 2 Dec: "still clipping through some walls"): drawn 1.1×,
     * the body and hanging arms reach 0.34 m to the side (measured from the meshes), so 0.26 let them sink into a wall.
     * Furniture keeps `radius`.
     */
    wallClearance: 0.34,
    /**
     * The same for guests and staff (owner, 3 Dec: "clipping in game is still happening quite a lot"): their bodies and
     * arms reach about 0.31 m to the side at full height, so a push from the crowd or a step aside left them up to 5 cm
     * inside a wall. Every nav node, anchor and path of every floor plan is already this far from walls (checked).
     */
    npcWallClearance: 0.31,
    baseCarryCapacity: 3,
    /** Quick travel (tap a carriage on the train map) walks the route this much faster… */
    dashMultiplier: 1.8,
    /** …and never takes longer than this (it speeds up on a long train), up to maxDashMultiplier. */
    dashMaxSeconds: 1.6,
    maxDashMultiplier: 4,
    /**
     * Stride: keep walking the same way (a corridor, the aisle) and the conductor picks up pace, so a long
     * train is never a slog. Resets on a sharp turn or a stop.
     */
    stride: { delaySeconds: 0.6, rampSeconds: 0.8, multiplier: 1.3, turnResetDegrees: 55 },
  },

  /**
   * The camera eases in when you step into a cabin or washroom (framing the room), out on the platform
   * and a touch out while you stride down the train, leading the way you are going.
   */
  camera: {
    /**
     * Session 38b (after the ad playable): the camera's distance factor standing or working, × `walkZoom` while walking
     * (a little closer, as the playable does), how fast it eases in and out, the speed (m/s) that counts as walking, and on a wide screen
     * (aspect over `wideAspect`) never closer than `wideZoomPerAspect` × aspect. The playable's numbers.
     */
    standZoom: 0.72, walkZoom: 0.95, zoomInRate: 1.1, zoomOutRate: 0.8, walkSpeed: 1, wideAspect: 0.9, wideZoomPerAspect: 1.27,
    /** Inside the train the view's centre keeps this far inside the walls. */
    clampInset: 0.6,
    platformZoom: 1.1, travelZoom: 1.08,
    /** Session 23: on the Millbrook platform, while the carriage is still covered, the view leans this far toward it. */
    prologueLean: { x: 0.7, z: 0.9 },
  },


  zones: {
    /**
     * Session 26 (owner: "when you reach that place it does the thing, so the player doesn't have to fiddle around and
     * stand in that specific box"): a job pad (tidy, polish, brew, pick up, drop off) counts you this many times its
     * ring's radius away, as long as no wall stands between (low furniture does not count). Unlock tiles, which spend
     * money, still have to be stood on.
     */
    reach: 1.6,
    /**
     * Session 27 (owner: "players should be able to stand on or near the hover indicator, which fills up as they perform
     * the activity… I don't want designated spots"): nothing is drawn on the floor; within this many metres of the thing
     * a job's badge floats over counts too (no wall between), and a room's own jobs (tidy it, bring a guest their
     * request, restock a washroom) count anywhere in the room.
     */
    badgeReach: 1.1,
    /** Session 24: handing a ticketed guest their cabin key at the desk (the fare was paid at the ticket stand). */
    checkInSeconds: 0.9,
    /** Stand this long at a shelf before the first item comes off it, so walking past never grabs anything. */
    pickupDwellSeconds: 0.3,
    staffPickupDwellSeconds: 0.12,
    /** The bin only takes surplus, and only after a deliberate pause. */
    binDwellSeconds: 0.45,
    pickupIntervalSeconds: 0.2,
    dropIntervalSeconds: 0.16,
    /** Seconds at a room's pad to tidy it (the mess clears away piece by piece, the bed is made last). */
    cleanCabinSeconds: 2.6,
    boardIntervalSeconds: 0.75,
    /** Staff work a little slower than the player, so doing it yourself always feels best. */
    staffWorkMultiplier: 0.8,
    /** An unlock tile is paid off in about this many seconds, whatever its price. */
    tileFillSeconds: 2.0,
    tileMinDrainPerSecond: 12,
  },

  guests: {
    walkSpeed: 2.5,
    /**
     * Session 40 (owner: "as the train grows, passengers travel increasingly long distances… gradually increase
     * passenger movement speed"): everyone aboard (guests and staff) walks this much faster for each carriage past
     * the third, up to `walkScaleMax`, so the far carriages stay busy without anyone looking hurried.
     */
    walkScalePerCarriage: 0.06,
    walkScaleMax: 1.36,
    /** Legs a guest rides: weights for 1, 2 and 3 stations. */
    rideLegsWeights: { 1: 0.7, 2: 0.25, 3: 0.05 } as Record<1 | 2 | 3, number>,
    /** Guests waiting on the platform at a stop: free cabins + this many extra (who wait inside). */
    extraBoarders: [1, 2] as [number, number],
    /** Travellers waiting at the first stops at least (once the flow allows a crowd; before that, one per free bed). */
    minBoarders: 3,
    /**
     * Session 40 (owner: "the train still feels empty… substantially more passengers"): the most travellers waiting on
     * one platform (a performance cap: every free bed is offered, plus a few hopefuls). It was 7, which left a long
     * train half empty however many rooms it had. Phase 4c (owner: "the tier should only change visuals, never
     * gameplay"): 10 on every tier (it was 16, cut to 10 on Low for speed; the whole balance was measured on Low, at
     * 10). Higher tiers show more strollers in the background instead (`quality.tiers.*.strollers`), for looks only.
     */
    maxBoarders: 10,
    luggageChance: 0.7,
    /** Session 16: one guest at the desk to start (one room, one guest, one upgrade); more walk in as cabins open. */
    /** Guests already inside at the desk when a new game opens (session 19: none, the opening starts outside). */
    initialGuests: 0,
    /** Until this many stops are done every guest rides exactly one leg: the opening is scripted, never luck. */
    earlyStopsOneLeg: 3,
    /** Seconds a new guest sits on the bed edge reading when they first reach their room. */
    settleSeconds: 4,
    /** Seconds a served guest enjoys it (sips the tea, reads the paper) before sitting back down. */
    enjoySeconds: 2.2,
    /** Seconds a new request is announced with a wave. */
    waveSeconds: 1.4,
    /**
     * Session 27 (owner: "passengers should always be able to offboard, even if they haven't received every
     * requested service… their final payment reduced accordingly… an unhappy sign when they leave"). A guest gets
     * off at their stop whatever they are doing (a venue queue, a table, a washroom); everything they asked for and
     * never got (an open request, an order still waiting at a venue, a venue they gave up on) takes this share off
     * the tip they leave, down to nothing, and they leave with a frown.
     */
    unmetTipCut: 0.5,
    /** ...counting only what they had waited at least this long for (a coffee ordered as the train pulls in is no grievance). */
    unmetAfterSeconds: 15,
  },

  /**
   * Carriage classes (config/classes.ts holds the table). Travellers come for the classes the train sells;
   * now and then one of the next class up turns up too and waits on the platform with their ticket (they
   * cannot board yet): visible demand for the next upgrade, never a penalty.
   */
  /**
   * One trip, one sleep (session 22). Every guest's ride is one night, and its parts follow how far through
   * the ride they are (0 when they board, 1 pulling into their stop), never going back:
   * evening (one request, then perhaps an outing) → lights out (once) → morning (one request) → off at their stop.
   * A guest still waiting for something when the evening ends finishes it first and sleeps a little less.
   */
  /**
   * The reception desk (session 24): the ticket stand sells the fare; the desk hands each ticketed guest the key
   * to their cabin and sells the one extra: a table booked for the evening in a venue (once one is open). The
   * booking is the desk's own small fee (× the class's tip multiplier); the guest still pays at the venue.
   */
  desk: {
    reserveChance: 0.35,
    reserveFee: 5,
    /**
     * Session 40 (owner: "passengers stop checking in"): a guest kept this long in the desk's line with no room of
     * their class to be had takes any free room instead (it never holds the line, or the guest, for ever).
     */
    anyRoomAfterSeconds: 40,
  },

  /**
   * The night shift (session 24, owner: "the player should almost never be idle… night work pays off in the
   * morning"): at lights out a guest leaves their shoes outside the door; stand on the pad there to polish them.
   * In the morning they find them shining and leave a tip in the room (× their class's tip multiplier); shoes
   * nobody polished are simply taken in, nothing lost.
   */
  /**
   * Session 29, the station bell (partner: "more things to do in the early game… making announcements at stations"):
   * from the second stop, a bell on the platform. Ring it (`seconds` standing by it) while more than `before` seconds
   * are left on the clock and `travellers` latecomers hurry out of the station house, one every `stagger` seconds:
   * more fares, more guests, a beat of its own in each stop. Once a stop; the porter leaves it to the conductor.
   */
  /**
   * Session 33 (owner: "the bell-ringing mechanic feels almost pointless… give it a meaningful purpose"): "All
   * aboard!". Once the platform is done (everyone with a bed aboard, no bags left on the barrow) and more than
   * `before` seconds are left, ringing it (`seconds` by the post) closes the doors `leaveIn` seconds later and pays
   * `bonusPerSecond` × carriages for every second saved: a quick, clean stop is worth more, and the next leg (and
   * its fares) comes sooner. It no longer calls latecomers.
   */
  // Session 79: `nudgeAfter` seconds with the platform done and the bell unrung brings the "All aboard" pill and the
  // guide arrow; `callSeconds` is how long the conductor stands at a carriage's call button (Carriage Bells) to ring it.
  bell: { seconds: 0.8, before: 8, leaveIn: 3, bonusPerSecond: 0.5, nudgeAfter: 6, callSeconds: 1.1 },

  /**
   * Phase 2, stations become gameplay. A stop lasts until the bell: travellers with a bed queue at the ticket stand
   * once a tidy room of their class is free (a broom over them until then), and the bell is ready once everyone
   * waiting is aboard; it closes the doors `bell.leaveIn` seconds later, once the conductor is aboard too.
   */
  station: {
    /** A traveller with a bed kept waiting on the platform this long turns grumpy: they board, but leave no tip. */
    patienceSeconds: 60,
    /**
     * Phase 3: a traveller waits on the platform for a tidy room of their class this long into a stop; after it they
     * buy their ticket anyway and wait at the desk inside for their key (the room is tidied on the move).
     */
    boardInsideAfterSeconds: 40,
    /**
     * Session 55 (owner: "we are not supposed to deliver it to the different places, just one cupboard in the initial
     * area and be done with it"): the lobby's supply cupboard holds `capacity` boxes of supplies, used up over each
     * ride. At a stop the conductor stands at the platform's supply cart `restockSeconds` and takes what is missing,
     * then puts it in the cupboard; full cupboard, the stop's Restocked star. The Supply Porter does it `porterSeconds`
     * after the doors open.
     */
    restockSeconds: 1.2,
    supply: { capacity: 3, porterSeconds: 6 },
    /**
     * The platform kiosk (a fruit and bread stall): `perSecond` (× 1 + `perCarriage` for each carriage after the first)
     * into its till while the train is in, and `offlinePerMinute` while the player is away (inside the offline cap).
     */
    kiosk: { perSecond: 0.5, perCarriage: 0.15, offlinePerMinute: 1.5 },
    /** Phase 3, the stop watchdog: a held stop blocked this long with no progress settles whatever holds it. */
    watchdogSeconds: 90,
  },

  /**
   * Session 30 (owner: "leaving the baggage of the customer should have some penalty or reduced fares… communicated so
   * it actually feels important"): each bag still on the barrow as the doors close is sent on after its owner at the
   * train's cost, `refundPerBag` × the owner's class tip multiplier taken from the wallet (never below zero), and the
   * owner, without their bag, counts it as a service missed (a smaller tip and a frown when they get off).
   */
  luggage: { refundPerBag: 10 },

  /**
   * Phase 4, the Honeymoon Suites: after their evening request a honeymoon couple may hang a do-not-disturb sign on
   * the door for `dndSeconds`. Leave them be and they leave `respectTip` (× their class's tip) in the room as it comes
   * down; walk into the room meanwhile and the sign comes down at once, a frown, their tip × `ignoredTip` for the ride.
   */
  honeymoon: { dndChance: 0.85, dndSeconds: 24, respectTip: 8, ignoredTip: 0.6 },
  night: {
    shineSeconds: 1.3,
    shineTip: 4,
  },

  /**
   * Session 40, day riders (owner: "the train feels empty… significantly increase the number of passengers… populate
   * cafés and dining areas… balance population against performance"): once a venue is open, travellers with a pass
   * walk aboard at each stop (no ticket, no key, no cabin), tour the venues for one leg and get off at the next stop.
   * `perSeat` of the open venue seats, at most `max` a stop, and never more than `maxAboard` guests on the train in
   * all (the character pool and the frame rate). They come out of the station house `stagger` seconds apart, wait
   * `loungeSeconds` standing between outings, and wash once with `washChance`.
   */
  dayRiders: {
    // Owner (1 Dec: "every carriage… customers using them routinely"): more day riders (0.55 a seat, 12 a stop, 40 aboard before).
    perSeat: 1,
    max: 18,
    maxAboard: 46,
    stagger: [1.2, 2.6] as [number, number],
    loungeSeconds: [4, 8] as [number, number],
    washChance: 0.35,
  },
  trip: {
    /** The evening ends this far through the ride (lights out once nothing is pending). */
    eveningEnd: 0.4,
    /** Morning starts this far through the ride (and not before `minSleepSeconds` asleep). */
    morningStart: 0.64,
    /**
     * Each guest's own bedtime and waking are moved by up to this share of the ride, so a carriage full of guests
     * does not all fall asleep (and go quiet) at once. Session 24: 0.12 (was 0.08), so bedtimes, shoes by the doors
     * and wake-ups come one after another rather than in a wave.
     */
    jitter: 0.12,
    /** Shortest night, however late the guest turned in. */
    minSleepSeconds: 4,
    /** Seconds after the evening or morning starts (or after settling in) before the request. */
    requestDelay: [2, 4] as [number, number],
    /** After their request, the chance of an outing (a venue with a seat, else the washroom). */
    outingChance: 0.6,
    /** Of those outings, the chance it is the washroom when no venue suits (or there is none). */
    washroomChance: 0.5,
    /** At most this many washroom visits per trip (session 40: 2, one each waking part, was 1). */
    washroomsPerTrip: 2,
    /**
     * Night owls (session 24, the night shift): this share of guests stays up `later` (a share of the ride) past
     * their bedtime and asks for one more thing before lights out, a nightcap from `pool` they have not had yet.
     */
    /**
     * Session 30 (owner: "we should have interactivity most of the game"): after the evening's and the morning's
     * request has been seen to, `chance` of guests ask for `count` more thing(s) from their class's `extra` list,
     * `delay` seconds later (config/classes.ts).
     */
    again: { chance: 0.85, count: 1, delay: [5, 9] as [number, number] },
    /**
     * Session 36, the routine (owner: "every onboarded passenger… explores every single part of the train"): once a
     * venue carriage is open, every guest (`chance`) takes up to `outings` outings in each waking part of the night,
     * one after each request seen to, preferring venues they have not visited yet this ride (a visited one weighs
     * `revisitWeight`). When no venue has a seat they try again `retrySeconds` later, up to `tries` times.
     * Session 40: `wash` is the chance the morning's first outing and the evening's last are the washroom.
     */
    routine: { chance: 1, outings: { evening: 3, morning: 2 }, revisitWeight: 0.2, retrySeconds: 5, tries: 3, wash: 0.6 },
    /**
     * Owner (1 Dec: "they just stand there… act dead"): once an awake guest's plans for this part of the night are
     * done, `after` seconds later they do something of their own: wash (`wash`), else a venue with a seat, else ask for
     * one small thing (`ask`, at most `maxAsks` a ride). Read by Guests.freeTime; it never waits on the ride's progress.
     */
    freeTime: { after: [6, 11] as [number, number], wash: 0.3, ask: 0.35, maxAsks: 2 },
    owl: { chance: 0.25, later: 0.14, pool: { tea: 1, blanket: 1 } as Partial<Record<ServiceNeed, number>> },
  },

  /**
   * Opening a covered room (session 22, gameplay/Reveal.ts): the lid lifts away, the lights flicker on, the
   * furniture pops in. The first room of each kind gets the long version.
   */
  reveal: {
    /** Session 23: longer and more detailed (owner: "far, far better… more detailed animation"). */
    shortSeconds: 1.5,
    longSeconds: 2.8,
    /** The padlock's wiggle (share of the reveal); it springs open and hops off over a little longer. */
    lockShare: 0.13,
    /** When the lid starts to lift (share), how long it takes (share) and how high it rises (metres). */
    lidAt: 0.22,
    lidShare: 0.32,
    lidLift: 0.9,
    /** When the lights start to come on and the furniture drops in (shares of the reveal). */
    lightsAt: 0.42,
    furnitureAt: 0.55,
    /** The lights' blinks as they come on (lamp light, 0 dark to 1 lit); the short reveal keeps the last two. */
    flicker: [0.7, 0.1, 0.9, 0.35, 1] as number[],
    /** How close the camera eases in for a long reveal. */
    zoom: 1.2,
    /**
     * The opening's covered carriage (seconds from the purchase): the canvas billows and its ropes snap (one every
     * `ropeEvery` of its progress from `ropesFrom`), it slides off over `tarpSeconds`; the lights come on in slices
     * front to back, the blinds roll up, the beds drop in, and at `seconds` the doors open with a fanfare.
     */
    carriage: {
      seconds: 4.2,
      zoom: 1.3,
      tarpSeconds: 2.5,
      ropesFrom: 0.04,
      ropeEvery: 0.045,
      lightsAt: 1.5,
      lightEvery: 0.22,
      blindsAt: 1.9,
      blindSeconds: 1.5,
      furnitureAt: 2.5,
    },
    /**
     * Session 29, the surprise carriage: it rolls in under a tarp and couples; it settles on its springs for
     * `suspenseSeconds` (`wobbles` bounces, `wobble` metres high), then the cover comes off as above.
     */
    coupled: { suspenseSeconds: 0.9, wobbles: 3, wobble: 0.05 },
  },


  classes: {
    /** Chance a traveller holds a ticket for the class above the train's best (once that class can be bought). */
    aspirantChance: 0.18,
    /** First and Royal: seconds at the cabin to turn the bed down, and the tip for it (before the class tip). */
    turndownSeconds: 1.1,
    turndownTip: 4,
    /** Royal: requests come in pairs; finishing the butler's list pays this much extra on the last tip. */
    butlerBonus: 1.5,
  },

  service: {
    /** Deliver a request this fast for a bigger tip. */
    speedySeconds: 8,
    quickSeconds: 16,
    speedyTipMultiplier: 1.6,
    quickTipMultiplier: 1.25,
    /**
     * Session 33 (owner: "consequences for failing to deliver items to passengers on time… anger, smaller tips, or no
     * tips at all… faster deliveries should obviously result in better rewards"): after `impatientSeconds` the request
     * bubble turns red and they check their watch; after `lateSeconds` they get cross (an angry face, a grumble) and a
     * delivery pays `lateTipMultiplier` of the tip; after `noTipSeconds` they pay nothing and storm about it.
     */
    impatientSeconds: 18,
    lateSeconds: 30,
    noTipSeconds: 48,
    lateTipMultiplier: 0.5,
  },

  money: {
    baseFare: 15,
    alightTip: 12,
    luggageTip: 4,
    /** Session 22: a guest asks once in the evening and once in the morning (was every ~20 s), so each request pays more. */
    requestTip: 9,
    bathroomTip: 3,
    stationBonusCash: 18,
    /** The station bonus grows by this fraction for every carriage coupled. */
    stationBonusPerCarriage: 0.3,
    /**
     * Session 24, the perfect streak: every perfect stop in a row adds this share to the station bonus (×1, ×1.25,
     * ×1.5 …) for up to `perfectStreakMax` steps. Any other stop simply starts the count again: the streak is a
     * bonus to keep, never something taken away.
     */
    perfectStreakStep: 0.25,
    perfectStreakMax: 6,
    startingCash: 0,
    /**
     * Loose cash on the floor at the very start. Session 16: none (it pulled the first step away from the guest
     * at the desk); the first reward is the first fare, three seconds in.
     */
    startingFloorCash: 0,
    /** Walk this close to a cash pile and it streams into your pockets. */
    magnetRadius: 1.1,
    /**
     * Session 42 (owner: "the money… a lot more, so it feels nice to pick it up… like My Perfect Hotel money"): how cash
     * looks on the floor. Each bill stands for `value` Fares, so a 15 fare is a stack of 15 bills (was one bill per 2),
     * piles grow into tall blocks of up to `maxPerPile` bills (`perLayer` to a layer, was 48), up to `flyMax` bills fly
     * in when a guest pays (was 10), and scooping a pile streams every bill into the conductor over
     * `drainBase + drainPerBill × bills` seconds (at most `drainMax`), so a big pile is a long, satisfying gush rather
     * than a blink. Visual only: the wallet always changes at once.
     */
    bills: { value: 1, maxPerPile: 72, perLayer: 6, flyMax: 18, drainBase: 0.35, drainPerBill: 0.01, drainMax: 1.15, hapticEvery: 6 },
  },

  tiles: {
    /** Unlock tiles on show at once besides the coupling (fewer choices, clearer next goal). */
    maxVisible: 2,
    /** Refit (class) tiles on show at once, each on its own carriage, outside `maxVisible`. */
    maxRefits: 2,
  },

  /** Carriage refurbishment (rags to riches): what each tier is worth, by carriage type. */
  refurb: {
    /** Sleeper cabins: fare multiplier per tier (3 tiers: x1.75). */
    fareBonusPerTier: 0.25,
    /** Bathroom car: washroom tip multiplier per tier. */
    bathTipBonusPerTier: 0.5,
    /** Supply and luggage cars: every tip on the train, per tier. */
    trainTipBonusPerTier: 0.05,
  },

  /**
   * Soft failure cues and passenger chatter. Nothing is ever lost for good (§5); a missed passenger, a slow
   * request or an empty washroom just gets noticed (a grey note, a sound, a grumble) so the player sees what
   * to improve. They switch on only once the basics are learnt.
   */
  feedback: {
    /**
     * Session 24: when travellers who had a bed miss the train (once the cues are on), the camera glides to them
     * on the platform for this long, waving their tickets, before coming back (zoom as in `flow.reveal`).
     */
    missedGlide: { seconds: 2.2, zoom: 1.05 },
    /** Cues start at this route level... */
    cuesFromLevel: 2,
    /** ...or after this many station stops, whichever comes first. */
    cuesFromStop: 5,
    /** A request unanswered this long turns its bubble red, with a grumble. */
    slowRequestSeconds: 30,
    /** A guest left at the desk this long (with a room ready) rings the bell. */
    deskWaitSeconds: 18,
    /** Passengers speak at most this often... */
    chatterGapSeconds: 8,
    /** ...each kind of remark at most this often... */
    sameLineSeconds: 45,
    /** ...and only this often when something happens. */
    chatterChance: 0.35,
    /** No washroom car yet: someone asks where the loo is about this often (seconds). */
    noWashroomSeconds: 110,
    /** Service mood (0 grumpy … 1 delighted): colours what new passengers have heard and their reviews. */
    mood: { start: 0.6, rest: 0.6, driftPerMinute: 0.06, fast: 0.05, slow: -0.08, missed: -0.08, unhappy: -0.06, perfectStop: 0.06, emptyWashroom: -0.05 },
  },

  /**
   * Fix list 4.2, the Train Rating (owner: "a simple rating out of 5 stars… built from recent station results…
   * always recoverable; nothing already earned is taken away"). Each stop scores 0..1 from who boarded, the bags and
   * the service mood (`weights`); the rating is 1 + 4 × the average of the last `window` stops, `start` before the
   * first. Effects are ×1 at 3 stars and move in straight lines to the 1-star and 5-star values:
   * - `fill`: the share of free beds that get a traveller at a stop (at 1 star some beds stay empty).
   * - `extraTravellers`: more travellers beyond the beds at 5 stars (demand for the next cabin or class).
   * - `richer`: the chance of first-class and VIP guests and of aspirants for the next class up.
   * - `tips`: every tip on the train.
   */
  rating: {
    start: 3,
    window: 5,
    weights: { boarded: 0.6, bags: 0.2, service: 0.2 },
    fill: { low: 0.65, high: 1 },
    extraTravellers: { high: 2 },
    richer: { low: 0.5, high: 2 },
    tips: { low: 0.8, high: 1.25 },
    /**
     * Session 38 (owner: "the review rating should be harsher… it says 'Not bad' too readily"): the stop's stars follow
     * its quality (0..1, the Train Rating's own measure): three only for a clean stop at least `three`, two from `two`,
     * one from `one`, none below.
     */
    stars: { three: 0.92, two: 0.8, one: 0.55 },
    /**
     * Phase 2: the rating is the average of the last `reviews` guest reviews (1–5 stars each, left as they get off),
     * eased toward `start` until there are `priorWeight` of them. A review loses `perUnmet` for each thing the guest
     * never got (at most three), `grumpy` if kept waiting on the platform, `perLate` for each late delivery.
     */
    reviews: 20,
    priorWeight: 5,
    review: { perUnmet: 1, grumpy: 2, perLate: 0.5 },
    /** Phase 2: the stop bonus by stars (a share of the full bonus; three stars the whole and the perfect streak). */
    stopBonusShare: [0, 0.35, 0.65, 1] as number[],
  },

  /** What a departing guest leaves behind: pieces from their archetype's pool, sometimes a common one. */
  /** Everyone aboard leans with the train: back as it pulls away, forward as it brakes (radians). */
  lean: {
    /** Radians of lean per unit of acceleration (world units per second²). */
    perAccel: 0.035,
    max: 0.12,
    /** How quickly the lean follows the train (per second). */
    sharpness: 3,
  },
  mess: {
    /**
     * Session 17 (owner: "the dirt, unclean room presentation is still a mess… doesn't look thrown together"): a
     * used room is the bed they slept in plus one thing of theirs on the floor beside it, always in the same place.
     */
    minPieces: 1,
    maxPieces: 1,
    /** Chance that one thing is something anyone might leave (a paper ball, a wrapper) instead of their own. */
    commonChance: 0.2,
  },

  /**
   * Fix list 4.6 (owner: "replace the radio with something that matters… a minibar where guests buy snacks… and the
   * player restocks it"): every room of a carriage with Minibars holds `stock` snack boxes. A guest settling in for
   * the evening, or up in the morning, buys one now and then (`buyChance`) for `price` × their class's tip multiplier,
   * paid into the room's cash; an emptied box is restocked with a snack box from the service counter (the urn),
   * carried to the room's drop pad.
   */
  minibar: { stock: 2, buyChance: 0.55, price: 6 },

  /** Comforts (reading lamps, flowers, minibars; soaps, towel rails): what each one adds in its carriage. */
  comfort: {
    /** Tips left in that carriage's cabins (alighting and requests). */
    cabinTipBonus: 0.2,
    /** Washroom tips in that carriage. */
    bathTipBonus: 0.25,
  },

  /**
   * One layer at a time (session 15, owner: "the tutorials and challenges in the first minute are way too
   * much… step by step"). The four-step walkthrough has the screen to itself; the goal chain wakes after the
   * first stop (goals the walkthrough already covered are settled quietly); the Rush streak, the class badges
   * and passengers' reaction bubbles each arrive once there is something for them to say.
   */
  /**
   * The flow (session 16, owner: "we need a FLOW… right now it's like someone randomly put the features
   * there"). The opening is one room, one guest, one upgrade: a single guest at the desk, then one purchase at
   * a time in `openingTiles` order, each cabin bringing a passenger in from the observation deck during the
   * first leg. Every later feature joins when the ride reaches it (`features`): after this many stops
   * (`stops`), with this many carriages (`carriages`) and this much lifetime play (`seconds`); all given
   * must hold, and `level` is the route level. Gameplay asks `Flow.allows(feature)`.
   */
  flow: {
    /** The first purchases, one on show at a time, in this order (the next appears when the last is bought). */
    // Session 29: the attendant is no longer part of the opening; it is earned by hand afterwards (content.ts).
    /**
     * Session 32: once the first-passengers tutorial is over, the first upgrade the player can afford gets one gentle
     * camera pan (seconds held there, zoom, how softly the camera eases: lower is gentler) and the guide arrow over it.
     */
    firstUpgrade: { seconds: 1.6, zoom: 1.0, sharpness: 2.6, arrowSeconds: 4 },
    openingTiles: ['c0.open', 'c0.cabin_1', 'c0.cabin_2', 'c0.refurb_1', 'couple_1'] as string[],
    /**
     * Where the first passengers come from (session 17, owner: "where guests are coming from… a whole system where
     * logistically it makes total sense"): a new game opens standing at Millbrook with the doors open. Session 19
     * (owner: "start from collecting tickets from outside and then the game moves inside"): the conductor starts
     * on the platform beside `travellers` waiting passengers. The first collects their ticket at the door (the
     * boarding pad, the walkthrough's first step) and walks in to the desk; the conductor follows them inside.
     * The other has a "no room" sign (one cabin is ready); each cabin built frees a bed and they walk aboard by
     * themselves (`boardDelay` seconds after the purchase). Once everyone with a bed is inside, the last call
     * sounds and the train leaves `lastCallSeconds` later. The clock is held until then: the train never leaves
     * anyone it has a bed for. Every passenger after that boards at a station.
     */
    prologue: {
      travellers: 2,
      /**
       * Session 23 (owner: "the starting section… moves way too fast… make it actually very good"): the first
       * traveller waits at the ticket stand's window; the others come out of the station house this many seconds
       * into play, one after another, so each ticket is its own moment. Session 40 (owner): both at 0, so the first
       * two passengers stand in the ticket queue together from the start.
       */
      arrivals: [0, 0] as number[],
      /**
       * The clock is held (no countdown) until the first carriage is opened; then the train leaves this many
       * seconds later, waiting (at most `holdCapSec` more) for anyone with a ticket still on the platform. The
       * conductor is never left behind.
       */
      afterOpenSec: 32,
      holdCapSec: 45,
      /** The last call chimes this long before the doors close. */
      lastCallSeconds: 6,
      /**
       * Who comes for the night train, in order. Fix list 2.3: every Basic ticket is 15, so the first fare opens the
       * carriage (15) and the second builds Cabin 2 (15): the first prices are exactly the first earnings.
       */
      archetypes: ['backpacker', 'student'] as string[],
    },
    features: {
      /** The goal chain (it also waits for the walkthrough and the train's name, see Objectives). */
      goals: { stops: 1 },
      /** More than one request at a time (in the opening a guest asks only once the last one is served). */
      manyRequests: { stops: 1 },
      /** Bags to load at stations. */
      luggage: { stops: 1 },
      /** Travellers beyond the free beds, who wait with a "no room" sign for the next train. */
      crowd: { stops: 1 },
      /** Passengers' reaction bubbles (smiles, hearts, stars). */
      reactions: { stops: 1 },
      /** The station bell (session 29): from the second stop. */
      bell: { stops: 1 },
      /** Rush streaks (the bolt under the conductor). */
      // Session 29 (partner: "a combo for chaining tasks quickly" before the attendant): from the first stop (was the
      // second carriage), so the hand-work stretch has its streak.
      rush: { stops: 1 },
      /** Class badges over the passenger carriages (or as soon as a carriage moves up a class). */
      classChips: { carriages: 2 },
      /** The locked next-carriage plate on the rear deck (before that, the coupling arrives in its turn). */
      couplePreview: { carriages: 2 },
      /** Rewarded offers in the bottom slot. */
      offers: { seconds: 150, carriages: 2 },
      /** The station workshop (exterior and marketing pads on the platform). */
      workshop: { stops: 2, carriages: 2 },
      /** The race up the league: the next rival's portrait on the HUD (session 18; also waits for the train's name). */
      rivals: { stops: 2, carriages: 2 },
      /**
       * Two regular tiles on show instead of one (`tiles.maxVisible`); until then the floor widens a step at a
       * time after the opening: one tile, the coupling and a refit.
       */
      moreTiles: { level: 2 },
    } satisfies Record<string, FlowGate>,
    /**
     * The first time a tile of one of these kinds appears away from the conductor, the camera glides over to
     * show it, then back (MPH: "look, something new"). Seconds held, zoom, and the distance that warrants it.
     */
    reveal: { kinds: ['hire', 'refurb', 'couple', 'exterior', 'marketing'] as string[], seconds: 1.5, zoom: 1.05, minDistance: 3.2 },
  },

  /**
   * Rush: services the conductor does back to back (check-in, requests, cleaning, luggage) build a streak;
   * milestones pay a cash bonus. Letting it lapse costs nothing (§5: no failure, only bonuses).
   */
  rush: {
    /** Seconds allowed between services before the streak lapses. */
    window: 8,
    /** Streak counts that pay a bonus. */
    milestones: [3, 5, 8, 12, 16, 20, 25, 30],
    /** Bonus cash per streak step at a milestone (a 5-streak pays 5 × this). */
    cashPerStep: 2,
  },

  stars: {
    /** Session 22: one request per part of the night and a four-step turnaround, so each is worth more. */
    requestFulfilled: 2,
    cabinCleaned: 2,
    cleanStationStop: 3,
    staffHired: 2,
  },

  progression: {
    /**
     * Stars needed to reach each route level (index 0 = level 1). Route 1 maxes at level 8. Fix list 2.2 (the
     * 1.3-hour playtest: "the content took about an hour"): spread over about two hours, the first quarter hour as
     * fast as before (level 2 ~5 min, 3 ~12) and each later level a little further off than the last; re-measured
     * once the Train Rating, missed fares and minibars were in (star income slows in the middle of the route), so
     * levels 5–8 come at about 38, 58, 85 and 120 minutes on the autopilot; was 880 stars for level 8 (~39 min).
     * Level 8 stays at the top rival's reputation, so #1 is reachable on route 1.
     */
    // Session 30: levels 3 and up about 30% further apart (owner: "each step of the game should feel earned and longer").
    levelThresholds: [0, 75, 230, 470, 780, 1365, 2600, 4160],
    levelCash: [0, 80, 150, 300, 550, 900, 1400, 2200],
    /** Feature gates by route level (§9: introduce each layer after the one below is understood). */
    unlockLevels: {
      conductorUpgrades: 2,
      // Session 30 (owner: "we want the players to come back more often"): the login calendar, the daily quests and the
      // Station Master's Chest all start at level 2, inside the first session, so tomorrow's reward is already in view.
      dailyQuests: 2,
      dailyLogin: 2,
      chest: 2,
    },
  },

  /**
   * Phase 3 (publisher: "lighter conductor upgrades"): three tracks of three levels, bought with Rail Miles (which carry
   * over to the next route). Older saves keep what they bought up to level 3; levels above it are refunded in Rail Miles
   * (the v6 → v7 migration, `OLD_CONDUCTOR_COSTS` in save/SaveSystem.ts).
   */
  conductor: {
    speed: { maxLevel: 3, perLevel: 0.05, costs: [3, 6, 10] },
    capacity: { maxLevel: 3, perLevel: 1, costs: [3, 6, 10] },
    fareBonus: { maxLevel: 3, perLevel: 0.05, costs: [3, 6, 10] },
  },

  staff: {
    attendant: { speed: 3.0, capacity: 2, homeIdleSeconds: 0.4 },
    porter: { speed: 3.3, capacity: 3, homeIdleSeconds: 0.4 },
    runner: { speed: 3.1, capacity: 4, homeIdleSeconds: 0.4 },
    // Session 20: the venues' staff.
    barista: { speed: 3.0, capacity: 1, homeIdleSeconds: 0.4 },
    chef: { speed: 2.8, capacity: 1, homeIdleSeconds: 0.4 },
    waiter: { speed: 3.2, capacity: 2, homeIdleSeconds: 0.4 },
    bartender: { speed: 3.0, capacity: 1, homeIdleSeconds: 0.4 },
    host: { speed: 3.0, capacity: 1, homeIdleSeconds: 0.4 },
    projectionist: { speed: 3.0, capacity: 1, homeIdleSeconds: 0.4 },
    // Phase 4, the Riviera's new carriages.
    entertainer: { speed: 3.0, capacity: 1, homeIdleSeconds: 0.4 },
    masseur: { speed: 2.9, capacity: 1, homeIdleSeconds: 0.4 },
    lifeguard: { speed: 3.1, capacity: 2, homeIdleSeconds: 0.4 },
    /**
     * The staff level from which the Attendant also answers guests' requests and polishes shoes (besides tidying).
     * Fix list 3.1 (owner: "the assistant no longer does all the tasks it used to"): 1 again, from the moment it is
     * hired (session 24 had held these back until its training, level 2).
     */
    attendantServesFromLevel: 1,
    /** Staff upgrade tiles: +speed fraction and +capacity per level. */
    upgradeSpeedPerLevel: 0.2,
    upgradeCapacityPerLevel: 1,
  },

  facilities: {
    lobbyRackCapacity: 4,
    /** Session 26: bags each lobby rack upgrade adds (Bigger Rack, Grand Rack). */
    rackUpgradeCapacity: [3, 3],
    luggageCarCapacity: 16,
    bathroomTowelMax: 4,
    bathroomRollMax: 4,
    supplyShelfMax: 16,
    supplyShelfStart: 16,
    vendorCratesPerStop: 2,
    crateRefill: 8,
    /**
     * A washroom asks for a fresh towel set (and staff restock it) once it has this many uses left. Owner (1 Dec): one
     * set fills it again, so a washroom asks once every few uses, never "how many more?".
     */
    bathroomRestockThreshold: 1,
  },

  ads: {
    /**
     * Forced ads (owner and publisher, "Ads and tracking"): an ad after every station stop, except a new player's
     * first two. One spot: the departure, after the bell as the train pulls away. Every value is remote-configurable
     * by its dotted path (`ads.cooldownSeconds`); the rules are in `sim/AdPolicy.ts`. False turns forced ads off.
     */
    interstitialsEnabled: true,
    /**
     * A new player's first this many departures ever never show an ad (lifetime, saved). Owner (3 Dec: "instead of 10
     * minutes no ads, do it 5 minutes"): 0, the 5 minutes below decide instead.
     */
    noAdStopsNewPlayer: 0,
    /** No forced ad in a new player's first 5 minutes of play (lifetime, across sessions); then one after every stop. */
    noAdsFirstSeconds: 300,
    /** No forced ad in the first this many seconds of the very first session (the 5 minutes above cover it). */
    firstSessionGraceSeconds: 0,
    /** No forced ad in the first 60 seconds of any later session. */
    sessionGraceSeconds: 60,
    /** At least this long between two forced ads. */
    cooldownSeconds: 60,
    /**
     * Owner (3 Dec: "ads like every 3 minutes or less"): when this long passes with no forced ad, one plays on the
     * ride at the next moment the conductor is between jobs (0: departures only).
     */
    maxGapSeconds: 180,
    /** A watched reward ad delays the next forced ad by this long. */
    afterRewardedSeconds: 60,
    /** At most this many forced ads a session (0: no cap). A safety switch. */
    maxPerSession: 0,
    /** Rewarded offers never appear before this much lifetime play (§14: first offer ~2:20). */
    rewardedMinLifetimeMinutes: 2,
    mockRewardedSeconds: 3,
    mockInterstitialSeconds: 2.5,
  },

  rewarded: {
    cashStash: { gemCost: 5, fractionOfTarget: 0.6, minAmount: 30, cooldownSeconds: 75, shortWaitSeconds: 1.2 },
    holdTheTrain: { gemCost: 5 },
    /** Roller skates. Session 27 (owner: "the skate speed is WAYYY TOO FAST"): ×1.2 (was ×1.5, on top of the stride and the conductor's own speed). */
    speedBoost: { gemCost: 10, multiplier: 1.2, durationSeconds: 180, cooldownSeconds: 300, firstOfferMinutes: 3.5 },
    doubleFares: { gemCost: 10, offerSecondsBeforeArrival: 30, everyNthStation: 3 },
    tempPorter: { gemCost: 8 },
    levelUpDouble: { gemCost: 10 },
    offlineDouble: { gemCost: 10 },
    loginDouble: { gemCost: 5 },
    supplyDelivery: { gemCost: 5 },
  },

  /**
   * Session 30 (owner: "don't hand out big rewards for being away from the game, just very very little"): a small
   * thank-you when you come back, from automated income only, for at most an hour, at a tenth of the rate.
   */
  offline: {
    minAwaySeconds: 300,
    capSeconds: 60 * 60,
    perCabinPerMinute: 1.5,
    perStaffPerMinute: { attendant: 6, porter: 9, runner: 5 } as Record<string, number>,
    /** Only automated income accrues offline, and at a tenth of the rate, so playing always beats waiting. */
    efficiency: 0.1,
  },

  /**
   * What used to come from an ad or a purchase, earned in play while `MONETIZATION_ENABLED` is off.
   * - `holdTrainLevel`: from this route level, "Hold the train" (+15 s, once a stop) is a free button at last call.
   * - `skatesStreak`: a perfect-stop streak this long puts the conductor on roller skates (`rewarded.speedBoost`).
   * - `doubleFaresStreak`: every this many perfect stops in a row, fares at the next stop are doubled.
   * - `scooterLevel`: the Conductor's Scooter (+25% walking) is this route level's reward, for `scooterSeconds` of play
   *   (session 36, owner: "available for a limited time only, perhaps around 7 minutes of gameplay"; it was for good).
   */
  perks: { holdTrainLevel: 3, skatesStreak: 3, doubleFaresStreak: 5, scooterLevel: 6, scooterSeconds: 420 },

  /**
   * Fix list 2.2: later purchases cost gently more, so the train fills out over about two hours with no wall.
   * A tile priced at or under `from` is unchanged; above it the price grows with the log of the price, to `max`
   * times at `to` and beyond (couplings, carriage tiles and station upgrades alike). Applied in `buildUnlocks`.
   */
  priceCurve: { from: 300, to: 4000, max: 1.3 },
  /**
   * Session 30 (owner: "the game moves and gives money way too fast way too early… each step should feel earned"):
   * every tile, coupling and station upgrade costs `factor` times its catalogue price (rounded to 5), except the
   * opening's first tiles at `keepUnder` or less, which the first fares buy exactly. Applied before `priceCurve`.
   */
  priceScale: { factor: 2.0, keepUnder: 30 },

  offers: {
    /** First Class Ticket: first shown after the first carriage couples, and never in the first 5 minutes. */
    firstClassMinLifetimeMinutes: 5,
    firstClassDiscountAfterIgnores: 2,
    firstClassSessionCooldownSeconds: 20,
  },

  /**
   * The Station Master's Chest (session 30, retention): a chest in the right rail that fills up again `hours` after it
   * is opened (the first is ready as soon as it unlocks), paying `cashPerCarriage` per carriage and `gems`. A reason to
   * look in a few times a day; never a reward for being away long (it holds one chest, not a pile).
   */
  // Session 33 (owner: "we don't need daily chest, remove it"): off; true brings it back.
  chest: { enabled: false, hours: 4, cashPerCarriage: 30, gems: 3 },

  /**
   * Phase 3: the active route's prices (from its `economy`, config/routes.ts). Read by `buildUnlocks` (sim/unlockPlan.ts)
   * and `Game.fareMultiplier`/`tipMultiplier`; remote config can override any leaf ("route.couplePrices.0").
   */
  route: {
    priceMultiplier: 1,
    fareMultiplier: 1,
    couplePrices: [] as number[],
    slotPrice: [] as number[],
    classRefit: { fromTier: 4, multiplier: 1 },
    staffCost: 1,
    shoePrices: [] as number[],
  },

  daily: {
    loginRewards: [
      // Gems v2 (§5): every day also pays its gems (`gems.sources.login`); these are the cash days.
      { cash: 100 },
      {},
      {},
      { cash: 250 },
      {},
      {},
      {},
    ] as { cash?: number }[],
    questsPerDay: 3,
  },

  /** Gems v2 (config/gems.ts): every gem price and reward, reachable by Remote Config as `gems.…`. */
  gems: GEMS_ECON,
};

/**
 * Phase 3: the route's economy (config/routes.ts) over the defaults above, so one block per route holds every pacing
 * number. Run once at load on `ECONOMY`; the game then clones it and applies remote overrides on top.
 */
export function applyRouteEconomy(e: typeof ECONOMY, r: RouteEconomy): void {
  e.route.priceMultiplier = r.priceMultiplier;
  e.route.fareMultiplier = r.fareMultiplier;
  e.route.couplePrices = [...r.couplePrices];
  e.route.slotPrice = [...r.slotPrice];
  e.route.classRefit = { ...r.classRefit };
  e.route.staffCost = r.staffCost;
  e.route.shoePrices = [...r.shoes.prices];
  e.priceScale = { ...r.priceScale };
  e.priceCurve = { ...r.priceCurve };
  e.player.moveSpeed = r.moveSpeed;
  e.player.shoes.perLevel = r.shoes.step;
  e.player.speedCap = r.speedCap;
  e.player.maxDashMultiplier = r.maxDashMultiplier;
  for (const role of Object.values(e.staff)) if (typeof role === 'object' && role && 'speed' in role) role.speed = Math.round(role.speed * r.staffSpeed * 100) / 100;
  e.progression.levelThresholds = [...r.levels.thresholds];
  e.progression.levelCash = [...r.levels.cash];
  Object.assign(e.money, r.money);
  e.offline.efficiency = r.offline.efficiency;
  e.offline.capSeconds = r.offline.capSeconds;
  e.station.kiosk.offlinePerMinute = r.offline.kioskPerMinute;
}
applyRouteEconomy(ECONOMY, ACTIVE_ROUTE.economy);

// Session 58: the My Perfect Hotel camera build keeps one distance everywhere (config/cameraStyle.ts).
if (CAMERA_STYLE !== 'default') applyFraming(ECONOMY.camera);

export type Economy = typeof ECONOMY;
