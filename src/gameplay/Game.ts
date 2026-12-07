import { SAFE_MODE } from '../config/safeMode';
import { ACTIVE_ROUTE, ROUTES, routeById } from '../config/routes';
import { LOOK_ROUTE_TIME, NEW_LOOK } from '../config/look';
import { PlatformView } from '../world/PlatformView';
import { PLATFORM } from '../world/platformLayout';
import { INTRO_BEATS } from '../config/coach';
import * as THREE from 'three';
import { CarryStack } from './CarryStack';
import { PoseHistory } from '../world/Interpolation';
import { SIM_STEP, advanceClock } from '../sim/stepClock';
import { AudioEngine, isAndroid } from '../audio/AudioEngine';
import { AUDIO } from '../config/audio';
import { Haptics } from '../audio/Haptics';
import { CARRIAGE_CATALOGUE, MAX_CARRIAGES, PRODUCTS } from '../config/content';
import { OUTFITS } from '../config/wardrobe';
import { ECONOMY, type Economy } from '../config/economy';
import { EventBus } from '../core/EventBus';
import { log } from '../core/log';
import { Rng } from '../core/Rng';
import { Background, frameWork } from '../core/Background';
import { Tweens } from '../core/Tween';
import type { SaveData } from '../save/SaveData';
import { BrowserSaveStorage } from '../save/SaveStorage';
import { forgetSave, mirrorSave, platform as nativePlatform } from '../services/native';
import { ANALYTICS } from '../config/analytics';
import { GameAnalyticsService, gameAnalyticsWanted } from '../services/gameAnalytics';
import { translate } from '../services/gaMapping';
import { GOD, GOD_MODE, GOD_WORK, STORE_BUILD } from '../config/god';
import { NoStore, PlayStore, playBillingAvailable, TestStore, testStoreOn } from '../services/billing';
import { Purchases } from './Purchases';
import { DEBUG_JUMP, DEBUG_JUMP_KEY, type DebugJump } from '../config/debugJump';
import { REAL_SAVE_KEY, ROUTE_PARAM, SAVE_KEY } from '../config/saveKey';
import { CARRIAGE_ORDER } from '../config/content';
import { SaveSystem } from '../save/SaveSystem';
import { MockAdService, type AdService } from '../services/ads';
import { MaxAdService, maxAvailable } from '../services/maxAds';
import { EVENTS, MockAnalyticsService } from '../services/analytics';
import { MockIapService } from '../services/iap';
import { carryOver } from '../sim/carryOver';
import { applyOverrides, flattenRemote, LocalRemoteConfig, readRemoteCache, writeRemoteCache, type RemoteValue } from '../services/remoteConfig';
import { AdPolicy, type AdBlocker } from '../sim/AdPolicy';
import type { AdImpression } from '../services/ads';
import { Autopilot } from './Autopilot';
import { Journey } from '../sim/Journey';
import { offlineEarnings } from '../sim/meta';
import { Progression } from '../sim/Progression';
import { ratingEffect, reviewRating } from '../sim/stationResult';
import { StationEvents } from './StationEvents';
import { Breaks } from './Breaks';
import { TrainMap } from '../sim/TrainMap';
import { UnlockChain } from '../sim/UnlockChain';
import { buildUnlocks, stationPerks, type StationPerks } from '../sim/unlockPlan';
import { refitStep } from '../sim/refitSteps';
import type { CarriageType } from '../core/types';
import { Wallet } from '../sim/Wallet';
import { CarriageView, FLOOR_Y } from '../world/CarriageView';
import { SandPrints } from '../world/SandPrints';
import { CharacterView } from '../world/CharacterView';
import { beginMaskFrame, setEdgeTest, setPopupTest } from '../world/screenMask';
import { CharacterBatch } from '../world/CharacterBatch';
import { CARRIAGE_LENGTH, CARRIAGE_PITCH, carriageOriginZ, GANGWAY_LENGTH, HALF_WIDTH, INNER, LOCOMOTIVE_LENGTH, PLATFORM_WIDTH, PLATFORM_X0, REAR_DECK_LENGTH } from '../world/layout';
import { VISUALS, type QualityTier, type TierSettings } from '../config/visuals';
import { FIRST_PERSON, FPS } from '../config/cameraStyle';
import { setLivery, SHADOW_GEOMETRY } from '../world/materials';
import { LIVERIES, liveryFor, type Livery } from '../world/palette';
import { CashView } from '../world/CashView';
import { Particles } from '../world/Particles';
import { SolidField } from '../world/SolidField';
import { PersonalSpace, type Spaced } from '../world/PersonalSpace';
import { LabelLayout } from '../world/LabelLayout';
/** No obstacles (a UI that does not report any). */
const NO_BOXES: readonly { x0: number; y0: number; x1: number; y1: number }[] = [];
import { Scenery, WIDE_OFF, WIDE_ON } from '../world/Scenery';
import { FarRanges } from '../world/Atmosphere';
import { Ambient } from '../world/Ambient';
import { Fireflies } from '../world/Fireflies';
import { Stage } from '../world/Stage';
import { isTier } from '../world/Quality';
import { CashPiles } from './CashPiles';
import { Coach } from './Coach';
import { Leftovers } from './Leftovers';
import { Crowd } from './Crowd';
import { Demand } from './Demand';
import type { GameEvents } from './events';
import type { DoubleChoice, GameUi } from './GameUi';
import { Guests, warmPassengerLooks } from './Guests';
import { Guidance } from './Guidance';
import { Input } from './Input';
import { Meta } from './Meta';
import { Monetization } from './Monetization';
import { Gems } from './Gems';
import { Player } from './Player';
import { Press } from './Press';
import { RouteLine } from './RouteLine';
import { LineTransition } from './LineTransition';
import { Rush } from './Rush';
import { HandWork } from './HandWork';
import { Objectives } from './Objectives';
import { Feedback } from './Feedback';
import { Flow } from './Flow';
import { StaffManager } from './Staff';
import { Venues } from './Venues';
import { Station } from './Station';
import { Tiles } from './Tiles';
import { Reveal } from './Reveal';
import { TrainNeeds } from './TrainNeeds';
import { TrainState } from './TrainState';
import type { World } from './World';
import { ZoneSystem } from './Zones';
import { PerfStats } from '../core/PerfStats';
import { CharacterDebug } from './CharacterDebug';
import { PerfOverlay, type PerfReport } from '../ui/PerfOverlay';

/** Milliseconds of each frame given to rebuilds spread over frames (see core/Background). */
const BACKGROUND_BUDGET_MS = 2;
/**
 * Milliseconds of each frame shared by all spread-out work together (the next scenery stretch first, then
 * rebuilds, then the light bake): a phone keeps its 60 fps even while a coupling rebuilds everything.
 */
/** The first minute is the walkthrough: idle seconds are counted after it (session 24). */
const IDLE_GRACE_SECONDS = 60;
const FRAME_WORK_MS = 2.5;
/** Behind the loading screen nobody sees a slow frame: queued work (bakes, scenery, rebuilds) gets this much a frame. */
const LOADING_WORK_MS = 40;
export { SAVE_KEY } from '../config/saveKey';
export { SIM_STEP } from '../sim/stepClock';
/** Where in the day cycle the held night sits (the middle of the night key). */
const NIGHT_TIME = 0.82;
/** Phase 1: golden hour in the day cycle (Lighting's keys: past the day key, toward dusk), where a Countryside Express session opens. */
const GOLDEN_TIME = 0.655;
/**
 * The routes' lighting presets: where in the day cycle a session opens and where it settles once `duskSeconds` of play
 * have passed (Phase 1: golden hour into the blue night; Phase 4, the coast: a sunny afternoon into the sunset).
 */
const LIGHTING_SPAN: Record<Exclude<typeof ACTIVE_ROUTE.lighting, 'night'>, [number, number]> = {
  goldenHourToNight: [GOLDEN_TIME, NIGHT_TIME],
  sunnyToSunset: [0.53, 0.648],
};

/**
 * Composition root and main loop. Builds every system once, owns time (including the dev time scale and
 * pausing while an ad plays), sessions, offline earnings and the day/night cycle.
 */
/** The haptics policy (see `settings.hapticsPolicy`): 1 = off by default on Android. */
const HAPTICS_POLICY = 1;
/** The quality policy (see `settings.qualityPolicy`): 18 = lite phone tiers, crisp resolution; 28 = Android starts at Low. */
const QUALITY_POLICY = 28;
/** Particle size scale at one device pixel per CSS pixel (Particles' default, tuned at that density). */
const PARTICLE_SCALE = 400;
/** Phase 3: a stretch with nothing new affordable this long (seconds of active play) is reported as `Economy:Stuck`. */
/** The game's own ftue beats that are steps of the analytics funnel (`FTUE_ORDER` in gaMapping.ts). */
const FTUE_ALIAS: Record<string, string> = {
  first_ticket: 'first_ticket',
  first_station: 'first_stop',
  first_hire: 'first_hire',
  first_carriage: 'second_carriage',
  route_level_2: 'level_2',
};

const ECONOMY_STUCK_SECONDS = 180;

/** The game's random seed from the page address (`?seed=N`), for repeatable runs. */
function urlSeed(): number | null {
  if (typeof location === 'undefined') return null;
  const v = new URLSearchParams(location.search).get('seed');
  const n = v === null ? NaN : Number(v);
  return Number.isFinite(n) ? n * 2654435761 + 1 : null;
}

/** Session 64: how much further past the train's end the view may reach while the next carriage waits there. */
const TEASER_VIEW_REACH = 3.2;

/** De-Slop B3: how far in from the screen's edge a floating label must stay whole (CSS pixels). */
const EDGE_SAFE_PX = 6;
/** …and how far below the top bar and above the bottom strip (CSS pixels from the canvas's edges). */
const EDGE_TOP_PX = 118;
const EDGE_BOTTOM_PX = 86;
/** Zero clipping: how far a standing figure's body (arms and coat) reaches from its middle. */
const BODY_ROOM = 0.33;
/** Zero clipping: a figure on the platform is drawn at least this far out from the train's side. */
const PLATFORM_EDGE_ROOM = 0.34;
/** Zero clipping: how far a figure on the platform is drawn from a stall, a bench or a lamp post. */
const PLATFORM_BODY_ROOM = 0.24;
/** Zero clipping: how far someone carrying a tray, a stack or bags reaches from their middle. */
const CARRY_ROOM = 0.44;
/** Zero clipping: from a spot already tight against something, a figure keeps at least this far out of it. */
const HARD_ROOM = 0.2;

/** The game's own consent card (Play Store compliance, session 86). Off: AppLovin handles consent on its own. */
const OWN_CONSENT_CARD = false;

export class Game implements World {
  readonly econ: Economy;
  readonly events = new EventBus<GameEvents>();
  readonly save: SaveSystem;
  // Phase 3: `?seed=N` replays the same game (the pacing simulator runs several seeds); otherwise the clock.
  readonly rng = new Rng(urlSeed() ?? Date.now());
  readonly tweens = new Tweens();
  readonly background = new Background();
  /** Final audit (B03): the passenger looks still to build ahead of time (undefined until play begins, null when done). */
  private lookWarm: Generator<void, void> | null | undefined = undefined;
  readonly stage: Stage;
  readonly scene: THREE.Scene;
  readonly particles = new Particles();
  /** Zero clipping: the solid things effects keep out of (world/SolidField.ts). */
  private readonly solidField = new SolidField();
  get solids(): SolidField {
    return this.solidField;
  }
  /** Zero clipping: the floating labels' layout pass, run just before each frame is drawn. */
  readonly labelLayout = new LabelLayout();
  private solidTick = 0;
  private readonly personalSpace = new PersonalSpace();
  private readonly spacedList: Spaced[] = [];
  private readonly solidGroupList: THREE.Object3D[] = [];
  readonly cashView = new CashView();
  readonly characters = new CharacterBatch(SHADOW_GEOMETRY);
  readonly audio = new AudioEngine();
  readonly haptics = new Haptics();
  readonly analytics: MockAnalyticsService;
  readonly ads: AdService;
  readonly iap: MockIapService;
  readonly remote: LocalRemoteConfig;
  readonly adPolicy: AdPolicy;
  readonly map: TrainMap;
  readonly zones: ZoneSystem;
  readonly wallet: Wallet;
  readonly progression: Progression;
  readonly unlocks: UnlockChain;
  readonly journey: Journey;
  readonly scenery = new Scenery();
  /** Owner, 1 Dec: the layered mountain ranges far off each side (world/Atmosphere.ts). */
  readonly farRanges = new FarRanges();
  readonly ambient = new Ambient();
  /** Fireflies over the verges and the reeds at night (session 18). */
  readonly fireflies = new Fireflies();
  /** The Riviera revamp: footprints in the sand floors (visual only). */
  readonly sandPrints = new SandPrints();
  readonly train: TrainState;
  readonly cash: CashPiles;
  readonly tiles: Tiles;
  readonly reveal: Reveal;
  readonly guests: Guests;
  readonly staff: StaffManager;
  /** The venue carriages (session 20): café, dining car, bar lounge, observation dome. */
  readonly venues: Venues;
  readonly station: Station;
  readonly stationEvents: StationEvents;
  /** Phase 2: natural breaks the ad layer can use (no ads change). */
  readonly breaks: Breaks;
  readonly player: Player;
  readonly guidance: Guidance;
  readonly meta: Meta;
  readonly press: Press;
  /** Phase 4: moving along the line (the route completed, the next one opened). */
  readonly routeLine: RouteLine;
  /** The Grand Departure's director (the route-change sequence). */
  readonly lineTransition: LineTransition;
  readonly rush: Rush;
  readonly handWork: HandWork;
  readonly objectives: Objectives;
  readonly feedback: Feedback;
  readonly flow: Flow;
  readonly demand: Demand;
  readonly monetization: Monetization;
  readonly gems: Gems;
  readonly purchases: Purchases;
  readonly input: Input;
  readonly autopilot: Autopilot;
  readonly needs: TrainNeeds;
  readonly coach: Coach;
  private readonly crowd: Crowd;
  /** Owner (1 Dec): things nobody wants any more vanish from the hands. */
  private readonly leftovers: Leftovers;
  time = 0;
  timeScale = 1;
  paused = false;
  creativeMode = false;
  private adPlaying = false;
  private hiddenAt = 0;
  private lastFrame = 0;
  private sessionSeconds = 0;
  private lastTrainSpeed = 0;
  private running = false;
  /**
   * Lockstep (the pacing simulator, `?sim=1`): the page's own frame loop updates and draws nothing, and `simulate`
   * presents after every step it runs instead (everything but the drawing), so the UI, the camera and the rebuilds
   * spread over frames follow game time, never how long the machine takes between the simulator's calls. The
   * simulator also runs the page on a paused fake clock it advances with each chunk (scripts/pacing.mjs), so every
   * timer, `performance.now` budget and `Date.now` follows game time too. Never on in play.
   */
  get lockstep(): boolean {
    return this.lockstepOn;
  }

  set lockstep(on: boolean) {
    this.lockstepOn = on;
    // The frame loop stops asking for frames while in lockstep (each would be a timer for the fake clock to fire).
    if (!on && this.running && !this.framing) requestAnimationFrame(this.frameLoop);
  }

  private lockstepOn = false;
  /** The frame loop has a frame requested (false while it sleeps in lockstep). */
  private framing = false;
  /** The boot sequence (main.ts) has finished: the loading screen is gone and play has begun (or, `?sim=1`, is held). */
  booted = false;
  private overlayRoot!: HTMLElement;
  /** Real frame times for the performance overlay and the soak test (session 24). */
  readonly perfStats = new PerfStats();
  private characterDebug: CharacterDebug | null = null;
  private perfOverlay: PerfOverlay | null = null;
  /** Seconds of play (after the first minute) with no task to do: see `Guidance.idle` (session 24). */
  idleSeconds = 0;

  constructor(canvas: HTMLCanvasElement, overlay: HTMLElement, readonly ui: GameUi) {
    // Remote config overrides a copy of the balance sheet, so tuning can change without an update.
    // Phase 3: the GameAnalytics Remote Configs kept from the last launch apply over the route's economy first, onto the
    // shared table itself (prices are built from it), before the game takes its copy; this session's fetch applies live.
    this.remote = new LocalRemoteConfig(readRemoteCache());
    this.remoteApplied = applyOverrides(ECONOMY as unknown as Record<string, unknown>, this.remote);
    this.econ = structuredClone(ECONOMY);
    this.particles.solids = this.solidField;
    this.cashView.solids = this.solidField;
    CarryStack.solids = this.solidField;

    const storage = new BrowserSaveStorage();
    storage.onWrite = (key, contents) => mirrorSave(key, contents);
    storage.onRemove = (key) => forgetSave(key);
    this.saveStorage = storage;
    this.save = new SaveSystem(storage, {
      key: SAVE_KEY,
      now: () => Date.now(),
      newId: () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)),
    });
    this.save.load();
    // Phase 4: the route is chosen from the save as the game loads (`ACTIVE_ROUTE`). If they disagree (a save brought
    // back from the app's own storage after the web view lost it), the save is the truth: write it where the next load
    // reads it and load again, once.
    if (!ROUTE_PARAM && this.data.route.id !== ACTIVE_ROUTE.id && routeById(this.data.route.id)) {
      this.save.saveNow();
      if (reloadOnceFor(this.data.route.id)) throw new RouteReload();
    }
    if (ROUTE_PARAM && this.save.outcome === 'newPlayer') seedRouteStart(this.data);
    if (DEBUG_JUMP && DEBUG_JUMP.carriages > 0) applyDebugJump(this.data, DEBUG_JUMP);
    // Session 30 (owner: "remove developer tools"): no switch for them in Settings any more; `?dev=1` turns them on
    // for a build being tested (the test scripts set the flag themselves).
    if (typeof location !== 'undefined') this.data.settings.devTools = new URLSearchParams(location.search).get('dev') === '1';
    log.setVerbose(this.data.settings.devTools);

    const settings = this.data.settings;
    // A remembered tier drop or render scale from an older quality policy starts afresh under this one.
    if (settings.qualityPolicy !== QUALITY_POLICY) {
      settings.qualityAuto = null;
      settings.renderScale = {};
      settings.qualityPolicy = QUALITY_POLICY;
      this.save.markDirty();
    }
    // Session 28: Android starts with haptics off, once (Settings can turn Vibration back on and it stays on).
    if (settings.hapticsPolicy !== HAPTICS_POLICY) {
      if (isAndroid()) settings.haptics = false;
      settings.hapticsPolicy = HAPTICS_POLICY;
      this.save.markDirty();
    }
    // A ?quality= link forces a tier for this visit only (screenshots, comparisons); it is not saved.
    // Safe mode (config/safeMode.ts) holds the Low tier: a device that died loading draws the least it can.
    const forced = SAFE_MODE ? 'low' : new URLSearchParams(location.search).get('quality');
    const quality = isTier(forced) ? forced : isTier(settings.quality) ? settings.quality : 'auto';
    // Each tier opens at the render scale it settled on last time (phones a little under full the first time).
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const startScale = (tier: QualityTier): number => {
      if (isTier(forced)) return 1;
      const remembered = settings.renderScale?.[tier];
      const start = VISUALS.quality.dynamicResolution.startScale;
      return typeof remembered === 'number' && remembered > 0 ? remembered : touch ? start.touch : start.desktop;
    };
    this.stage = new Stage(canvas, quality, isTier(settings.qualityAuto) ? settings.qualityAuto : null, startScale);
    this.stage.dynamicResolution = !isTier(forced);
    // Fix list 6.3: floating world labels step aside under the UI's pop-ups and labels.
    this.ui.canvas = canvas;
    const probe = new THREE.Vector3();
    setPopupTest((x, y, z) => {
      probe.set(x, y, z).project(this.stage.rig.camera);
      return probe.z < 1 && this.ui.underPopupAt(probe.x, probe.y);
    });
    // De-Slop B3: a label whose box would cross the screen's edge hides rather than showing cut in half.
    const side = new THREE.Vector3();
    setEdgeTest((x, y, z, halfWidth) => {
      const camera = this.stage.rig.camera;
      probe.set(x, y, z).project(camera);
      if (probe.z >= 1) return true;
      side.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(halfWidth).add(probe.set(x, y, z));
      const cx = probe.set(x, y, z).project(camera).x;
      const half = Math.abs(side.project(camera).x - cx);
      const margin = (2 * EDGE_SAFE_PX) / Math.max(1, this.stage.width);
      // …and clear of the HUD's top bar and the bottom strip (a class chip sat over the cash counter).
      const h = Math.max(1, this.stage.height);
      return cx - half < -1 + margin || cx + half > 1 - margin || probe.y > 1 - (2 * EDGE_TOP_PX) / h || probe.y < -1 + (2 * EDGE_BOTTOM_PX) / h;
    });
    this.stage.checkShaderErrors = settings.devTools;
    this.stage.onAutoTier = (tier) => {
      this.data.settings.qualityAuto = tier;
      this.save.markDirty();
    };
    this.stage.onRenderScale = (tier, scale) => {
      (this.data.settings.renderScale ??= {})[tier] = Math.round(scale * 100) / 100;
      this.save.markDirty();
    };
    this.scene = this.stage.scene;
    // Every character from here on draws through one batch (one draw call for the whole crowd).
    CharacterView.batch = this.characters;
    // Final audit (B07): the lakeside's onlookers are made with the scenery, before the batch existed, so they drew as
    // forty-odd meshes of their own (every part a draw call) whenever the lake shore was in view. They join it here.
    for (const root of this.ambient.characterRoots) this.characters.register(root);
    this.scene.add(this.characters.group);
    this.scene.add(this.farRanges.group, this.scenery.group, this.ambient.group, this.fireflies.points, this.particles.points, this.cashView.mesh, this.sandPrints.mesh);
    this.stage.attachParticles(this.particles);

    this.analytics = new MockAnalyticsService(80);
    this.analytics.setUser(this.data.profile.installId);
    this.connectGameAnalytics();
    // The Android app shows real interstitials through AppLovin MAX (session 46); elsewhere the mock (shown only when
    // monetization is on, or with ?ads=mock).
    this.ads = maxAvailable() ? new MaxAdService() : new MockAdService(ui, this.econ.ads.mockRewardedSeconds, this.econ.ads.mockInterstitialSeconds);
    this.iap = new MockIapService(PRODUCTS, ui);
    this.adPolicy = new AdPolicy(() => this.econ.ads, this.data.monetization);

    // The test ad (§8): a 5-second fake video with a close button, used for reward ads when no real one is ready.
    const testAds = new MockAdService(ui, this.econ.gems.ads.testAdSeconds, 0);
    this.gems = new Gems(this, testAds);
    // Every paid impression (forced and reward) to GameAnalytics with the real network, the ad type, the placement and
    // the revenue (MAX's revenue callback; the plugin sends the same impression to Adjust itself). The test ad reports
    // one too, so the path can be checked on the web, but never from a build with a real network.
    const impression = (imp: AdImpression): void => {
      this.analytics.log('ad_impression', { network: imp.network, format: imp.format, placement: imp.placement, revenue: imp.revenue, precision: imp.precision ?? '' });
    };
    this.ads.onImpression = impression;
    testAds.onImpression = (imp) => { if (!this.ads.real) impression(imp); };
    // §6: Google Play Billing in the Play build; the test store everywhere else (unless switched off in Debug).
    const prices = Object.fromEntries(this.econ.gems.packs.map((p) => [p.id, p.usd]));
    this.purchases = new Purchases(this, STORE_BUILD && playBillingAvailable() ? new PlayStore() : !STORE_BUILD && testStoreOn() ? new TestStore(ui, prices) : new NoStore());
    this.wallet = new Wallet(this.data.wallet, (kind, amount, delta, source) => {
      this.gems.onWallet(kind, delta, source);
      this.events.emit('currency.changed', { kind, amount, delta, source });
      if (delta > 0) this.analytics.log(EVENTS.currencyEarned, { currency: kind, amount: Math.round(delta), source });
      else if (!source.startsWith('unlock:')) this.analytics.log(EVENTS.currencySpent, { currency: kind, amount: Math.round(-delta), sink: source });
      this.save.markDirty();
    });
    // Gems switched off (config `switches.gems`): nothing adds any (level-ups, perfect stops, the line's chest…).
    this.wallet.accepts = (kind) => kind !== 'gems' || this.econ.switches.gems;
    this.progression = new Progression(this.econ.progression, this.data.route);
    // Class upgrades wait for their route level: a flag per level reached (older saves get theirs here).
    for (let level = 1; level <= this.progression.level; level++) this.data.profile.flags[`level_${level}`] = true;
    this.unlocks = new UnlockChain(buildUnlocks(this.data.route.carriages), this.data.route, () => this.data.profile.flags, () => (GOD_MODE ? GOD_WORK : (this.handWork?.counts ?? this.data.profile.handWork)));
    const route = this.data.route;
    this.journey = new Journey(this.econ.journey, {
      onPhase: (phase, previous) => {
        this.station.onPhase(phase, previous);
        this.events.emit('journey.phase', { phase, previous, station: this.journey.stationIndex });
      },
      onLastCall: () => {
        this.station.onLastCall();
        this.events.emit('journey.lastCall', {});
      },
    }, route.stationIndex, route.legsCompleted, route.stopsCompleted, DEBUG_JUMP?.end ? END_LEG_SECONDS : route.stopsCompleted > 0 || route.legsCompleted > 0 ? this.econ.journey.resumeSeconds : undefined,
    // A brand-new game opens standing at Millbrook, its first passengers boarding (Station.startPrologue).
    route.stopsCompleted === 0 && route.legsCompleted === 0 ? 'stationStop' : 'onTheMove');

    this.flow = new Flow(this);
    this.map = new TrainMap(this.econ.player.radius, this.econ.player.wallClearance, this.econ.player.npcWallClearance);
    this.demand = new Demand(this);
    this.zones = new ZoneSystem(this.scene);
    // Job pads reach further than their rings, never through a wall, and float their icons over what they serve.
    this.zones.reach = this.econ.zones.reach;
    // Session 29: every job sounds the same way as its ring fills, a gentle soft tick each quarter, a little higher each time.
    this.zones.onPlayerWork = (_zone, before, after) => {
      // Character pass 2: busy hands while any job's ring fills, unless the job has its own move (a sweep, a stamp).
      if (this.player.view.currentAction === 'none' || this.player.view.currentAction === 'work') this.player.view.act('work', 0.2);
      if (Math.floor(after * 4) > Math.floor(before * 4) && after < 1) this.audio.play('fill', { pitch: 0.95 + after * 0.3 });
    };
    this.zones.badgeReach = this.econ.zones.badgeReach;
    this.zones.reachClear = (ax, az, bx, bz) => this.map.walk.lineClear(ax, az, bx, bz);
    this.zones.anchor = (x, z) => this.map.serviceAnchor(x, z);
    this.cash = new CashPiles(this);
    this.train = new TrainState(this);
    this.scene.add(this.train.group);
    this.guests = new Guests(this);
    this.staff = new StaffManager(this);
    this.venues = new Venues(this);
    this.map.closedProps = (index) => this.venues.closedProps(index);
    this.map.lockedRooms = (index) => this.train.lockedRooms(index);
    this.station = new Station(this);
    this.stationEvents = new StationEvents(this);
    this.breaks = new Breaks(this);
    this.tiles = new Tiles(this);
    this.reveal = new Reveal(this);
    this.meta = new Meta(this);
    this.press = new Press(this, ui);
    this.routeLine = new RouteLine(this);
    this.lineTransition = new LineTransition(this);
    this.rush = new Rush(this);
    this.handWork = new HandWork(this);
    this.objectives = new Objectives(this);
    this.feedback = new Feedback(this);
    this.input = new Input(canvas.parentElement ?? canvas, overlay);
    this.overlayRoot = overlay;
    if (new URLSearchParams(location.search).get('perf') === '1') this.setPerfOverlay(true);
    // Session 32: the character safety net (`?debug=1`).
    if (new URLSearchParams(location.search).get('debug') === '1') this.characterDebug = new CharacterDebug(this, this.overlayRoot);
    this.input.onFirstInteraction = () => this.audio.unlock();
    this.listenForAudioGesture();

    this.train.init();
    // Session 84: the people's batch sized for this train and the next carriage (it never grows mid-play).
    this.characters.reserveFor(Math.min(MAX_CARRIAGES, this.train.count + 1));
    this.applyLivery();
    // A new game opens outside on the Millbrook platform, collecting tickets (session 19); otherwise in the lobby.
    const opening = this.journey.phase === 'stationStop' && this.journey.held;
    const spawn = opening ? Station.prologueSpawn(this.map.doors()[0]) : this.map.anchor(0, 'playerSpawn');
    this.player = new Player(this, this.input, spawn);
    this.guidance = new Guidance(this);
    this.needs = new TrainNeeds(this);
    this.coach = new Coach(this);
    this.monetization = new Monetization(this, {
      setAdPlaying: (playing) => this.setAdPlaying(playing),
      adCurtain: (on) => ui.adCurtain(on),
      adBlocker: () => this.adBlocker(),
      session: () => ({ seconds: Math.max(0, this.lifetimeSeconds() - this.sessionStartLife), first: this.data.profile.sessionCount <= 1 }),
      showFirstClassOffer: (discounted, price, onBuy, onClose) => ui.showFirstClassOffer(discounted, price, onBuy, onClose),
    });

    this.autopilot = new Autopilot(this, (x, y) => (this.input.override = { x, y }));
    // Gems v2 pacing runs (§8.4): `?adbot=1` makes the autopilot take every capped reward ad.
    this.autopilot.watchAds = typeof location !== 'undefined' && new URLSearchParams(location.search).get('adbot') === '1';
    this.crowd = new Crowd(this);
    this.leftovers = new Leftovers(this);
    this.staff.init();
    this.station.init();
    this.purchases.init();
    this.stationEvents.init();
    this.rush.init();
    this.handWork.init();
    this.objectives.init();
    this.routeLine.init();
    this.feedback.init();
    const door = this.map.doors()[0];
    this.cash.create('bonus', door.inside.x - 0.55, door.inside.z + 0.5);
    this.cash.create('floor', this.map.anchor(0, 'startCash').x, this.map.anchor(0, 'startCash').z);
    // Session 44: cash left on the floor when the app closed is back in the lobby's pile, to scoop as before.
    this.cash.add('floor', this.data.route.floorCash);
    this.save.beforeWrite = () => {
      this.data.route.floorCash = this.cash.totalOnFloor;
    };
    this.tiles.refresh();
    this.guests.spawnStartingQueue(this.econ.guests.initialGuests);
    this.station.startPrologue();
    if (this.save.outcome === 'newPlayer' || this.data.profile.lifetimePlaySeconds < 1) {
      this.cash.add('floor', this.econ.money.startingFloorCash);
    }
    this.scenerySpanChanged();
    this.stage.rig.snapTo(spawn.x, spawn.z);
    // Everything built before the quality tier was applied moves onto the tier's materials.
    this.stage.syncMaterials();
    // Real lake reflections on the tiers that afford them.
    const reflections = (): void => this.applyReflections();
    this.stage.tierListeners.push(reflections);
    reflections();
    // Phase 4c: a higher tier's busier station is strollers in the background, never more travellers.
    const strollers = (tier: TierSettings): void => this.station.view.setStrollers(tier.strollers);
    this.stage.tierListeners.push(strollers);
    strollers(this.stage.settings);

    this.wireEvents();
    this.applySettings();
    this.seedFunnel();
    this.startSession(this.save.secondsAwayOnLoad, true);
    // Owner (4 Dec): no consent card in the game; AppLovin handles consent itself (the plugin no longer holds MAX back).
    if (OWN_CONSENT_CARD) void this.askConsent();
    // One zero-length step places everything before the first frame (the title card starts paused).
    this.step(0);
    document.addEventListener('visibilitychange', () => this.onVisibility());
    // Not while away or restarting (session 76): the save on the way out holds when the player left, for offline time.
    window.addEventListener('pagehide', () => {
      if (!this.reloading && !this.inBackground) this.save.saveNow();
    });
    window.addEventListener('resize', () => this.stage.resize());
  }

  /**
   * Audio may only start inside a gesture that counts as user activation: a tap's pointerup or touchend, a
   * click, a key (a touch's pointerdown does not). Every such gesture resumes the sound if it is not running
   * (the first tap, normally, and again after the phone suspended it, e.g. for a call); the graph is built and
   * the theme decoded at boot, so the music is ready for the first tap.
   */
  private listenForAudioGesture(): void {
    this.audio.prepare();
    // Every gesture: cheap when audio is already running, and it revives the context (and the master fade)
    // after an interruption the browser would not resume by itself.
    const tryUnlock = (): void => {
      this.audio.unlock();
    };
    for (const name of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(name, tryUnlock, { capture: true, passive: true });
  }

  get data(): SaveData {
    return this.save.data;
  }

  // ─── World helpers ──────────────────────────────────────────────────────────

  /** The route this game is on (read by the scripts: the smoke run, the pacing simulator). */
  get route(): typeof ACTIVE_ROUTE {
    return ACTIVE_ROUTE;
  }

  /** The groups whose tagged objects effects keep out of: every carriage and the platform. */
  private solidGroups(): THREE.Object3D[] {
    const list = this.solidGroupList;
    list.length = 0;
    for (const view of this.train.views) list.push(view.group);
    list.push(this.station.view.group);
    return list;
  }

  /** The carriages' walls as world boxes (each layout's walls, at its carriage). */
  private wallBoxes(): THREE.Box3[] {
    const out: THREE.Box3[] = [];
    for (const view of this.train.views) {
      view.group.updateMatrixWorld(true);
      for (const w of view.layout.walls) out.push(new THREE.Box3(new THREE.Vector3(w.x0, FLOOR_Y, w.z0), new THREE.Vector3(w.x1, FLOOR_Y + w.height, w.z1)).applyMatrix4(view.group.matrixWorld));
    }
    return out;
  }

  lifetimeSeconds(): number {
    return this.data.profile.lifetimePlaySeconds;
  }

  flag(name: string): boolean {
    return !!this.data.profile.flags[name];
  }

  setFlag(name: string): void {
    if (this.data.profile.flags[name]) return;
    this.data.profile.flags[name] = true;
    this.save.markDirty();
    this.tiles?.refresh();
  }

  /**
   * Session 31: GameAnalytics, when its keys are set (`config/analytics.ts`) and this is not an automated test browser.
   * Uncaught errors are reported too, and a performance sample is taken every few minutes of play (`trackAnalytics`).
   */
  /** What the Settings footer shows, so a tester can see whether this build reports to GameAnalytics. */
  analyticsStatus = 'off';

  /**
   * "Ads and tracking": the analytics self-test's capture (`localStorage nightexpress.gaCapture = 1`, kept across the
   * route change's reload): every event the game logs, what GameAnalytics would receive for it and the dimensions it
   * would carry, in `window.__gaCapture`. Nothing is sent.
   */
  private connectCapture(): void {
    let on = false;
    try {
      on = localStorage.getItem('nightexpress.gaCapture') === '1';
    } catch {
      return;
    }
    if (!on) return;
    const out: unknown[] = [];
    (window as unknown as { __gaCapture: unknown[] }).__gaCapture = out;
    const dims = { route: ACTIVE_ROUTE.id, player: 'new', level: 'L1' };
    this.analytics.sinks.push({
      log: (event, params) => out.push({ event, params, calls: translate(event, params), dims: { ...dims }, life: Math.round(this.lifetimeSeconds()) }),
      setDimensions: (level, newPlayer) => {
        dims.player = newPlayer ? 'new' : 'returning';
        dims.level = `L${level}`;
      },
      error: (message) => out.push({ event: 'error', params: { message }, calls: [], dims: { ...dims }, life: 0 }),
      pause: () => undefined,
      resume: () => undefined,
    });
    this.analytics.beforeSend = () => {
      if (this.progression) this.analytics.setDimensions(this.progression.level, this.data.profile.sessionCount <= 1);
    };
    this.analyticsStatus = 'capture';
  }

  private connectGameAnalytics(): void {
    if (typeof window === 'undefined') return;
    this.connectCapture();
    if (!ANALYTICS.gameKey || !ANALYTICS.secretKey) { this.analyticsStatus = 'no keys'; return; }
    if (GOD_MODE) { this.analyticsStatus = 'off (god mode)'; return; }
    if (DEBUG_JUMP) { this.analyticsStatus = 'off (debug jump)'; return; }
    if (!gameAnalyticsWanted(location.search, navigator.webdriver === true)) return;
    try {
      const ga = new GameAnalyticsService({ userId: this.data.profile.installId, platform: nativePlatform, verbose: this.data.settings.devTools });
      this.analytics.sinks.push(ga);
      this.analyticsStatus = 'on';
      ga.onRemoteConfigs((content) => this.onRemoteConfigs(content));
      // Every event carries the route, the player type and the route level, the first ones included.
      this.analytics.beforeSend = () => {
        if (this.progression) this.analytics.setDimensions(this.progression.level, this.data.profile.sessionCount <= 1);
      };
      window.addEventListener('error', (e) => this.analytics.error(`${e.message} @ ${e.filename ?? ''}:${e.lineno ?? 0}`, false));
      window.addEventListener('unhandledrejection', (e) => this.analytics.error(`Unhandled: ${String((e as PromiseRejectionEvent).reason)}`, false));
    } catch (e) {
      this.analyticsStatus = 'failed';
      log.error('Analytics', 'GameAnalytics could not start', e);
    }
  }

  /**
   * Phase 3: GameAnalytics Remote Configs arrived. They apply live to everything read while playing (speeds, fares,
   * offline, timers), and are kept so they apply in full from the next launch (prices are built at start-up).
   */
  private onRemoteConfigs(content: Record<string, unknown>): void {
    const values = flattenRemote(content);
    writeRemoteCache(values);
    this.remoteFetched = values;
    const live = new LocalRemoteConfig(values);
    this.remoteLive = applyOverrides(this.econ as unknown as Record<string, unknown>, live);
    if (this.remoteLive.length) log.info('RemoteConfig', `Applied ${this.remoteLive.length} remote value(s): ${this.remoteLive.join(', ')}`);
  }

  /** Phase 3, debug: a dry run of the carry-over to the next route (`nightExpress.debugCarryOver()` in the console). */
  debugCarryOver(nextRoute = 'next-route'): ReturnType<typeof carryOver> {
    const result = carryOver(this.data, nextRoute, Date.now());
    log.info('CarryOver', `kept gems ${result.kept.gems}, conductor ${JSON.stringify(result.kept.conductor)}; cash left behind ${Math.floor(result.cashLeft)}`);
    return result;
  }

  /** Phase 3: the remote values applied at start-up (from the last fetch), fetched this session, and applied live. */
  remoteApplied: string[] = [];
  remoteFetched: Record<string, RemoteValue> = {};
  remoteLive: string[] = [];

  private perfSampleIn = 0;

  /** Keeps every event's dimensions current and takes the performance sample. */
  private trackAnalytics(dt: number): void {
    this.perfSampleIn += dt;
    if (this.perfSampleIn >= ANALYTICS.perfSampleSeconds) {
      this.perfSampleIn = 0;
      const fps = Math.round(this.perfStats.summary().fps);
      if (fps > 0) this.analytics.log('perf_sample', { fps, quality: this.stage.tier });
    }
    this.trackStuck(dt);
  }

  /** Phase 3: seconds of active play with nothing new affordable, checked once a second (`Economy:Stuck`). */
  private stuckFor = 0;
  private stuckCheck = 0;
  private trackStuck(dt: number): void {
    this.stuckCheck += dt;
    if (this.stuckCheck < 1) return;
    const step = this.stuckCheck;
    this.stuckCheck = 0;
    const cash = this.wallet.get('cash');
    const open = this.unlocks.available();
    if (open.length > 0 && !open.some((d) => this.unlocks.remaining(d.id) <= cash)) {
      this.stuckFor += step;
      return;
    }
    this.reportStuck();
  }

  /** Reports a stretch of 3+ minutes with nothing affordable as it ends (or as the session ends). */
  private reportStuck(): void {
    if (this.stuckFor >= ECONOMY_STUCK_SECONDS) this.analytics.log('economy_stuck', { seconds: Math.round(this.stuckFor), level: this.progression.level, carriages: this.train.count });
    this.stuckFor = 0;
  }

  ftue(step: string): void {
    const ftue = this.data.profile.ftue;
    if (ftue[step] !== undefined) return;
    ftue[step] = Math.round(this.lifetimeSeconds());
    // The game's own beats that are also steps of the analytics funnel ("Ads and tracking": FTUE_ORDER).
    const funnel = FTUE_ALIAS[step];
    if (funnel) this.funnel(funnel);
    this.events.emit('ftue.step', { step });
    this.save.markDirty();
  }

  /**
   * One step of the first-time funnel (`FTUE:NN_step`, seconds of play since the first launch), sent once in the
   * player's life (across routes and reloads). Analytics only: it never touches play.
   */
  funnel(step: string): void {
    const sent = this.data.profile.gaSent;
    const key = `ftue:${step}`;
    if (sent[key]) return;
    sent[key] = true;
    this.save.markDirty();
    this.analytics.log(EVENTS.ftueStep, { step, elapsed: Math.round(this.lifetimeSeconds()) });
  }

  /**
   * An older save already past the funnel's beats (played before the funnel existed) has them marked as sent, so a
   * returning player never reports "first ticket" an hour into their game.
   */
  private seedFunnel(): void {
    const sent = this.data.profile.gaSent;
    if (sent['ftue:seeded']) return;
    sent['ftue:seeded'] = true;
    const f = this.data.profile.ftue;
    const played = this.data.route.stopsCompleted > 0 || f.first_station !== undefined || this.data.profile.sessionCount > 1 || this.progression.level >= 2 || this.train.count >= 2;
    const mark = (step: string, done: boolean): void => { if (done) sent[`ftue:${step}`] = true; };
    for (const step of ['first_ticket', 'carriage_opened', 'first_served', 'first_departure', 'first_stop', 'first_purchase']) mark(step, played);
    mark('first_hire', f.first_hire !== undefined || Object.keys(this.data.staff).length > 0);
    mark('second_carriage', f.first_carriage !== undefined || this.train.count >= 2);
    mark('level_2', f.route_level_2 !== undefined || this.progression.level >= 2);
    this.save.markDirty();
  }

  fareMultiplier(): number {
    // Phase 3: × the route's fare multiplier (Route 2: ×2).
    return this.econ.route.fareMultiplier * this.gems.faresMul() * (1 + this.gems.effect().fares + this.gems.uniformBonus('fares')) * (1 + this.data.meta.perks.fareBonus + this.stationPerks().fares) * this.venues.boost() * this.stationEvents.fareBoost();
  }

  /** Every tip on the train: perks, smart service cars, station upgrades, and the bar's Happy Hour. */
  tipMultiplier(): number {
    const r = this.econ.rating.tips;
    return this.econ.route.fareMultiplier * (1 + this.data.meta.perks.tipBonus + this.train.trainTipBonus() + this.stationPerks().tips + this.gems.uniformBonus('tips')) * this.venues.boost() * ratingEffect(this.trainRating(), r.low, r.high) * this.stationEvents.tipBoost();
  }

  /** The Train Rating, 1..5 stars, from the recent station stops (fix list 4.2; config: rating). */
  trainRating(): number {
    const r = this.econ.rating;
    return reviewRating(this.data.route.reviews ?? [], r.start, r.priorWeight);
  }

  /** Phase 2: a guest getting off leaves a review (1–5 stars); the Train Rating is the average of the recent ones. */
  addReview(stars: number): void {
    const reviews = (this.data.route.reviews ??= []);
    reviews.push(stars);
    while (reviews.length > this.econ.rating.reviews) reviews.shift();
    this.save.markDirty();
  }

  /** Station upgrades bought so far (exterior and marketing); cached until the next unlock. */
  stationPerks(): StationPerks {
    if (!this.perksCache || this.perksCacheAt !== this.data.route.unlocked.length) {
      this.perksCache = stationPerks((id) => this.unlocks.isUnlocked(id));
      this.perksCacheAt = this.data.route.unlocked.length;
    }
    return this.perksCache;
  }
  private perksCache: StationPerks | null = null;
  private perksCacheAt = -1;

  addStars(amount: number, source: string, at?: { x: number; z: number }): void {
    if (amount <= 0) return;
    if (GOD_MODE) amount *= GOD.starMultiplier;
    const levels = this.progression.addStars(amount);
    this.save.markDirty();
    this.events.emit('stars.added', { amount, source, x: at?.x, z: at?.z });
    // Stars fly into the level ring once it is on screen; before that a small float says what was earned.
    if (at && !this.ui.flyStars(amount, at.x, FLOOR_Y + 1.6, at.z)) this.ui.floatText(`+${amount}`, at.x, FLOOR_Y + 1.6, at.z, 'star');
    for (const level of levels) this.onLevelUp(level);
  }

  scenerySpanChanged(): void {
    this.scenery.setSpan(this.map.rearZ);
    this.ambient.setSpan(this.map.rearZ);
  }

  // ─── Main loop ──────────────────────────────────────────────────────────────

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    // High-refresh screens are held to about 60 fps (config: quality.maxFps): the same smooth motion for half
    // the work and heat. A frame that comes too soon after the last one is skipped (and a device that cannot
    // keep up is held to an even 30: Stage.minFrameMs).
    this.framing = true;
    requestAnimationFrame(this.frameLoop);
  }

  private readonly frameLoop = (now: number): void => {
    this.framing = false;
    if (!this.running) return;
    if (this.lockstepOn) {
      this.lastFrame = now;
      return;
    }
    this.framing = true;
    requestAnimationFrame(this.frameLoop);
    if (this.reloading || now - this.lastFrame < this.stage.minFrameMs) return;
    this.perfStats.sample(now - this.lastFrame);
    const real = Math.min(0.25, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    // Session 76: a frame that throws never stops the loop (the next one is already asked for); a run of them starts
    // the page again from the save (Recovery.ts).
    try {
      this.frame(real);
      this.failedFrames = 0;
      this.framesDrawn++;
      this.onFrameDrawn?.();
    } catch (error) {
      this.failedFrames++;
      if (this.onFrameFailure) this.onFrameFailure(error, this.failedFrames);
      else throw error;
    }
  };

  // ─── Coming back (session 76, Recovery.ts) ──────────────────────────────────
  /** Frames drawn by the loop so far (a return with none drawn after it is a stuck page). */
  framesDrawn = 0;
  private failedFrames = 0;
  /** The page is starting again from the save: nothing more is drawn or saved. */
  reloading = false;
  /** Asked first as the game comes back; true means the page is starting again instead. */
  onReturn: ((awaySeconds: number) => boolean) | null = null;
  onFrameDrawn: (() => void) | null = null;
  onFrameFailure: ((error: unknown, inARow: number) => void) | null = null;

  /**
   * Behind the loading screen (session 26): the game draws its first frames unseen, with a big work budget, so the
   * light bake, the next stretch of scenery and any rebuilds are done (and the JIT and the GPU warmed) before play.
   */
  loading = false;

  /** Nothing is still being built or baked a slice at a time (the loading screen waits for this). */
  get settled(): boolean {
    return !this.background.busy && !this.stage.lightMap.busy && this.scenery.prepared && this.lookWarm === null;
  }

  /** Phase 4c: simulated time owed to the fixed step (seconds), carried from frame to frame. */
  private accumulator = 0;
  /** Phase 4c: render interpolation of the platform and the carriages (characters keep their own, in the batch). */
  private readonly poses = new PoseHistory();
  /** The conductor before and after the last step, for the camera to follow in between. */
  private readonly playerPrev = { x: 0, z: 0 };
  private readonly playerCur = { x: 0, z: 0 };

  private frame(realDt: number): void {
    frameWork.begin(this.loading ? LOADING_WORK_MS : FRAME_WORK_MS);
    let alpha = 1;
    if (!this.paused && !this.adPlaying) {
      // Phase 4c: whole fixed steps only; what is left over is carried to the next frame and drawn by interpolation.
      const clock = advanceClock(this.accumulator, realDt, this.timeScale);
      let interrupted = false;
      for (let i = 0; i < clock.steps; i++) {
        // A step that opened a sheet (or started an ad) paused the game: the frame's other steps wait for it too, as
        // they would at 60 fps, where each frame runs one step.
        if (this.paused || this.adPlaying) {
          interrupted = true;
          break;
        }
        this.step(SIM_STEP);
        // Rebuilds spread over frames advance with every step, as in `simulate`: the train waits on some of them (a
        // carriage rolls in once it is built), so a frame running two steps must not leave them a step behind.
        this.background.run(BACKGROUND_BUDGET_MS);
        this.data.profile.lifetimePlaySeconds += SIM_STEP;
        this.data.route.playSeconds += SIM_STEP;
        this.recordPoses();
      }
      this.accumulator = interrupted ? 0 : clock.carry;
      this.sessionSeconds += realDt;
      this.sessionFrames++;
      this.sessionFrameSeconds += realDt;
      alpha = interrupted ? 1 : clock.alpha;
    } else {
      this.accumulator = 0;
    }
    this.present(realDt, true, alpha);
  }

  /** Phase 4c: where everything that is drawn in between steps stood after this step. */
  private recordPoses(): void {
    this.characters.recordPoses();
    this.poses.beginStep();
    this.poses.record(this.station.view.group);
    for (const view of this.train.views) this.poses.record(view.group);
    const p = this.player.pos;
    const jump = (p.x - this.playerCur.x) ** 2 + (p.z - this.playerCur.z) ** 2 > 1;
    this.playerPrev.x = jump ? p.x : this.playerCur.x;
    this.playerPrev.z = jump ? p.z : this.playerCur.z;
    this.playerCur.x = p.x;
    this.playerCur.z = p.z;
  }

  private readonly emitChimneySmoke = (x: number, y: number, z: number): void => this.particles.emit('chimney', x, y, z, 1, 0.05);

  /** One simulation step. */
  step(dt: number): void {
    // Zero clipping: the strollers walk on from where play left them, not from where they were drawn apart.
    for (const root of this.strollerRoots) this.personalSpace.restore(root);
    this.time += dt;
    this.stage.rig.tickGlide(dt);
    beginMaskFrame();
    this.autopilot.update(dt);
    // The line switch holds the world still while it plays (LineTransition.holdsWorld).
    const held = this.lineTransition.holdsWorld;
    if (!held) this.journey.update(dt);
    const trainSpeed = held ? 0 : this.journey.speed;
    this.station.update(dt);
    this.stationEvents.update(dt);
    this.breaks.update();
    this.scenery.update(dt, trainSpeed);
    this.farRanges.update(this.scenery.scrolled, this.stage.rig.camera);
    if (!held) this.updateLean(dt);
    this.ambient.update(dt, trainSpeed, this.stage.rig.target, this.stage.lighting.night, this.scenery.isHiddenAt);
    this.fireflies.update(dt, trainSpeed, this.stage.lighting.night, this.stage.renderer.getPixelRatio(), this.scenery.hiddenRegion);
    this.player.update(dt);
    this.footsteps();
    this.zones.staffScale = this.gems.staffMul();
    this.zones.update(dt, [this.player, ...this.staff.members]);
    this.guests.update(dt);
    this.venues.update(dt);
    this.staff.update(dt * this.gems.staffMul());
    this.gems.update(dt);
    this.crowd.update(dt);
    this.leftovers.update(dt);
    this.pressSand(dt);
    this.train.update(dt);
    this.tiles.update(dt);
    this.cash.update(dt);
    this.cashView.update(dt);
    this.scenery.smokeChimneys(dt, this.stage.rig.target.z, this.emitChimneySmoke);
    // Zero clipping (§2F): effects keep out of the train's and the platform's solid things (checked six times a second).
    if (++this.solidTick % 10 === 1) this.solidField.refresh(this.solidGroups(), () => this.wallBoxes());
    this.particles.update(dt, trainSpeed);
    this.tweens.update(dt);
    this.guidance.update(dt);
    if (this.guidance.idle && this.data.profile.lifetimePlaySeconds > IDLE_GRACE_SECONDS) this.idleSeconds += dt;
    this.coach.update(dt);
    this.monetization.update(dt);
    this.press.update(dt);
    this.routeLine.update(dt);
    this.lineTransition.update(dt);
    this.rush.update(dt);
    this.objectives.update(dt);
    this.feedback.update(dt);
    this.save.update(dt);
    if (this.creativeMode && this.wallet.get('cash') < 5000) this.wallet.add('cash', 5000, 'creative');
    if (GOD_MODE) this.topUpGod();
    if (this.lifetimeSeconds() > 720) this.ftue('session_12min');
    this.keepPersonalSpace(dt);
  }

  /** Zero clipping (people through people): standing figures are drawn apart (`PersonalSpace`; visual only). */
  // A standing body with its arms reaches BODY_ROOM from its middle.
  private readonly strollerRoots: THREE.Object3D[] = [];
  private readonly strollerOpen = (x: number, z: number): boolean => {
    const g = this.station.view.group;
    return this.station.view.strollerFree(x - g.position.x, z - g.position.z, PLATFORM_BODY_ROOM);
  };

  // A body's own reach from the stalls (the strollers' browsing margin is wider; walkers pass closer than it).
  private readonly platformOpen = (x: number, z: number): boolean => {
    const g = this.station.view.group;
    return x > HALF_WIDTH + PLATFORM_EDGE_ROOM && this.station.view.strollerFree(x - g.position.x, z - g.position.z, PLATFORM_BODY_ROOM);
  };

  private readonly platformHard = (x: number, z: number): boolean => {
    const g = this.station.view.group;
    return x > HALF_WIDTH + HARD_ROOM && this.station.view.strollerFree(x - g.position.x, z - g.position.z, HARD_ROOM);
  };

  private keepPersonalSpace(dt: number): void {
    const list = this.spacedList;
    list.length = 0;
    const platformUp = this.station.view.group.visible && !!this.station.view.group.parent;
    const add = (view: { root: THREE.Object3D; standing: boolean } | null | undefined, fixed: boolean, carrying = false): void => {
      // Only figures standing in the world itself (aboard or on the platform, positioned in world space).
      if (!view || !view.standing || !view.root.visible || view.root.parent !== this.stage.scene) return;
      // Out on the platform the walking grid stops short of the walkway: room there is the platform's own (its shops,
      // benches and lamp posts), and never back over the train's side.
      const out = platformUp && view.root.position.x > HALF_WIDTH + 0.2;
      const reach = carrying ? CARRY_ROOM : undefined;
      list.push(out ? { root: view.root, fixed, open: this.platformOpen, hard: this.platformHard, reach } : { root: view.root, fixed, reach });
    };
    add(this.player.view, true, this.player.stack.count > 0);
    for (const m of this.staff.members) add(m.view, false, m.stack.count > 0);
    for (const g of this.guests.list) { add(g.view, false); add(g.child, false); }
    // The platform's strollers, in its own sliding space, with their own room (they walk round its shops).
    const pv = this.station.view;
    if (pv.group.visible && pv.group.parent) {
      const roots = this.strollerRoots;
      roots.length = 0;
      pv.strollersOut(roots);
      for (const root of roots) list.push({ root, fixed: false, frame: pv.group, open: this.strollerOpen, hard: this.platformHard });
    }
    const walk = this.map.walk;
    this.personalSpace.apply(list, (x, z) => walk.isWalkable(x, z), dt, (x, z) => walk.clearOfFurniture(x, z, BODY_ROOM) && walk.clearOfWalls(x, z, BODY_ROOM), (x, z) => walk.clearOfFurniture(x, z, HARD_ROOM) && walk.clearOfWalls(x, z, HARD_ROOM));
  }

  /** God mode (config/god.ts): the wallet never runs dry. */
  private topUpGod(): void {
    const w = this.wallet;
    if (w.get('cash') < GOD.cash / 2) w.add('cash', GOD.cash - w.get('cash'), 'dev');
    if (w.get('gems') < GOD.gems / 2) w.add('gems', GOD.gems - w.get('gems'), 'dev');
  }

  /** Passengers and crew sway with the train's pull and braking (the rear of the train is +z). */
  private updateLean(dt: number): void {
    if (dt <= 0) return;
    const rules = this.econ.lean;
    const accel = (this.journey.speed - this.lastTrainSpeed) / dt;
    this.lastTrainSpeed = this.journey.speed;
    const target = Math.max(-rules.max, Math.min(rules.max, accel * rules.perAccel));
    CharacterView.lean += (target - CharacterView.lean) * Math.min(1, dt * rules.sharpness);
  }

  /** `draw` false (lockstep): everything a frame does but the drawing and the overlays. */
  /**
   * `alpha` (Phase 4c): how far the frame is between the last two simulation steps; what moves is drawn that far
   * along (1 draws the last step as it is, as `simulate` does).
   */
  /** The Riviera revamp: everyone walking on a sand floor leaves footprints (world/SandPrints.ts); the sand puffs at the conductor's feet. */
  private sandEpochSeen = -1;
  private pressSand(dt: number): void {
    const prints = this.sandPrints;
    if (CarriageView.shadowEpoch !== this.sandEpochSeen) {
      this.sandEpochSeen = CarriageView.shadowEpoch;
      prints.setTrain(this.train.views.map((view, index) => ({ layout: view.layout, tier: view.tier, originZ: carriageOriginZ(index), index })));
    }
    prints.update(dt);
    if (!prints.active) return;
    const p = this.player.pos;
    if (prints.track(this.player, p.x, p.z)) this.particles.emit('sand', p.x, FLOOR_Y + 0.04, p.z, 3, 0.06);
    for (const g of this.guests.list) if (!g.inCabin) prints.track(g, g.pos.x, g.pos.z);
    for (const m of this.staff.members) prints.track(m, m.pos.x, m.pos.z);
  }

  /** Visual overhaul: the train's static shadow (Medium and up in the new look) is redrawn whenever the train changes. */
  private shadowEpochSeen = -1;
  private syncStaticShadow(): void {
    if (CarriageView.shadowEpoch === this.shadowEpochSeen) return;
    this.shadowEpochSeen = CarriageView.shadowEpoch;
    const n = this.train.types.length;
    this.stage.lighting.setTrainSpan(-LOCOMOTIVE_LENGTH - 2, carriageOriginZ(Math.max(0, n - 1)) + CARRIAGE_LENGTH + 2);
    this.stage.lighting.invalidateShadows();
  }

  /** Real lake reflections on the tiers that afford them, never in the line switch's wide shots (see `updateWideShot`). */
  private applyReflections(): void {
    this.stage.setPreRender(this.scenery.setReflections(this.wideShot ? 0 : this.stage.settings.reflections));
  }

  /**
   * Final audit (B07): the line switch's crane over the whole train saw every stretch of the lakeside at once and drew
   * up to 497 calls on High (the fill one mesh a kind a stretch, and the lake's reflection pass drawing it all again).
   * While its camera sees most of the lakeside, the fill is drawn as one mesh a kind and the lake keeps the sky's
   * reflection (Medium's water) instead of the mirror pass. Never in play: only while the director holds the camera.
   */
  private wideShot = false;
  private updateWideShot(): void {
    const rig = this.stage.rig;
    let wide = false;
    if (rig.placed) {
      rig.camera.updateMatrixWorld();
      const n = this.scenery.stretchesInView(rig.camera);
      wide = this.wideShot ? n >= WIDE_OFF : n >= WIDE_ON;
    }
    this.scenery.setWideFill(wide);
    if (wide !== this.wideShot) {
      this.wideShot = wide;
      this.applyReflections();
    }
  }

  private present(realDt: number, draw = true, alpha = 1): void {
    // Session 66 (de-slop T02): world UI (pins, bubbles, chips, tile markers) steps out while a sheet is up, so nothing
    // of the game peeks out round a card at the same weight as it; the intro hides it too (a cinematic is running).
    this.stage.rig.showWorldUi(!this.cinematic && !this.ui.sheetOpen && !this.lineTransition.running);
    // Drawn in between steps: the countryside, the platform, the carriages (the characters in `characters.sync`).
    const blend = draw && alpha < 1;
    const blended: THREE.Object3D[] = [];
    if (blend) {
      this.scenery.interpolate(alpha);
      if (this.poses.apply(this.station.view.group, alpha)) blended.push(this.station.view.group);
      for (const view of this.train.views) if (this.poses.apply(view.group, alpha)) blended.push(view.group);
    }
    const night = this.updateDayCycle();
    this.audio.setTrainSpeed(this.journey.speed / this.econ.journey.cruiseSpeed);
    this.audio.setNight(night);
    this.audio.update(realDt);
    const rig = this.stage.rig;
    // A clamp only keeps the view on the world (the train, and the platform while the doors are open).
    // Session 38b (after the ad playable): inside the train the view stays over its floor (never drifting over the lake).
    rig.clampX = this.journey.doorsOpen ? [-HALF_WIDTH, PLATFORM_X0 + PLATFORM_WIDTH - 1] : [-INNER + this.econ.camera.clampInset, INNER - this.econ.camera.clampInset];
    rig.clampZ[0] = -GANGWAY_LENGTH - LOCOMOTIVE_LENGTH + VISUALS.camera.endMargin;
    // Session 64: while the next carriage waits behind the train, the view may reach past the end to show it.
    rig.clampZ[1] = this.map.rearZ + REAR_DECK_LENGTH - VISUALS.camera.endMargin * 0.5 + (this.train.teaserWaiting ? TEASER_VIEW_REACH : 0);
    this.frameCamera(realDt);
    this.updateCinematic(realDt);
    if (VISUALS.camera.roomView) rig.setRoomView(this.roomAround(this.player.pos.x, this.player.pos.z));
    if (FIRST_PERSON) {
      this.steerFirstPerson(realDt);
      this.characters.nearCut = 0.55;
      const cam = rig.camera.position;
      const walk = this.map.playerWalk;
      // Only from inside the train: out on the platform everything the train asks for stays in sight.
      this.labelLayout.wallBetween = Math.abs(cam.x) < HALF_WIDTH ? (x, z) => Math.abs(x) < HALF_WIDTH && !walk.lineClear(cam.x, cam.z, x, z) : null;
    }
    const p = this.player.pos;
    const following = blend && p.x === this.playerCur.x && p.z === this.playerCur.z;
    rig.update(
      realDt,
      following ? this.playerPrev.x + (p.x - this.playerPrev.x) * alpha : p.x,
      following ? this.playerPrev.z + (p.z - this.playerPrev.z) * alpha : p.z,
    );
    this.scenery.present(realDt, rig.focusPoint, night, this.stage.size, rig.zoomNow);
    this.particles.setNight(night);
    // Particle sizes are tuned at one device pixel per CSS pixel: keep them the same size on sharp screens.
    this.particles.setScale(PARTICLE_SCALE * this.stage.renderer.getPixelRatio());
    this.ui.update(realDt);
    // Rebuilds in progress get a slice of every frame, never a whole frame.
    this.background.run(this.loading ? LOADING_WORK_MS : BACKGROUND_BUDGET_MS);
    // Final audit (B03): every passenger look built ahead of time, one piece a frame once play has begun.
    // Final build: under the loading screen, as many pieces as its frame budget allows (it used to start with play: a
    // piece a frame for the first ~3.5 s, up to 64 ms each with the CPU throttled 4×, just as a new player starts);
    // whatever is left after loading (a slow phone, the 6 s cap) goes on a piece a frame.
    if (this.lookWarm !== null) {
      this.lookWarm ??= warmPassengerLooks();
      do {
        if (this.lookWarm.next().done) {
          this.lookWarm = null;
          break;
        }
      } while (this.loading && frameWork.left() > 0);
    }
    if (draw) {
      this.updateWideShot();
      this.characters.sync(this.stage.rig.camera, blend ? alpha : 1);
      this.station.view.setViewer(this.stage.rig.camera.position, realDt);
      if (NEW_LOOK) this.syncStaticShadow();
      // Zero clipping (world UI): no floating label over another, under the HUD or cut by the screen's edge.
      this.labelLayout.update(this.stage.rig.camera, this.stage.width, this.stage.height, this.ui.labelObstacles?.() ?? NO_BOXES);
      this.stage.render(realDt);
      if (FIRST_PERSON) this.labelLayout.afterRender();
      this.perfOverlay?.update(realDt, () => this.perfReport());
      this.characterDebug?.update(realDt);
    }
    // The simulation goes on from where its last step left everything.
    if (blend) {
      this.scenery.uninterpolate();
      for (const object of blended) this.poses.restore(object);
    }
    if (!this.paused && !this.loading) this.trackAnalytics(realDt);
  }

  /** The live performance overlay (`?perf=1` or Developer tools). */
  setPerfOverlay(on: boolean): void {
    if (on && !this.perfOverlay) this.perfOverlay = new PerfOverlay(this.overlayRoot);
    if (!on && this.perfOverlay) {
      this.perfOverlay.remove();
      this.perfOverlay = null;
    }
  }

  get perfOverlayOn(): boolean {
    return this.perfOverlay !== null;
  }

  /**
   * Session 84 (phone performance): builds passenger looks for up to `ms` while the loading screen waits on something
   * else (the sounds rendering off the main thread), so the warm-up is done before play on a slow phone (a look left
   * over is built a piece a frame in play: 15–60 ms on a mid-range phone). Returns whether any are left.
   */
  warmLooks(ms: number): boolean {
    if (this.lookWarm === null) return false;
    this.lookWarm ??= warmPassengerLooks();
    const end = performance.now() + ms;
    while (performance.now() < end) {
      if (this.lookWarm.next().done) {
        this.lookWarm = null;
        return false;
      }
    }
    return true;
  }

  /** Everything the overlay and the soak test watch: frame time, the renderer's resources, the pools. */
  perfReport(): PerfReport {
    const frame = this.perfStats.summary();
    const info = this.stage.renderer.info;
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const people = this.characters.stats();
    const bills = this.cashView.stats();
    const particles = this.particles.stats();
    return {
      fps: frame.fps,
      avgMs: frame.avgMs,
      worstMs: frame.worstMs,
      hitches: this.perfStats.hitches,
      calls: this.stage.drawCalls,
      triangles: this.stage.triangles,
      heapMB: memory ? memory.usedJSHeapSize / 1048576 : null,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      characters: people.characters,
      parts: people.parts,
      guests: this.guests.list.length,
      staff: this.staff.members.length,
      bills: bills.bills,
      billCapacity: bills.capacity,
      particles: particles.active,
      particleCapacity: particles.capacity,
      idleSeconds: this.idleSeconds,
      playSeconds: this.lifetimeSeconds(),
    };
  }

  /**
   * Context framing: ease in on the room the conductor is in (a better look at the bed, the mess, the
   * guest), out on the platform, and out a touch with a lead while striding or quick-travelling.
   */
  private frameCamera(dt: number): void {
    // Session 38b (owner, with the ad playable: "camera placement and movement, make it exactly how it is in the ad
    // playable"): centred on the conductor (no lead, no lean over the lake), easing in a little while walking and back
    // out when standing or working, the platform a touch wider. On a wide screen it never comes closer than fits.
    const cam = this.econ.camera;
    const p = this.player;
    const v = p.velocity;
    const speed = Math.hypot(v.x, v.z);
    const aspect = this.stage.rig.camera.aspect;
    const base = aspect > cam.wideAspect ? Math.max(cam.standZoom, cam.wideZoomPerAspect * aspect) : cam.standZoom;
    const want = base * (speed > cam.walkSpeed ? cam.walkZoom : 1);
    this.camZoom += (want - this.camZoom) * Math.min(1, dt * (want < this.camZoom ? cam.zoomInRate : cam.zoomOutRate));
    this.stage.rig.setZoom(this.camZoom);
    let zoom = 1;
    if (p.pos.x > HALF_WIDTH + 0.3) zoom = cam.platformZoom;
    else if (p.travel.active && speed > 0.5) zoom = cam.travelZoom;
    let ox = 0;
    let oz = 0;
    // At Millbrook the old carriage is the star: the view leans toward it from the ticket stand.
    // The side view (session 59b): aboard, the view holds one line across the train, like a camera on a dolly.
    const railX = VISUALS.camera.railX;
    if (!Number.isNaN(railX) && p.pos.x <= HALF_WIDTH + 0.3) ox += railX - p.pos.x;
    if (p.pos.x > HALF_WIDTH + 0.3 && this.station.prologue && this.train.covered) {
      ox -= cam.prologueLean.x;
      oz += cam.prologueLean.z;
    }
    this.stage.rig.setContext(zoom, ox, oz);
  }
  /**
   * Session 58d (the MPH camera build): the open cabin or washroom the conductor is standing in, framed for the camera's
   * room view (its centre, and how wide to show it), or null in a corridor, a venue or on the platform.
   */
  private roomAround(x: number, z: number): { x: number; z: number; width: number } | null {
    const cam = VISUALS.camera;
    for (const list of [this.train.cabins, this.train.bathrooms]) {
      for (const r of list) {
        if (!r.unlocked) continue;
        const b = r.room;
        if (x <= b.x0 || x >= b.x1 || z <= b.z0 || z >= b.z1) continue;
        const width = Math.min(cam.roomMaxWidth, Math.max(cam.roomMinWidth, Math.max(b.x1 - b.x0, b.z1 - b.z0) * cam.roomWidthScale));
        return { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, width };
      }
    }
    return null;
  }
  /** The camera's eased distance factor (session 38b). */
  private camZoom = ECONOMY.camera.standZoom;
  private readonly lookDrag = { x: 0, y: 0 };
  private fpAimed = false;

  /**
   * The first-person build: the right thumb (or the turning keys) turns the view; a dash on the train map or the
   * autopilot turns it to face the way it walks.
   */
  private steerFirstPerson(dt: number): void {
    const rig = this.stage.rig;
    // The first look: toward the first thing to do (the ticket stand at Millbrook).
    const aim = this.guidance.focus;
    if (!this.fpAimed && aim && !this.loading) {
      this.fpAimed = true;
      rig.heading = Math.atan2(aim.x - this.player.pos.x, aim.z - this.player.pos.z);
    }
    const drag = this.input.takeLook(this.lookDrag);
    if (drag.x !== 0 || drag.y !== 0) rig.look(drag.x, drag.y);
    const turn = this.input.keyTurn();
    if (turn !== 0) rig.heading -= turn * FPS.keyTurn * dt;
    const auto = this.player.travel.active || this.input.override !== null;
    if (auto && !this.input.looking && turn === 0) {
      const v = this.player.velocity;
      if (Math.hypot(v.x, v.z) > 0.6) {
        rig.turnToward(Math.atan2(v.x, v.z), FPS.followTurn, dt);
        rig.settlePitch(dt);
      }
    }
  }

  private dayCycleOverride: number | null = null;

  setTimeOfDay(t: number | null): void {
    this.dayCycleOverride = t;
  }

  private updateDayCycle(): number {
    const j = this.journey;
    const legs = this.econ.journey.legsPerDayCycle;
    let fraction = 0;
    if (j.phase === 'onTheMove') fraction = (j.time / Math.max(1, j.duration)) * 0.78;
    else if (j.phase === 'arriving') fraction = 0.78 + 0.04 * (j.time / j.duration);
    else if (j.phase === 'stationStop') fraction = 0.82 + 0.14 * (j.time / j.duration);
    else fraction = 0.96 + 0.04 * (j.time / j.duration);
    // Night is the hero look: held unless the cycle is switched on (and even then, the first session stays night).
    const time = VISUALS.time;
    const holdNight = time.mode === 'night' || (time.firstSessionNight && this.data.profile.sessionCount <= 1);
    let t = this.dayCycleOverride ?? (holdNight ? NIGHT_TIME : ((j.legsCompleted + fraction) / legs + 0.08) % 1);
    // Phase 1, the route's lighting preset: the Countryside Express opens each session at golden hour and fades into the
    // blue night over its first minutes of play, the lamps on the train coming on as it darkens (`setNightAmount`).
    // The new look holds a route at a point of the day only where it says so (the Riviera's golden hour).
    const held = NEW_LOOK ? LOOK_ROUTE_TIME[ACTIVE_ROUTE.id] : undefined;
    if (this.dayCycleOverride === null && held !== undefined) t = held;
    else if (this.dayCycleOverride === null && holdNight && ACTIVE_ROUTE.lighting !== 'night') {
      const [from, to] = LIGHTING_SPAN[ACTIVE_ROUTE.lighting];
      const f = Math.min(1, this.sessionSeconds / Math.max(1, ACTIVE_ROUTE.duskSeconds));
      t = from + (to - from) * f * f * (3 - 2 * f);
    }
    // In a rock cutting the moon is hidden and the train's lamps take over.
    this.stage.lighting.darkness = this.scenery.darknessAt(this.stage.rig.focusPoint.z);
    this.stage.lighting.setTime(t);
    PlatformView.setNight(this.stage.lighting.night);
    return this.stage.lighting.night;
  }

  /** Distance walked since the last footstep, and where the conductor was last frame. */
  /**
   * Session 30 (owner: "fix the footsteps sync"): a soft footfall each time one of the conductor's feet lands in the
   * walk animation, so the sound and the steps you see are the same beat. On the platform and the bare boards of the
   * cheaper refits only (a carriage refitted to `carpetFromTier` or beyond is carpeted, and quiet).
   */
  private footsteps(): void {
    if (!this.player.view.takeFootfall()) return;
    const p = this.player.pos;
    const onPlatform = p.x > PLATFORM_X0 - 0.1;
    const index = Math.max(0, Math.min(this.train.count - 1, Math.floor(p.z / CARRIAGE_PITCH)));
    if (!onPlatform && (this.train.tiers[index] ?? 0) >= AUDIO.footsteps.carpetFromTier) return;
    this.audio.step(onPlatform ? 0.92 : 1);
  }

  /** Frames drawn and real seconds of play this session (its average frame rate, `Health:FPS`). */
  private sessionFrames = 0;
  private sessionFrameSeconds = 0;

  /** Lifetime seconds the current session started at (the forced ads' session grace). */
  private sessionStartLife = 0;

  /**
   * What a forced ad must never interrupt (owner, "Ads and tracking"): the opening (Millbrook, the first passengers'
   * tutorial, a reveal under way), the Grand Departure, a screen open, a purchase in progress.
   */
  private adBlocker(): AdBlocker | null {
    if (this.station.prologue || this.coach.tutorial || this.reveal.busy) return 'opening';
    if (this.lineTransition.running) return 'transition';
    if (this.purchases.buying) return 'purchase';
    if (this.ui.sheetOpen) return 'screenOpen';
    return null;
  }

  private setAdPlaying(playing: boolean): void {
    this.adPlaying = playing;
    this.audio.setPaused(playing);
    this.input.release();
  }

  // ─── Sessions, offline earnings, visibility ────────────────────────────────

  /**
   * Play Store compliance: a player where the GDPR applies is asked once, at the first launch, before any ad is
   * requested (the plugin holds MAX back until the answer). The card waits behind the loading screen like every
   * start-up sheet. `?consent=1` shows it anywhere (the web build: a preview, the answer goes nowhere).
   */
  private async askConsent(): Promise<void> {
    const preview = typeof location !== 'undefined' && new URLSearchParams(location.search).get('consent') === '1';
    const max = this.ads instanceof MaxAdService ? this.ads : null;
    if (!max && !preview) return;
    const state = max ? await max.consentState() : null;
    if (!preview && !state?.needed) return;
    this.ui.showConsent(state?.choice ?? '', (granted) => void max?.setConsent(granted));
  }

  private startSession(secondsAway: number, coldStart: boolean): void {
    const profile = this.data.profile;
    profile.sessionCount++;
    this.sessionSeconds = 0;
    this.sessionStartLife = this.lifetimeSeconds();
    this.monetization.newSession();
    this.analytics.log(EVENTS.sessionStart, {
      session_number: profile.sessionCount,
      lifetime_minutes: Math.floor(profile.lifetimePlaySeconds / 60),
      cold_start: coldStart,
      // A real return (a minute or more away): `Session:Return:<hours>`. A reload (recovery, the line change) is none.
      ...(secondsAway >= 60 ? { hours_away: Math.round((secondsAway / 3600) * 100) / 100 } : {}),
    });
    this.analytics.log('health_quality', { quality: this.stage.tier });
    this.sessionFrames = 0;
    this.sessionFrameSeconds = 0;
    this.save.markDirty();
    // Phase 1: a train rebuilt for the Countryside Express was paid back for the carriages that left it (save v5).
    const refund = this.data.route.migrationRefund;
    if (refund > 0) {
      this.data.route.migrationRefund = 0;
      this.analytics.log('route_migrated', { refund });
      this.tweens.delay(2.5, () => this.ui.toast(`Refund +${refund}`, 'cash'));
    }
    this.offerOfflineEarnings(secondsAway);
    this.monetization.offerAtSessionStart();
  }

  private offerOfflineEarnings(secondsAway: number): void {
    const staff = this.staff.countsByRole();
    const kioskPerMinute = this.stationPerks().kiosk ? this.econ.station.kiosk.offlinePerMinute : 0;
    const earned = offlineEarnings(secondsAway, { openCabins: this.train.openCabinCount(), staff, kioskPerMinute }, { ...this.econ.offline, capSeconds: this.gems.offlineHours() * 3600 });
    if (earned.amount <= 0) return;
    const gemCost = this.econ.gems.offlineDouble;
    this.analytics.log('offline_earnings', { amount: earned.amount, minutes: Math.round(earned.seconds / 60) });
    // §8: the return's ×2 for an ad or 30 gems (once per return: the screen offers it once).
    this.ui.showOffline(earned.amount, earned.seconds, gemCost, (choice) => this.gems.reward('offline', choice, gemCost, (got) => {
      this.wallet.add('cash', earned.amount * (got === 'none' ? 1 : 2), 'offline');
      this.audio.play('cash');
    }));
  }

  /** Grants a reward once, doubled if the player watched an ad or paid gems for it. */
  collectWithDouble(placement: string, choice: DoubleChoice, gemCost: number, grant: (multiplier: number) => void): void {
    if (choice === 'none') {
      grant(1);
      return;
    }
    void this.monetization.runRewarded(placement, choice === 'gems', gemCost, () => grant(2)).then((ok) => {
      if (!ok) grant(1);
    });
  }

  private onVisibility(): void {
    if (document.hidden) this.toBackground();
    else this.toForeground();
  }

  /** The app (or tab) is away (`toBackground` until `toForeground`). */
  inBackground = false;

  /** The app (or tab) went away: save now, end the session, pause and quiet everything. */
  toBackground(): void {
    // A restart under way writes nothing more: the save on the way out holds the time away (Recovery.ts).
    if (this.inBackground || this.reloading) return;
    // A full-screen ad (MAX opens its own activity, session 46) hides the game without the player leaving: save, but
    // keep the session going, so an ad never splits a GameAnalytics session or counts as a return.
    if (this.adPlaying) {
      this.save.saveNow();
      return;
    }
    this.inBackground = true;
    this.hiddenAt = Date.now();
    // A finger down as the app left may never get its touch end (Input.ts): let go of the stick.
    this.input.release();
    this.reportStuck();
    this.analytics.log(EVENTS.sessionEnd, {
      session_number: this.data.profile.sessionCount,
      session_seconds: Math.round(this.sessionSeconds),
      // The session's average frames a second (`Health:FPS:<tier>`).
      fps: this.sessionFrameSeconds > 5 ? Math.round(this.sessionFrames / this.sessionFrameSeconds) : 0,
      quality: this.stage.tier,
    });
    this.analytics.pause();
    this.save.saveNow();
    this.audio.setPaused(true);
    this.paused = true;
  }

  /** Back again: resume (a long time away starts a new session, with offline earnings). */
  toForeground(): void {
    if (!this.inBackground || this.reloading) return;
    const away = (Date.now() - this.hiddenAt) / 1000;
    // Session 76: a return that is not clean (a lost context, a long time away in the app) starts the page again from
    // the save written on the way out instead (Recovery.ts); the game stays paused until it goes.
    if (this.onReturn?.(away)) return;
    this.inBackground = false;
    this.input.release();
    this.analytics.resume();
    this.paused = this.ui.sheetOpen;
    this.audio.setPaused(false);
    this.lastFrame = performance.now();
    if (away >= 60) this.startSession(away, false);
  }

  /** The livery on the train: the player's Paint Shop pick, or the best one earned by reputation. */
  currentLivery(): Livery {
    // Skins off (config `switches.skins`): the train wears the livery its level earns, nothing chosen or bought.
    const chosen = this.econ.switches.skins ? LIVERIES.find((l) => l.id === this.data.cosmetics.livery) : undefined;
    if (chosen && this.liveryAvailable(chosen)) return chosen;
    return liveryFor(this.data.route.level);
  }

  liveryAvailable(livery: Livery): boolean {
    if (livery.minLevel !== undefined) return this.data.route.level >= livery.minLevel;
    return this.data.cosmetics.owned.includes(livery.id);
  }

  applyLivery(): string {
    const livery = this.currentLivery();
    setLivery(livery.body, livery.trim);
    // The service cars' letterboards wear the train's paint (fix list 5.7).
    if (this.unlocks.isUnlocked('st.nameboards')) this.train.rebuildExterior(true);
    return livery.name;
  }

  /** Paint Shop: pick a livery (null goes back to following reputation). */
  chooseLivery(id: string | null): void {
    this.data.cosmetics.livery = id;
    const name = this.applyLivery();
    this.save.markDirty();
    this.audio.play('sparkle');
    for (let i = 0; i < this.train.count; i++) this.particles.emit('sparkle', 0, FLOOR_Y + 1.2, carriageOriginZ(i) + 7, 10, 2.2);
    this.events.emit('livery.changed', { name, level: this.data.route.level });
  }

  private onLevelUp(level: number): void {
    this.setFlag(`level_${level}`);
    const earned = liveryFor(level);
    if (earned.id !== liveryFor(level - 1).id) {
      // Following reputation: repaint now. Wearing a Paint Shop pick: keep it and mention the new one.
      if (this.data.cosmetics.livery === null) {
        this.applyLivery();
        this.events.emit('livery.changed', { name: earned.name, level });
        for (let i = 0; i < this.train.count; i++) this.particles.emit('sparkle', 0, FLOOR_Y + 1.2, carriageOriginZ(i) + 7, 14, 2.2);
      } else {
        this.ui.toast('New livery', 'paint');
      }
    }
    const outfit = OUTFITS.find((o) => o.minLevel === level);
    // A newly earned outfit goes straight on (fix list 3.3: an unlock should show on the conductor at once; the
    // wardrobe can change it back).
    if (outfit && level > 1 && this.econ.switches.skins) {
      this.data.cosmetics.outfit = outfit.id;
      this.ui.toast('New outfit', 'conductor');
      this.particles.emit('sparkle', this.player.pos.x, FLOOR_Y + 1.2, this.player.pos.z, 18, 0.5);
    }
    if (!this.monetization.enabled && level === this.econ.perks.scooterLevel) {
      this.monetization.grantScooter();
      this.ui.toast('Scooter!', 'scooter');
    }
    const reward = this.progression.rewardFor(level);
    this.gems.grantFree(level);
    this.analytics.log(EVENTS.routeLevelUp, { level, time: Math.round(this.data.route.playSeconds), first: this.firstTime(`level:${level}`) });
    this.events.emit('level.up', { level });
    this.audio.play('levelup');
    this.haptics.success();
    this.particles.emit('confetti', this.player.pos.x, FLOOR_Y + 2.5, this.player.pos.z, 70, 1.2);
    if (level === 2) this.ftue('route_level_2');
    const src = this.econ.gems.sources;
    this.ui.showLevelUp(level, reward, src.levelUpGems.pay, (choice) => {
      // §5: 5 gems and the level's cash; 10 gems and double the cash for an ad; 20 gems and double the cash for 30 gems.
      this.gems.reward('levelUp', choice, src.levelUpGems.pay, (got) => {
        const k = got === 'none' ? 1 : 2;
        this.wallet.add('gems', got === 'ad' ? src.levelUpAd : got === 'gems' ? src.levelUpGems.get : src.levelUp, 'levelUp');
        this.wallet.add('cash', reward.cash * k, 'levelUp');
      });
      this.breaks.request('levelUpClosed');
    });
  }

  private wireEvents(): void {
    const e = this.events;
    // Phase 4, the Riviera's own jobs (gaMapping: Kids:Noise:<s>, Spa:Massage, Honeymoon:DND:<…>, Pool:Skim).
    e.on('venue.noise', ({ loud, seconds }) => !loud && this.analytics.log(EVENTS.kidsNoise, { seconds: Math.round(seconds) }));
    e.on('venue.massage', ({ fee }) => this.analytics.log(EVENTS.spaMassage, { fee }));
    e.on('honeymoon.dnd', ({ respected }) => this.analytics.log(EVENTS.honeymoonDnd, { respected }));
    e.on('venue.skimmed', () => this.analytics.log(EVENTS.poolSkim, { count: 1 }));
    // The funnel's beats that are not the game's own ftue steps (analytics only).
    e.on('carriage.opened', () => this.funnel('carriage_opened'));
    e.on('request.fulfilled', ({ byPlayer }) => byPlayer && this.funnel('first_served'));
    e.on('journey.phase', ({ phase, previous }) => phase === 'departing' && previous === 'stationStop' && this.funnel('first_departure'));
    e.on('unlock.completed', ({ id }) => id !== 'c0.open' && this.funnel('first_purchase'));
    e.on('guest.checkedIn', () => this.ftue('first_checkin'));
    e.on('cash.collected', () => this.ftue('first_cash'));
    e.on('unlock.completed', () => this.ftue('first_unlock'));
    e.on('cabin.cleaned', () => this.ftue('first_clean'));
    e.on('staff.hired', ({ role }) => {
      this.ftue('first_hire');
      if (role === 'porter') this.ftue('porter_hired');
    });
    e.on('carriage.coupled', ({ index, type }) => {
      this.characters.reserveFor(Math.min(MAX_CARRIAGES, this.train.count + 1));
      this.ftue('first_carriage');
      if (this.train.count >= 3) this.ftue('second_carriage');
      this.analytics.log(EVENTS.carriageCoupled, {
        index, type, count: this.train.count, time: Math.round(this.data.route.playSeconds),
        first_count: this.firstTime(`train:${this.train.count}`), first_type: this.firstTime(`coupled:${type}`),
      });
      this.scenerySpanChanged();
      this.tiles.refresh();
      this.save.saveNow();
    });
    // Phase 1: each carriage's refit tiers 1–3 (the passenger carriages' Repair is their "Repaired" step, not a tier).
    e.on('carriage.refurbished', ({ type, tier }) => {
      const step = refitStep(type as CarriageType, tier);
      if (step > 0 && this.firstTime(`tier:${type}:${step}`)) this.analytics.log('carriage_tier', { type, step, time: Math.round(this.data.route.playSeconds) });
    });
    e.on('currency.changed', () => undefined);
    // The flow moves on with the ride (the first fare collected, a stop behind the train): what is on show follows.
    e.on('ftue.step', ({ step }) => step === 'first_cash' && this.tiles.refresh());
    e.on('journey.phase', () => this.tiles.refresh());
    // Session 33: the Open carriage tile appears once the last Millbrook ticket is sold.
    e.on('guest.boarded', () => this.station.prologue && this.tiles.refresh());
  }

  /**
   * Phase 1: true the first time an analytics milestone is reached on this save (and remembers it), false after, so no
   * milestone is ever sent twice (an older train rebuilt by the v5 migration has the ones it had reached seeded).
   */
  private firstTime(name: string): boolean {
    // Phase 4: each route has its own milestones (Route 1's keep their unprefixed names, seeded by the v5 migration).
    const key = ACTIVE_ROUTE === ROUTES[0] ? name : `${ACTIVE_ROUTE.id}:${name}`;
    const sent = this.data.profile.gaSent;
    if (sent[key]) return false;
    sent[key] = true;
    this.save.markDirty();
    return true;
  }

  applySettings(): void {
    const s = this.data.settings;
    this.audio.setEnabled(s.sound, s.music);
    this.audio.setVolume(s.sfxVolume);
    this.haptics.enabled = s.haptics;
    log.setVerbose(s.devTools);
    this.stage.checkShaderErrors = s.devTools;
  }

  /** A brand-new player gets the intro; anyone returning goes straight back to their train. */
  get isBrandNew(): boolean {
    return this.data.route.stopsCompleted === 0 && this.lifetimeSeconds() < 2;
  }

  private cinematic: { index: number; t: number; done: () => void } | null = null;

  /**
   * The intro (config/coach.ts INTRO_BEATS): the camera opens on the locomotive at Millbrook, glides into
   * the lobby, settles on the desk, one caption per beat. The game stays paused until it ends (or is
   * skipped), so the first minute of play is untouched.
   */
  playIntro(done: () => void): void {
    // Skipped before it could start (tools and tests skip it while the shaders are still compiling).
    if (this.introSkipped) {
      done();
      return;
    }
    this.paused = true;
    this.cinematic = { index: -1, t: 0, done };
    this.stage.rig.showWorldUi(false);
    this.audio.play('whistle');
  }

  skipIntro(): void {
    if (!this.cinematic) {
      this.introSkipped = true;
      return;
    }
    this.finishIntro();
  }

  private introSkipped = false;

  /** Tools and tests skip the intro before the game has even started: the loading screen then gets out of their way. */
  get skippedEarly(): boolean {
    return this.introSkipped;
  }

  get inIntro(): boolean {
    return this.cinematic !== null;
  }

  private finishIntro(): void {
    const c = this.cinematic;
    if (!c) return;
    this.cinematic = null;
    this.stage.rig.showWorldUi(true);
    this.ui.showCaption(null);
    // Back to the conductor with a short glide, then play.
    this.stage.rig.focusOn(new THREE.Vector3(this.player.pos.x, 0, this.player.pos.z), 0.01, 1);
    this.paused = false;
    c.done();
  }

  private updateCinematic(realDt: number): void {
    const c = this.cinematic;
    if (!c) return;
    c.t += realDt;
    const beat = INTRO_BEATS[c.index];
    if (beat && c.t < beat.seconds) return;
    c.index++;
    c.t = 0;
    const next = INTRO_BEATS[c.index];
    if (!next) {
      this.finishIntro();
      return;
    }
    // Session 23: the engine at Millbrook, then the old carriage under its canvas, then the ticket stand and its queue.
    const target = next.focus === 'locomotive'
      ? new THREE.Vector3(1.6, 0, -4.2)
      : next.focus === 'lobby'
        ? new THREE.Vector3(0.6, 0, 8.0)
        : new THREE.Vector3(PLATFORM.window.x + 0.9, 0, PLATFORM.window.z + 0.4);
    this.stage.rig.focusOn(target, next.seconds + 0.6, next.zoom, 1.5);
    this.ui.showCaption({ kicker: next.kicker, text: next.text });
  }

  /** Train map tap: dash to what that carriage needs, or to its middle. */
  travelToCarriage(index: number): void {
    this.coach.learn('map');
    if (index < 0 || index >= this.train.count) return;
    this.player.travelTo(this.needs.destination(index));
    this.setFlag('coach_map');
  }

  // ─── Dev tools ──────────────────────────────────────────────────────────────

  /** Buys the next level of a conductor track with gems (the shop's Conductor tab and the autopilot). */
  buyConductorUpgrade(key: 'speed' | 'capacity' | 'fareBonus'): boolean {
    return this.gems.buyConductor(key);
  }

  setAutopilot(on: boolean): void {
    this.autopilot.enabled = on;
    if (!on) this.input.override = null;
  }

  /**
   * Runs the simulation without rendering (pacing tests). Rewarded offers and modals are auto-dismissed by
   * the caller. Returns the simulated seconds actually run.
   */
  /** Recording tools (the walkthrough capture): one frame of `dt` seconds, stepped and drawn, with the page in lockstep. */
  captureFrame(dt: number): void {
    this.frame(dt);
  }

  simulate(seconds: number, dt = SIM_STEP): number {
    const steps = Math.round(seconds / dt);
    for (let i = 0; i < steps; i++) {
      frameWork.begin(FRAME_WORK_MS);
      this.step(dt);
      this.background.run(BACKGROUND_BUDGET_MS);
      this.data.profile.lifetimePlaySeconds += dt;
      this.data.route.playSeconds += dt;
      if (this.lockstep) this.present(dt, false);
    }
    return steps * dt;
  }

  devSkipToStation(): void {
    this.journey.skipToArrival();
  }

  devCompleteNextTile(): void {
    const next = this.tiles.cheapest();
    if (!next) return;
    this.wallet.add('cash', this.unlocks.remaining(next.def.id), 'dev');
  }

  devAddStars(amount: number): void {
    this.addStars(amount, 'dev');
  }

  private saveStorage!: BrowserSaveStorage;

  resetProgress(): void {
    // The old game's floor cash must not be written into the fresh save (the reload saves on its way out).
    this.save.beforeWrite = null;
    // Session 64 (owner: "start over doesn't start over from the very beginning… confused between debug menu and start
    // over"): starting over is always the player's own game from its first minute: the debug jump is cleared (it
    // rebuilt its own save on every load), the real save (not the jump's or a test route's) is written fresh on the
    // first route of the line (a Riviera save used to start over on the Riviera), and the address loses `?jump=` and
    // `?route=`, which would open the test saves again.
    this.save.reset();
    this.save.data.route.id = ROUTES[0].id;
    this.save.saveNow();
    if (SAVE_KEY !== REAL_SAVE_KEY) {
      const real = new SaveSystem(this.saveStorage, { key: REAL_SAVE_KEY, now: () => Date.now(), newId: () => this.data.profile.installId });
      real.load();
      real.reset();
      real.data.route.id = ROUTES[0].id;
      real.saveNow();
    }
    try {
      localStorage.removeItem(DEBUG_JUMP_KEY);
      sessionStorage.removeItem('nightexpress.routeReload');
    } catch {
      // Without storage nothing outlives the reload anyway.
    }
    const url = new URL(location.href);
    url.searchParams.delete('jump');
    url.searchParams.delete('route');
    if (url.href === location.href) location.reload();
    else location.replace(url.href);
  }

  get catalogue(): typeof CARRIAGE_CATALOGUE {
    return CARRIAGE_CATALOGUE;
  }
}

/** Phase 4: thrown from the constructor when the page must load again on the save's route (main.ts reloads). */
export class RouteReload extends Error {
  constructor() {
    super('Night Express: reloading on the save\'s route');
  }
}

/** Reloads at most once per page session for a route (a save that keeps disagreeing must never loop). */
function reloadOnceFor(routeId: string): boolean {
  try {
    const key = 'nightexpress.routeReload';
    if (sessionStorage.getItem(key) === routeId) return false;
    sessionStorage.setItem(key, routeId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Phase 4, debug (`?route=<id>` on a fresh save): the route starts as it would after finishing the one before it on
 * an average run: the tutorial and the opening behind the player, the train named, and the conductor's upgrades an
 * average Route 1 finish owned (on the gem conductor).
 */
function seedRouteStart(data: SaveData): void {
  const flags = data.profile.flags;
  for (const f of ['openingSeen', 'first_upgrade_pan', 'firstStationDone', 'firstCabinCleaned']) flags[f] = true;
  // A player who finished a route has long since collected a fare: no first-passengers tutorial (Coach, `tut_v32`).
  data.profile.ftue.first_cash ??= 1;
  for (const step of ['walk', 'tickets', 'cash', 'tile', 'key', 'room', 'serve', 'tip', 'key2', 'serve2', 'tip2']) flags[`coach_${step}`] = true;
  // What an average Route 1 finish owned (three old levels of speed and carry, two of fares), on the gem conductor.
  data.conductor = { speed: 8, capacity: 7, fareBonus: 4 };
  data.press.trainName ??= 'The Night Owl';
  data.completedRoutes = ROUTES.slice(0, Math.max(0, ROUTES.findIndex((r) => r.id === data.route.id))).map((r) => r.id);
}

/**
 * Phase 1, the debug jump (`?jump=N:T[:s]`, config/debugJump.ts): the save rebuilt as the route's first N carriages,
 * every room, washroom and seat open, each carriage at lifecycle tier T (0 Broken, 1–3 its refit tiers; a passenger
 * carriage's Repair comes with tier 1), optionally every helper hired; the opening and the tutorial behind it.
 */
function applyDebugJump(data: SaveData, jump: DebugJump): void {
  const carriages = CARRIAGE_ORDER.slice(0, Math.min(jump.carriages, CARRIAGE_ORDER.length));
  const defs = buildUnlocks(carriages);
  const unlocked = ['c0.open'];
  const staff: Record<string, { level: number }> = {};
  for (const d of defs) {
    if (d.kind === 'couple') {
      if (d.carriage < carriages.length) unlocked.push(d.id);
      continue;
    }
    if (d.carriage < 0) continue;
    const type = carriages[d.carriage];
    if (d.kind === 'cabin' || d.kind === 'bathroom' || d.kind === 'seat') unlocked.push(d.id);
    if (d.kind === 'refurb') {
      const step = refitStep(type, d.tier ?? 1);
      if (jump.tier > 0 && step <= jump.tier) unlocked.push(d.id);
    }
    if (jump.staffed && d.kind === 'hire' && d.role) {
      unlocked.push(d.id);
      staff[`${d.role}_${d.carriage}`] = { level: 1 };
    }
  }
  const route = data.route;
  route.id = ACTIVE_ROUTE.id;
  route.carriages = carriages;
  route.unlocked = unlocked;
  route.partial = {};
  route.level = Math.max(route.level, 8);
  route.stars = Math.max(route.stars, 4000);
  route.stopsCompleted = Math.max(route.stopsCompleted, 3);
  route.legsCompleted = Math.max(route.legsCompleted, 3);
  data.staff = staff;
  data.wallet.cash = Math.max(data.wallet.cash, 5000);
  data.press.trainName ??= 'The Night Owl';
  data.profile.lifetimePlaySeconds = Math.max(data.profile.lifetimePlaySeconds, 900);
  data.profile.flags.openingSeen = true;
  data.profile.gaSent = {};
  if (jump.end) endOfTheLine(data);
}

/**
 * The end of the line: the ride to the grand station is this short (owner, 1 Dec: "keep it simple": the switch a few
 * seconds after loading, not after a minute and a half of play into the last level).
 */
const END_LEG_SECONDS = 6;

/**
 * The end-of-the-line jump (`?jump=end`, config/debugJump.ts; the Debug sheet's "Play the line switch"): the whole train
 * at the route's last level, the tease up and the Grand Departure not yet seen, a short ride from the grand station,
 * so the real sequence plays as it would for a player who got there: the hero shot, the front page, the ticket, the
 * lever, the depot, the tunnel and the next line.
 */
function endOfTheLine(data: SaveData): void {
  const thresholds = ECONOMY.progression.levelThresholds;
  const last = thresholds.length;
  const route = data.route;
  route.level = last;
  route.stars = Math.max(route.stars, thresholds[last - 1]);
  route.stopsCompleted = Math.max(route.stopsCompleted, 12);
  route.legsCompleted = Math.max(route.legsCompleted, 12);
  data.wallet.cash = Math.max(data.wallet.cash, 6400);
  data.wallet.gems = Math.max(data.wallet.gems, 40);
  const flags = data.profile.flags;
  flags.coach_done = true;
  for (const key of [`grand_${ACTIVE_ROUTE.id}`, `route_done_${ACTIVE_ROUTE.id}`, 'transition_seen']) delete flags[key];
}
