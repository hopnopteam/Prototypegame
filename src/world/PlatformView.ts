import * as THREE from 'three';
import { FLOOR_Y } from './CarriageView';
import { buildLampPost, LAMP_HEIGHT } from './LampPost';
import { WET_MAX_LAMPS, wetDeck, wetDeckMaterial } from './WetDeck';
import { compactGeometry, weldSteps, GeoBuilder, mergePlanes, splitAlongZ } from './geo';
import { carriageOriginZ, DOOR_Z0, DOOR_Z1, LOCOMOTIVE_LENGTH, PLATFORM_WIDTH, PLATFORM_X0 } from './layout';
import { STATION_UPGRADES } from '../config/content';
import { ACTIVE_ROUTE } from '../config/routes';
/**
 * Final audit (B04, B07): the length (m) the platform's merged meshes are cut into, so off-screen lengths are not drawn
 * (a busy stop drew 346k triangles in one piece, 197k in these).
 */
const PLATFORM_PIECE = 20;
/** The new look's night station dressing (wet flags, lamp pools) is for the routes held at night. */
const NIGHT_STATION = ACTIVE_ROUTE.id !== 'riviera';
import { BAYS, PLATFORM } from './platformLayout';
import { ADD_GLOW, GLOW_OUTPUT, glowTexture, MATERIALS, PATTERN } from './materials';
import { NEW_LOOK, WET_STONE } from '../config/look';
import { VISUALS } from '../config/visuals';
import { PALETTE } from './palette';
import { key, modelEntry, type Recolor } from './models/library';
import { CharacterView, type CharacterAction, type CharacterLook } from './CharacterView';
import { headlineTexture, posterTexture, signTexture } from './sprites';
import { Strollers } from './Strollers';
import { buildBookingOffice, buildFruitBarrow, buildShops, buildStationLife, buildTrainWorks, WORKS_SIGN_OUT, WORKS_SIGN_Y, type Shop } from './StationShops';
import type { Rect } from '../core/types';
import type { LampAnchor } from './Lighting';

/** Marketing bought at the station workshop that shows on every platform. */
export interface MarketingState {
  posters: boolean;
  band: boolean;
  /** Session 55: the Billboards upgrade's board in the advertising bay. */
  billboard?: boolean;
}

const POSTER_W = 1.0;
const POSTER_H = 1.25;
/** Session 55: the posters stand in the advertising bay against the back railing (`BAYS.adverts`). */
const POSTER_X = PLATFORM_X0 + 6.85;
const POSTER_ZS = [BAYS.adverts[0] + 0.7, BAYS.adverts[0] + 2.0];
/**
 * Session 55: the Billboards upgrade's board in the same bay, and the band beyond it. Session 56 (owner: "when you
 * stand on the upgrade with the band, it is hidden behind a board"): posters, board and band from the far end of the
 * bay toward the camera, and the bay's tile last, nearest the camera, so nothing stands in front of it.
 */
const BILLBOARD = { x: PLATFORM_X0 + 6.65, z: BAYS.adverts[0] + 3.3, w: 1.7, h: 1.05 };
const BAND_LOOK: CharacterLook = { body: '#C0485C', accent: '#E2B04A', skin: '#F1C7A6', hair: '#4A3428', pants: '#F4EEE2', hat: 'pillbox', hatColor: '#C0485C', bandColor: '#E2B04A', arms: true };
const BAND_SKIN = ['#F1C7A6', '#C98E66', '#8D5A3C'];
/** Where the band stands (by the way in from the station, clear of the queue and the walkway) and what each one plays. */
const BAND: { x: number; z: number; instrument: 'tuba' | 'drum' | 'trumpet' }[] = [
  { x: PLATFORM_X0 + 5.75, z: BAYS.adverts[1] - 2.3, instrument: 'trumpet' },
  { x: PLATFORM_X0 + 6.85, z: BAYS.adverts[1] - 2.9, instrument: 'tuba' },
  { x: PLATFORM_X0 + 6.85, z: BAYS.adverts[1] - 1.8, instrument: 'drum' },
];
const BEAT_SECONDS = 0.5;
/** The station master stands by the front of the train and waves the green flag at departure. */
const MASTER_POS = PLATFORM.master;
const MASTER_LOOK: CharacterLook = { body: '#2F3E5C', accent: '#E2B04A', skin: '#E8B894', hair: '#8A8A8A', pants: '#2A3248', hat: 'conductor', hatColor: '#2F3E5C', bandColor: '#C0485C', arms: true, moustache: true };
/**
 * Pigeons perched on the back railing (session 18: a lived-in station; session 23: the canopy roof they sat on is
 * gone): they shuffle and peck, and take off when the train leaves. Where along the platform they sit (z).
 */
const PIGEON_SPOTS = [-9.6, -9.0, 9.4, 10.1, 11.2, 12.0];
/** Half the width of the way in from the station (an opening in the back railing). */
const GATE_HALF = 0.9;
/** Lamp posts along the back railing, this far apart. */
const LAMP_STEP = 6;
/** The name board's posts stand this far either side of the way in. */
const SIGN_POST_HALF = 1.25;
/** The kiosk's vendor, behind the counter. */
const VENDOR_LOOK: CharacterLook = { body: '#3F7A5E', accent: '#F4EEE2', skin: '#E8B894', hair: '#5B3A29', pants: '#2F3A33', hat: 'cap', hatColor: '#3F7A5E', arms: true };
/** Phase 2: the station boy who restocks the train (a cap and a russet waistcoat), the second gate's clerk, the kiosk's keeper. */
const HELPER_LOOK: CharacterLook = { body: '#B5562F', accent: '#F4EEE2', skin: '#F0C7A0', hair: '#7A4A2A', pants: '#4A3A30', hat: 'cap', hatColor: '#2F3E5C', arms: true };
const CLERK_LOOK: CharacterLook = { body: '#2F3E5C', accent: '#F4EEE2', skin: '#C98E6A', hair: '#2A2420', pants: '#2A3248', hat: 'cap', hatColor: '#2F3E5C', bandColor: '#E2B04A', arms: true };
const KEEPER_LOOK: CharacterLook = { body: '#F4EEE2', accent: '#C0485C', skin: '#E8B894', hair: '#A0522D', pants: '#5B4A3A', hat: 'none', arms: true };
/** Lobby door's centre (the first ticket stand is laid out against it; the second gate copies it at its own door). */
const LOBBY_DOOR_Z = (DOOR_Z0 + DOOR_Z1) / 2;
const PIGEON_FLY_SECONDS = 3.2;

/**
 * Townsfolk (session 23, owner: "don't make the world feel lifeless"): people who are not travelling. Two have come
 * to see someone off and stand by the railing ahead of the kiosk; two more sit on the first bench behind the train
 * (when the platform is long enough to have one). They look about, read, chat and take calls, and wave the train
 * off when the flag goes up. Out of everyone's way, and purely for show.
 */
interface Townsperson { view: CharacterView; idles: CharacterAction[]; act: CharacterAction; left: number; next: number; seated: boolean }
const TOWNSFOLK: { look: CharacterLook; seated: boolean; idles: CharacterAction[] }[] = [
  { look: { body: '#B5543A', accent: '#F2E3C6', skin: '#C98E68', hair: '#1D1616', pants: '#3A2E2A', hat: 'none', longHair: true }, seated: false, idles: ['look', 'chat', 'watch'] },
  { look: { body: '#4F6E8C', accent: '#E8D29A', skin: '#F1C7A5', hair: '#8C5A32', pants: '#2E3442', hat: 'boater', glasses: true }, seated: false, idles: ['chat', 'look', 'phone'] },
  { look: { body: '#7A6A9A', accent: '#F4EEE2', skin: '#EDBE9A', hair: '#E6E6E6', pants: '#3A3440', hat: 'none', glasses: true }, seated: true, idles: ['read', 'read', 'look'] },
  { look: { body: '#6B8F5E', accent: '#F2C94C', skin: '#A86E4E', hair: '#3A2418', pants: '#33402E', hat: 'cap', hatColor: '#3F5A3A' }, seated: true, idles: ['look', 'phone', 'yawn'] },
];
/** Where the two seeing someone off stand: by the back railing between the kiosk and the way in. */
const SEEING_OFF = [{ x: PLATFORM_X0 + 5.7, z: -10.4, facing: -Math.PI / 2 - 0.5 }, { x: PLATFORM_X0 + 5.25, z: -10.95, facing: -Math.PI / 2 + 0.35 }];
/** Phase 2: half the footprint a lamp post, a planter tub and a standing person take on the deck. */
const LAMP_FOOT = 0.16;
const PLANTER_FOOT = 0.36;
const PERSON_FOOT = 0.22;
/** Zero clipping: how far the two seeing someone off are drawn apart from their spots (each way). */
const SEEING_OFF_APART = 0.18;
/**
 * Session 56 (owner: "a shop, you stand on it, and it gives you train upgrades… it shows up on the train"): the Train
 * Works, a coachbuilder's workbench against the railing in the Smarten the Train bay, its tile in front of it.
 */
/** Session 65: the Train Works board's width (its letters as big as the Tickets board's). */
const WORKS_SIGN_WIDTH = 1.2;
const WORKS_Z = (BAYS.smarten[0] + BAYS.smarten[1]) / 2;
/**
 * Session 58 (owner: "make sure the train works… actually looks nice and does not look deformed… the name plate being
 * weirdly placed"): a workshop like the parcels office, its counter's rect here (`buildTrainWorks` in StationShops).
 */
const WORKS: Rect = { x0: PLATFORM_X0 + 6.65, z0: WORKS_Z - 0.75, x1: PLATFORM_X0 + 7.2, z1: WORKS_Z + 0.75 };
const PAINTER_LOOK: CharacterLook = { body: '#EDE6D6', accent: '#3F6E5A', skin: '#D9A07A', hair: '#5A3A24', pants: '#EDE6D6', hat: 'cap', hatColor: '#3F6E5A', arms: true };
const PAINTER_POS = { x: PLATFORM_X0 + 7.42, z: WORKS_Z };
/**
 * Zero clipping: how far a tended person stands clear of their counter's front (metres: a figure's chest and idle hands
 * reach about 0.3 m ahead of its centre), the heights the counter is measured between (knee to head), half the width
 * they look along, and the most they are moved back.
 */
const TENDED_REACH = 0.34;
const TENDED_LOW = 0.15;
const TENDED_HIGH = 1.75;
const TENDED_HALF = 0.32;
const TENDED_MAX_SHIFT = 0.3;
/** A seated townsperson's root above the floor (resting on a bench seat). */
const BENCH_SIT_Y = 0.285;

/** A pigeon about 0.3 m long, facing -z (session 55: Tiny Treats' park bird in pigeon greys). */
function pigeonGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const e = modelEntry('bird');
  const sc = 0.2 / (e.max[1] - e.min[1]);
  b.model('bird', 0, 0, 0, Math.PI, sc, sc, sc, {
    recolor: [{ hue: [35, 60], sat: [0.4, 1], ref: '#FEC143', to: '#A9B0BC' }, { hue: [0, 30], sat: [0.5, 1], ref: '#D54E22', to: '#5E8A7E' }],
    shade: 0.95,
  });
  return b.build();
}

/** The newsstand, against the back railing ahead of the waiting bench: today's Rail Gazette headline on a board. */
const KIOSK_POS = PLATFORM.kiosk;

/**
 * The station platform on the right of the train: a tiled deck, the ticket stand and its queue ahead of the
 * lobby door, the luggage barrow behind it, lamp posts and benches along the back railing, and the station house
 * ahead of the train where travellers come in (layout: platformLayout.ts). Built in local coordinates that equal
 * world coordinates when the train is stopped (z offset 0); the game slides it along z as the train arrives and
 * departs.
 */
/** De-Slop B5: the warm pool under each platform lamp (radius in metres, colour at full night). */
/** The ticket counter's height (Tiny Treats' counter, scaled to it). */
const COUNTER_TOP = 0.98;
/**
 * The banker's lamp on the ticket counter (owner, 1 Dec: its light was "way too harsh and weird"; it had a tall lamp post's
 * 2.6 m reflection streak and wide pool). Its light now falls where a shaded desk lamp's would: a warm patch on the counter
 * top under the shade and a small soft pool on the flags round the stand, both fading with the night like the wet sheen.
 */
const DESK_LAMP = {
  x: (): number => (PLATFORM.counter.x0 + PLATFORM.counter.x1) / 2 - 0.12,
  z: (): number => PLATFORM.counter.z1 - 0.2,
  /** The baked light's share and reach (a lamp post is 1 and 3.4 m). */
  bake: 0.22,
  bakeRadius: 1.7,
  /** The soft pool on the flags: its radius and its warm colour. */
  poolRadius: 1.05,
  poolColor: new THREE.Color('#FF9A52').multiplyScalar(0.34),
  /** The lit patch on the counter top: how far it reaches from the lamp, and its colour. */
  topReach: 0.5,
  topColor: new THREE.Color('#FFB066').multiplyScalar(0.28),
  /** The shade: amber glass lit from inside, its glow under the bloom threshold (the old shade flared into a white blot). */
  shade: '#E39A52',
  shadeGlow: 0.34,
};
const LAMP_POOL_RADIUS = 2.2;
const LAMP_POOL_COLOR = new THREE.Color('#FFB46A').multiplyScalar(0.42);
const LAMP_POOL_MATERIAL = new THREE.MeshBasicMaterial({
  map: glowTexture(64, 64, 32, 32, 0, 32, [[0, 1], [0.35, 0.7], [0.7, 0.25], [1, 0]]),
  color: LAMP_POOL_COLOR.clone(),
  ...ADD_GLOW,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});
export class PlatformView {
  readonly group = new THREE.Group();
  private readonly signMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  private staticMesh: THREE.Object3D | null = null;
  private houseMesh: THREE.Object3D | null = null;
  private readonly bags: THREE.Mesh;
  private readonly bagEnds: number[];
  private bagCount = -1;
  private readonly vendorView: CharacterView;
  private propsMesh: THREE.Object3D | null = null;
  private deckMesh: THREE.Object3D | null = null;
  private lampMesh: THREE.Object3D | null = null;
  /** Visual overhaul: each lamp's reflection on the wet flags, a soft streak running toward the camera. */
  private wetMesh: THREE.Mesh | null = null;

  /**
   * Wet stone (owner, 1 Dec: "the lamp reflection… looks static… strict movement and pattern… something natural that
   * flows on the floor very lightly… the station road… too flat"). One plane over the deck with a shader of its own
   * (`wetDeckMaterial`): puddles that lie still on the flags, and in them each lamp's reflection where a mirror would
   * put it for the camera (stretched toward the viewer, sharp in standing water, smeared on damp stone), drifting a
   * little as slow ripples cross the water; soft warm pools round the lamps' feet; the night sky's cool sheen in the
   * puddles, which are a shade darker than the stone round them. Drawn once, compiled at the warm-up.
   */
  private buildWetDeck(): void {
    if (this.wetMesh) {
      this.group.remove(this.wetMesh);
      this.wetMesh.geometry.dispose();
      this.wetMesh = null;
    }
    const span = this.deckSpan;
    if (!span) return;
    const material = wetDeckMaterial();
    const lamps = material.uniforms.uLamps.value as THREE.Vector4[];
    const heads = this.lampHeads.slice(0, WET_MAX_LAMPS);
    heads.forEach((h, i) => lamps[i].set(h.x, LAMP_HEIGHT.tall - 0.15, h.z, 1));
    material.uniforms.uCount.value = heads.length;
    const g = new THREE.PlaneGeometry(span.x1 - span.x0, span.z1 - span.z0);
    g.rotateX(-Math.PI / 2);
    g.translate((span.x0 + span.x1) / 2, FLOOR_Y + 0.004, (span.z0 + span.z1) / 2);
    this.wetMesh = new THREE.Mesh(g, material);
    this.wetMesh.renderOrder = 1;
    this.wetMesh.userData.noAudit = true;
    this.group.add(this.wetMesh);
  }

  /** The wet deck's view of things this frame: the camera (in the platform's own space) and the clock. */
  setViewer(camera: THREE.Vector3, dt: number): void {
    const m = wetDeck();
    if (!m || !this.wetMesh) return;
    m.uniforms.uTime.value += dt;
    m.uniforms.uLinear.value = GLOW_OUTPUT.direct ? 0 : 1;
    m.uniforms.uCam.value.set(camera.x - this.group.position.x, camera.y - this.group.position.y - FLOOR_Y, camera.z - this.group.position.z);
  }
  private lampHeads: { x: number; z: number }[] = [];
  private deckSpan: { x0: number; x1: number; z0: number; z1: number } | null = null;
  private deskMeshes: THREE.Mesh[] = [];
  private static deskPool: THREE.MeshBasicMaterial | undefined;
  private static deskTop: THREE.MeshBasicMaterial | undefined;

  /**
   * The desk lamp's light (`DESK_LAMP`): a warm patch on the counter top, brightest under the shade and stopping at the
   * counter's edges, and a small soft pool on the flags round the stand. Added glows like the wet sheen (the same shader).
   */
  private buildDeskLight(a: LampAnchor | undefined): void {
    for (const m of this.deskMeshes) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.deskMeshes.length = 0;
    if (!a) return;
    const glow = (color: THREE.Color): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ map: streakMap(), color: color.clone().multiplyScalar(PlatformView.wetNight), ...ADD_GLOW, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const pool = (PlatformView.deskPool ??= glow(DESK_LAMP.poolColor));
    const top = (PlatformView.deskTop ??= glow(DESK_LAMP.topColor));
    /** A flat rectangle at height y whose texture is the pool's gradient centred on the lamp, `reach` to its edge. */
    const patch = (x0: number, x1: number, z0: number, z1: number, y: number, reach: number): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      const u = (x: number): number => 0.5 + ((x - a.x) / (2 * reach) + 0.5) * 0.5;
      const v = (z: number): number => (z - a.z) / (2 * reach) + 0.5;
      g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([u(x0), v(z0), u(x1), v(z0), u(x1), v(z1), u(x0), v(z1)], 2));
      g.setIndex([0, 2, 1, 0, 3, 2]);
      return g;
    };
    const R = DESK_LAMP.poolRadius;
    const c = PLATFORM.counter;
    const T = DESK_LAMP.topReach;
    const parts: [THREE.BufferGeometry, THREE.MeshBasicMaterial][] = [
      [patch(a.x - R, a.x + R, a.z - R, a.z + R, FLOOR_Y + 0.0105, R), pool],
      // The counter top, inset a little from its edges so nothing hangs in the air.
      [patch(c.x0 + 0.03, c.x1 - 0.03, Math.max(c.z0 + 0.03, a.z - T), Math.min(c.z1 - 0.03, a.z + T), FLOOR_Y + COUNTER_TOP + 0.004, T), top],
    ];
    for (const [geometry, material] of parts) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = 1;
      mesh.userData.object = 'platform:deskLamp~glow';
      this.deskMeshes.push(mesh);
      this.group.add(mesh);
    }
  }
  /** How much of the wet sheen shows (follows the night, `setNight`): at full night it is the original look. */
  private static wetNight = 1;
  private vendor: THREE.Group | null = null;
  private posters: THREE.Group | null = null;
  /** The Grand Departure's tease: a "Coming soon" poster board by the station house. */
  private comingSoon: THREE.Group | null = null;

  /** Puts up (or, with null, takes down) the next line's "Coming soon" poster on the platform. */
  setComingSoon(text: string | null): void {
    if (this.comingSoon) {
      this.group.remove(this.comingSoon);
      this.comingSoon.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        const mat = m.material as THREE.MeshBasicMaterial;
        mat.map?.dispose();
        mat.dispose();
      });
      this.comingSoon = null;
    }
    if (!text) return;
    const g = new THREE.Group();
    g.userData.object = 'platform:comingSoon';
    const post = new THREE.MeshLambertMaterial({ color: '#2C3A4E' });
    for (const dz of [-0.62, 0.62]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.7, 0.08), post);
      leg.position.set(0, 0.85, dz);
      g.add(leg);
    }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.0), new THREE.MeshBasicMaterial({ map: signTexture(text, '#1E5E7A', '#FFE7B0', 384, 256) }));
    face.rotation.y = Math.PI / 2;
    face.position.set(0.05, 1.3, 0);
    g.add(face);
    g.position.set(PLATFORM.sign.x - 1.6, 0, PLATFORM.sign.z + 1.2);
    this.comingSoon = g;
    this.group.add(g);
  }
  private readonly posterMaterial = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  private posterKey = '';
  private readonly band: CharacterView[] = [];
  private readonly pigeons = new THREE.InstancedMesh(pigeonGeometry(), MATERIALS.solid, PIGEON_SPOTS.length);
  /** Each pigeon's perch (x, y, z), heading, peck timer and, once flying, how long it has flown. */
  private readonly perches = PIGEON_SPOTS.map((z, i) => ({ x: 0, y: 0, z, yaw: 0, peck: i * 0.7, flown: -1, vx: 0, vz: 0 }));
  private readonly pigeonDummy = new THREE.Object3D();
  private beat = 0;
  private marketing: MarketingState = { posters: false, band: false };
  private readonly master: CharacterView;
  private readonly townsfolk: Townsperson[] = [];
  /** The first bench behind the train (for show), where two townsfolk sit; null when the platform has none. */
  private showBench: Rect | null = null;
  private readonly headlineMaterial = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  /** Phase 2: the station upgrades standing on the platform, rebuilt when one is bought; their people. */
  private upgradeMesh: THREE.Mesh | null = null;
  private upgradeLamps: THREE.Mesh | null = null;
  private upgradeKey = '';
  private readonly helperView = new CharacterView(HELPER_LOOK);
  private readonly clerkView = new CharacterView(CLERK_LOOK);
  private readonly keeperView = new CharacterView(KEEPER_LOOK);
  private readonly painter = new CharacterView(PAINTER_LOOK);
  /** Session 57: the keepers of the station's shops (made as the shops are first built), and their idle clocks. */
  private readonly shopKeepers: { id: string; view: CharacterView; idles: readonly CharacterAction[]; next: number }[] = [];
  /** The shops of a rebuild in progress: their keepers move only once the new shops are in (`placeShopKeepers`). */
  private pendingShops: readonly Shop[] | null = null;
  /** The ticket stand's board: on its post, or on the booking office's roof once the Ticket Office is bought. */
  private ticketBoard!: THREE.Mesh;
  /** Session 56: townsfolk strolling the platform and browsing its shops. */
  private readonly strollers: Strollers;
  private kioskOwned = false;
  private headline = '';
  length = 0;
  z0 = 0;
  z1 = 0;
  /** The platform's lamps for the lamp pools (local coordinates; the game slides them with the platform). */
  readonly lampAnchors: LampAnchor[] = [];
  private poolMesh: THREE.Mesh | null = null;
  /**
   * Phase 2 (owner: "the elements you can walk through… don't do that anymore"): the footprint of everything standing
   * on the deck (lamp posts, tubs, benches, sign posts, the station master and the townsfolk), platform-local, so the
   * walkable floor goes round them. Filled by each rebuild.
   */
  readonly solids: Rect[] = [];
  /** Zero clipping: the people on the platform this frame, in the platform's own space (for the strollers). */
  private readonly othersLocal: { x: number; z: number }[] = [];
  solidsVersion = 0;

  constructor() {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(SIGN_POST_HALF * 2 + 0.5, 0.72), this.signMaterial);
    sign.position.set(PLATFORM.sign.x, FLOOR_Y + 2.45, PLATFORM.sign.z + 0.06);
    sign.rotation.x = -0.75;
    sign.name = 'sign';
    this.group.add(sign);

    // The ticket stand's board on its post at the counter's front end, tilted back to face the camera.
    const tickets = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.3), new THREE.MeshLambertMaterial({ color: '#ffffff', map: signTexture('Tickets', PALETTE.navy, PALETTE.creamBand) }));
    tickets.position.set((PLATFORM.counter.x0 + PLATFORM.counter.x1) / 2, FLOOR_Y + 1.86, PLATFORM.counter.z0 - 0.12);
    faceCamera(tickets);
    tickets.name = 'ticketSign';
    this.group.add(tickets);
    this.ticketBoard = tickets;

    // Session 56: the Train Works' board, and its painter. Session 58: the board sits on the workshop's roof like the
    // booking office's, the painter behind the counter where the clerk stands in the booking office.
    // Session 65: the same board as "Tickets" (letters the same size, 0.3 m tall), on its post at the front end.
    const works = new THREE.Mesh(new THREE.PlaneGeometry(WORKS_SIGN_WIDTH, 0.3), new THREE.MeshLambertMaterial({ color: '#ffffff', map: signTexture('Train Works', '#2F5A47', PALETTE.creamBand, Math.round((512 * WORKS_SIGN_WIDTH) / 0.92), 128) }));
    works.position.set((WORKS.x0 + WORKS.x1) / 2, FLOOR_Y + WORKS_SIGN_Y, WORKS.z0 - WORKS_SIGN_OUT);
    faceCamera(works);
    works.name = 'worksSign';
    this.group.add(works);
    this.painter.leans = false;
    this.painter.root.userData.object = 'character:painter';
    this.helperView.root.userData.object = 'character:helper';
    this.clerkView.root.userData.object = 'character:clerk';
    this.keeperView.root.userData.object = 'character:keeper';
    this.painter.setPosition(PAINTER_POS.x, FLOOR_Y, PAINTER_POS.z);
    this.painter.setFacing(-Math.PI / 2);
    this.group.add(this.painter.root);

    this.strollers = new Strollers(this.group, PLATFORM_X0, () => this.kioskOwned, () => [...this.solids, ...this.upgradeSolids, ...this.strollerSolids, PLATFORM.bench]);

    this.master = new CharacterView(MASTER_LOOK);
    this.master.leans = false;
    this.master.root.userData.object = 'character:master';
    this.master.setPosition(MASTER_POS.x, FLOOR_Y, MASTER_POS.z);
    this.master.setFacing(-Math.PI / 2 + 0.6);
    this.master.holdInRightHand(buildFlag());
    this.group.add(this.master.root);
    const kiosk = buildKiosk(this.headlineMaterial);
    kiosk.userData.object = 'platform:newsstand';
    this.group.add(kiosk);
    // The newsstand's vendor behind the counter, watching the trains come and go.
    this.vendorView = new CharacterView(VENDOR_LOOK);
    this.vendorView.leans = false;
    this.vendorView.root.userData.object = 'character:newsvendor';
    // Behind the counter (the kiosk faces the platform's rear, where the camera is).
    this.vendorView.setPosition(KIOSK_POS.x + 0.78, FLOOR_Y, KIOSK_POS.z);
    this.vendorView.setFacing(-Math.PI / 2);
    this.group.add(this.vendorView.root);
    for (const t of TOWNSFOLK) {
      const view = new CharacterView(t.look);
      view.leans = false;
      view.root.userData.object = `character:townsfolk${this.townsfolk.length}`;
      if (t.seated) view.setPose('sit');
      this.group.add(view.root);
      this.townsfolk.push({ view, idles: t.idles, act: t.idles[0], left: 0, next: 1 + Math.random() * 3, seated: t.seated });
    }
    this.placeTownsfolk();
    for (const [view, name] of [[this.helperView, 'helper'], [this.clerkView, 'clerk'], [this.keeperView, 'keeper']] as const) {
      view.leans = false;
      view.root.userData.object = `character:${name}`;
      view.root.visible = false;
      this.group.add(view.root);
    }
    // The luggage on the barrow: every bag slot built once, the first `count` drawn (session 23).
    const bags = buildBarrowBags();
    this.bags = new THREE.Mesh(bags.geometry, MATERIALS.solid);
    this.bags.castShadow = true;
    this.bags.receiveShadow = true;
    this.bags.userData.object = 'platform:bags';
    this.bagEnds = bags.ends;
    this.group.add(this.bags);
    this.setBarrowBags(0);
    this.group.visible = false;
  }

  /**
   * Phase 2: the station upgrades owned, each standing where its tile was (a bench and planters, the booth's canopy,
   * the cart's awning, the station boy, a luggage trolley, the fruit and bread stall, the station clock, the second
   * ticket gate at the second entrance `gateZ`). Rebuilt only when what is owned (or the gate's place) changes.
   */
  setUpgrades(owned: ReadonlySet<string>, gateZ: number | null): void {
    const steps = this.upgradeSteps(owned, gateZ);
    while (!steps.next().done) {
      // keep going
    }
  }

  /** Whether `setUpgrades` would change anything for these upgrades. */
  upgradesChanged(owned: ReadonlySet<string>, gateZ: number | null): boolean {
    return `${[...owned].sort().join(',')}|${gateZ ?? ''}` !== this.upgradeKey;
  }

  /**
   * `setUpgrades` a piece at a time (final build: a station upgrade bought in play rebuilt every piece in one frame,
   * 35 ms with the CPU throttled 4×); the old pieces stay until the swap.
   */
  *upgradeSteps(owned: ReadonlySet<string>, gateZ: number | null): Generator<void, void> {
    const key = `${[...owned].sort().join(',')}|${gateZ ?? ''}`;
    if (key === this.upgradeKey) return;
    this.upgradeKey = key;
    const b = new GeoBuilder();
    const lamps = new GeoBuilder();
    const solids: Rect[] = [];
    /** Solid to the strollers only (visual): the gameplay walking grid has these pieces' footprints already. */
    const visual: Rect[] = [];
    const at = (k: string): { x: number; z: number } => {
      const u = STATION_UPGRADES.find((d) => d.key === k);
      return { x: PLATFORM_X0 + (u?.at.dx ?? 0), z: u?.at.z ?? 0 };
    };
    // Session 55: the ticket stand is built here, so the Ticket Office can turn it into a booth (Kenney's stall in
    // navy, its table the counter, the till on it).
    buildTicketStand(b, lamps, 0, owned.has('booth'));
    yield;
    // Session 57: the booking office carries the "Tickets" board on its roof (its post is gone).
    {
      const c = PLATFORM.counter;
      const office = owned.has('booth');
      this.ticketBoard.position.set((c.x0 + c.x1) / 2, FLOOR_Y + 1.86, c.z0 - (office ? 0.26 : 0.12));
    }
    // The Waiting Benches: two more benches in the waiting bay, either side of the one travellers already use.
    if (owned.has('benches')) {
      const r = PLATFORM.bench;
      for (const [z0, z1] of [[BAYS.waiting[0] + 0.2, BAYS.waiting[0] + 2.4], [r.z1 + 0.55, BAYS.waiting[1] - 0.15]] as const) {
        const bench = { x0: r.x0, z0, x1: r.x1, z1 };
        buildBench(b, bench);
        solids.push({ x0: bench.x0 + 0.1, z0: bench.z0 + 0.2, x1: bench.x1, z1: bench.z1 - 0.2 });
      }
    }
    yield;
    this.kioskOwned = owned.has('kiosk');
    if (this.kioskOwned) {
      const k = { x: at('kiosk').x + 0.4, z: at('kiosk').z };
      buildFruitBarrow(b, k);
      // Zero clipping: the barrow is solid to the strollers too (the walking grid has its own footprint already).
      visual.push({ x0: k.x - 0.55, z0: k.z - 0.7, x1: k.x + 0.55, z1: k.z + 0.7 });
    }
    yield;
    // Phase 4, the coast's Surfboard Rack: a low timber rack along the platform edge, four boards lying in it.
    if (owned.has('surfrack')) {
      const r = at('surfrack');
      buildSurfRack(b, r);
      visual.push({ x0: r.x - 0.45, z0: r.z - 0.9, x1: r.x + 0.45, z1: r.z + 0.9 });
    }
    const dz = gateZ !== null ? gateZ - LOBBY_DOOR_Z : 0;
    if (owned.has('gate2') && gateZ !== null) buildTicketStand(b, lamps, dz, true);
    yield;
    const solidGeo = b.build();
    yield;
    const lampGeo = lamps.build();
    // Session 84: the swap and the people in a slice of their own (they were one ~28 ms step on a mid-range phone).
    yield;
    for (const mesh of [this.upgradeMesh, this.upgradeLamps]) {
      if (!mesh) continue;
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    this.upgradeMesh = new THREE.Mesh(solidGeo, MATERIALS.solid);
    this.upgradeMesh.castShadow = true;
    this.upgradeMesh.receiveShadow = true;
    this.group.add(this.upgradeMesh);
    this.upgradeLamps = new THREE.Mesh(lampGeo, MATERIALS.lamps);
    this.group.add(this.upgradeLamps);
    this.upgradeSolids = solids;
    this.strollerSolids = visual;
    // The people: the Supply Porter by the supply cart, the clerk behind the second gate's counter, the stall's keeper.
    const helper = owned.has('helper');
    this.helperView.root.visible = helper;
    if (helper) {
      const r = PLATFORM.restock;
      this.helperView.setPosition(r.x1 + 0.9, FLOOR_Y, r.z1 + 0.85);
      this.helperView.setFacing(-Math.PI / 2 - 0.6);
    }
    const clerk = owned.has('gate2') && gateZ !== null;
    this.clerkView.root.visible = clerk;
    if (clerk) {
      this.clerkView.setPosition(PLATFORM.serve.x, FLOOR_Y, PLATFORM.serve.z + dz);
      this.clerkView.setFacing(-Math.PI / 2);
    }
    const keeper = owned.has('kiosk');
    this.keeperView.root.visible = keeper;
    if (keeper) {
      const p = at('kiosk');
      // Behind the barrow with room for the clay figure's round shoulders (they are wider than the old figures').
      this.keeperView.setPosition(p.x + 1.06, FLOOR_Y, p.z);
      this.keeperView.setFacing(-Math.PI / 2);
    }
    for (const view of [this.clerkView, this.keeperView, this.helperView]) delete view.root.userData.baseX;
    this.fitTended();
  }

  /**
   * Zero clipping (station people): everyone who stands behind a counter (the shop keepers, the painter, the news
   * vendor, the second gate's clerk, the fruit kiosk's keeper) is set just clear of it, measured from the counter's own
   * vertices between knee and head height: a counter deeper than its neighbours no longer reaches into its keeper.
   * Visual only: the platform's solid floor plan (`solids`) is unchanged, a keeper moves within their own footprint.
   */
  private fitTended(): void {
    const people = [...this.shopKeepers.map((k) => k.view), this.painter, this.vendorView, this.clerkView, this.keeperView];
    this.group.updateMatrixWorld(true);
    const toLocal = this.group.matrixWorld.clone().invert();
    const m = new THREE.Matrix4();
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    const meshes: THREE.Mesh[] = [];
    // Tagged merged meshes (their objects' ranges), and whole meshes named as one object (the newsstand).
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const whole = typeof mesh.userData.object === 'string' && !mesh.userData.object.startsWith('character');
      if (mesh.geometry.userData.objectBoxes || whole) meshes.push(mesh);
    });
    for (const view of people) {
      if (!view.root.visible || view.root.parent !== this.group) continue;
      const base = (view.root.userData.baseX as number | undefined) ?? view.root.position.x;
      view.root.userData.baseX = base;
      const x = base, z = view.root.position.z;
      let front = -Infinity;
      for (const mesh of meshes) {
        m.multiplyMatrices(toLocal, mesh.matrixWorld);
        const g = mesh.geometry;
        const pos = g.getAttribute('position');
        const index = g.getIndex();
        let objects = g.userData.objects as { label: string; start: number; end: number }[] | undefined;
        let boxes = g.userData.objectBoxes as { label: string; min: number[]; max: number[] }[] | undefined;
        if (!objects || !boxes || !objects.length) {
          if (typeof mesh.userData.object !== 'string') continue;
          if (!g.boundingBox) g.computeBoundingBox();
          const bb = g.boundingBox as THREE.Box3;
          const label = mesh.userData.object as string;
          objects = [{ label, start: 0, end: index ? index.count : pos.count }];
          boxes = [{ label, min: bb.min.toArray(), max: bb.max.toArray() }];
        }
        const objBoxes = boxes;
        objects.forEach((o, i) => {
          if (o.label.startsWith('character') || o.label.startsWith('forecourt') || !objBoxes[i]) return;
          box.min.fromArray(objBoxes[i].min);
          box.max.fromArray(objBoxes[i].max);
          box.applyMatrix4(m);
          if (box.max.z < z - TENDED_HALF || box.min.z > z + TENDED_HALF || box.min.x > x + 0.05 || box.max.x < x - 1.8) return;
          if (box.max.y < FLOOR_Y + TENDED_LOW || box.min.y > FLOOR_Y + TENDED_HIGH) return;
          for (let k = o.start; k < o.end; k++) {
            p.fromBufferAttribute(pos, index ? index.getX(k) : k).applyMatrix4(m);
            if (p.y < FLOOR_Y + TENDED_LOW || p.y > FLOOR_Y + TENDED_HIGH || Math.abs(p.z - z) > TENDED_HALF || p.x > x + 0.05) continue;
            if (p.x > front) front = p.x;
          }
        });
      }
      const fit = Math.min(base + TENDED_MAX_SHIFT, Math.max(base, front + TENDED_REACH));
      view.root.position.x = fit;
    }
  }

  /** Session 57: a running clock for the shop keepers' habits. */
  private lifeClock = 0;

  /** Session 57: stands each shop's keeper behind its goods (made the first time), hiding keepers of shops not built. */
  private placeShopKeepers(shops: readonly Shop[]): void {
    // Zero clipping: each shop keeps its own keeper (a keeper reused by order could mind another shop, in its clothes,
    // where that shop's counter is shaped differently).
    const tended = shops.filter((s) => s.keeper);
    const ids = new Set(tended.map((s) => s.id));
    for (const shop of tended) {
      const k = shop.keeper!;
      let entry = this.shopKeepers.find((e) => e.id === shop.id);
      if (!entry) {
        const view = new CharacterView(k.look);
        view.leans = false;
        view.root.userData.object = `character:keeper-${shop.id}`;
        this.group.add(view.root);
        entry = { id: shop.id, view, idles: k.idles, next: 3 + this.shopKeepers.length * 1.3 };
        this.shopKeepers.push(entry);
      }
      entry.idles = k.idles;
      entry.view.root.visible = true;
      entry.view.setPosition(k.x, FLOOR_Y, k.z);
      entry.view.setFacing(-Math.PI / 2);
    }
    for (const e of this.shopKeepers) if (!ids.has(e.id)) e.view.root.visible = false;
  }

  /** Session 55: what the station upgrades owned add to the platform's solid floor plan (the extra benches). */
  upgradeSolids: Rect[] = [];
  /** Zero clipping: upgrade pieces the strollers walk round (visual only, never the gameplay walking grid). */
  private strollerSolids: Rect[] = [];

  /** Phase 2: the second gate's clerk stamps a ticket. */
  clerkStamp(): void {
    if (this.clerkView.root.visible) this.clerkView.act('stamp', 0.8);
  }

  /** Phase 2: the station boy waves as he tops the train up. */
  helperWave(): void {
    if (this.helperView.root.visible) this.helperView.act('wave', 1.4);
  }

  setStationName(name: string): void {
    this.signMaterial.map?.dispose();
    this.signMaterial.map = signTexture(name, PALETTE.navy, PALETTE.creamBand);
    this.signMaterial.needsUpdate = true;
  }

  /** Rebuilds for the current train length at once; the vendor stall appears once the supply car exists. */
  build(trainRearZ: number, supplyCarIndex: number | null, luggageCarIndex: number | null): void {
    const steps = this.buildSteps(trainRearZ, supplyCarIndex, luggageCarIndex);
    while (!steps.next().done) {
      // keep going
    }
  }

  /**
   * The same rebuild in sections (it yields between them), so the game can spread it over a few frames; the
   * old platform stays until the new one swaps in whole at the end.
   */
  *buildSteps(trainRearZ: number, supplyCarIndex: number | null, _luggageCarIndex: number | null): Generator<void, void> {
    const anchors: LampAnchor[] = [];
    const heads: { x: number; z: number }[] = [];
    const solids: Rect[] = [];
    const block = (x: number, z: number, hw: number, hd = hw): void => {
      solids.push({ x0: x - hw, z0: z - hd, x1: x + hw, z1: z + hd });
    };
    const z0 = -LOCOMOTIVE_LENGTH - 4;
    const z1 = trainRearZ + 8;
    const length = z1 - z0;
    const zc = (z0 + z1) / 2;
    const x0 = PLATFORM_X0;
    const x1 = PLATFORM_X0 + PLATFORM_WIDTH;
    // Separate builders per section, so each section's merge is its own step.
    const b = new GeoBuilder();
    const house = new GeoBuilder();
    const props = new GeoBuilder();
    const deck = new GeoBuilder();
    const lamps = new GeoBuilder();

    // Deck: stone base, a tiled top, the yellow safety line and a coping stone along the edge.
    b.box((x0 + x1) / 2, FLOOR_Y / 2 - 0.02, zc, x1 - x0, FLOOR_Y - 0.04, length, '#D9CCB4', 0, { shade: 0.75 });
    // Session 30: stone flags laid in running bond, in close tones (the big diamond tile read as a loud pattern).
    // Session 51b (owner: "the surface… find a better realistic [one]"): warm sandstone flags, the photo's own joints.
    // Visual overhaul: wet slate-grey flags with bevelled joints, polished so the night sky and the lamps shine in them (ref 1).
    if (NEW_LOOK && NIGHT_STATION) deck.box((x0 + x1) / 2 + 0.2, FLOOR_Y - 0.01, zc, x1 - x0 - 0.4, 0.02, length, '#8C8079', 0, { shade: 1, detail: 'flagstone', surface: { roughness: 1 - WET_STONE.smoothness, metalness: 0 } });
    // The coast: dry, sun-warmed sandstone flags (matte, no wet sheen).
    else if (NEW_LOOK) deck.box((x0 + x1) / 2 + 0.2, FLOOR_Y - 0.01, zc, x1 - x0 - 0.4, 0.02, length, '#D8C7A6', 0, { shade: 1, detail: 'flagstone', surface: 'stone' });
    else deck.box((x0 + x1) / 2 + 0.2, FLOOR_Y - 0.01, zc, x1 - x0 - 0.4, 0.02, length, PALETTE.platformTile, 0, { shade: 1, detail: 'paving' });
    deck.box(x0 + 0.2, FLOOR_Y - 0.008, zc, 0.4, 0.024, length, '#D3C9B8', 0, { shade: 1 });
    deck.box(x0 + 0.34, FLOOR_Y + 0.006, zc, 0.12, 0.004, length, PALETTE.platformEdge, 0, { shade: 1 });

    // Back railing: navy with brass caps, open where the way in from the station meets the platform.
    const gate = PLATFORM.entrance.z;
    const railRuns: [number, number][] = [[z0, gate - GATE_HALF], [gate + GATE_HALF, z1]];
    let posts = 0;
    for (const [ra, rb] of railRuns) {
      if (rb <= ra) continue;
      b.box(x1 - 0.05, FLOOR_Y + 0.55, (ra + rb) / 2, 0.05, 0.05, rb - ra, PALETTE.navy, 0, { shade: 1 });
      for (let z = ra; z <= rb; z += 1.2) {
        b.box(x1 - 0.05, FLOOR_Y + 0.28, z, 0.04, 0.56, 0.04, PALETTE.navy, 0, { shade: 0.85 });
        if (++posts % 40 === 0) yield;
      }
    }
    // Gate pillars either side of the way in, brass-capped.
    for (const dz of [-GATE_HALF, GATE_HALF]) {
      b.object('platform:gatePost');
      b.box(x1 - 0.05, FLOOR_Y + 0.5, gate + dz, 0.22, 1.0, 0.22, PALETTE.stationTrim, 0, { shade: 0.8 });
      b.sphere(x1 - 0.05, FLOOR_Y + 1.06, gate + dz, 0.09, PALETTE.brass, 1, 1, { shade: 1, surface: 'brass' });
    }
    b.endObject();

    // Session 23: the station house stands ahead of the train, behind the railing (it used to stand beside the
    // lobby, where the camera looks over it: its roof covered the platform on a phone). Cream walls, a terracotta
    // roof, lamplit windows and a clock gable over the doors travellers come out of.
    buildStationHouse(house, lamps, x1, gate);
    // Session 55: the railway's water tower beyond the station house (Quaternius' farm tower), out of the play view.
    {
      const e = modelEntry('water_tower');
      const sc = 5.2 / (e.max[1] - e.min[1]);
      house.object('forecourt:waterTower');
      house.model('water_tower', x1 + 7.6, 0.1, gate - GATE_HALF - 6.5, 0.4, sc, sc, sc, { surface: 'wood', shade: 0.85 });
      house.endObject();
    }
    // Session 30 (owner: "the background in station is quite unpolished… more lived in, not just random textures").
    buildForecourt(deck, house, lamps, x1, z0, z1, gate);

    yield;

    // Session 23: no canopy (its roof hid half the platform from the camera). Victorian lamp posts along the back
    // railing light the deck instead, with flower tubs between them; benches further back for the crowd.
    // Session 55: the lamps, tubs and benches along the railing leave the back lane's bays clear (`BAYS`), and the
    // station's name board ahead of the way in.
    const bays = Object.values(BAYS) as readonly (readonly [number, number])[];
    const blockedZ = (z: number, margin: number): boolean =>
      Math.abs(z - gate) < GATE_HALF + margin
      || Math.abs(z - PLATFORM.sign.z) < SIGN_POST_HALF + 0.3 + margin
      || bays.some(([a, c]) => z > a - margin && z < c + margin);
    const lampX = x1 - 0.55;
    const lampZs: number[] = [];
    let showBench: Rect | null = null as Rect | null;
    for (let z = z0 + 3; z < z1 - 2; z += LAMP_STEP) {
      if (blockedZ(z, 0.6)) continue;
      lampZs.push(z);
      platformLamp(props, lamps, lampX, z);
      heads.push({ x: lampX, z });
      block(lampX, z, LAMP_FOOT);
      anchors.push({ x: lampX - 0.7, y: FLOOR_Y + 2.1, z, strength: 1 });
      const tubZ = z + LAMP_STEP / 2;
      if (tubZ < z1 - 2 && !blockedZ(tubZ, 0.8)) {
        props.object('platform:tub');
        buildPlanter(props, lampX + 0.05, tubZ);
        block(lampX + 0.05, tubZ, PLANTER_FOOT);
      }
    }
    props.endObject();
    // The ticket stand's own lamp, and one over the luggage barrow, so both read at night.
    // Session 57: a step further out and ahead, clear of the booking office's roof.
    const standLamp = { x: PLATFORM.counter.x1 + 0.5, z: PLATFORM.counter.z0 - 0.55 };
    platformLamp(props, lamps, standLamp.x, standLamp.z);
    heads.push({ x: standLamp.x, z: standLamp.z });
    block(standLamp.x, standLamp.z, LAMP_FOOT);
    anchors.push({ x: standLamp.x - 0.6, y: FLOOR_Y + 2.1, z: standLamp.z + 0.6, strength: 1 });
    // The desk lamp on the counter (new look): its own small, soft pool round the stand (owner, 1 Dec: "way too harsh and
    // weird… more natural and lived in"): a short reach and a gentle strength, so it warms the stand without washing the flags.
    if (NEW_LOOK) anchors.push({ x: DESK_LAMP.x(), y: FLOOR_Y + COUNTER_TOP + 0.25, z: DESK_LAMP.z(), strength: DESK_LAMP.bake, radius: DESK_LAMP.bakeRadius, desk: true });
    // Session 55: no lamp by the barrow any more (it stood between the camera and the bags, then in the walkway);
    // the railing's lamps and the ticket stand's light the work lane.
    props.endObject();

    // Benches along the back railing behind the train (for show), and the one where travellers with no bed wait.
    buildBench(props, PLATFORM.bench);
    // Behind the train, between a lamp post and the flower tub after it, every other post.
    lampZs.filter((z) => z > PLATFORM.barrow.z1 + 2 && z + LAMP_STEP / 2 < z1 - 2 && !blockedZ(z + 1.5, 1.2)).forEach((z, i) => {
      if (i % 2 !== 0) return;
      const bench = { x0: x1 - 0.85, z0: z + 0.4, x1: x1 - 0.45, z1: z + 2.6 };
      buildBench(props, bench);
      solids.push({ x0: bench.x0 - 0.25, z0: bench.z0, x1: bench.x1 + 0.1, z1: bench.z1 });
      if (!showBench) showBench = bench;
    });

    // Sign posts under the name board, either side of the way in.
    for (const dx of [-SIGN_POST_HALF, SIGN_POST_HALF]) block(PLATFORM.sign.x + dx, PLATFORM.sign.z, 0.1);
    // The station master by the front of the train, and the townsfolk seeing someone off.
    block(MASTER_POS.x, MASTER_POS.z, PERSON_FOOT);
    for (const t of SEEING_OFF) block(t.x, t.z, PERSON_FOOT);
    for (const dx of [-SIGN_POST_HALF, SIGN_POST_HALF]) props.object('platform:signPost').box(PLATFORM.sign.x + dx, FLOOR_Y + 1.15, PLATFORM.sign.z, 0.08, 2.3, 0.08, PALETTE.navy, 0, { shade: 0.9 });
    props.endObject();

    yield;

    // Session 56: the Train Works' bench fills the Smarten the Train bay, its painter at the near end.
    props.object('platform:trainWorks');
    buildTrainWorks(props, WORKS);
    block((WORKS.x0 - 0.1 + PLATFORM_X0 + PLATFORM_WIDTH) / 2, WORKS_Z, (PLATFORM_X0 + PLATFORM_WIDTH - WORKS.x0 + 0.1) / 2, (WORKS.z1 - WORKS.z0) / 2 + 0.15);
    block(PAINTER_POS.x, PAINTER_POS.z, PERSON_FOOT);
    props.endObject();
    // Session 57: the station's own shops, each in its bay, and a little life (a pug, a letter, a picnic).
    // Their keepers take their places as the new shops are put in (below), never before.
    this.pendingShops = buildShops(props, z1, (r) => solids.push(r));
    buildStationLife(props, showBench, x1, 14.5, (r) => solids.push(r));
    // The luggage barrow (session 23; the ticket stand is built with the upgrades, `setUpgrades`).
    buildBarrow(props);
    buildBellPost(props);
    buildRestockCart(props);

    yield;
    const staticGeo = b.build();
    yield;
    const houseGeo = house.build();
    yield;
    const propsGeo = props.build();
    yield;
    const deckGeo = deck.build();
    const lampGeo = lamps.build();
    yield;
    // Final audit (B04, B06): the long merged meshes in lengths (what is off screen is left out), then every piece in
    // smaller numbers, a piece a step.
    const staticPieces = splitAlongZ(staticGeo, PLATFORM_PIECE);
    const housePieces = splitAlongZ(houseGeo, PLATFORM_PIECE);
    const propsPieces = splitAlongZ(propsGeo, PLATFORM_PIECE);
    yield;
    for (const geometry of [...staticPieces, ...housePieces, ...propsPieces, deckGeo, lampGeo]) {
      yield* weldSteps(geometry);
      compactGeometry(geometry);
      yield;
    }

    // Swap the new platform in whole.
    for (const old of [this.staticMesh, this.houseMesh, this.propsMesh, this.deckMesh, this.lampMesh]) {
      if (!old) continue;
      this.group.remove(old);
      old.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    if (this.vendor) this.group.remove(this.vendor);
    this.vendor = null;
    this.z0 = z0;
    this.z1 = z1;
    this.length = length;
    this.lampAnchors.length = 0;
    this.lampAnchors.push(...anchors);
    this.lampHeads = heads;
    this.deckSpan = { x0: x0 + 0.4, x1: x1 - 0.05, z0, z1 };
    this.solids.length = 0;
    this.solids.push(...solids);
    this.solidsVersion++;
    const solid = (geometry: THREE.BufferGeometry, cast: boolean): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, MATERIALS.solid);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    // Final audit (B04): the platform's long merged meshes in lengths, so what is off screen is left out (the forecourt
    // alone was about 155,000 triangles drawn in full at every station).
    const lengths = (geometry: THREE.BufferGeometry, pieces: THREE.BufferGeometry[]): THREE.Group => {
      const holder = new THREE.Group();
      for (const piece of pieces) {
        const mesh = new THREE.Mesh(piece, MATERIALS.solid);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        holder.add(mesh);
      }
      if (pieces[0] !== geometry) geometry.dispose();
      this.group.add(holder);
      return holder;
    };
    this.staticMesh = lengths(staticGeo, staticPieces);
    this.houseMesh = lengths(houseGeo, housePieces);
    this.propsMesh = lengths(propsGeo, propsPieces);
    if (this.pendingShops) {
      this.placeShopKeepers(this.pendingShops);
      this.pendingShops = null;
    }
    for (const k of this.shopKeepers) delete k.view.root.userData.baseX;
    this.fitTended();
    this.deckMesh = solid(deckGeo, false);
    this.lampMesh = new THREE.Mesh(lampGeo, MATERIALS.lamps);
    this.group.add(this.lampMesh);
    // Owner (1 Dec): the wet flags' lamp reflections and pools are back on the night station, exactly as before session 62;
    // the Riviera (in the sun) keeps De-Slop B5's soft pools.
    if (NEW_LOOK && NIGHT_STATION) {
      this.buildDeskLight(this.lampAnchors.find((a) => a.desk));
      this.buildWetDeck();
    } else this.buildLampPools();
    // Wet stone and lamp pools are the night station's (ref 1); the Riviera's platforms stand in the sun.
    if (supplyCarIndex !== null) {
      this.vendor = buildVendor(carriageOriginZ(supplyCarIndex));
      this.vendor.userData.object = 'platform:vendor';
    }
    if (this.vendor) this.group.add(this.vendor);
    this.buildPosters();
    this.perchPigeons(x1);
    this.showBench = showBench;
    this.placeTownsfolk();
  }

  /**
   * De-Slop B5 ("night lit by lamps"): a round warm pool on the paving under every lamp post, drawn as one added glow
   * (it can only add light, so no tier can draw it as a square), brighter as the night deepens (`setNight`). The
   * baked light map alone left the paving flat at night.
   */
  private buildLampPools(): void {
    if (this.poolMesh) {
      this.group.remove(this.poolMesh);
      this.poolMesh.geometry.dispose();
      this.poolMesh = null;
    }
    const pos: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (const a of this.lampAnchors) {
      if (a.strength < 0.5) continue;
      const r = LAMP_POOL_RADIUS;
      const i = pos.length / 3;
      pos.push(a.x - r, FLOOR_Y + 0.012, a.z - r, a.x + r, FLOOR_Y + 0.012, a.z - r, a.x + r, FLOOR_Y + 0.012, a.z + r, a.x - r, FLOOR_Y + 0.012, a.z + r);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      index.push(i, i + 2, i + 1, i, i + 3, i + 2);
    }
    if (!index.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    this.poolMesh = new THREE.Mesh(g, LAMP_POOL_MATERIAL);
    this.poolMesh.renderOrder = 1;
    this.poolMesh.userData.object = 'platform:lampPool~glow';
    this.group.add(this.poolMesh);
  }

  /** How dark it is (0 day … 1 deep night): the lamp pools on the paving follow it. */
  static setNight(night: number): void {
    const n = Math.max(0, Math.min(1, (night - 0.2) / 0.6));
    LAMP_POOL_MATERIAL.color.copy(LAMP_POOL_COLOR).multiplyScalar(n * n * (3 - 2 * n));
    PlatformView.wetNight = n * n * (3 - 2 * n);
    const wet = wetDeck();
    if (wet) wet.uniforms.uNight.value = PlatformView.wetNight;
    PlatformView.deskPool?.color.copy(DESK_LAMP.poolColor).multiplyScalar(PlatformView.wetNight);
    PlatformView.deskTop?.color.copy(DESK_LAMP.topColor).multiplyScalar(PlatformView.wetNight);
    // The gradient read to suit how the frame is drawn (`GLOW_OUTPUT`); the map swap compiles nothing (hardware decode).
    const map = streakMap();
    for (const m of [PlatformView.deskPool, PlatformView.deskTop]) if (m && m.map !== map) m.map = map;
  }

  /** The two seeing someone off by the railing; the two on the bench behind the train (hidden if there is none). */
  private placeTownsfolk(): void {
    let standing = 0;
    let seated = 0;
    for (const t of this.townsfolk) {
      if (!t.seated) {
        const i = standing++ % SEEING_OFF.length;
        const spot = SEEING_OFF[i];
        // Zero clipping (drawing only): drawn a little apart within their footprints (chatting, their arms met).
        const apart = i === 0 ? SEEING_OFF_APART : -SEEING_OFF_APART;
        t.view.setPosition(spot.x + apart * 0.6, FLOOR_Y, spot.z + apart * 0.8);
        t.view.setFacing(spot.facing);
        continue;
      }
      const bench = this.showBench;
      t.view.root.visible = bench !== null;
      if (!bench) continue;
      const cz = (bench.z0 + bench.z1) / 2;
      t.view.setPosition((bench.x0 + bench.x1) / 2 - 0.03, FLOOR_Y + BENCH_SIT_Y, cz + (seated++ === 0 ? -0.5 : 0.5));
      t.view.setFacing(-Math.PI / 2);
    }
  }

  /** Townsfolk idle (a look about, the paper, a call, a chat) and wave when the flag goes up. */
  private animateTownsfolk(dt: number): void {
    const waving = this.master.waving;
    for (const t of this.townsfolk) {
      if (!t.view.root.visible) continue;
      if (waving) t.view.act('wave', 0.3);
      else if (t.left > 0) {
        t.left -= dt;
        t.view.act(t.act, 0.3);
      } else if ((t.next -= dt) <= 0) {
        t.act = t.idles[Math.floor(Math.random() * t.idles.length)];
        t.left = 2.5 + Math.random() * 2.5;
        t.next = 2 + Math.random() * 4;
      }
      t.view.update(dt, 0);
    }
  }

  /** Every pigeon back on the railing (a new station's platform). */
  private pigeonX1 = PLATFORM_X0 + PLATFORM_WIDTH;

  private perchPigeons(x1: number): void {
    this.pigeonX1 = x1;
    if (!this.pigeons.parent) {
      this.pigeons.frustumCulled = false;
      this.pigeons.castShadow = true;
      this.group.add(this.pigeons);
    }
    this.perches.forEach((p, i) => {
      // Along the top rail of the back railing, facing every which way.
      p.x = x1 - 0.05;
      p.y = FLOOR_Y + 0.575;
      p.yaw = ((i * 2.3) % (Math.PI * 2)) - Math.PI;
      p.flown = -1;
    });
  }

  /** The pigeons take off (the departure whistle): up and away from the train, gone in a few seconds. */
  scatterPigeons(): void {
    this.perches.forEach((p, i) => {
      if (p.flown >= 0) return;
      p.flown = 0;
      p.vx = 1.6 + (i % 3) * 0.5;
      p.vz = -1.2 - (i % 2) * 1.4;
    });
  }

  /** Posters of your train on every platform, and a brass band at the door (marketing upgrades). */
  setMarketing(state: MarketingState, trainName: string, body: string, trim: string): void {
    const key = `${trainName}|${body}|${trim}`;
    if ((state.posters || state.billboard) && key !== this.posterKey) {
      this.posterMaterial.map?.dispose();
      this.posterMaterial.map = posterTexture(trainName, body, trim);
      this.posterMaterial.needsUpdate = true;
      this.posterKey = key;
    }
    this.marketing = { ...state };
    this.buildPosters();
    if (state.band && this.band.length === 0) {
      BAND.forEach((spot, i) => {
        const view = new CharacterView({ ...BAND_LOOK, skin: BAND_SKIN[i % BAND_SKIN.length] });
        view.leans = false;
        view.root.userData.object = `character:band${i}`;
        view.setPosition(spot.x, FLOOR_Y, spot.z);
        view.setFacing(-Math.PI / 4);
        view.setCarrying(spot.instrument !== 'tuba');
        view.body.add(buildInstrument(spot.instrument));
        view.root.userData.object = `character:band${i}`;
        this.group.add(view.root);
        this.band.push(view);
      });
    }
    for (const view of this.band) view.root.visible = state.band;
  }

  /** The station master's green flag: up and waving while the train departs (and the pigeons take off). */
  setFlag(up: boolean): void {
    if (up && !this.master.waving) this.scatterPigeons();
    // Out of sight once the train is under way: they are back on the roof for the next station.
    if (!up && this.master.waving) this.perchPigeons(this.pigeonX1);
    this.master.waving = up;
  }

  /** Today's front page on the newsstand (the latest story about your train, or the paper's own). */
  setHeadline(text: string): void {
    if (text === this.headline) return;
    this.headline = text;
    this.headlineMaterial.map?.dispose();
    this.headlineMaterial.map = headlineTexture(text);
    this.headlineMaterial.needsUpdate = true;
  }

  /** The band plays while the platform is on screen: a little hop on every beat. */
  animate(dt: number, playerX = 1e6, playerZ = 1e6, others: readonly { x: number; z: number }[] = []): void {
    this.master.update(dt, 0);
    // Strollers keep clear of the travellers and staff on the platform (zero clipping): their positions, platform-local.
    const oz = this.group.position.z;
    this.othersLocal.length = 0;
    for (const o of others) this.othersLocal.push({ x: o.x, z: o.z - oz });
    this.strollers.update(dt, playerX, playerZ - oz, this.master.waving, this.othersLocal);
    for (const view of [this.helperView, this.clerkView, this.keeperView]) if (view.root.visible) view.update(dt, 0);
    for (const k of this.shopKeepers) {
      if (!k.view.root.visible) continue;
      k.view.update(dt, 0);
      k.next -= dt;
      if (k.next <= 0) {
        // Each keeper's own small habit now and then (no game randomness: a fixed rhythm per keeper).
        k.view.act(k.idles[Math.floor(this.lifeClock + k.next * 7) % k.idles.length]!, 1.6);
        k.next = 5 + (this.shopKeepers.indexOf(k) % 3) * 1.7;
      }
    }
    this.lifeClock += dt;
    this.painter.update(dt, 0);
    this.animatePigeons(dt);
    this.animateTownsfolk(dt);
    if (!this.marketing.band || this.band.length === 0) return;
    // Session 56: they play, not just hop (`CharacterView.playInstrument`), each a fraction of a beat apart.
    this.beat = (this.beat + dt / BEAT_SECONDS) % 64;
    this.band.forEach((view, i) => {
      view.update(dt, 0);
      view.playInstrument(BAND[i].instrument, this.beat + i * 0.12);
    });
  }

  /** Perched pigeons shuffle and peck; flying ones climb away with quick wingbeats (a body squash) and vanish. */
  private animatePigeons(dt: number): void {
    const d = this.pigeonDummy;
    let shown = 0;
    for (const p of this.perches) {
      if (p.flown >= PIGEON_FLY_SECONDS) continue;
      if (p.flown >= 0) {
        p.flown += dt;
        const t = p.flown;
        d.position.set(p.x + p.vx * t, p.y + 1.4 * t + 0.3 * t * t, p.z + p.vz * t);
        d.rotation.set(-0.3, Math.atan2(-p.vx, -p.vz), 0);
        const flap = 1 + Math.sin(t * 40) * 0.35;
        d.scale.set(flap, 1 / flap, 1);
      } else {
        p.peck -= dt;
        if (p.peck <= 0) p.peck = 1.2 + ((p.z * 7.3) % 1.6);
        const pecking = p.peck < 0.25;
        d.position.set(p.x, p.y, p.z);
        d.rotation.set(pecking ? 0.45 : 0, p.yaw + Math.sin(p.peck * 0.8) * 0.3, 0);
        d.scale.set(1, 1, 1);
      }
      d.updateMatrix();
      this.pigeons.setMatrixAt(shown++, d.matrix);
    }
    this.pigeons.count = shown;
    this.pigeons.instanceMatrix.needsUpdate = true;
  }

  private buildPosters(): void {
    if (this.posters) {
      this.group.remove(this.posters);
      this.posters.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.posters = null;
    }
    if ((!this.marketing.posters && !this.marketing.billboard) || this.length === 0) return;
    const rowX = POSTER_X;
    const frame = new GeoBuilder();
    const planes: THREE.BufferGeometry[] = [];
    for (const z of this.marketing.posters ? POSTER_ZS : []) {
      const y0 = FLOOR_Y + 0.5;
      // A navy A-board with brass caps; the poster leans back a little so it reads from above.
      frame.object('platform:poster');
      for (const dx of [-POSTER_W / 2 - 0.05, POSTER_W / 2 + 0.05]) {
        frame.box(rowX + dx, FLOOR_Y + (POSTER_H + 0.5) / 2, z, 0.06, POSTER_H + 0.5, 0.06, PALETTE.navy, 0, { shade: 0.9 });
        frame.sphere(rowX + dx, FLOOR_Y + POSTER_H + 0.55, z, 0.05, PALETTE.brass, 0);
      }
      frame.box(rowX, y0 + POSTER_H / 2, z - 0.03, POSTER_W + 0.12, POSTER_H + 0.1, 0.03, PALETTE.navy, 0, { shade: 0.85 });
      const plane = new THREE.PlaneGeometry(POSTER_W, POSTER_H);
      plane.rotateX(-0.12);
      plane.translate(rowX, y0 + POSTER_H / 2, z);
      planes.push(plane);
    }
    if (this.marketing.billboard) {
      // Session 55: the billboard, a big poster on two tall posts with a brass cornice, in the advertising bay.
      const bb = BILLBOARD;
      const y0 = FLOOR_Y + 1.1;
      frame.object('platform:billboard');
      for (const dx of [-bb.w / 2 + 0.12, bb.w / 2 - 0.12]) frame.box(bb.x + dx, FLOOR_Y + (y0 - FLOOR_Y + bb.h) / 2, bb.z, 0.09, y0 - FLOOR_Y + bb.h, 0.09, PALETTE.navy, 0, { shade: 0.9 });
      frame.box(bb.x, y0 + bb.h / 2, bb.z - 0.04, bb.w + 0.14, bb.h + 0.14, 0.05, PALETTE.navy, 0, { shade: 0.85 });
      frame.box(bb.x, y0 + bb.h + 0.1, bb.z, bb.w + 0.24, 0.06, 0.14, PALETTE.brass, 0, { shade: 1, surface: 'brass' });
      const plane = new THREE.PlaneGeometry(bb.w, bb.h);
      plane.rotateX(-0.12);
      plane.translate(bb.x, y0 + bb.h / 2, bb.z);
      planes.push(plane);
    }
    frame.endObject();
    if (planes.length === 0) return;
    const group = new THREE.Group();
    const frameMesh = new THREE.Mesh(frame.build(), MATERIALS.solid);
    frameMesh.castShadow = true;
    group.add(frameMesh, new THREE.Mesh(mergePlanes(planes), this.posterMaterial));
    for (const p of planes) p.dispose();
    this.posters = group;
    this.group.add(group);
  }

  /**
   * Bags on the luggage barrow (session 23): the bottom row first, trunks under suitcases, hat boxes on top; the
   * last ones loaded come off first.
   */
  setBarrowBags(count: number): void {
    const n = Math.max(0, Math.min(this.bagEnds.length, Math.round(count)));
    if (n === this.bagCount) return;
    this.bagCount = n;
    this.bags.visible = n > 0;
    this.bags.geometry.setDrawRange(0, n > 0 ? this.bagEnds[n - 1] : 0);
  }

  /** How many bags the barrow holds. */
  get barrowCapacity(): number {
    return this.bagEnds.length;
  }

  /** Where a bag sits on the barrow (for the bag flying off it), platform-local. */
  static bagPosition(i: number): { x: number; y: number; z: number } {
    const slot = BAG_SLOTS[Math.min(BAG_SLOTS.length - 1, Math.max(0, i))];
    return { x: slot.x, y: FLOOR_Y + BARROW_TOP + slot.y + 0.15, z: slot.z };
  }

  static vendorPosition(supplyCarIndex: number): { x: number; z: number } {
    return { x: PLATFORM_X0 + 2.2, z: carriageOriginZ(supplyCarIndex) + DOOR_Z0 - 1.2 };
  }

  /** Zero clipping: the strollers out on the platform (their roots, in the platform's space) and their own room check. */
  strollersOut(into: THREE.Object3D[]): void {
    this.strollers.out(into);
  }

  strollerFree(x: number, z: number, margin?: number): boolean {
    return this.strollers.free(x, z, margin);
  }

  /** Phase 4c: how many strollers walk (the quality tier's `strollers`; looks only, never gameplay). */
  setStrollers(count: number): void {
    this.strollers.setCount(count);
  }

  /** Session 56: the strollers go home (the platform leaves; the next station's townsfolk come out afresh). */
  resetLife(): void {
    this.strollers.reset();
  }

  setOffset(z: number): void {
    this.group.position.z = z;
  }
}

/** The platform vendor who sells supply crates: a cart under a striped awning. */
function buildVendor(originZ: number): THREE.Group {
  const group = new THREE.Group();
  const b = new GeoBuilder();
  const x = PLATFORM_X0 + 3.4;
  const z = originZ + DOOR_Z0 - 1.2;
  b.rounded(x, FLOOR_Y + 0.45, z, 1.4, 0.9, 2.0, 0.08, PALETTE.canopy, { shade: 0.8 });
  b.box(x - 0.71, FLOOR_Y + 0.5, z, 0.02, 0.5, 1.7, PALETTE.stationTrim, 0, { shade: 1 });
  for (const dz of [-0.9, 0.9]) b.cylinder(x + 0.55, FLOOR_Y + 1.2, z + dz, 0.035, 0.035, 1.5, PALETTE.navy, 8);
  b.box(x + 0.2, FLOOR_Y + 2.0, z, 1.8, 0.06, 2.1, PALETTE.stationPink, 0, { pattern: PATTERN.stripesZ, color2: PALETTE.stationTrim, scale: 0.26, shade: 1 });
  for (let dz = -0.95; dz <= 0.96; dz += 0.3) b.cylinder(x - 0.7, FLOOR_Y + 1.95, z + dz, 0.15, 0.15, 0.04, PALETTE.stationPink, 10, 'x', { shade: 1 });
  b.box(x - 0.2, FLOOR_Y + 1.05, z - 0.5, 0.6, 0.3, 0.5, PALETTE.oak, 0, { pattern: PATTERN.stripesZ, color2: '#A87544', scale: 0.1, shade: 0.85 });
  b.box(x - 0.2, FLOOR_Y + 1.05, z + 0.4, 0.5, 0.3, 0.6, '#D2A06C', 0, { pattern: PATTERN.stripesZ, color2: '#B3834F', scale: 0.1, shade: 0.85 });
  for (const dx of [-0.5, 0.5]) b.cylinder(x + dx, FLOOR_Y + 0.12, z + 0.95, 0.12, 0.12, 0.05, PALETTE.ink, 10, 'z');
  const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}

/** Brass for the band: a trumpet held out front, a tuba worn over the shoulder, a drum at the waist. */
function buildInstrument(kind: 'tuba' | 'drum' | 'trumpet'): THREE.Mesh {
  const b = new GeoBuilder();
  if (kind === 'trumpet') {
    b.cylinder(0.12, 0.82, 0.3, 0.02, 0.02, 0.36, PALETTE.brass, 8, 'z', { shade: 1 });
    b.cylinder(0.12, 0.82, 0.52, 0.07, 0.025, 0.1, PALETTE.brass, 10, 'z', { shade: 1 });
  } else if (kind === 'tuba') {
    b.cylinder(0.0, 0.7, 0.2, 0.12, 0.12, 0.3, PALETTE.brass, 12, 'y', { shade: 0.9 });
    b.cylinder(-0.14, 1.12, 0.12, 0.2, 0.08, 0.3, PALETTE.brass, 14, 'y', { shade: 1 });
  } else {
    b.cylinder(0, 0.55, 0.28, 0.2, 0.2, 0.22, PALETTE.stationTrim, 14, 'y', { shade: 0.9 });
    b.cylinder(0, 0.665, 0.28, 0.2, 0.2, 0.012, PALETTE.linen, 14, 'y', { shade: 1 });
    b.cylinder(0, 0.55, 0.28, 0.205, 0.205, 0.03, '#C0485C', 14, 'y', { shade: 1 });
  }
  const mesh = new THREE.Mesh(b.build(), MATERIALS.character);
  mesh.castShadow = true;
  return mesh;
}

/** A green flag on a short stick, held in the station master's hand. */
function buildFlag(): THREE.Mesh {
  const b = new GeoBuilder();
  b.cylinder(0, -0.25, 0, 0.014, 0.014, 0.62, PALETTE.walnut, 6, 'y', { shade: 1 });
  b.box(0, -0.44, 0.2, 0.02, 0.26, 0.36, '#3E9B5A', 0, { shade: 1 });
  const mesh = new THREE.Mesh(b.build(), MATERIALS.character);
  mesh.castShadow = true;
  return mesh;
}

/**
 * The newsstand (session 55, the owner's picks): Kenney's green-awning stall against the back railing, today's papers
 * laid on its counter and the Rail Gazette's headline on a board over it.
 */
function buildKiosk(headline: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const b = new GeoBuilder();
  const { x, z } = KIOSK_POS;
  const table = 0.8;
  buildStall(b, x, z, 1.3, 0.95, table, stallRecolor('#3F7A5E', '#B98A5E'), -Math.PI / 2);
  for (let i = 0; i < 4; i++) b.box(x - 0.15, FLOOR_Y + table + 0.02 + (i % 2) * 0.012, z - 0.42 + i * 0.28, 0.32, 0.02, 0.22, i % 2 ? '#F4EEE2' : '#E8DCC4', 0, { shade: 1 });
  const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.object = 'platform:newsstand';
  group.add(mesh);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.62), headline);
  board.position.set(x, FLOOR_Y + 2.75, z + 0.1);
  board.rotation.x = -0.35;
  group.add(board);
  return group;
}

/** The barrow's slatted bed is this high off the deck. */
const BARROW_TOP = 0.445;

type BagKind = 'trunk' | 'case' | 'hatbox' | 'duffel' | 'small';
/** Every bag slot on the barrow, in loading order: the bottom row of trunks and cases, then smaller things on top. */
const BAG_SLOTS: { x: number; z: number; y: number; kind: BagKind; color: string; trim: string }[] = (() => {
  const b = PLATFORM.barrow;
  const xs = [b.x0 + 0.2, b.x1 - 0.2];
  const zs = [b.z0 + 0.27, b.z0 + 0.69, b.z0 + 1.11, b.z0 + 1.53];
  const bottom: [BagKind, string, string][] = [
    ['trunk', '#7A4E34', PALETTE.brass], ['case', '#B8763E', '#5E3A24'], ['case', '#6A2E3A', PALETTE.brass], ['trunk', '#3E5470', '#C9B07A'],
    ['case', '#4E6B4A', '#E9DDBF'], ['trunk', '#8C5A3A', PALETTE.brass], ['case', '#2F4A6E', '#D9C9A3'], ['case', '#A4423A', '#F1E4CF'],
  ];
  const height = (k: BagKind): number => (k === 'trunk' ? 0.27 : 0.17);
  const slots: { x: number; z: number; y: number; kind: BagKind; color: string; trim: string }[] = [];
  bottom.forEach(([kind, color, trim], i) => slots.push({ x: xs[i % 2], z: zs[Math.floor(i / 2)], y: 0, kind, color, trim }));
  const top: [number, BagKind, string, string][] = [
    [0, 'hatbox', '#E7C9D2', '#B4566C'], [3, 'small', '#C8A15A', '#5E3A24'], [5, 'duffel', '#B9A98A', '#6E5B40'], [6, 'hatbox', '#BFD3C6', '#3F7A5E'],
  ];
  for (const [under, kind, color, trim] of top) {
    const base = slots[under];
    slots.push({ x: base.x, z: base.z, y: height(base.kind) + 0.006, kind, color, trim });
  }
  return slots;
})();

/** Builds every bag on the barrow into one geometry and returns where each slot's vertices end (draw ranges). */
function buildBarrowBags(): { geometry: THREE.BufferGeometry; ends: number[] } {
  const b = new GeoBuilder();
  BAG_SLOTS.forEach((slot, i) => {
    b.object(`platform:bag${i}`);
    const y = FLOOR_Y + BARROW_TOP + slot.y;
    const { x, z } = slot;
    switch (slot.kind) {
      case 'trunk':
        // A steamer trunk: a rounded leather box, two straps round it, brass corners, a lid seam.
        b.rounded(x, y + 0.135, z, 0.34, 0.27, 0.38, 0.03, slot.color, { shade: 0.82, surface: 'leather' });
        for (const dz of [-0.1, 0.1]) b.box(x, y + 0.135, z + dz, 0.346, 0.274, 0.03, '#4A3326', 0, { shade: 0.9 });
        b.box(x, y + 0.2, z, 0.346, 0.012, 0.384, shadeOf(slot.color), 0, { shade: 1 });
        for (const dx of [-0.16, 0.16]) for (const dz of [-0.18, 0.18]) b.box(x + dx, y + 0.255, z + dz, 0.035, 0.03, 0.035, slot.trim, 0, { shade: 1, surface: 'brass' });
        break;
      case 'case':
        // A suitcase lying flat: a soft-cornered case, a leather strap, the handle on its side, a luggage label.
        b.rounded(x, y + 0.085, z, 0.33, 0.17, 0.38, 0.035, slot.color, { shade: 0.85, surface: 'leather' });
        b.box(x, y + 0.085, z, 0.035, 0.174, 0.384, slot.trim, 0, { shade: 0.95 });
        b.box(x + 0.172, y + 0.11, z, 0.02, 0.03, 0.12, '#3A2A22', 0, { shade: 1 });
        b.box(x - 0.06, y + 0.172, z + 0.11, 0.09, 0.004, 0.06, '#F4EBD6', 0.3, { shade: 1 });
        break;
      case 'small':
        b.rounded(x, y + 0.07, z, 0.26, 0.14, 0.3, 0.03, slot.color, { shade: 0.85, surface: 'leather' });
        b.box(x, y + 0.142, z, 0.08, 0.012, 0.03, slot.trim, 0, { shade: 1 });
        break;
      case 'hatbox':
        // A round hat box with a striped band and a ribbon on the lid.
        b.cylinder(x, y + 0.08, z, 0.14, 0.14, 0.16, slot.color, 16, 'y', { pattern: PATTERN.stripesX, color2: '#FBF5EA', scale: 0.04, shade: 0.9 });
        b.cylinder(x, y + 0.166, z, 0.145, 0.145, 0.012, slot.trim, 16, 'y', { shade: 1 });
        break;
      case 'duffel':
        // A canvas holdall lying along the barrow, with leather ends.
        b.cylinder(x, y + 0.1, z, 0.1, 0.1, 0.32, slot.color, 12, 'z', { shade: 0.85 });
        for (const dz of [-0.16, 0.16]) b.cylinder(x, y + 0.1, z + dz, 0.102, 0.102, 0.02, slot.trim, 12, 'z', { shade: 0.9 });
        break;
    }
  });
  b.endObject();
  const geometry = b.build();
  const objects = (geometry.userData.objects ?? []) as { label: string; start: number; end: number }[];
  const ends = BAG_SLOTS.map((_, i) => objects.find((o) => o.label === `platform:bag${i}`)?.end ?? 0);
  return { geometry, ends };
}

function shadeOf(hex: string): string {
  const c = new THREE.Color(hex).multiplyScalar(0.72);
  return `#${c.getHexString()}`;
}

/**
 * A railway porter's luggage barrow (session 23, owner: "the baggage area… far more realistic"): a slatted oak
 * bed on an iron frame, two big spoked wheels under its middle, legs at the ends, low brass-capped end rails and a
 * long handle at the back.
 */
function buildBarrow(b: GeoBuilder): void {
  const r = PLATFORM.barrow;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const y = FLOOR_Y;
  b.object('platform:barrow');
  // The iron frame: two rails along the bed and cross members.
  for (const dx of [-w / 2 + 0.1, w / 2 - 0.1]) b.box(cx + dx, y + 0.38, cz, 0.05, 0.06, d, PALETTE.iron, 0, { shade: 0.85, surface: 'iron' });
  for (const dz of [-d / 2 + 0.06, 0, d / 2 - 0.06]) b.box(cx, y + 0.38, cz + dz, w - 0.08, 0.05, 0.05, PALETTE.iron, 0, { shade: 0.85, surface: 'iron' });
  // Five oak slats with gaps.
  const slats = 5;
  const sw = (w - 0.04) / slats;
  for (let i = 0; i < slats; i++) b.box(r.x0 + 0.02 + sw * (i + 0.5), y + BARROW_TOP - 0.02, cz, sw - 0.025, 0.04, d - 0.02, i % 2 ? PALETTE.oak : '#D9BC8E', 0, { shade: 0.95 });
  // The wheels: big iron-rimmed wheels with a hub, one each side under the middle.
  for (const sx of [-1, 1]) {
    const wx = cx + sx * (w / 2 + 0.035);
    b.cylinder(wx, y + 0.21, cz + 0.12, 0.21, 0.21, 0.045, '#2E2A30', 18, 'x', { shade: 0.9, surface: 'iron' });
    b.cylinder(wx + sx * 0.004, y + 0.21, cz + 0.12, 0.17, 0.17, 0.05, '#9C5B3B', 18, 'x', { shade: 0.95 });
    b.cylinder(wx + sx * 0.01, y + 0.21, cz + 0.12, 0.05, 0.05, 0.06, PALETTE.brass, 10, 'x', { shade: 1, surface: 'brass' });
  }
  // Legs at the front and the back.
  for (const dz of [-d / 2 + 0.1, d / 2 - 0.1]) for (const dx of [-w / 2 + 0.08, w / 2 - 0.08]) b.box(cx + dx, y + 0.18, cz + dz, 0.045, 0.36, 0.045, PALETTE.iron, 0, { shade: 0.8, surface: 'iron' });
  // Low end rails, brass-capped.
  for (const ez of [r.z0 + 0.02, r.z1 - 0.02]) {
    for (const dx of [-w / 2 + 0.04, w / 2 - 0.04]) {
      b.box(cx + dx, y + BARROW_TOP + 0.16, ez, 0.035, 0.32, 0.035, PALETTE.iron, 0, { shade: 0.85, surface: 'iron' });
      b.sphere(cx + dx, y + BARROW_TOP + 0.335, ez, 0.028, PALETTE.brass, 0, 1, { shade: 1, surface: 'brass' });
    }
    b.box(cx, y + BARROW_TOP + 0.29, ez, w - 0.08, 0.03, 0.03, PALETTE.iron, 0, { shade: 0.9, surface: 'iron' });
  }
  // The handle: two shafts from the back rising to a wooden bar.
  for (const dx of [-0.22, 0.22]) b.add(new THREE.BoxGeometry(0.035, 0.035, 0.62), PALETTE.iron, cx + dx, y + 0.62, r.z1 + 0.25, -0.62, 0, 0, { shade: 0.9, surface: 'iron' });
  b.cylinder(cx, y + 0.8, r.z1 + 0.5, 0.025, 0.025, 0.52, PALETTE.walnut, 8, 'x', { shade: 1 });
  b.endObject();
  // A little enamel "luggage" plate on a post at the barrow's front corner.
  b.object('platform:luggageSign');
  b.cylinder(r.x1 + 0.12, y + 0.62, r.z0 - 0.12, 0.022, 0.026, 1.24, PALETTE.navy, 8, 'y', { shade: 0.9 });
  b.rounded(r.x1 + 0.12, y + 1.3, r.z0 - 0.12, 0.05, 0.22, 0.34, 0.03, PALETTE.navy, { shade: 1 });
  b.box(r.x1 + 0.149, y + 1.3, r.z0 - 0.12, 0.008, 0.08, 0.2, PALETTE.creamBand, 0, { shade: 1 });
  b.box(r.x1 + 0.149, y + 1.36, r.z0 - 0.12, 0.008, 0.02, 0.12, PALETTE.brass, 0, { shade: 1 });
  b.endObject();
}






/**
 * Phase 2, the restock cart: a wooden handcart along the platform edge loaded with what the train runs on: folded
 * towels in stacks, toilet rolls in a wicker basket and snack boxes, its handle toward the rear.
 */
/** Board colours in the Surfboard Rack (bottom to top), each with a white stripe down its middle. */
const SURF_RACK_BOARDS = ['#3E8FC2', '#F2B134', '#E0559A', '#4FB89A'];

/**
 * Phase 4, the Surfboard Rack: two timber A-frames joined by rails, low enough that the train's windows stay in view
 * over it, with four boards lying in two tiers (nose toward the front of the train).
 */
function buildSurfRack(b: GeoBuilder, at: { x: number; z: number }): void {
  const y = FLOOR_Y;
  const len = 1.7;
  const z0 = at.z - len / 2 + 0.12;
  const z1 = at.z + len / 2 - 0.12;
  b.object('platform:surfRack');
  for (const z of [z0, z1]) {
    for (const dx of [-0.32, 0.32]) b.box(at.x + dx, y + 0.45, z, 0.07, 0.9, 0.07, '#B98B5A', 0, { shade: 0.85, detail: 'wood' });
    b.box(at.x, y + 0.86, z, 0.72, 0.07, 0.08, '#B98B5A', 0, { shade: 0.85, detail: 'wood' });
    for (const ty of [0.3, 0.62]) b.box(at.x, y + ty, z, 0.72, 0.05, 0.08, '#9C7046', 0, { shade: 0.85, detail: 'wood' });
  }
  for (const ty of [0.3, 0.62]) for (const dx of [-0.32, 0.32]) b.box(at.x + dx, y + ty - 0.04, at.z, 0.04, 0.04, z1 - z0, '#9C7046', 0, { shade: 0.85 });
  b.endObject();
  b.object('platform:surfBoards');
  SURF_RACK_BOARDS.forEach((colour, i) => {
    const bx = at.x + (i % 2 === 0 ? -0.17 : 0.17);
    const by = y + (i < 2 ? 0.35 : 0.67);
    b.add(new THREE.SphereGeometry(0.5, 16, 8).scale(0.3, 0.05, len), colour, bx, by, at.z, 0, 0, 0, { shade: 0.95, surface: 'varnish' });
    b.box(bx, by + 0.026, at.z, 0.035, 0.004, len - 0.4, '#FFFFFF', 0, { shade: 1 });
  });
  b.endObject();
}

/**
 * Phase 4 (owner: "the ice-cream cart becomes the normal supply cart on Route 2"): on a route whose supply cart is an
 * ice-cream cart, the same cart in cream and sea blue under a short striped awning, cones on its lid beside the boxes.
 */
function buildIceCreamCart(b: GeoBuilder): void {
  const r = PLATFORM.restock;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0 - 0.3;
  const y = FLOOR_Y;
  const top = y + 0.78;
  b.object('platform:restockCart');
  b.rounded(cx, y + 0.5, cz, w, 0.56, d, 0.06, '#F4EEDF', { shade: 0.9, surface: 'paint' });
  b.box(cx + w / 2 + 0.004, y + 0.5, cz, 0.008, 0.2, d - 0.16, '#2F7FC1', 0, { shade: 1 });
  b.box(cx, top + 0.01, cz, w + 0.04, 0.03, d + 0.04, '#2F7FC1', 0, { shade: 0.95, surface: 'paint' });
  for (const sx of [-1, 1]) {
    const wx = cx + sx * (w / 2 + 0.04);
    b.cylinder(wx, y + 0.22, cz + 0.1, 0.22, 0.22, 0.05, '#2E2A30', 18, 'x', { shade: 0.9, surface: 'iron' });
    b.cylinder(wx + sx * 0.012, y + 0.22, cz + 0.1, 0.06, 0.06, 0.065, '#F4EEDF', 10, 'x', { shade: 1 });
  }
  // A short awning on two poles at the handle end, white and sea-blue stripes.
  for (const dx of [-w / 2 + 0.05, w / 2 - 0.05]) b.cylinder(cx + dx, top + 0.28, cz + d / 2 - 0.05, 0.015, 0.015, 0.56, PALETTE.chrome, 6, 'y', { surface: 'steel' });
  b.box(cx, top + 0.58, cz + d / 2 - 0.25, w + 0.1, 0.03, 0.5, '#2F7FC1', 0, { pattern: PATTERN.stripesX, color2: '#FFFFFF', scale: 0.12, shade: 0.95, surface: 'fabric' });
  for (const dx of [-0.22, 0.22]) b.add(new THREE.BoxGeometry(0.04, 0.04, 0.5), PALETTE.chrome, cx + dx, y + 0.72, cz + d / 2 + 0.2, -0.5, 0, 0, { shade: 0.9, surface: 'steel' });
  b.endObject();
  b.object('platform:restockGoods');
  const pe = modelEntry('parcel');
  const ps = 0.34 / (pe.max[0] - pe.min[0]);
  for (const [dz, rot] of [[-0.38, 0.1], [0.0, -0.08]] as const) b.model('parcel', cx, top + 0.025, cz + dz, rot, ps, ps, ps, { surface: 'matte', shade: 0.9 });
  const ie = modelEntry('ice_cream');
  const is = 0.18 / (ie.max[1] - ie.min[1]);
  for (const dx of [-0.15, 0.0, 0.15]) b.model('ice_cream', cx + dx, top + 0.025, cz + 0.32, 0, is, is, is, { surface: 'matte', shade: 0.9 });
  b.endObject();
}

function buildRestockCart(b: GeoBuilder): void {
  if (ACTIVE_ROUTE.station.supplyCart === 'icecream') {
    buildIceCreamCart(b);
    return;
  }
  const r = PLATFORM.restock;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0 - 0.3;
  const y = FLOOR_Y;
  const bed = y + 0.5;
  b.object('platform:restockCart');
  // The bed and its low plank sides, painted the station's green with oak tops.
  b.box(cx, bed - 0.03, cz, w, 0.06, d, PALETTE.oak, 0, { shade: 0.9, detail: 'wood' });
  for (const dx of [-w / 2 + 0.025, w / 2 - 0.025]) b.box(cx + dx, bed + 0.09, cz, 0.05, 0.18, d, '#3F6B4F', 0, { shade: 0.85 });
  for (const ez of [cz - d / 2 + 0.025, cz + d / 2 - 0.025]) b.box(cx, bed + 0.09, ez, w, 0.18, 0.05, '#3F6B4F', 0, { shade: 0.85 });
  for (const dx of [-w / 2 + 0.025, w / 2 - 0.025]) b.box(cx + dx, bed + 0.185, cz, 0.06, 0.02, d + 0.02, '#D9BC8E', 0, { shade: 1 });
  // Two big spoked wheels under the middle and a pair of legs at the front.
  for (const sx of [-1, 1]) {
    const wx = cx + sx * (w / 2 + 0.04);
    b.cylinder(wx, y + 0.27, cz + 0.1, 0.27, 0.27, 0.05, '#2E2A30', 18, 'x', { shade: 0.9, surface: 'iron' });
    b.cylinder(wx + sx * 0.004, y + 0.27, cz + 0.1, 0.22, 0.22, 0.055, '#9C5B3B', 18, 'x', { shade: 0.95 });
    b.cylinder(wx + sx * 0.012, y + 0.27, cz + 0.1, 0.06, 0.06, 0.065, PALETTE.brass, 10, 'x', { shade: 1, surface: 'brass' });
  }
  for (const dx of [-w / 2 + 0.08, w / 2 - 0.08]) b.box(cx + dx, y + 0.24, cz - d / 2 + 0.1, 0.05, 0.48, 0.05, PALETTE.iron, 0, { shade: 0.8, surface: 'iron' });
  // The handle: two shafts out of the back to a wooden bar.
  for (const dx of [-0.22, 0.22]) b.add(new THREE.BoxGeometry(0.04, 0.04, 0.6), PALETTE.iron, cx + dx, y + 0.66, cz + d / 2 + 0.24, -0.5, 0, 0, { shade: 0.9, surface: 'iron' });
  b.cylinder(cx, y + 0.8, cz + d / 2 + 0.5, 0.026, 0.026, 0.52, PALETTE.walnut, 8, 'x', { shade: 1 });
  b.endObject();
  // Session 55: the load, boxes of supplies for the lobby's cupboard (Tiny Treats' parcels), two on one.
  b.object('platform:restockGoods');
  const pe = modelEntry('parcel');
  const ps = 0.36 / (pe.max[0] - pe.min[0]);
  for (const [dx, dz, dy, rot] of [[0, -0.4, 0, 0.1], [0, 0.05, 0, -0.08], [0, -0.18, 0.25, 0.3]] as const) b.model('parcel', cx + dx, bed + dy, cz + dz, rot, ps, ps, ps, { surface: 'matte', shade: 0.9 });
  b.endObject();
}

/** A platform weighing machine beside the barrow: a brass plate, a column and a round dial facing the platform. */
/** A bench's length on the platform (metres); its height and depth follow the model's own proportions. */
const BENCH_LENGTH = 1.4;

/** Fits a model to a height, standing on y (uniform scale). */
function fitModel(b: GeoBuilder, id: Parameters<typeof modelEntry>[0], x: number, y: number, z: number, height: number, rotY = 0, recolor: ReturnType<typeof key>[] = [], surface: 'foliage' | 'wood' | 'paint' | 'matte' = 'foliage'): void {
  const e = modelEntry(id);
  const sc = height / (e.max[1] - e.min[1]);
  b.model(id, x, y, z, rotY, sc, sc, sc, { recolor, surface, shade: 0.85 });
}

/** A wooden planter by the railing (session 51b): a Tiny Treats bush in it, flowers round its edge. */
function buildPlanter(b: GeoBuilder, x: number, z: number): void {
  const y = FLOOR_Y;
  b.rounded(x, y + 0.17, z, 0.66, 0.34, 0.66, 0.05, '#7A5236', { shade: 0.85, surface: 'wood' });
  b.box(x, y + 0.335, z, 0.6, 0.02, 0.6, '#4A3628', 0, { shade: 0.9 });
  fitModel(b, 'park_bush', x, y + 0.34, z, 0.38);
  fitModel(b, 'flower_white', x - 0.2, y + 0.34, z + 0.2, 0.08, 0.4);
  fitModel(b, 'flower_blue', x + 0.2, y + 0.34, z - 0.19, 0.08, 1.1);
}

/** Session 55: Kenney's market stall in our colours: its awning (red in the model) in `awning`, its wood in oak. */
function stallRecolor(awning: string, wood = '#C99A68'): Recolor[] {
  return [
    { hue: [340, 360], sat: [0.4, 1], ref: '#CB4B5C', to: awning },
    { hue: [150, 175], sat: [0.4, 1], ref: '#47A289', to: awning },
    { hue: [10, 30], sat: [0.35, 0.7], val: [0.6, 0.9], ref: '#CC8665', to: wood },
  ];
}

/** Session 55: a Kenney stall fitted to a footprint (`w` across the platform, `d` along it), its table `table` m up. */
function buildStall(b: GeoBuilder, x: number, z: number, w: number, d: number, table: number, recolor: Recolor[], rotY = 0): void {
  // The model's table top is at 0.37 of its 1.24 height (scripts: modely.cjs).
  const sy = table / 0.37;
  b.model('stall_red', x, FLOOR_Y, z, rotY, w, sy, d, { recolor, surface: 'wood', shade: 0.85 });
}

/**
 * The ticket stand (session 23; session 55, the owner's picks): Tiny Treats' panelled counter with its till, and a
 * "Tickets" board on a post at its front end. The Ticket Office upgrade (`office`) makes it a booth: Kenney's stall in
 * navy, its table the counter, the till on it. Low, so the traveller at the window is never hidden from the camera.
 */
/**
 * A shop's board turned to the camera (owner: "the signage of both train works and ticket kiosk… weirdly tilted"): the
 * boards faced down the platform and leaned back, so from the diagonal camera they read as skewed parallelograms. Now
 * each stands upright, turned to the camera's heading and leaning back a touch, so it reads as a straight board.
 */
function faceCamera(sign: THREE.Object3D): void {
  sign.rotation.order = 'YXZ';
  sign.rotation.y = (VISUALS.camera.trainYawDeg * Math.PI) / 180;
  sign.rotation.x = -0.32;
}

function buildTicketStand(b: GeoBuilder, _lamps: GeoBuilder, dz = 0, office = false): void {
  const c = PLATFORM.counter;
  const r = { x0: c.x0, z0: c.z0 + dz, x1: c.x1, z1: c.z1 + dz };
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const y = FLOOR_Y;
  let top: number;
  b.object('platform:ticketStand');
  top = y + COUNTER_TOP;
  // Tiny Treats' counter (2 × 1.5 × 1 m) turned along the platform.
  b.model('counter', cx, y, cz, Math.PI / 2, d / 2, 0.98, w / 1.5, { recolor: [key('ttWood', '#B98A5E'), key('ttLight', PALETTE.navy), key('ttMid', PALETTE.navyDark)], surface: 'varnish', shade: 0.85 });
  b.endObject();
  // Session 57 (owner: the navy stall "looks very weird, out of place, not a level up"): the Ticket Office builds a
  // booking office round the counter (Station Picks 2, T1).
  if (office) buildBookingOffice(b, r, PALETTE.navy, undefined, true);
  // On the counter: the till in the middle, a small rack of tickets at the front end.
  b.object('platform:till');
  {
    const e = modelEntry('till');
    const sc = 0.34 / (e.max[1] - e.min[1]);
    b.model('till', cx + 0.05, top, cz + 0.15, -Math.PI / 2, sc, sc, sc, { surface: 'paint' });
  }
  b.object('platform:ticketRack');
  b.box(cx + 0.06, top + 0.07, r.z0 + 0.25, 0.22, 0.14, 0.26, PALETTE.walnut, 0, { shade: 0.85 });
  const colors = ['#F4EBD6', '#F2B8B0', '#BFD8B5', '#F4EBD6', '#C9D6EA', '#F2D58C'];
  colors.forEach((col, i) => b.box(cx + (i % 2) * 0.1, top + 0.16, r.z0 + 0.17 + Math.floor(i / 2) * 0.08, 0.08, 0.04, 0.06, col, 0, { shade: 1 }));
  b.endObject();
  // Visual overhaul (owner, 24 Nov: "add the lamp on the ticket booth", ref 1): a lamp at the counter's back end. Owner (1 Dec:
  // "way too harsh and weird… more natural and lived in"): a brass foot and stem under a dim amber glass shade with a
  // brass finial; its light is where it falls (`DESK_LAMP`, `buildDeskLight`). A mug
  // of tea beside it: someone works here.
  if (NEW_LOOK) {
    const lx = cx - 0.12;
    const lz = r.z1 - 0.2;
    b.object('platform:deskLamp');
    b.cylinder(lx, top + 0.012, lz, 0.07, 0.08, 0.024, PALETTE.brass, 14, 'y', { shade: 1, surface: 'brass' });
    b.cylinder(lx, top + 0.125, lz, 0.011, 0.011, 0.21, PALETTE.brass, 8, 'y', { shade: 1, surface: 'brass' });
    // The shade glows by its own colour (the lamp material's glow is one bright cream for every lamp, which bloomed).
    b.cylinder(lx, top + 0.258, lz, 0.034, 0.09, 0.07, DESK_LAMP.shade, 16, 'y', { shade: 1, surface: { roughness: 0.35, metalness: 0, glow: DESK_LAMP.shadeGlow } });
    b.sphere(lx, top + 0.302, lz, 0.016, PALETTE.brass, 1, 1, { shade: 1, surface: 'brass' });
    b.endObject();
    b.object('platform:deskMug');
    fitModel(b, 'mug', cx + 0.13, top, lz + 0.02, 0.08, 2.2, [], 'matte');
    b.endObject();
  }
  // The "Tickets" board's post at the counter's front end (the board itself is a painted plane, see PlatformView); with
  // the kiosk it stands just outside its front wall.
  const postZ = r.z0 - (office ? 0.3 : 0.16);
  b.object('platform:ticketSignPost');
  b.cylinder(cx, y + 1.0, postZ, 0.026, 0.03, 2.0, PALETTE.navy, 8, 'y', { shade: 0.9 });
  b.box(cx, y + 2.02, postZ, 0.06, 0.04, 0.06, PALETTE.brass, 0, { shade: 1, surface: 'brass' });
  b.endObject();
}

/** A bench by the back railing: oak slats along the platform, iron ends, its back to the railing. */
function buildBench(b: GeoBuilder, r: Rect): void {
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const d = r.z1 - r.z0;
  const y = FLOOR_Y;
  b.object('platform:bench');
  {
    // Session 51: Tiny Treats' park bench (slatted wood on iron ends), its back to the railing.
    // Session 51b (owner: "the benches… don't feel like they belong"): at its own proportions (it was squashed to the
    // rect, flat and thin), its back to the railing, the seat reaching out onto the platform.
    const e = modelEntry('bench');
    const sc = Math.min(d * 0.8, BENCH_LENGTH) / (e.max[0] - e.min[0]);
    const deep = (e.max[2] - e.min[2]) * sc;
    b.model('bench', r.x1 - deep / 2, y, cz, -Math.PI / 2, sc, sc, sc, {
      recolor: [key('ttWood', PALETTE.oak), key('ttMid', PALETTE.navy), key('ttLight', PALETTE.navy)],
      surface: 'wood',
    });
    b.endObject();
    return;
  }
  for (let i = 0; i < 3; i++) b.box(r.x0 + 0.07 + i * 0.1, y + 0.42, cz, 0.08, 0.035, d - 0.08, PALETTE.oak, 0, { shade: 1 });
  for (let i = 0; i < 2; i++) b.box(r.x1 - 0.06, y + 0.6 + i * 0.13, cz, 0.035, 0.08, d - 0.08, PALETTE.oak, 0, { shade: 1 });
  for (const dz of [-d / 2 + 0.08, d / 2 - 0.08]) {
    b.box(cx, y + 0.2, r.z0 + d / 2 + dz, r.x1 - r.x0 - 0.04, 0.4, 0.05, PALETTE.navy, 0, { shade: 0.85, surface: 'iron' });
    b.box(r.x1 - 0.06, y + 0.62, r.z0 + d / 2 + dz, 0.05, 0.44, 0.05, PALETTE.navy, 0, { shade: 0.85, surface: 'iron' });
  }
  b.endObject();
}

/**
 * The station bell (session 29): an iron post with a scrolled bracket, a brass hand bell hanging from it. The
 * conductor rings it at a stop and the latecomers hurry out of the station house.
 */
function buildBellPost(b: GeoBuilder): void {
  const y = FLOOR_Y;
  const { x, z } = PLATFORM.bell;
  b.object('platform:bellPost');
  b.cylinder(x, y + 0.08, z, 0.12, 0.15, 0.16, PALETTE.navy, 12, 'y', { shade: 0.8, surface: 'iron' });
  b.cylinder(x, y + 0.75, z, 0.035, 0.045, 1.35, PALETTE.navy, 10, 'y', { shade: 0.88, surface: 'iron' });
  // The bracket reaches toward the platform's edge, the bell under its tip.
  b.box(x - 0.17, y + 1.38, z, 0.36, 0.04, 0.04, PALETTE.navy, 0, { shade: 1, surface: 'iron' });
  b.sphere(x, y + 1.46, z, 0.04, PALETTE.brass, 0, 1, { shade: 1, surface: 'brass' });
  b.cylinder(x - 0.32, y + 1.32, z, 0.012, 0.012, 0.08, PALETTE.iron, 6, 'y', { shade: 1 });
  // Session 55: KayKit's brass hand bell under the bracket's tip.
  const e = modelEntry('hand_bell');
  const sc = 0.28 / (e.max[1] - e.min[1]);
  b.model('hand_bell', x - 0.32, y + 1.02, z, 0, sc, sc, sc, { surface: 'brass', shade: 1 });
  b.endObject();
}

/**
 * A platform lamp post: the one lamp-post family's tall lantern (world/LampPost.ts, session 69); on the coast (new
 * look) a tall tiki torch with a lit flame instead.
 */
function platformLamp(b: GeoBuilder, lamps: GeoBuilder, x: number, z: number): void {
  const y = FLOOR_Y;
  if (NEW_LOOK && ACTIVE_ROUTE.id === 'riviera') {
    b.object('platform:lampPost');
    const e = modelEntry('tiki_torch');
    const sc = 2.3 / (e.max[1] - e.min[1]);
    b.model('tiki_torch', x, y, z, 0, sc * 1.3, sc, sc * 1.3, { shade: 0.95, surface: 'wood' });
    b.endObject();
    lamps.object('platform:lampPost~glow');
    lamps.sphere(x, y + 2.3 - 0.09 * sc, z, 0.075 * sc, '#FFB347', 1, 1.5);
    lamps.endObject();
    return;
  }
  buildLampPost(b, lamps, x, y, z, 'tall', 'platform:lampPost');
}

/**
 * The station house, ahead of the train behind the railing (session 23). The camera sees its roof and its end
 * facing the train's rear, so that is its front: lamplit windows, a clock in the gable and the doors travellers
 * come out of, beside the way onto the platform.
 */
function buildStationHouse(b: GeoBuilder, lamps: GeoBuilder, x1: number, gate: number): void {
  // Session 55 (the owner's picks): Tiny Treats' cottage, its porch toward the train's rear, in the station's cream
  // with its own red roof; door lanterns either side of the porch.
  const e = modelEntry('station_house');
  const sc = 0.82;
  const zf = gate - GATE_HALF - 0.15;
  const cx = x1 + 0.45 + ((e.max[0] - e.min[0]) * sc) / 2;
  const cz = zf - ((e.max[2] - e.min[2]) * sc) / 2;
  b.object('platform:stationHouse');
  b.model('station_house', cx, 0.1, cz, 0, sc, sc, sc, {
    recolor: [key('ttLight', PALETTE.stationPink), key('ttMid', '#D9C7A8'), key('ttDark', '#5B4A3A')],
    surface: 'paint',
    shade: 0.85,
  });
  b.endObject();
  const doorX = PLATFORM.houseDoor.x;
  for (const dx of [-0.75, 0.75]) {
    lamps.object('platform:doorLantern~glow');
    lamps.box(doorX + dx, 2.1, zf + 0.12, 0.14, 0.22, 0.14, PALETTE.lampShade, 0);
  }
  lamps.endObject();
}

/**
 * The station's forecourt beyond the back railing (session 30, owner: "the background in station is quite unpolished,
 * make the environment better and more lived in"): a grass verge with clipped hedges and flower beds along the railing,
 * a cobbled lane with kerbs and street lamps, and across it the front gardens of the village behind picket fences
 * (shrubs, flower beds, a water butt, a bench), with bicycles, a handcart of crates, a postbox and a flower barrow by
 * the way in. Everything is low: the camera looks over it at the platform (nothing here stands higher than the lamps).
 */
function buildForecourt(flat: GeoBuilder, b: GeoBuilder, lamps: GeoBuilder, x1: number, z0: number, z1: number, gate: number): void {
  const G = 0.12;
  const top = G + 0.03;
  const width = 9.4;
  const zc = (z0 + z1) / 2;
  const length = z1 - z0;
  const laneX0 = x1 + 2.05;
  const laneX1 = x1 + 5.0;
  // Where the station house stands, and the path from the way in down to the lane.
  const houseZ1 = gate - GATE_HALF - 0.15;
  const houseZ0 = houseZ1 - 8.6;
  const inHouse = (z: number, margin: number): boolean => z > houseZ0 - margin && z < houseZ1 + margin;
  const atGate = (z: number, margin: number): boolean => Math.abs(z - gate) < GATE_HALF + margin;

  // The ground: grass, the lane and its kerbs, the path from the gate, the garden path.
  flat.object('forecourt:grass');
  flat.box(x1 + width / 2, G - 0.12, zc, width, 0.3, length, '#6E9A5C', 0, { shade: 1, detail: 'grass' });
  // The paving lies flush on the grass: flat dressing, not an object of its own.
  flat.endObject();
  for (const [a, c] of [[z0, houseZ0 - 0.3], [houseZ1 + 0.1, z1]] as [number, number][]) {
    if (c <= a) continue;
    const mid = (a + c) / 2;
    flat.box((laneX0 + laneX1) / 2, top + 0.012, mid, laneX1 - laneX0, 0.024, c - a, '#8E8A86', 0, { shade: 1, detail: 'paving' });
    for (const kx of [laneX0 - 0.08, laneX1 + 0.08]) flat.box(kx, top + 0.04, mid, 0.16, 0.08, c - a, '#C9C1B2', 0, { shade: 1 });
    flat.box(laneX1 + 0.5, top + 0.008, mid, 0.7, 0.016, c - a, '#B9AE97', 0, { shade: 1 });
  }
  flat.box((x1 + laneX0) / 2, top + 0.01, gate, laneX0 - x1, 0.02, GATE_HALF * 2, '#B4A893', 0, { shade: 1, detail: 'paving' });
  flat.endObject();

  let k = 7;
  const rnd = (): number => {
    k = (k * 9301 + 49297) % 233280;
    return k / 233280;
  };
  const flowers = ['#E58A9E', '#F2D16B', '#F4F1EA', '#B78BD6', '#E7814F'];
  const hedgeGreen = '#5E8A55';
  void hedgeGreen;

  // Along the railing: clipped hedges, a flower bed between every two.
  for (let z = z0 + 1; z < z1 - 2; z += 4.2) {
    if (atGate(z, 2.4) || inHouse(z, 1)) continue;
    b.object('forecourt:hedge');
    {
      // Session 51: Tiny Treats' clipped hedge, along the railing.
      const e = modelEntry('hedge');
      b.model('hedge', x1 + 0.75, top, z + 1.2, Math.PI / 2, 2.4 / (e.max[0] - e.min[0]), 0.9 / (e.max[1] - e.min[1]), 0.8 / (e.max[2] - e.min[2]), { surface: 'foliage', shade: 0.8 });
    }
    b.object('forecourt:bed');
    b.rounded(x1 + 0.75, top + 0.07, z + 3.2, 0.9, 0.14, 1.3, 0.1, '#6B4C38', { shade: 0.9 });
    for (let i = 0; i < 6; i++) fitModel(b, i % 2 ? 'flower_blue' : 'flower_white', x1 + 0.52 + (i % 2) * 0.44, top + 0.14, z + 2.75 + Math.floor(i / 2) * 0.45, 0.1, i * 0.9);
    fitModel(b, 'grass_tuft', x1 + 0.75, top + 0.14, z + 3.2, 0.22);
  }
  b.endObject();

  // Street lamps on the far kerb, their heads lit.
  for (let z = z0 + 3; z < z1 - 2; z += 9) {
    if (inHouse(z, 1)) continue;
    const lx = laneX1 + 0.32;
    buildLampPost(b, lamps, lx, top, z, 'tall', 'forecourt:lamp');
  }

  // Across the lane: the village's front gardens behind a white picket fence, a gate in it every garden.
  const fenceX = laneX1 + 1.0;
  for (let z = z0 + 0.5; z < z1 - 1; z += 6) {
    if (inHouse(z, 1.5)) continue;
    b.object('forecourt:fence');
    b.box(fenceX, top + 0.3, z + 2.5, 0.04, 0.05, 4.8, '#EDE6D8', 0, { shade: 1 });
    b.box(fenceX, top + 0.15, z + 2.5, 0.04, 0.05, 4.8, '#EDE6D8', 0, { shade: 1 });
    for (let pz = z + 0.15; pz < z + 4.9; pz += 0.3) b.box(fenceX, top + 0.24, pz, 0.05, 0.48, 0.07, '#F4EEE2', 0, { shade: 0.9 });
    const garden = Math.floor((z - z0) / 6);
    const kind = garden % 4;
    const gx = fenceX + 1.6;
    const gz = z + 2.5;
    b.object('forecourt:garden');
    // Every garden: a path to the cottage, round shrubs and a bed of flowers.
    b.box(gx, top + 0.006, gz + 2.65, 3.0, 0.012, 0.7, '#B9AE97', 0, { shade: 1 });
    fitModel(b, 'park_bush', fenceX + 0.6, top, z + 0.7, 0.55, garden);
    fitModel(b, 'park_bush_large', fenceX + 2.6, top, z + 1.0, 0.75, garden * 2);
    b.rounded(gx, top + 0.06, gz + 0.4, 1.8, 0.12, 0.7, 0.08, '#6B4C38', { shade: 0.9 });
    for (let i = 0; i < 7; i++) fitModel(b, (i + garden) % 2 ? 'flower_blue' : 'flower_white', gx - 0.75 + i * 0.25, top + 0.12, gz + 0.4 + (i % 2 ? 0.14 : -0.14), 0.09, i);
    if (kind === 0) {
      // A garden bench and a water butt.
      b.box(gx + 0.5, top + 0.24, gz - 1.4, 0.4, 0.05, 1.2, '#8A6A4E', 0, { shade: 0.9, surface: 'wood' });
      b.box(gx + 0.68, top + 0.45, gz - 1.4, 0.05, 0.38, 1.2, '#8A6A4E', 0, { shade: 0.9, surface: 'wood' });
      for (const dz of [-0.52, 0.52]) b.box(gx + 0.5, top + 0.11, gz - 1.4 + dz, 0.36, 0.22, 0.05, '#3A3A40', 0, { shade: 0.9 });
      b.cylinder(fenceX + 3.4, top + 0.35, gz + 1.5, 0.26, 0.24, 0.7, '#4D6E8A', 14, 'y', { shade: 0.85 });
    } else if (kind === 1) {
      // A vegetable patch in rows and an upturned wheelbarrow.
      for (let r = 0; r < 3; r++) {
        b.box(gx - 0.2 + r * 0.42, top + 0.05, gz - 1.3, 0.3, 0.1, 1.6, '#5A4030', 0, { shade: 0.9 });
        for (let i = 0; i < 4; i++) b.sphere(gx - 0.2 + r * 0.42, top + 0.16, gz - 1.9 + i * 0.4, 0.1, '#7FA65A', 0, 0.8, { shade: 0.9, surface: 'foliage' });
      }
      b.rounded(fenceX + 3.3, top + 0.22, gz + 1.4, 0.55, 0.3, 0.8, 0.1, '#7D8C99', { shade: 0.85 });
    } else if (kind === 2) {
      // A washing line between two posts with a few things pegged out.
      for (const dz of [-1.5, 0.9]) b.box(gx + 0.6, top + 0.75, gz + dz, 0.05, 1.5, 0.05, '#8A6A4E', 0, { shade: 0.9 });
      b.box(gx + 0.6, top + 1.42, gz - 0.3, 0.01, 0.01, 2.4, '#DDD6C8', 0, { shade: 1 });
      ['#F4F1EA', '#9DB8CF', '#E8A0A8', '#F4F1EA'].forEach((c, i) => b.box(gx + 0.6, top + 1.22, gz - 1.2 + i * 0.55, 0.02, 0.36, 0.34, c, 0, { shade: 0.95, surface: 'fabric' }));
    } else {
      // A little apple tree and a bird table.
      fitModel(b, 'park_tree', gx + 0.4, top, gz - 1.2, 2.2, garden);
      b.cylinder(fenceX + 3.2, top + 0.5, gz + 1.4, 0.03, 0.03, 1.0, '#8A6A4E', 6, 'y', { shade: 0.9 });
      b.box(fenceX + 3.2, top + 1.02, gz + 1.4, 0.36, 0.04, 0.36, '#8A6A4E', 0, { shade: 0.9, surface: 'wood' });
    }
  }
  b.endObject();

  // Things in the lane and by the way in: bicycles against the hedge, a handcart of crates, a postbox, a flower barrow.
  const bikeZ = gate + GATE_HALF + 1.4;
  for (const dz of [0, 1.2]) {
    b.object('forecourt:bicycle');
    const bx = x1 + 1.55;
    for (const wz of [-0.32, 0.32]) b.add(new THREE.TorusGeometry(0.2, 0.022, 6, 16), '#2B2733', bx, top + 0.22, bikeZ + dz + wz, 0, Math.PI / 2, 0, { shade: 1 });
    b.box(bx, top + 0.36, bikeZ + dz, 0.03, 0.03, 0.6, dz < 0.5 ? '#C0485C' : '#3D7CC9', 0, { shade: 1 });
    b.box(bx, top + 0.5, bikeZ + dz - 0.12, 0.08, 0.025, 0.14, '#3A3330', 0, { shade: 1 });
    b.box(bx, top + 0.55, bikeZ + dz + 0.3, 0.32, 0.02, 0.02, '#2B2733', 0, { shade: 1 });
  }
  b.object('forecourt:handcart');
  const cz = gate + GATE_HALF + 4.2;
  const cx = laneX0 + 0.75;
  b.box(cx, top + 0.38, cz, 0.8, 0.06, 1.2, '#8A6A4E', 0, { shade: 0.9, surface: 'wood' });
  for (const wz of [-0.4, 0.4]) b.cylinder(cx - 0.42, top + 0.22, cz + wz, 0.22, 0.22, 0.05, '#4A3A30', 14, 'x', { shade: 1 });
  b.box(cx + 0.55, top + 0.42, cz, 0.5, 0.03, 0.03, '#8A6A4E', 0, { shade: 1 });
  [['#C9A46A', -0.28], ['#B5835A', 0.25], ['#D9BC8E', 0]].forEach(([c, dz], i) => b.box(cx - 0.05, top + 0.56 + (i === 2 ? 0.26 : 0), cz + (dz as number), 0.5, 0.26, 0.45, c as string, 0, { shade: 0.85, surface: 'wood' }));
  b.object('forecourt:postbox');
  const px = x1 + 1.75;
  const pz = gate - GATE_HALF - 0.55;
  if (!inHouse(pz, -0.1) || true) {
    // Session 51: Tiny Treats' letterbox on its post, painted pillar-box red.
    const e = modelEntry('postbox');
    const sc = 1.15 / (e.max[1] - e.min[1]);
    b.model('postbox', px, top, gate + GATE_HALF + 0.5, -Math.PI / 2, sc, sc, sc, { recolor: [key('cover', '#C8343A'), key('ttWood', '#5A3A2A')], surface: 'paint' });
  }
  void pz;
  b.object('forecourt:flowerBarrow');
  const fz = gate + GATE_HALF + 6.8;
  const fx = laneX0 + 0.85;
  b.box(fx, top + 0.5, fz, 0.9, 0.14, 1.5, '#3F7A5E', 0, { shade: 0.9, surface: 'paint' });
  for (const wz of [-0.55, 0.55]) b.cylinder(fx - 0.48, top + 0.28, fz + wz, 0.28, 0.28, 0.05, '#4A3A30', 14, 'x', { shade: 1 });
  for (let i = 0; i < 8; i++) {
    const bxp = fx - 0.25 + (i % 2) * 0.5;
    const bzp = fz - 0.55 + Math.floor(i / 2) * 0.37;
    b.cylinder(bxp, top + 0.66, bzp, 0.13, 0.11, 0.18, '#C9B79A', 10, 'y', { shade: 0.9 });
    b.sphere(bxp, top + 0.82, bzp, 0.13, flowers[i % flowers.length], 1, 0.8, { shade: 0.9, surface: 'foliage' });
  }
  b.endObject();
  void rnd;
}

/** A lamp's reflection in wet stone: brightest at the lamp's end (the top of the texture), a long soft tail. */


/** A lamp's reflection in wet stone: brightest at the lamp's end (the top of the texture), a long soft tail. */
let streakMaps: { linear: THREE.CanvasTexture; srgb: THREE.CanvasTexture } | null = null;
/**
 * The wet sheen's gradient for the way the frame is drawn: as drawn (linear) where it is post-processed, read as sRGB where
 * it goes straight to the screen (`GLOW_OUTPUT`), so it fades to nothing there too instead of a wide wash and a ring.
 */
function streakMap(): THREE.CanvasTexture {
  if (!streakMaps) {
    const linear = streakTexture();
    const srgb = new THREE.CanvasTexture(linear.image as HTMLCanvasElement);
    srgb.colorSpace = THREE.SRGBColorSpace;
    streakMaps = { linear, srgb };
  }
  return GLOW_OUTPUT.direct ? streakMaps.srgb : streakMaps.linear;
}

function streakTexture(): THREE.CanvasTexture {
  // Left half: a lamp's streak on wet stone (bright at the lamp, long toward the camera). Right half: its pool of light.
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 256, 128);
  ctx.save();
  ctx.scale(4, 7);
  const g = ctx.createRadialGradient(16, 2, 0, 16, 2, 16);
  for (const [at, v] of [[0, 1], [0.2, 0.7], [0.55, 0.22], [1, 0]] as const) {
    const b = Math.round(255 * v);
    g.addColorStop(at, `rgb(${b},${b},${b})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 128 / 7);
  ctx.restore();
  const p = ctx.createRadialGradient(192, 64, 0, 192, 64, 62);
  for (const [at, v] of WET_STONE.poolStops) {
    const b = Math.round(255 * v);
    p.addColorStop(at, `rgb(${b},${b},${b})`);
  }
  ctx.fillStyle = p;
  ctx.fillRect(128, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
