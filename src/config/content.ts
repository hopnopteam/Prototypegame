import type { CarriageType, ItemKind, StaffRole } from '../core/types';
import type { Figure } from './crowd';
import type { IconName } from '../ui/icons';
import type { ClassId } from './classes';
import { ACTIVE_ROUTE, MAX_TRAIN_CARRIAGES } from './routes';

/**
 * Content pack for route 1, Countryside Local. Routes, carriages, guests and offers are data so
 * seasonal lines and collaborations can be added without touching systems (§13).
 */

/** The scene a station's postcard paints (session 43: vintage stamps, `ui/postcard.ts`). */
export type PostcardScene = 'mill' | 'ford' | 'fields' | 'wren' | 'oak' | 'thistle' | 'ridge' | 'halt'
  // Phase 4, the Riviera's stations.
  | 'harbour' | 'lemons' | 'marina' | 'cliffs' | 'coral' | 'villa';

export interface PostcardArt {
  scene: PostcardScene;
  /** The stamp's ink: the big serif name, the frame and the small lettering. */
  ink: string;
  /** Sky from the top of the picture to the horizon. */
  sky: [string, string];
  /** Land from far (hazy) to near. */
  land: [string, string, string];
  /** The scene's own colour (the mill's roof, the barley, the thistles, the larkspur…). */
  accent: string;
  /** A few words along the stamp's foot. */
  motto: string;
}

/** The arrival banner's own colours (session 43, owner: "more exciting and colourful, different for each one"). */
export interface StationSign {
  /** Ribbon gradient, top to bottom. */
  from: string;
  to: string;
  /** The inner line and the end flourishes. */
  trim: string;
  motif: 'rays' | 'stripes' | 'dots' | 'chevrons';
}

export interface StationDef {
  id: string;
  name: string;
  postcard: PostcardArt;
  sign: StationSign;
  blurb: string;
}

/** Every station's art (postcard, banner, blurb), whichever route calls there. */
export const STATION_ART: StationDef[] = [
  {
    id: 'millbrook', name: 'Millbrook', blurb: 'A mill, a brook, and the best scones on the line.',
    postcard: { scene: 'mill', ink: '#24503A', sky: ['#7FB6D8', '#EFE2C4'], land: ['#A9BFA2', '#86A659', '#4F7A3A'], accent: '#8C4A32', motto: 'The best scones going' },
    sign: { from: '#FFB547', to: '#E2701E', trim: '#FFF0C2', motif: 'rays' },
  },
  {
    id: 'hazelford', name: 'Hazelford', blurb: 'Hazel trees and a ford nobody has crossed since 1908.',
    postcard: { scene: 'ford', ink: '#1F4F5C', sky: ['#8CC3DE', '#EEE6CF'], land: ['#A7C1B4', '#7DA45A', '#4D7340'], accent: '#B98A4E', motto: 'Uncrossed since 1908' },
    sign: { from: '#3FD0C0', to: '#14897F', trim: '#E8FFF6', motif: 'stripes' },
  },
  {
    id: 'barley-cross', name: 'Barley Cross', blurb: 'Golden fields as far as the tea gets cold.',
    postcard: { scene: 'fields', ink: '#6E3A1C', sky: ['#8FBCD6', '#F4E3BC'], land: ['#B9B98E', '#D9AE4E', '#B88A2E'], accent: '#E6C25E', motto: 'Golden fields, cold tea' },
    sign: { from: '#FFD84A', to: '#D99A12', trim: '#FFF8D6', motif: 'chevrons' },
  },
  {
    id: 'wrenfield', name: 'Wrenfield', blurb: 'Famous for wrens. The wrens are unaware.',
    postcard: { scene: 'wren', ink: '#7A2E25', sky: ['#9DC2D9', '#F3E0C6'], land: ['#B4C0A0', '#8FAE5E', '#5E8441'], accent: '#9A6A3E', motto: 'Famous for wrens' },
    sign: { from: '#FF8A6B', to: '#D6453D', trim: '#FFE9DC', motif: 'dots' },
  },
  {
    id: 'oakhollow', name: 'Oakhollow', blurb: 'An oak so old it has its own timetable.',
    postcard: { scene: 'oak', ink: '#2C4A26', sky: ['#86B7D2', '#EBE3C8'], land: ['#A4B79A', '#759C4F', '#456C34'], accent: '#3E6B2E', motto: 'An oak with a timetable' },
    sign: { from: '#7CCF54', to: '#2F8A3A', trim: '#F0FFD8', motif: 'rays' },
  },
  {
    id: 'thistledown', name: 'Thistledown', blurb: 'Purple hills and one very proud goat.',
    postcard: { scene: 'thistle', ink: '#4A2558', sky: ['#9FB6DA', '#F0E1D6'], land: ['#B8A9C9', '#8F7AAE', '#5E7D4A'], accent: '#A44FB0', motto: 'One very proud goat' },
    sign: { from: '#C27BEB', to: '#7A3BB5', trim: '#F6E6FF', motif: 'stripes' },
  },
  {
    id: 'pennyridge', name: 'Pennyridge', blurb: 'Where the ridge is lovely and the pennies are lucky.',
    postcard: { scene: 'ridge', ink: '#6B3416', sky: ['#E9A76E', '#F7DDB4'], land: ['#C9927A', '#9C6A55', '#4F5A3A'], accent: '#C9772F', motto: 'The pennies are lucky' },
    sign: { from: '#FFB07A', to: '#C9562C', trim: '#FFEBD2', motif: 'chevrons' },
  },
  {
    id: 'larkspur-halt', name: 'Larkspur Halt', blurb: 'A request stop. Please request it.',
    postcard: { scene: 'halt', ink: '#22336B', sky: ['#7FA6DA', '#ECE4D4'], land: ['#AEB9C9', '#7E9F63', '#4E7448'], accent: '#5C6FD6', motto: 'Please request it' },
    sign: { from: '#6E9BFF', to: '#2F4FC4', trim: '#E6EEFF', motif: 'dots' },
  },
  // Phase 4, the Riviera Coast Line: a sunny sea in every picture (land runs far, near; the sea is `sky[1]`'s line).
  {
    id: 'porto-sole', name: 'Porto Sole', blurb: 'Where the line meets the sea, and the sea meets the lemons.',
    postcard: { scene: 'harbour', ink: '#1E4E79', sky: ['#5FB4E6', '#F6E7C4'], land: ['#E8C9A0', '#D98B5F', '#B9653F'], accent: '#E3533C', motto: 'Where the line meets the sea' },
    sign: { from: '#FFC93C', to: '#F08A24', trim: '#FFF6D6', motif: 'rays' },
  },
  {
    id: 'lemon-cove', name: 'Lemon Cove', blurb: 'Every terrace a lemon grove, every lemon an opinion.',
    postcard: { scene: 'lemons', ink: '#3E5A1E', sky: ['#6CC2EA', '#F7EBC6'], land: ['#C9D9A2', '#8DB34E', '#557A2E'], accent: '#F5D22E', motto: 'Every lemon an opinion' },
    sign: { from: '#FFE45C', to: '#E2B414', trim: '#FFFBE0', motif: 'dots' },
  },
  {
    id: 'marina-bay', name: 'Marina Bay', blurb: 'Sailboats, gelato, and a harbourmaster who naps at noon.',
    postcard: { scene: 'marina', ink: '#123F6E', sky: ['#4FA8E0', '#EAF2EE'], land: ['#E9DCC2', '#CFB792', '#8E7656'], accent: '#F2F2EA', motto: 'The harbourmaster naps at noon' },
    sign: { from: '#4FC3F7', to: '#1565C0', trim: '#E3F4FF', motif: 'stripes' },
  },
  {
    id: 'cliffside', name: 'Cliffside', blurb: 'White houses stacked on the rock like sugar cubes.',
    postcard: { scene: 'cliffs', ink: '#2A3F6B', sky: ['#78C0EA', '#F4E9D6'], land: ['#D9CBB6', '#B49B7E', '#7E6A54'], accent: '#F7F4EE', motto: 'Houses like sugar cubes' },
    sign: { from: '#7FDBFF', to: '#2C7FB8', trim: '#F2FBFF', motif: 'chevrons' },
  },
  {
    id: 'coral-beach', name: 'Coral Beach', blurb: 'The beach is right behind the platform. Mind the sand.',
    postcard: { scene: 'coral', ink: '#8A2F3E', sky: ['#56C6E0', '#FFE9CC'], land: ['#F6E2B8', '#EFC98E', '#D9A96A'], accent: '#FF7F6E', motto: 'Mind the sand' },
    sign: { from: '#FF9E8A', to: '#E8525E', trim: '#FFF0EA', motif: 'dots' },
  },
  {
    id: 'bellavista', name: 'Bellavista', blurb: 'The best view on the line, and everyone knows it.',
    postcard: { scene: 'villa', ink: '#5E2A54', sky: ['#F2A97A', '#FBE3C4'], land: ['#E2B9A4', '#C98A72', '#7E5A4A'], accent: '#D0569A', motto: 'The best view on the line' },
    sign: { from: '#F78FB3', to: '#B83A7E', trim: '#FFEAF4', motif: 'rays' },
  },
];

/**
 * The active route's stations, in order (Phase 1: config/routes.ts): each the art of an existing station under the
 * route's own name (the Countryside Express calls at Millbrook, Hollow Creek, Ashford Market, Lakeside and Old Mill
 * Junction). Ids stay the art's, so postcards and banners find their pictures.
 */
export const STATIONS: StationDef[] = ACTIVE_ROUTE.stations.map((s) => {
  const art = STATION_ART.find((a) => a.id === s.art) ?? STATION_ART[0];
  return { ...art, name: s.name, blurb: s.blurb ?? art.blurb };
});


export type ArchetypeId = 'student' | 'backpacker' | 'tourist' | 'grandma' | 'family' | 'businessman' | 'newlyweds' | 'vip' | 'celebrity' | 'royal'
  // Phase 4, the Riviera's own: surfers (a board takes two places on the rack), families on a beach holiday, sunburnt
  // sunbathers (aloe and cold drinks), and the honeymoon couples of the Honeymoon Suites.
  | 'surfer' | 'beachFamily' | 'sunbather' | 'honeymooners';

export interface ArchetypeDef {
  id: ArchetypeId;
  label: string;
  /** The class they travel in: they board only a carriage of this class (config/classes.ts). */
  cls: ClassId;
  /** How often they turn up among travellers of their class. */
  weight: number;
  /**
   * Fix list 2.3 ("every number on screen logical"): 1 for everyone, so a ticket always costs its class's fare
   * (a Basic ticket is 15, whoever buys it). Personality shows in the tips instead.
   */
  fareMultiplier: number;
  tipMultiplier: number;
  speedMultiplier: number;
  /** Carriages coupled before this archetype starts appearing. */
  minCarriages: number;
  colors: { body: string; accent: string; skin: string; hair: string };
  accessory: 'briefcase' | 'backpack' | 'handbag' | 'flower' | 'child' | 'furcoat' | 'camera' | 'sash' | 'surfboard' | 'partner';
  hat?: 'beanie' | 'bun' | 'cap' | 'boater' | 'crown' | 'tophat' | 'bowler';
  hatColor?: string;
  /** Session 30: their clothes and hair (the new figures, after the owner's reference sheets). */
  figure?: Figure;
  /** What they like best among their class's requests (weights multiply the class's own). */
  requests: Partial<Record<ItemKind, number>>;
  /** Phase 4: only on these routes (left out: every route). The route's `archetypeWeights` can retune or drop anyone. */
  routes?: string[];
  /** Phase 4: their bags are surfboards (two places on the rack each). */
  surfboard?: boolean;
  /** Their signature reaction now and then during the ride (an icon in a bubble, never a sentence). */
  mood: IconName;
  /** What they leave behind in the cabin (a few are picked each time; see MESS in economy.ts). */
  mess: MessPiece[];
}

/** Things a guest can leave on the cabin floor, one per stay (built in world/Mess.ts). */
export type MessPiece =
  | 'newspaper' | 'cup' | 'papers' | 'paperBalls' | 'socks' | 'map' | 'wrappers' | 'bottle' | 'book' | 'yarn'
  | 'petals' | 'champagne' | 'teddy' | 'toyTrain' | 'appleCore' | 'boa' | 'cards'
  // Phase 4, the coast: sand tipped out of a shoe, a seashell, a pair of flip-flops, a beach ball, a sun hat.
  | 'sand' | 'shell' | 'flipflops' | 'beachball' | 'sunhat';
/** How they leave the bed (session 17: one look everywhere, the duvet kicked down to the foot). */
export type BedMess = 'unmade';
/** Bits anyone might leave, mixed in now and then so no two rooms look alike (Phase 4: and the route's own, sand on the coast). */
export const COMMON_MESS: MessPiece[] = ['paperBalls', 'wrappers', 'cup', ...((ACTIVE_ROUTE.mess ?? []) as MessPiece[])];

/**
 * Who travels, class by class. Fares come from the class alone (config/classes.ts); the archetype's tip multiplier
 * is a light seasoning on top (a grandma or a celebrity tips more, a student a little less).
 */
export const ARCHETYPES: ArchetypeDef[] = [
  {
    id: 'student', label: 'Student', cls: 'basic', weight: 3, fareMultiplier: 1, tipMultiplier: 0.9, speedMultiplier: 1.14, minCarriages: 1,
    colors: { body: '#D9A03F', accent: '#34507A', skin: '#E8B894', hair: '#2E2420' }, accessory: 'backpack', hat: 'cap', requests: { pillow: 2, tea: 1.5 },
    figure: { outfit: 'tee', pants: '#3C5C8C', hairStyle: 'short', shoe: '#D64B6A', sock: '#F4F1EA' },
    mood: 'smile',
    mess: ['wrappers', 'paperBalls', 'book', 'socks'],
  },
  {
    id: 'backpacker', label: 'Backpacker', cls: 'basic', weight: 3, fareMultiplier: 1, tipMultiplier: 1, speedMultiplier: 1.12, minCarriages: 1,
    colors: { body: '#6FA36B', accent: '#EE8F4A', skin: '#D9A07A', hair: '#8C5A32' }, accessory: 'backpack', hat: 'beanie', requests: { pillow: 2, blanket: 1 },
    figure: { outfit: 'tee', pants: '#8C7B5A', hairStyle: 'curly', shoe: '#6B4A32' },
    mood: 'camera',
    mess: ['map', 'wrappers', 'socks', 'bottle'],
  },
  {
    id: 'tourist', label: 'Tourist', cls: 'comfort', weight: 3, fareMultiplier: 1, tipMultiplier: 1, speedMultiplier: 0.98, minCarriages: 1,
    colors: { body: '#E07A5F', accent: '#FBF3E4', skin: '#F1C7A6', hair: '#8C5A32' }, accessory: 'camera', hat: 'boater', requests: { towel: 1.5, tea: 1.2 },
    figure: { outfit: 'tee', stripes: true, trim: '#FBF3E4', pants: '#E2D3B2', hairStyle: 'side', shoe: '#C9533F' },
    mood: 'camera',
    mess: ['map', 'bottle', 'wrappers', 'cards'],
  },
  {
    id: 'grandma', label: 'Grandma', cls: 'comfort', weight: 2, fareMultiplier: 1, tipMultiplier: 1.2, speedMultiplier: 0.82, minCarriages: 1,
    colors: { body: '#B39BD1', accent: '#FBF6EC', skin: '#F2CFB3', hair: '#EFEFEF' }, accessory: 'handbag', hat: 'bun', requests: { blanket: 2, tea: 1.5 },
    figure: { outfit: 'gown', pants: '#8F79B5', hairStyle: 'bun', glasses: true, shoe: '#6B4A3A' },
    mood: 'blanket',
    mess: ['yarn', 'book', 'cup', 'newspaper'],
  },
  {
    id: 'family', label: 'Family', cls: 'comfort', weight: 2, fareMultiplier: 1, tipMultiplier: 1.15, speedMultiplier: 0.95, minCarriages: 1,
    colors: { body: '#4F86B8', accent: '#F2C94C', skin: '#E3AE87', hair: '#2F2520' }, accessory: 'child', requests: { blanket: 1.5, towel: 1.2 },
    figure: { outfit: 'tee', pants: '#2F4A72', hairStyle: 'side', shoe: '#F2EEE6' },
    mood: 'smile',
    mess: ['teddy', 'toyTrain', 'appleCore', 'wrappers'],
  },
  {
    id: 'businessman', label: 'Business traveller', cls: 'business', weight: 3, fareMultiplier: 1, tipMultiplier: 1, speedMultiplier: 1.08, minCarriages: 1,
    colors: { body: '#44556F', accent: '#C0485C', skin: '#F1C7A5', hair: '#3A2E28' }, accessory: 'briefcase', hat: 'bowler', hatColor: '#2B2A30', requests: { coffee: 2 },
    figure: { outfit: 'coat', trim: '#C0485C', pants: '#2F2B36', hairStyle: 'short', moustache: true, shoe: '#2A2433' },
    mood: 'tea',
    mess: ['newspaper', 'papers', 'cup', 'paperBalls'],
  },
  {
    id: 'newlyweds', label: 'Newlyweds', cls: 'first', weight: 1.5, fareMultiplier: 1, tipMultiplier: 1.3, speedMultiplier: 1, minCarriages: 1,
    colors: { body: '#FBF3E4', accent: '#E8849A', skin: '#EDBE9A', hair: '#5A3B2A' }, accessory: 'flower', requests: { champagne: 2 },
    figure: { outfit: 'dress', pants: '#F6EBDD', hairStyle: 'bob', shoe: '#E8849A', sock: '#FBF3E4' },
    mood: 'heart',
    mess: ['petals', 'champagne', 'cards', 'cup'],
  },
  {
    id: 'vip', label: 'VIP', cls: 'first', weight: 2, fareMultiplier: 1, tipMultiplier: 1.3, speedMultiplier: 0.9, minCarriages: 1,
    colors: { body: '#C8A27A', accent: '#E3B352', skin: '#F0C6A2', hair: '#1E1A18' }, accessory: 'furcoat', requests: { champagne: 1.5, coffee: 1.2 },
    figure: { outfit: 'coat', pants: '#2A2433', hairStyle: 'bob', shoe: '#7A2E3A' },
    mood: 'gem',
    mess: ['boa', 'champagne', 'cards', 'petals'],
  },
  {
    id: 'celebrity', label: 'Celebrity', cls: 'first', weight: 1.2, fareMultiplier: 1, tipMultiplier: 1.4, speedMultiplier: 0.95, minCarriages: 1,
    colors: { body: '#23202B', accent: '#E2B653', skin: '#C98E68', hair: '#1D1616' }, accessory: 'flower', hat: 'tophat', requests: { champagne: 2 },
    figure: { outfit: 'coat', trim: '#E2B653', pants: '#1E1B24', hairStyle: 'quiff', shoe: '#1E1B24' },
    mood: 'star',
    mess: ['champagne', 'cards', 'boa', 'petals'],
  },
  {
    id: 'royal', label: 'Royalty', cls: 'royal', weight: 1, fareMultiplier: 1, tipMultiplier: 1, speedMultiplier: 0.85, minCarriages: 1,
    colors: { body: '#6A1E2E', accent: '#E2B653', skin: '#F1C7A6', hair: '#C9A36A' }, accessory: 'sash', hat: 'crown', requests: { champagne: 1.5, tea: 1.2 },
    figure: { outfit: 'coat', trim: '#E2B653', pants: '#F2EEE6', hairStyle: 'side', shoe: '#2A2433' },
    mood: 'crown',
    mess: ['champagne', 'petals', 'book', 'cards'],
  },
  // Phase 4, the Riviera. Surfers: sun-bleached hair, a wetsuit top, a board under the arm (two places on the rack).
  {
    id: 'surfer', label: 'Surfer', cls: 'basic', weight: 3, fareMultiplier: 1, tipMultiplier: 1, speedMultiplier: 1.1, minCarriages: 1, routes: ['riviera'],
    colors: { body: '#2F6F8F', accent: '#F2C94C', skin: '#D49A6E', hair: '#E8CF8E' }, accessory: 'surfboard', surfboard: true, requests: { lemonade: 2, pillow: 1 },
    figure: { outfit: 'tee', pants: '#E39A4E', hairStyle: 'curly', shoe: '#F2EEE6' },
    mood: 'smile',
    mess: ['sand', 'flipflops', 'shell', 'wrappers'],
  },
  // Families on a beach holiday, travelling Basic: the child goes straight to the Kids' Play Car.
  {
    id: 'beachFamily', label: 'Beach family', cls: 'basic', weight: 2, fareMultiplier: 1, tipMultiplier: 1.1, speedMultiplier: 0.95, minCarriages: 1, routes: ['riviera'],
    colors: { body: '#F28C6B', accent: '#5FB4E6', skin: '#E8B48C', hair: '#4A3426' }, accessory: 'child', hat: 'cap', hatColor: '#5FB4E6', requests: { lemonade: 2, blanket: 1 },
    figure: { outfit: 'tee', stripes: true, trim: '#FFFFFF', pants: '#2F6F8F', hairStyle: 'side', shoe: '#F2EEE6' },
    mood: 'smile',
    mess: ['beachball', 'sand', 'teddy', 'wrappers'],
  },
  // Sunbathers who stayed out too long: pink, a sun hat, sunglasses. They want aloe and something cold.
  {
    id: 'sunbather', label: 'Sunbather', cls: 'comfort', weight: 3, fareMultiplier: 1, tipMultiplier: 1.1, speedMultiplier: 0.95, minCarriages: 1, routes: ['riviera'],
    colors: { body: '#F7F1E1', accent: '#E2533C', skin: '#F08C78', hair: '#7A4A2E' }, accessory: 'camera', hat: 'boater', hatColor: '#E9CF8C', requests: { aloe: 3, lemonade: 2 },
    figure: { outfit: 'shirt', pants: '#5FB4E6', hairStyle: 'side', glasses: true, shoe: '#C9533F' },
    mood: 'smile',
    mess: ['sunhat', 'sand', 'bottle', 'shell'],
  },
  // The honeymoon couple (one guest, two figures: the other walks with them), for the Honeymoon Suites only.
  {
    id: 'honeymooners', label: 'Honeymooners', cls: 'comfort', weight: 0, fareMultiplier: 1, tipMultiplier: 1.35, speedMultiplier: 1, minCarriages: 1, routes: ['riviera'],
    colors: { body: '#FBF3E4', accent: '#E8849A', skin: '#EDBE9A', hair: '#5A3B2A' }, accessory: 'partner', requests: { champagne: 2, lemonade: 1 },
    figure: { outfit: 'dress', pants: '#F6EBDD', hairStyle: 'long', shoe: '#E8849A', sock: '#FBF3E4' },
    mood: 'heart',
    mess: ['petals', 'champagne', 'shell', 'cards'],
  },
];

/**
 * Phase 4: who travels on the active route, and how often (an archetype's `routes` and the route's `archetypeWeights`).
 * Archetypes not on this route are left out; a weight of 0 keeps someone for a carriage of their own (honeymooners).
 */
export const ROUTE_ARCHETYPES: ArchetypeDef[] = ARCHETYPES
  .filter((a) => !a.routes || a.routes.includes(ACTIVE_ROUTE.id))
  .map((a) => ({ ...a, weight: ACTIVE_ROUTE.archetypeWeights?.[a.id] ?? a.weight }));

export type UnlockKind =
  | 'cabin' | 'hire' | 'couple' | 'bathroom' | 'refurb' | 'staffUpgrade' | 'comfort' | 'exterior' | 'marketing'
  // Session 20, the venue carriages: a table, stool or row of seats; a dearer menu; a second machine, range or
  // the grand piano.
  | 'seat' | 'menu' | 'station'
  // Session 22: the opening's covered carriage, opened at its door.
  | 'open'
  // Phase 2: a station upgrade that stands on the platform (benches, a kiosk, the restock cart…).
  | 'platform'
  // Session 26: the lobby's luggage rack, made bigger (it replaces the Luggage Car).
  | 'rack'
  // Session 37: the conductor's shoes, each pair a brisker walk (it replaces the Rail Miles speed upgrade).
  | 'shoes';

/** Small comforts bought per carriage: each shows up in every room and lifts that carriage's tips. */
/** Fix list 4.6: the minibar replaced the radio (its tiles keep the `comfort_radio` id, so old saves keep it). */
/** Session 38: `tv`, a small television set in every room of the carriage. */
export type ComfortKey = 'lamp' | 'flowers' | 'minibar' | 'soap' | 'rail' | 'tv';

/**
 * Hand work the conductor does, counted for the earned-help gates (session 29): rooms tidied, requests served, tickets
 * sold at the stand, keys handed at the desk, bags loaded, bells rung, and orders served in each venue.
 */
export type WorkMetric = 'rooms' | 'requests' | 'tickets' | 'keys' | 'bags' | 'bells' | 'cafe' | 'dining' | 'bar' | 'dome' | 'cinema' | 'restock'
  // Phase 4: puppet shows and gelato in the Kids' Play Car, massages in the spa, swims seen to in the pool.
  | 'kids' | 'spa' | 'pool';
export type WorkNeed = Partial<Record<WorkMetric, number>>;

/** How each kind of hand work reads on a tile's marker ("Tidy 7/12"): one short verb. */
/**
 * What each kind of hand work is called on a hire's tile (its live count follows: "Tidy rooms 3/4"). Phase 3
 * (publisher: "if players can't see why they're waiting, they'll think the game is stuck"): plain two-word phrases.
 */
export const WORK_VERB: Record<WorkMetric, string> = {
  rooms: 'Tidy rooms', requests: 'Serve guests', tickets: 'Sell tickets', keys: 'Hand keys', bags: 'Load bags', bells: 'Ring bell',
  cafe: 'Serve coffee', dining: 'Serve dinners', bar: 'Serve drinks', dome: 'Show guests', cinema: 'Show films', restock: 'Restock',
  kids: 'Entertain kids', spa: 'Give massages', pool: 'Look after swimmers',
};

export interface UnlockDef {
  id: string;
  kind: UnlockKind;
  label: string;
  price: number;
  stars: number;
  carriage: number;
  /** All of these unlocks must be complete before this tile appears. */
  requires: string[];
  /** Gameplay milestones that must have happened too (e.g. the player cleaned a cabin by hand first). */
  flags?: string[];
  /**
   * Session 29 (partner playtest: "automation should feel earned"): work the conductor must have done by hand before the
   * tile takes money. The tile is on show meanwhile, its marker counting ("Tidy 7/12"). Counted in `profile.handWork`.
   */
  work?: WorkNeed;
  cabin?: number;
  bathroom?: number;
  role?: StaffRole;
  /**
   * Refit tier this tile brings the carriage to: service cars 1 Repaired … 3 Luxurious; passenger carriages
   * 1 Repaired (Basic), 2 Comfort, 3 Business, 4 First Class, 5 Royal Suite (config/classes.ts).
   */
  tier?: number;
  comfort?: ComfortKey;
  /** Venue carriages: the table, stool or row of seats a 'seat' tile opens. */
  group?: number;
  /** What it does, in a few words, shown on the tile label so no purchase is a mystery. */
  effect: string;
}

/**
 * A tile inside a carriage, before it knows which slot the carriage took. `requires` lists keys of this
 * carriage's other tiles, 'couple' (the coupling that brought this carriage), or '@<id>' for any tile on
 * the train. '{n}' in a label becomes the train-wide cabin number.
 */
export interface UnlockTemplate {
  key: string;
  kind: Exclude<UnlockKind, 'couple' | 'exterior' | 'marketing'>;
  label: string;
  price: number;
  stars: number;
  requires: string[];
  flags?: string[];
  work?: WorkNeed;
  cabin?: number;
  bathroom?: number;
  role?: StaffRole;
  tier?: number;
  comfort?: ComfortKey;
  group?: number;
  effect: string;
}

/**
 * The carriage catalogue: what can join the train, and the tiles that come with each. Session 29: carriages join in
 * the designed order `CARRIAGE_ORDER`, a surprise each time (the chooser, its cards and their pitches are gone).
 */
export interface CarriageDef {
  type: CarriageType;
  name: string;
  /** What it gives, for the chooser card (three words or fewer). */
  pitch: string;
  /** How many a route-1 train may have. */
  max: number;
  /** Offered only once the train has one of these. */
  needs?: CarriageType[];
  /** Offered from this coupling on (the train already has this many carriages): venues join as the train grows. */
  fromSlot?: number;
  /** Cabins in its floor plan (for train-wide cabin numbers on tiles; the route's layout may give it more). */
  cabins: number;
  /**
   * Phase 4: whose rooms these are (the Family Sleeper's are a family's, the Honeymoon Suites' a honeymoon couple's):
   * one of them is brought to the platform for each free room, and they take one of these first.
   */
  party?: ArchetypeId;
  /** What is inside, for the chooser card. */
  inside: string;
  unlocks: UnlockTemplate[];
}

export const CARRIAGE_CATALOGUE: Record<CarriageType, CarriageDef> = {
  lobby: {
    type: 'lobby', name: 'Sleeper & Lobby', pitch: 'Desk, 3 beds', max: 1, cabins: 3, inside: 'Reception desk, 3 beds',
    unlocks: [
      // Session 16: the opening (economy `flow.openingTiles`). Cabin 2 costs exactly the first fare; Cabin 3
      // follows straight after (each brings a passenger in during the first leg); the attendant waits for the first
      // tidy by hand, then Repairs, then the coupling.
      // Session 22: a new game's train stands covered at Millbrook; the first ticket opens the first carriage.
      { key: 'open', kind: 'open', label: 'Open carriage', price: 15, stars: 2, requires: [], effect: 'Let guests in' },
      { key: 'cabin_1', kind: 'cabin', label: 'Cabin {n}', price: 15, stars: 2, cabin: 1, requires: ['open'], effect: '+1 guest' },
      // Phase 4: a fourth cabana where the route's lobby has room for one (the Riviera's Beach Lobby); left out on a
      // lobby of three (unlockPlan drops a tile for a room the plan does not have).
      { key: 'cabin_3', kind: 'cabin', label: 'Cabin {n}', price: 70, stars: 2, cabin: 3, requires: ['cabin_2', '@couple_1'], effect: '+1 guest' },
      // Session 29 (partner: "the attendant unlocks too early and cheaply… the player has barely done any work"): 160
      // (was 45, about 3.5×), on show from the end of the opening with its count, and payable once the conductor has
      // tidied 6 rooms and served 15 requests by hand (about 8 minutes in on the autopilot: rooms come about one a
      // minute early on, as guests ride several stops; 12 rooms took 14 minutes and left nothing to buy for 3).
      // Session 37: 120 (was 160): with the Café Car first, its tiles compete for the same early takings (the work was
      // earned at 4:34 on the autopilot, the money only at 24:45).
      { key: 'hire_attendant', kind: 'hire', label: 'Attendant', price: 120, stars: 4, role: 'attendant', requires: ['cabin_1', '@couple_1'], effect: 'Tidies, serves' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 60, stars: 3, tier: 1, requires: ['cabin_2'], effect: 'Fares +25%' },
      // Session 17: 30 (was 35). Bought on the first leg for the travellers waiting at the first stop.
      { key: 'cabin_2', kind: 'cabin', label: 'Cabin {n}', price: 25, stars: 2, cabin: 2, requires: ['cabin_1'], effect: '+1 guest' },
      { key: 'refurb_2', kind: 'refurb', label: 'Comfort', price: 150, stars: 4, tier: 2, requires: ['refurb_1', '@couple_1'], flags: ['level_2'], effect: 'Comfier rooms · Fares ×1.8' },
      { key: 'comfort_lamp', kind: 'comfort', label: 'Lamps', price: 85, stars: 2, comfort: 'lamp', requires: ['refurb_1', '@couple_1'], effect: 'Tips +20%' },
      // Session 26 (owner: "remove the luggage carriage… instead the luggage area should have a little upgrade where it can
      // hold more luggage, and on upgrade it gets bigger"): the rack grows along the wall, then turns brass.
      // Session 33 (owner: "the baggage upgrade comes too early"): after the porter and the third carriage (it was
      // after the first coupling), the grand rack after the fifth.
      // Session 37 (owner: "the player should start normal, a little slow even, but as we grow it gets faster… first
      // upgrade in movement speed should come earlier… like my perfect hotel"): walking speed is bought in the lobby,
      // one pair of shoes at a time (each `player.shoes.perLevel` faster), the first straight after the Repair.
      { key: 'shoes_1', kind: 'shoes', label: 'Comfy Shoes', price: 45, stars: 2, requires: ['refurb_1'], effect: 'Walk faster' },
      // Phase 3: three pairs (were four), spread over the route; their prices are the route's (`economy.shoes.prices`).
      // A save that bought the old Gold Shoes keeps them (the speed cap holds).
      { key: 'shoes_2', kind: 'shoes', label: 'Sport Shoes', price: 110, stars: 2, requires: ['shoes_1', '@couple_3'], effect: 'Walk faster' },
      { key: 'shoes_3', kind: 'shoes', label: 'Gold Shoes', price: 240, stars: 3, requires: ['shoes_2', '@couple_6'], effect: 'Walk faster' },
      { key: 'rack_1', kind: 'rack', label: 'Bigger Rack', price: 240, stars: 2, requires: ['hire_porter', '@couple_3'], effect: '+3 bags' },
      { key: 'rack_2', kind: 'rack', label: 'Grand Rack', price: 480, stars: 3, requires: ['rack_1', '@couple_5'], effect: '+3 bags' },
      // Session 29: earned like the attendant (tickets sold and bags loaded by hand); the bell stays the conductor's.
      { key: 'hire_porter', kind: 'hire', label: 'Porter', price: 280, stars: 4, role: 'porter', requires: ['@couple_2'], effect: 'Check-in & bags' },
      { key: 'up_attendant', kind: 'staffUpgrade', label: 'Faster Attendant', price: 240, stars: 2, role: 'attendant', requires: ['hire_porter', '@couple_3'], effect: 'Faster, +1 carry' },
      { key: 'comfort_radio', kind: 'comfort', label: 'Minibars', price: 320, stars: 2, comfort: 'minibar', requires: ['comfort_lamp', '@couple_3'], effect: 'Snack sales' },
      // Session 38 (owner: "a small TV upgrade, placed nicely within the room"): a television set in every room.
      { key: 'comfort_tv', kind: 'comfort', label: 'Small TVs', price: 520, stars: 2, comfort: 'tv', requires: ['comfort_radio', '@couple_4'], effect: 'Tips +20%' },
      { key: 'up_porter', kind: 'staffUpgrade', label: 'Faster Porter', price: 420, stars: 2, role: 'porter', requires: ['hire_porter', '@couple_3'], effect: 'Faster, +1 carry' },
      // Phase 1 (owner: "fold more than 3 refurb tiers into 3, keeping cost roughly the same"): after the Repair, three
      // class refits, Comfort, First Class and the Royal Suite. Business is folded into First Class (its price is the two
      // added together; it is offered at Business's level). An older save part-way up keeps its Business tile's progress.
      { key: 'refurb_4', kind: 'refurb', label: 'First Class', price: 2580, stars: 6, tier: 4, requires: ['refurb_2'], flags: ['level_4'], effect: 'Fares ×14' },
      { key: 'up2_attendant', kind: 'staffUpgrade', label: 'Expert Attendant', price: 1100, stars: 3, role: 'attendant', requires: ['up_attendant'], flags: ['level_6'], effect: 'Faster, +1 carry' },
      { key: 'up2_porter', kind: 'staffUpgrade', label: 'Expert Porter', price: 1300, stars: 3, role: 'porter', requires: ['up_porter'], flags: ['level_7'], effect: 'Faster, +1 carry' },
      { key: 'refurb_5', kind: 'refurb', label: 'Royal Suite', price: 3300, stars: 8, tier: 5, requires: ['refurb_4'], flags: ['level_8'], effect: 'One suite · Fares ×38' },
    ],
  },
  bathroom: {
    type: 'bathroom', name: 'Washroom Car', pitch: '2 toilets, a shower and a lounge', max: 1, cabins: 0, inside: '2 toilets, a shower room, a washroom lounge with basins and the towel closet',
    unlocks: [
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 35, stars: 3, tier: 1, requires: ['couple', '@couple_2'], effect: 'Tips +50%' },
      { key: 'bath_1', kind: 'bathroom', label: 'Toilet 2', price: 45, stars: 2, bathroom: 1, requires: ['couple', '@couple_2'], effect: '+1 washroom' },
      // Session 53: the third room is the shower.
      { key: 'bath_2', kind: 'bathroom', label: 'Shower', price: 70, stars: 2, bathroom: 2, requires: ['bath_1'], effect: '+1 washroom' },
      { key: 'comfort_soap', kind: 'comfort', label: 'Soaps', price: 55, stars: 2, comfort: 'soap', requires: ['refurb_1'], effect: 'Tips +25%' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 130, stars: 4, tier: 2, requires: ['refurb_1', '@couple_3'], effect: 'Tips +50%' },
      { key: 'comfort_rail', kind: 'comfort', label: 'Towel Rails', price: 120, stars: 2, comfort: 'rail', requires: ['comfort_soap', '@couple_3'], effect: 'Tips +25%' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 260, stars: 5, tier: 3, requires: ['refurb_2', '@couple_4'], effect: 'Tips +50%' },
    ],
  },
  supply: {
    type: 'supply', name: 'Stores Car', pitch: 'Towel stock', max: 1, needs: ['bathroom'], cabins: 0, inside: 'Stores of towels, a runner to carry them',
    unlocks: [
      { key: 'hire_runner', kind: 'hire', label: 'Runner', price: 100, stars: 3, role: 'runner', requires: ['couple'], effect: 'Restocks towels' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 80, stars: 3, tier: 1, requires: ['hire_runner'], effect: 'All tips +5%' },
      { key: 'up_runner', kind: 'staffUpgrade', label: 'Faster Runner', price: 300, stars: 2, role: 'runner', requires: ['hire_runner', '@couple_4'], effect: 'Faster, +1 carry' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 280, stars: 4, tier: 2, requires: ['refurb_1', '@couple_3'], effect: 'All tips +5%' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 520, stars: 5, tier: 3, requires: ['refurb_2', '@c0.refurb_4'], effect: 'All tips +5%' },
      { key: 'up2_runner', kind: 'staffUpgrade', label: 'Expert Runner', price: 1000, stars: 3, role: 'runner', requires: ['up_runner'], flags: ['level_6'], effect: 'Faster, +1 carry' },
    ],
  },
  luggage: {
    type: 'luggage', name: 'Luggage Car', pitch: 'Room for bags', max: 1, cabins: 0, inside: 'Racks for 16 bags, a porter',
    unlocks: [
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 100, stars: 3, tier: 1, requires: ['couple'], effect: 'All tips +5%' },
      { key: 'hire_porter', kind: 'hire', label: 'Porter', price: 220, stars: 3, role: 'porter', requires: ['couple'], effect: 'Carries bags' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 300, stars: 4, tier: 2, requires: ['refurb_1', '@couple_4'], effect: 'All tips +5%' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 520, stars: 5, tier: 3, requires: ['refurb_2', '@c0.refurb_4'], effect: 'All tips +5%' },
      { key: 'up_porter', kind: 'staffUpgrade', label: 'Expert Porter', price: 1050, stars: 3, role: 'porter', requires: ['hire_porter'], flags: ['level_7'], effect: 'Faster, +1 carry' },
    ],
  },
  // Session 36 (owner: "remove unnecessary upgrades"): Better Coffee, the Roast Menu and the Telescopes are gone, and
  // the Waiter is paused (no hire tile; the code stays, so it can come back with its line here). The chef still puts
  // plates on the pass and the conductor serves and clears.
  // Session 20: the venue carriages (config/venues.ts has their mechanics). A table, stool or row is a 'seat' tile
  // (it opens that group of seats); the menu tiles make dishes dearer; a 'station' adds a second machine or range
  // or the bar's grand piano; each venue hires its own staff.
  cafe: {
    // Session 26 (owner: "start giving the café option from the first upgrade itself"): offered from the first coupling.
    type: 'cafe', name: 'Café Car', pitch: 'Coffee & cakes', max: 1, fromSlot: 1, cabins: 0, inside: 'A counter, an espresso machine, tables for two',
    unlocks: [
      // Phase 1 (owner: "Café 6 seats, +1 unlock"): every table is a tile, the first one too (it used to come free).
      { key: 'table_0', kind: 'seat', label: 'Table', price: 40, stars: 2, group: 0, requires: ['couple'], effect: '+2 seats' },
      { key: 'table_1', kind: 'seat', label: 'Table', price: 70, stars: 2, group: 1, requires: ['table_0'], effect: '+2 seats' },
      { key: 'hire_barista', kind: 'hire', label: 'Barista', price: 150, stars: 3, role: 'barista', requires: ['table_0'], effect: 'Brews & serves' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 110, stars: 3, tier: 1, requires: ['table_1'], effect: 'Prices +25%' },
      { key: 'menu_pastry', kind: 'menu', label: 'Pastries', price: 130, stars: 2, requires: ['table_1'], effect: 'Sells pastries' },
      { key: 'table_2', kind: 'seat', label: 'Table', price: 120, stars: 2, group: 2, requires: ['table_1'], effect: '+2 seats' },
      { key: 'table_3', kind: 'seat', label: 'Table', price: 170, stars: 2, group: 3, requires: ['table_2'], effect: '+2 seats' },
      { key: 'station_machine', kind: 'station', label: 'Coffee Machine', price: 220, stars: 2, requires: ['hire_barista', 'menu_pastry'], effect: 'Brews faster' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 300, stars: 4, tier: 2, requires: ['refurb_1', '@couple_3'], effect: 'Prices +60%' },
      { key: 'table_4', kind: 'seat', label: 'Table', price: 260, stars: 2, group: 4, requires: ['table_3', '@couple_3'], effect: '+2 seats' },
      { key: 'table_5', kind: 'seat', label: 'Table', price: 320, stars: 2, group: 5, requires: ['table_4'], effect: '+2 seats' },
      { key: 'up_barista', kind: 'staffUpgrade', label: 'Faster Barista', price: 340, stars: 2, role: 'barista', requires: ['hire_barista', '@couple_4'], effect: 'Faster' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 700, stars: 5, tier: 3, requires: ['refurb_2', '@couple_5'], effect: 'Prices ×2.1' },
    ],
  },
  dining: {
    type: 'dining', name: 'Dining Car', pitch: 'Dinner service', max: 1, fromSlot: 3, cabins: 0, inside: 'A kitchen range, the pass, window tables',
    unlocks: [
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 180, stars: 3, tier: 1, requires: ['couple'], effect: 'Prices +25%' },
      // Phase 1 (owner: "Dining 8 seats, +2"): all eight tables are tiles (the first two used to come free).
      { key: 'table_0', kind: 'seat', label: 'Table', price: 80, stars: 2, group: 0, requires: ['couple'], effect: '+1 seat' },
      { key: 'table_1', kind: 'seat', label: 'Table', price: 120, stars: 2, group: 1, requires: ['table_0'], effect: '+1 seat' },
      { key: 'table_2', kind: 'seat', label: 'Table', price: 160, stars: 2, group: 2, requires: ['table_1'], effect: '+1 seat' },
      // Session 40 (owner: "the waiter… implemented as soon as possible… works throughout the game"): back, early and
      // cheap, the dining car's first hire: serves every table and clears it.
      { key: 'hire_waiter', kind: 'hire', label: 'Waiter', price: 180, stars: 3, role: 'waiter', requires: ['couple'], effect: 'Serves & clears' },
      { key: 'hire_chef', kind: 'hire', label: 'Chef', price: 260, stars: 3, role: 'chef', requires: ['hire_waiter'], effect: 'Cooks the orders' },
      { key: 'table_3', kind: 'seat', label: 'Table', price: 200, stars: 2, group: 3, requires: ['table_2'], effect: '+1 seat' },
      { key: 'table_4', kind: 'seat', label: 'Table', price: 260, stars: 2, group: 4, requires: ['table_3', '@couple_4'], effect: '+1 seat' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 420, stars: 4, tier: 2, requires: ['refurb_1', '@couple_4'], effect: 'Prices +60%' },
      { key: 'station_range', kind: 'station', label: 'Second Stove', price: 380, stars: 2, requires: ['hire_chef', 'table_3'], effect: 'Cooks faster' },
      { key: 'table_5', kind: 'seat', label: 'Table', price: 320, stars: 2, group: 5, requires: ['table_4'], effect: '+1 seat' },
      { key: 'table_6', kind: 'seat', label: 'Table', price: 380, stars: 2, group: 6, requires: ['table_5', '@couple_5'], effect: '+1 seat' },
      { key: 'table_7', kind: 'seat', label: 'Table', price: 440, stars: 2, group: 7, requires: ['table_6'], effect: '+1 seat' },
      { key: 'up_waiter', kind: 'staffUpgrade', label: 'Faster Waiter', price: 420, stars: 2, role: 'waiter', requires: ['hire_waiter', '@couple_5'], effect: 'Faster, +1 carry' },
      { key: 'up_chef', kind: 'staffUpgrade', label: 'Faster Chef', price: 520, stars: 2, role: 'chef', requires: ['hire_chef', '@couple_5'], effect: 'Faster' },
      { key: 'menu_lobster', kind: 'menu', label: 'Lobster Menu', price: 900, stars: 3, requires: ['table_3'], flags: ['level_5'], effect: 'Dishes ×1.5' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 950, stars: 5, tier: 3, requires: ['refurb_2', '@couple_6'], effect: 'Prices ×2.1' },
    ],
  },
  bar: {
    type: 'bar', name: 'Bar Lounge', pitch: 'Happy hours', max: 1, fromSlot: 4, cabins: 0, inside: 'A bar with stools, a lounge, room for a piano',
    unlocks: [
      { key: 'stool_2', kind: 'seat', label: 'Stool', price: 220, stars: 2, group: 2, requires: ['couple'], effect: '+1 seat' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 260, stars: 3, tier: 1, requires: ['couple'], effect: 'Prices +25%' },
      { key: 'hire_bartender', kind: 'hire', label: 'Bartender', price: 380, stars: 3, role: 'bartender', requires: ['stool_2'], effect: 'Mixes & serves' },
      { key: 'stool_3', kind: 'seat', label: 'Stool', price: 260, stars: 2, group: 3, requires: ['stool_2'], effect: '+1 seat' },
      { key: 'menu_cocktails', kind: 'menu', label: 'Cocktails', price: 520, stars: 2, requires: ['stool_3', '@couple_5'], effect: 'Drinks ×1.5' },
      // Session 43 (owner: "table upgrades should happen one by one not randomly pop in"): one chain of seats, the
      // stools along the bar first, then the lounge's armchairs front to back (two chains ran side by side).
      { key: 'stool_4', kind: 'seat', label: 'Stool', price: 300, stars: 2, group: 4, requires: ['stool_3'], effect: '+1 seat' },
      { key: 'chair_5', kind: 'seat', label: 'Armchair', price: 340, stars: 2, group: 5, requires: ['stool_4', '@couple_5'], effect: '+1 seat' },
      { key: 'chair_6', kind: 'seat', label: 'Armchair', price: 380, stars: 2, group: 6, requires: ['chair_5'], effect: '+1 seat' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 560, stars: 4, tier: 2, requires: ['refurb_1', '@couple_5'], effect: 'Prices +60%' },
      { key: 'station_piano', kind: 'station', label: 'Piano', price: 640, stars: 3, requires: ['hire_bartender', 'chair_5'], effect: 'Parties ×1.5' },
      // Fix list 4.8: one more thing to buy in the lounge, standing in the gap between the piano and the banquettes.
      { key: 'station_jukebox', kind: 'station', label: 'Jukebox', price: 460, stars: 3, requires: ['hire_bartender', 'stool_3'], effect: 'Happy Hour ×1.5' },
      { key: 'chair_7', kind: 'seat', label: 'Armchair', price: 440, stars: 2, group: 7, requires: ['chair_6', '@couple_6'], effect: '+1 seat' },
      { key: 'chair_8', kind: 'seat', label: 'Armchair', price: 480, stars: 2, group: 8, requires: ['chair_7'], effect: '+1 seat' },
      { key: 'chair_9', kind: 'seat', label: 'Armchair', price: 520, stars: 2, group: 9, requires: ['chair_8'], effect: '+1 seat' },
      { key: 'up_bartender', kind: 'staffUpgrade', label: 'Faster Bartender', price: 660, stars: 2, role: 'bartender', requires: ['hire_bartender', '@couple_6'], effect: 'Faster' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 1100, stars: 5, tier: 3, requires: ['refurb_2', '@couple_6'], effect: 'Prices ×2.1' },
    ],
  },
  dome: {
    type: 'dome', name: 'Observation Dome', pitch: 'Scenic views', max: 1, fromSlot: 5, cabins: 0, inside: 'A glass roof, rows of seats, the view',
    unlocks: [
      { key: 'row_1', kind: 'seat', label: 'Seats', price: 320, stars: 2, group: 1, requires: ['couple'], effect: '+2 seats' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 380, stars: 3, tier: 1, requires: ['couple'], effect: 'Views +25%' },
      { key: 'hire_host', kind: 'hire', label: 'Host', price: 450, stars: 3, role: 'host', requires: ['row_1'], effect: 'Shows guests in' },
      { key: 'row_2', kind: 'seat', label: 'Seats', price: 420, stars: 2, group: 2, requires: ['row_1'], effect: '+2 seats' },
      { key: 'row_3', kind: 'seat', label: 'Seats', price: 520, stars: 2, group: 3, requires: ['row_2', '@couple_6'], effect: '+2 seats' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 760, stars: 4, tier: 2, requires: ['refurb_1', '@couple_6'], effect: 'Views +60%' },
      { key: 'row_4', kind: 'seat', label: 'Seats', price: 620, stars: 2, group: 4, requires: ['row_3'], effect: '+2 seats' },
      { key: 'row_5', kind: 'seat', label: 'Seats', price: 720, stars: 2, group: 5, requires: ['row_4', '@couple_7'], effect: '+2 seats' },
      { key: 'up_host', kind: 'staffUpgrade', label: 'Faster Host', price: 700, stars: 2, role: 'host', requires: ['hire_host', '@couple_7'], effect: 'Faster' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 1400, stars: 5, tier: 3, requires: ['refurb_2', '@couple_7'], effect: 'Views ×2.1' },
    ],
  },
  // Session 21: the cinema car. Seats in pairs (two rows), the candy cart and premieres on the menu, speakers by the
  // screen, a projectionist who starts the films and brings the popcorn.
  cinema: {
    type: 'cinema', name: 'Cinema Car', pitch: 'Films by night', max: 1, fromSlot: 4, cabins: 0, inside: 'A screen, two rows of seats, popcorn',
    unlocks: [
      { key: 'seats_0', kind: 'seat', label: 'Seats', price: 180, stars: 2, group: 0, requires: ['couple'], effect: '+2 seats' },
      { key: 'seats_1', kind: 'seat', label: 'Seats', price: 240, stars: 2, group: 1, requires: ['seats_0'], effect: '+2 seats' },
      { key: 'seats_2', kind: 'seat', label: 'Seats', price: 300, stars: 2, group: 2, requires: ['seats_1'], effect: '+2 seats' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 320, stars: 3, tier: 1, requires: ['couple'], effect: 'Prices +25%' },
      { key: 'hire_projectionist', kind: 'hire', label: 'Projectionist', price: 420, stars: 3, role: 'projectionist', requires: ['seats_2'], effect: 'Runs the films' },
      { key: 'seats_3', kind: 'seat', label: 'Seats', price: 380, stars: 2, group: 3, requires: ['seats_2'], effect: '+2 seats' },
      { key: 'menu_snacks', kind: 'menu', label: 'Candy Bar', price: 480, stars: 2, requires: ['seats_3'], effect: 'Popcorn ×1.5' },
      { key: 'seats_4', kind: 'seat', label: 'Seats', price: 460, stars: 2, group: 4, requires: ['seats_3', '@couple_6'], effect: '+2 seats' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 640, stars: 4, tier: 2, requires: ['refurb_1', '@couple_6'], effect: 'Prices +60%' },
      { key: 'station_sound', kind: 'station', label: 'Speakers', price: 620, stars: 3, requires: ['hire_projectionist', 'seats_3'], effect: 'Tickets ×1.3' },
      { key: 'seats_5', kind: 'seat', label: 'Seats', price: 540, stars: 2, group: 5, requires: ['seats_4'], effect: '+2 seats' },
      // Phase 1, the finale (owner: "Cinema 8 seats, +4"): four pairs in each row, every one a tile.
      { key: 'seats_6', kind: 'seat', label: 'Seats', price: 600, stars: 2, group: 6, requires: ['seats_5'], effect: '+2 seats' },
      { key: 'seats_7', kind: 'seat', label: 'Seats', price: 660, stars: 2, group: 7, requires: ['seats_6'], effect: '+2 seats' },
      { key: 'menu_premiere', kind: 'menu', label: 'Premieres', price: 900, stars: 3, requires: ['menu_snacks', '@couple_7'], effect: 'Tickets ×1.6' },
      { key: 'up_projectionist', kind: 'staffUpgrade', label: 'Faster Projectionist', price: 680, stars: 2, role: 'projectionist', requires: ['hire_projectionist', '@couple_7'], effect: 'Faster' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 1250, stars: 5, tier: 3, requires: ['refurb_2', '@couple_7'], effect: 'Prices ×2.1' },
    ],
  },
  sleeper: {
    type: 'sleeper', name: 'Sleeper Car', pitch: '+6 beds', max: 1, cabins: 6, inside: '6 beds, tea and blankets',
    unlocks: [
      { key: 'cabin_0', kind: 'cabin', label: 'Cabin {n}', price: 60, stars: 2, cabin: 0, requires: ['couple'], effect: '+1 guest' },
      { key: 'cabin_1', kind: 'cabin', label: 'Cabin {n}', price: 90, stars: 2, cabin: 1, requires: ['cabin_0'], effect: '+1 guest' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 120, stars: 3, tier: 1, requires: ['cabin_0'], effect: 'Fares +25%' },
      { key: 'comfort_lamp', kind: 'comfort', label: 'Lamps', price: 130, stars: 2, comfort: 'lamp', requires: ['refurb_1'], effect: 'Tips +20%' },
      // Session 24: the later beds cheaper (150/200/240/280 → 110/150/180/220): beds are the income, and the
      // mid-game's long saves (95–115 s on the autopilot) were waits for them.
      { key: 'cabin_2', kind: 'cabin', label: 'Cabin {n}', price: 110, stars: 2, cabin: 2, requires: ['cabin_1'], effect: '+1 guest' },
      { key: 'refurb_2', kind: 'refurb', label: 'Comfort', price: 300, stars: 4, tier: 2, requires: ['cabin_1', 'refurb_1'], flags: ['level_2'], effect: 'Comfier rooms · Fares ×1.8' },
      { key: 'cabin_3', kind: 'cabin', label: 'Cabin {n}', price: 150, stars: 2, cabin: 3, requires: ['cabin_2', '@couple_2'], effect: '+1 guest' },
      { key: 'cabin_4', kind: 'cabin', label: 'Cabin {n}', price: 180, stars: 2, cabin: 4, requires: ['cabin_3'], effect: '+1 guest' },
      { key: 'cabin_5', kind: 'cabin', label: 'Cabin {n}', price: 220, stars: 2, cabin: 5, requires: ['cabin_4'], effect: '+1 guest' },
      { key: 'hire_attendant', kind: 'hire', label: 'Attendant', price: 240, stars: 3, role: 'attendant', requires: ['cabin_1', '@couple_2'], effect: 'Tidies, serves' },
      { key: 'up_attendant', kind: 'staffUpgrade', label: 'Faster Attendant', price: 380, stars: 2, role: 'attendant', requires: ['hire_attendant', '@couple_3'], effect: 'Faster, +1 carry' },
      { key: 'comfort_radio', kind: 'comfort', label: 'Minibars', price: 420, stars: 2, comfort: 'minibar', requires: ['comfort_lamp', '@couple_3'], effect: 'Snack sales' },
      { key: 'comfort_tv', kind: 'comfort', label: 'Small TVs', price: 620, stars: 2, comfort: 'tv', requires: ['comfort_radio', '@couple_4'], effect: 'Tips +20%' },
      // Phase 1: Business folded into First Class (prices added).
      { key: 'refurb_4', kind: 'refurb', label: 'First Class', price: 3550, stars: 6, tier: 4, requires: ['refurb_2'], flags: ['level_4'], effect: '2 suites · Fares ×14' },
      { key: 'up2_attendant', kind: 'staffUpgrade', label: 'Expert Attendant', price: 1250, stars: 3, role: 'attendant', requires: ['up_attendant'], flags: ['level_6'], effect: 'Faster, +1 carry' },
      { key: 'refurb_5', kind: 'refurb', label: 'Royal Suite', price: 4100, stars: 8, tier: 5, requires: ['refurb_4'], flags: ['level_8'], effect: '2 grand suites · Fares ×38' },
    ],
  },
  // Phase 1: the Family Sleeper. Six cabins of bunk beds, each for a parent and a child who board together (the
  // family archetype); the children ask for snacks. A warmer look than the Sleeper; costs like it. Three refits
  // (Repair, Cosy, Luxury: the Basic, Comfort and Business finishes, its rooms kept), one hire, two comforts.
  familySleeper: {
    type: 'familySleeper', name: 'Family Sleeper', pitch: '+5 family cabins', max: 1, cabins: 5, party: 'family', inside: '5 cabins of bunk beds, a second check-in desk',
    unlocks: [
      { key: 'cabin_0', kind: 'cabin', label: 'Cabin {n}', price: 60, stars: 2, cabin: 0, requires: ['couple'], effect: '+1 family' },
      { key: 'cabin_1', kind: 'cabin', label: 'Cabin {n}', price: 90, stars: 2, cabin: 1, requires: ['cabin_0'], effect: '+1 family' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 120, stars: 3, tier: 1, requires: ['cabin_0'], effect: 'Fares +25%' },
      { key: 'cabin_2', kind: 'cabin', label: 'Cabin {n}', price: 110, stars: 2, cabin: 2, requires: ['cabin_1'], effect: '+1 family' },
      { key: 'comfort_lamp', kind: 'comfort', label: 'Lamps', price: 130, stars: 2, comfort: 'lamp', requires: ['refurb_1'], effect: 'Tips +20%' },
      { key: 'cabin_3', kind: 'cabin', label: 'Cabin {n}', price: 150, stars: 2, cabin: 3, requires: ['cabin_2'], effect: '+1 family' },
      { key: 'refurb_2', kind: 'refurb', label: 'Cosy', price: 300, stars: 4, tier: 2, requires: ['cabin_1', 'refurb_1'], effect: 'Fares ×1.8' },
      { key: 'cabin_4', kind: 'cabin', label: 'Cabin {n}', price: 180, stars: 2, cabin: 4, requires: ['cabin_3'], effect: '+1 family' },
      { key: 'hire_attendant', kind: 'hire', label: 'Attendant', price: 240, stars: 3, role: 'attendant', requires: ['cabin_1'], effect: 'Tidies, serves' },
      // Session 53: the second entrance's own porter moved here with its desk (the bags and the stand when the first is busy).
      { key: 'hire_porter', kind: 'hire', label: 'Porter', price: 320, stars: 3, role: 'porter', requires: ['couple', '@c0.hire_porter'], effect: 'Second desk' },
      { key: 'comfort_radio', kind: 'comfort', label: 'Minibars', price: 420, stars: 2, comfort: 'minibar', requires: ['comfort_lamp'], effect: 'Snack sales' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 1350, stars: 5, tier: 3, requires: ['refurb_2'], flags: ['level_5'], effect: 'Fares ×2.6' },
    ],
  },
  // Phase 4, the Riviera Coast Line's new carriages. The Kids' Play Car: six play corners (a toy and a pouf each), the
  // puppet shows and gelato, an entertainer who runs the shows.
  kids: {
    type: 'kids', name: "Kids' Play Car", pitch: 'Puppets & gelato', max: 1, fromSlot: 5, cabins: 0, inside: 'A puppet theatre, a gelato freezer, six play corners',
    unlocks: [
      { key: 'corner_0', kind: 'seat', label: 'Play Corner', price: 180, stars: 2, group: 0, requires: ['couple'], effect: '+1 family' },
      { key: 'corner_1', kind: 'seat', label: 'Play Corner', price: 240, stars: 2, group: 1, requires: ['corner_0'], effect: '+1 family' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 320, stars: 3, tier: 1, requires: ['couple'], effect: 'Prices +25%' },
      { key: 'corner_2', kind: 'seat', label: 'Play Corner', price: 300, stars: 2, group: 2, requires: ['corner_1'], effect: '+1 family' },
      { key: 'hire_entertainer', kind: 'hire', label: 'Entertainer', price: 420, stars: 3, role: 'entertainer', requires: ['corner_1'], effect: 'Runs the shows' },
      { key: 'corner_3', kind: 'seat', label: 'Play Corner', price: 380, stars: 2, group: 3, requires: ['corner_2'], effect: '+1 family' },
      { key: 'menu_sundaes', kind: 'menu', label: 'Sundaes', price: 480, stars: 2, requires: ['corner_3'], effect: 'Gelato ×1.5' },
      { key: 'corner_4', kind: 'seat', label: 'Play Corner', price: 460, stars: 2, group: 4, requires: ['corner_3', '@couple_6'], effect: '+1 family' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 640, stars: 4, tier: 2, requires: ['refurb_1', '@couple_6'], effect: 'Prices +60%' },
      { key: 'corner_5', kind: 'seat', label: 'Play Corner', price: 540, stars: 2, group: 5, requires: ['corner_4'], effect: '+1 family' },
      { key: 'menu_puppets', kind: 'menu', label: 'Puppet Show', price: 700, stars: 3, requires: ['hire_entertainer', 'corner_4'], effect: 'Shows ×1.4' },
      { key: 'up_entertainer', kind: 'staffUpgrade', label: 'Faster Entertainer', price: 680, stars: 2, role: 'entertainer', requires: ['hire_entertainer', '@couple_7'], effect: 'Faster' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 1250, stars: 5, tier: 3, requires: ['refurb_2', '@couple_7'], effect: 'Prices ×2.1' },
    ],
  },
  // The Spa Car: six massage tables, robes, hot stones, a masseur.
  spa: {
    type: 'spa', name: 'Spa Car', pitch: 'Massages', max: 1, fromSlot: 6, cabins: 0, inside: 'Massage tables, a robe rack, a fountain',
    unlocks: [
      { key: 'table_0', kind: 'seat', label: 'Massage Table', price: 220, stars: 2, group: 0, requires: ['couple'], effect: '+1 seat' },
      { key: 'table_1', kind: 'seat', label: 'Massage Table', price: 280, stars: 2, group: 1, requires: ['table_0'], effect: '+1 seat' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 360, stars: 3, tier: 1, requires: ['couple'], effect: 'Prices +25%' },
      { key: 'hire_masseur', kind: 'hire', label: 'Masseur', price: 460, stars: 3, role: 'masseur', requires: ['table_1'], effect: 'Massages' },
      { key: 'table_2', kind: 'seat', label: 'Massage Table', price: 340, stars: 2, group: 2, requires: ['table_1'], effect: '+1 seat' },
      { key: 'table_3', kind: 'seat', label: 'Massage Table', price: 400, stars: 2, group: 3, requires: ['table_2'], effect: '+1 seat' },
      { key: 'menu_stones', kind: 'menu', label: 'Hot Stones', price: 560, stars: 2, requires: ['table_3'], effect: 'Massages ×1.5' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 700, stars: 4, tier: 2, requires: ['refurb_1', '@couple_7'], effect: 'Prices +60%' },
      { key: 'table_4', kind: 'seat', label: 'Massage Table', price: 480, stars: 2, group: 4, requires: ['table_3', '@couple_7'], effect: '+1 seat' },
      { key: 'table_5', kind: 'seat', label: 'Massage Table', price: 560, stars: 2, group: 5, requires: ['table_4'], effect: '+1 seat' },
      { key: 'up_masseur', kind: 'staffUpgrade', label: 'Faster Masseur', price: 720, stars: 2, role: 'masseur', requires: ['hire_masseur', '@couple_8'], effect: 'Faster' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 1400, stars: 5, tier: 3, requires: ['refurb_2', '@couple_8'], effect: 'Prices ×2.1' },
    ],
  },
  // The Honeymoon Suites: four rooms for couples (a double bed and an armchair), refurnished three times; couples hang
  // a do-not-disturb sign on the door for a while each evening.
  honeymoon: {
    type: 'honeymoon', name: 'Honeymoon Suites', pitch: '+4 suites for two', max: 1, cabins: 4, party: 'honeymooners', inside: '4 suites for honeymoon couples',
    unlocks: [
      { key: 'cabin_0', kind: 'cabin', label: 'Suite {n}', price: 120, stars: 2, cabin: 0, requires: ['couple'], effect: '+1 couple' },
      { key: 'cabin_1', kind: 'cabin', label: 'Suite {n}', price: 170, stars: 2, cabin: 1, requires: ['cabin_0'], effect: '+1 couple' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 240, stars: 3, tier: 1, requires: ['cabin_0'], effect: 'Fares +25%' },
      { key: 'cabin_2', kind: 'cabin', label: 'Suite {n}', price: 220, stars: 2, cabin: 2, requires: ['cabin_1'], effect: '+1 couple' },
      { key: 'comfort_flowers', kind: 'comfort', label: 'Roses', price: 260, stars: 2, comfort: 'flowers', requires: ['refurb_1'], effect: 'Tips +20%' },
      { key: 'cabin_3', kind: 'cabin', label: 'Suite {n}', price: 280, stars: 2, cabin: 3, requires: ['cabin_2'], effect: '+1 couple' },
      { key: 'refurb_2', kind: 'refurb', label: 'Cosy', price: 600, stars: 4, tier: 2, requires: ['cabin_1', 'refurb_1'], effect: 'Fares ×1.8' },
      { key: 'hire_attendant', kind: 'hire', label: 'Attendant', price: 480, stars: 3, role: 'attendant', requires: ['cabin_1'], effect: 'Tidies, serves' },
      { key: 'comfort_lamp', kind: 'comfort', label: 'Lamps', price: 420, stars: 2, comfort: 'lamp', requires: ['comfort_flowers'], effect: 'Tips +20%' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 2200, stars: 5, tier: 3, requires: ['refurb_2'], flags: ['level_6'], effect: 'Fares ×2.6' },
    ],
  },
  // The Pool Car: six loungers, towels, cabanas, a lifeguard who skims the water and hands out towels.
  pool: {
    type: 'pool', name: 'Pool Car', pitch: 'A swimming pool', max: 1, fromSlot: 8, cabins: 0, inside: 'A pool, loungers, a towel cart, a lifeguard',
    unlocks: [
      { key: 'lounger_0', kind: 'seat', label: 'Lounger', price: 260, stars: 2, group: 0, requires: ['couple'], effect: '+1 swimmer' },
      { key: 'lounger_1', kind: 'seat', label: 'Lounger', price: 320, stars: 2, group: 1, requires: ['lounger_0'], effect: '+1 swimmer' },
      { key: 'refurb_1', kind: 'refurb', label: 'Repair', price: 420, stars: 3, tier: 1, requires: ['couple'], effect: 'Prices +25%' },
      { key: 'lounger_2', kind: 'seat', label: 'Lounger', price: 380, stars: 2, group: 2, requires: ['lounger_1'], effect: '+1 swimmer' },
      // Final audit (B01): the Pool Car is the Riviera's third carriage since its revamp; its helper is priced and gated
      // like an early one (it was 520 after the second lounger: hired 70-205 minutes after the car).
      { key: 'hire_lifeguard', kind: 'hire', label: 'Lifeguard', price: 300, stars: 3, role: 'lifeguard', requires: ['lounger_0'], effect: 'Skims, towels' },
      { key: 'lounger_3', kind: 'seat', label: 'Lounger', price: 440, stars: 2, group: 3, requires: ['lounger_2'], effect: '+1 swimmer' },
      { key: 'menu_cabanas', kind: 'menu', label: 'Cabanas', price: 620, stars: 2, requires: ['lounger_3'], effect: 'Swims ×1.5' },
      { key: 'refurb_2', kind: 'refurb', label: 'Makeover', price: 780, stars: 4, tier: 2, requires: ['refurb_1', 'lounger_2'], effect: 'Prices +60%' },
      { key: 'lounger_4', kind: 'seat', label: 'Lounger', price: 520, stars: 2, group: 4, requires: ['lounger_3'], effect: '+1 swimmer' },
      { key: 'lounger_5', kind: 'seat', label: 'Lounger', price: 600, stars: 2, group: 5, requires: ['lounger_4'], effect: '+1 swimmer' },
      { key: 'up_lifeguard', kind: 'staffUpgrade', label: 'Faster Lifeguard', price: 760, stars: 2, role: 'lifeguard', requires: ['hire_lifeguard', 'lounger_4'], effect: 'Faster' },
      { key: 'refurb_3', kind: 'refurb', label: 'Luxury', price: 1600, stars: 5, tier: 3, requires: ['refurb_2', 'lounger_5'], effect: 'Prices ×2.1' },
    ],
  },
};

// Phase 4: the active route's names for the types it shares (the Riviera's Beach Lobby & Cabanas, its Seafood Diner).
for (const [type, dress] of Object.entries(ACTIVE_ROUTE.dress ?? {})) if (dress) Object.assign(CARRIAGE_CATALOGUE[type as CarriageType], dress);


/**
 * The order carriages join the train (session 29, partner playtest: "the player can choose which carriage comes next,
 * which spoils everything… the next carriage is a surprise… a fixed, designed order that teaches new gameplay step by
 * step"). Reorder or extend it here: the coupling that buys slot n brings `CARRIAGE_ORDER[n]` (a train from an older
 * save that already chose differently gets the first carriage of this order it still lacks).
 *
 * Why this order: the lobby, then a Sleeper (more of what the player already does, the cleaning load that makes the
 * attendant worth earning), the Washroom Car once that help has arrived (a new chore that fits: towels and rolls
 * restocked from its linen closet), the Café Car (the first venue, and the smallest: brew and hand over), a second
 * Sleeper (more guests to feed the café and washrooms), then the big ones: the Dining Car (cook, serve, clear), the
 * Cinema (choose when the film starts), the Bar Lounge (Happy Hour) and the Observation Dome (scenic views).
 */
// Session 37 (owner: "the first upgrade should be a cafe car, not sleeping carriage, the sleeping carriage should be
// upgrade after"): the Café Car is the first coupling; it opens the passenger routine (every guest's outings) at once.
// Phase 1: the order lives in the active route (config/routes.ts): Lobby, Café, Sleeper, Washrooms, Bar (moved up),
// Dining, Family Sleeper, Cinema.
export const CARRIAGE_ORDER: CarriageType[] = ACTIVE_ROUTE.carriageOrder.slice(0, Math.min(ACTIVE_ROUTE.maxCarriages, MAX_TRAIN_CARRIAGES));
/** Each carriage type's emblem (the train map, the card as it is unveiled). */
export const CARRIAGE_ICON: Record<CarriageType, IconName> = {
  lobby: 'ticket', sleeper: 'bed', familySleeper: 'heart', bathroom: 'bath', supply: 'towel', luggage: 'luggage',
  cafe: 'latte', dining: 'meal', bar: 'cocktail', dome: 'binoculars', cinema: 'film',
  kids: 'kite', spa: 'lotus', pool: 'pool', honeymoon: 'heart',
};
// Phase 4: the route's own menu sets a venue's emblem (the Riviera's café: a smoothie; its diner: a fish).
if (ACTIVE_ROUTE.menu?.latte) CARRIAGE_ICON.cafe = ACTIVE_ROUTE.menu.latte as IconName;
if (ACTIVE_ROUTE.menu?.meal) CARRIAGE_ICON.dining = ACTIVE_ROUTE.menu.meal as IconName;
/** The finished train (the geometry audit and the preview build it). */
export const DEFAULT_TRAIN: CarriageType[] = CARRIAGE_ORDER;

/** Couplings: each adds the next carriage (what each waits for is the route's, `hires.couplings` in config/routes.ts). */
export interface CoupleSlot {
  price: number;
  stars: number;
}

/** Every coupling price there is, in order (a route uses the first `carriages − 1`). */
export const ALL_COUPLE_SLOTS: CoupleSlot[] = [
  // Session 22: 115 (session 17: 140). Session 24: 140 again, now that the night shift's shoes and the night owls
  // add to the first rides' takings: the first carriage still lands at about three minutes on the autopilot, the
  // last purchase of the opening (config: flow.openingTiles).
  // Session 29: the first coupling follows the Repair (the attendant is earned later, by hand); the second waits for the
  // attendant, so the help arrives just as there is a new carriage (and its new work) to save for.
  // Session 40 (owner: "the Sleeper carriage should unlock cheaper… rebalance relative to earnings"): 100, 62 (about
  // 200 and 125 in play, after `priceScale` 2.0), 160, 380.
  { price: 100, stars: 6 },
  // 200 (was 240): the attendant's 160 has just been spent, and the wait for this one is short (136 s at 240 on the autopilot).
  // Session 37: with the Café Car first, this coupling brings the Sleeper (more rooms, which is what earns the
  // attendant), so it no longer waits for the attendant; the third (the Washroom Car, a new chore) does.
  // Session 37: 110 (was 200): with the café first only the lobby's three rooms earn, and the Sleeper is what grows the
  // takings (at 200 the autopilot had not saved for it after 18 minutes).
  { price: 62, stars: 6 },
  { price: 160, stars: 8 },
  { price: 380, stars: 8 },
  // Session 20: three more couplings for the venues (route 1 holds eight carriages).
  { price: 680, stars: 9 },
  { price: 940, stars: 10 },
  { price: 1250, stars: 10 },
  // Session 21: one more for the cinema car (route 1 holds nine carriages). Phase 1: eight carriages, so this one is
  // left out by `COUPLE_SLOTS` (kept for a longer route).
  { price: 1600, stars: 11 },
];
/** The couplings of the active route: one fewer than its carriages (the first coupling prices, in order). */
export const COUPLE_SLOTS: CoupleSlot[] = ALL_COUPLE_SLOTS.slice(0, CARRIAGE_ORDER.length - 1);
/** The active route's train holds this many carriages (Phase 1: from the route config, never above the global cap). */
export const MAX_CARRIAGES = COUPLE_SLOTS.length + 1;

/**
 * Phase 1, the Family Sleeper: what a family in one of its cabins asks for (the child wants snacks), in place of their
 * class's evening, morning and extra lists. Snacks come from the urn, like tea.
 */
export const FAMILY_REQUESTS: { evening: Partial<Record<ItemKind, number>>; morning: Partial<Record<ItemKind, number>>; extra: Partial<Record<ItemKind, number>> } = {
  evening: { snack: 2, blanket: 1 },
  morning: { snack: 2, tea: 1 },
  extra: { snack: 2, pillow: 1, blanket: 1 },
};

/**
 * Phase 4, the Honeymoon Suites: what a honeymoon couple asks for in their suite (champagne in the evening, breakfast in
 * bed, a lemonade or fresh towels in between), in place of their class's lists.
 */
export const HONEYMOON_REQUESTS: { evening: Partial<Record<ItemKind, number>>; morning: Partial<Record<ItemKind, number>>; extra: Partial<Record<ItemKind, number>> } = {
  evening: { champagne: 2, lemonade: 1 },
  morning: { breakfast: 2, coffee: 1 },
  extra: { lemonade: 2, towel: 1, pillow: 1, champagne: 1 },
};

/** Each later slot makes a carriage's own tiles this much dearer (a second sleeper is a bigger step). */
export const SLOT_PRICE_STEP = 0.15;

/**
 * Station upgrades: bought on the platform, only while the train is in. The workshop does up the outside
 * of the whole train (you see it from the platform); marketing brings more travellers and better ones to
 * every stop (so more cabins pay off). Ids become 'st.<key>'.
 */
export interface StationUpgradeDef {
  key: string;
  /** Exterior (on the train), marketing (posters, billboards, the band) or Phase 2's platform pieces. */
  kind: 'exterior' | 'marketing' | 'platform';
  label: string;
  price: number;
  stars: number;
  requires: string[];
  effect: string;
  bonus: {
    tips?: number; fares?: number; passengers?: number; vip?: number; stationBonus?: number;
    /** Session 55, the Ticket Office: a ticket is sold in half the time. */
    fastTickets?: boolean;
    /** Session 55, the Waiting Benches: travellers wait this many times longer before they turn grumpy. */
    patience?: number;
    /** Phase 2: the Supply Porter fills the lobby's supply cupboard at every stop. */
    helper?: boolean;
    /** Phase 2: the platform kiosk earns while the train is in (and a little while you are away). */
    kiosk?: boolean;
    /** Phase 2: a second ticket gate at the second entrance, its clerk selling to travellers for the back half. */
    secondDoor?: boolean;
    /** Session 79, Carriage Bells: a call button in every carriage rings "All aboard!" once the platform is done. */
    callBells?: boolean;
    /** Phase 4, the Surfboard Rack: more places for bags and boards (a surfboard takes two). */
    rackPlaces?: number;
  };
  /**
   * Phase 2: where its tile waits on the platform and where the piece stands once bought: `dx` metres out from the
   * platform edge, `z` along it (platform-local). `door` puts it beside the train's second entrance instead.
   */
  at: { dx: number; z: number; door?: boolean };
  /** Phase 2: the piece's footprint on the platform once bought (blocks the way), relative to `at`. */
  size?: { w: number; d: number };
  /** Phase 2: the train must have at least this many carriages. */
  minCarriages?: number;
  /** Phase 2: hand work before it takes money (as the helpers' tiles). */
  work?: WorkNeed;
}

/**
 * The station workshop (session 5) and Phase 2's platform upgrades: everything a station can be dressed with. The
 * route picks and orders its own (`station.upgrades` in config/routes.ts); ids become 'st.<key>'. Prices are the
 * ones the existing upgrades already had (Phase 2 changed none); the new ones are first guesses (Phase 3 notes).
 */
const STATION_UPGRADE_DEFS: StationUpgradeDef[] = [
  // Session 55 (owner: "I have no idea what each upgrade does… things are placed randomly and have no place of their
  // own"): seven upgrades, each something you can see working, each in its own bay of the platform (platformLayout.ts
  // `BAYS`). Advertising (posters → billboards → band) and Smarten the Train (flower boxes → … → red carpet) are one
  // tile at a time in their own bay; the Restock Cart, the Luggage Trolley and the Station Clock are gone.
  { key: 'posters', kind: 'marketing', label: 'Posters', price: 80, stars: 3, requires: ['couple_1'], effect: 'Bigger crowds', bonus: { passengers: 1 }, at: { dx: 5.65, z: 20.7 } },
  { key: 'booth', kind: 'platform', label: 'Ticket Office', price: 150, stars: 3, requires: ['couple_1'], effect: 'Tickets 2× faster', bonus: { fastTickets: true }, at: { dx: 3.85, z: -4.05 } },
  { key: 'benches', kind: 'platform', label: 'Waiting Benches', price: 90, stars: 3, requires: ['couple_1'], effect: 'Travellers wait 2× longer', bonus: { patience: 2 }, at: { dx: 6.3, z: -6.45 } },
  { key: 'windowboxes', kind: 'exterior', label: 'Flower Boxes', price: 110, stars: 3, requires: ['couple_1'], effect: 'Tips +5%', bonus: { tips: 0.05 }, at: { dx: 5.65, z: 10.6 } },
  { key: 'kiosk', kind: 'platform', label: 'Fruit Kiosk', price: 260, stars: 4, requires: ['couple_2'], effect: 'Earns while stopped', bonus: { kiosk: true }, at: { dx: 6.45, z: 6.0 }, size: { w: 1.5, d: 1.7 } },
  { key: 'billboard', kind: 'marketing', label: 'Billboards', price: 190, stars: 3, requires: ['st.posters', 'couple_2'], effect: 'Bigger crowds, VIPs', bonus: { passengers: 1, vip: 0.6 }, at: { dx: 5.65, z: 20.7 } },
  // Session 79 (owner: "an upgrade that comes later on… after four stations… you can click all aboard from every single
  // carriage… a nice little button… in every carriage… only after issuing the tickets, after taking all the luggage"):
  // a brass call button on the rear sill of every carriage; once the platform is done, a press rings "All aboard!".
  { key: 'callbells', kind: 'platform', label: 'Carriage Bells', price: 240, stars: 4, requires: ['couple_2'], effect: 'All aboard from any carriage', bonus: { callBells: true }, at: { dx: 2.3, z: 11.4 } },
  { key: 'helper', kind: 'platform', label: 'Supply Porter', price: 300, stars: 4, requires: ['couple_2'], effect: 'Restocks for you', bonus: { helper: true }, at: { dx: 2.3, z: 8.75 }, work: { restock: 6 } },
  { key: 'lamps', kind: 'exterior', label: 'Lamps', price: 160, stars: 3, requires: ['st.windowboxes', 'couple_2'], effect: 'Tips +5%', bonus: { tips: 0.05 }, at: { dx: 5.65, z: 10.6 } },
  { key: 'lining', kind: 'exterior', label: 'Gold Trim', price: 340, stars: 4, requires: ['st.lamps', 'couple_3'], effect: 'Fares +5%', bonus: { fares: 0.05 }, at: { dx: 5.65, z: 10.6 } },
  { key: 'band', kind: 'marketing', label: 'Band', price: 460, stars: 4, requires: ['st.billboard', 'couple_3'], effect: 'Bigger crowds, bonus', bonus: { passengers: 1, stationBonus: 0.5 }, at: { dx: 5.65, z: 20.7 } },
  { key: 'nameboards', kind: 'exterior', label: 'Name Signs', price: 520, stars: 4, requires: ['st.lining', 'couple_4'], effect: 'Fares +5%', bonus: { fares: 0.05 }, at: { dx: 5.65, z: 10.6 } },
  { key: 'gate2', kind: 'platform', label: 'Second Door', price: 600, stars: 5, requires: ['couple_4'], effect: 'A second ticket office', bonus: { secondDoor: true }, at: { dx: 3.3, z: 2.4, door: true }, minCarriages: 5 },
  { key: 'redcarpet', kind: 'exterior', label: 'Red Carpet', price: 700, stars: 5, requires: ['st.nameboards'], effect: 'Stop bonus +50%', bonus: { stationBonus: 0.5 }, at: { dx: 5.65, z: 10.6 } },
  // Phase 4, the coast only (owner: "bring back the Surfboard Rack only on Route 2"): a timber rack along the platform
  // edge behind the supply cart, four boards standing in it; the train holds four more bags (two boards).
  { key: 'surfrack', kind: 'platform', label: 'Surfboard Rack', price: 280, stars: 4, requires: ['couple_2'], effect: 'Room for 2 more boards', bonus: { rackPlaces: 4 }, at: { dx: 1.0, z: 9.3 }, size: { w: 0.9, d: 1.8 } },
];

/**
 * The station upgrades as the active route dresses them (Phase 4: the coast keeps the same upgrades under its own
 * names, `station.dress` in config/routes.ts). Prices, places and bonuses are the same on every route.
 */
export const STATION_UPGRADES: StationUpgradeDef[] = STATION_UPGRADE_DEFS.map((u) => {
  const d = ACTIVE_ROUTE.station.dress?.[u.key];
  return d ? { ...u, label: d.label, effect: d.effect ?? u.effect } : u;
});

/** Pre-v3 saves grew in this fixed order; the migration maps their ids onto carriage slots. */
export const LEGACY_TRAIN: CarriageType[] = ['lobby', 'bathroom', 'supply', 'luggage', 'sleeper'];

/** Old unlock ids and what they became, for save migration (bedding upgrades became refurbishments). */
export const RENAMED_UNLOCKS: Record<string, string> = {
  bedding_0: 'refurb_0_1',
  bedding2_0: 'refurb_0_2',
  bedding_4: 'refurb_4_1',
};

export const REQUEST_ITEMS: ItemKind[] = ['tea', 'blanket', 'pillow'];


export type QuestKind = 'serveGuests' | 'cleanCabins' | 'fulfilRequests' | 'loadLuggage' | 'cleanStops';

export interface QuestDef {
  kind: QuestKind;
  label: string;
  target: number;
  reward: { gems?: number };
}

export const QUEST_POOL: QuestDef[] = [
  { kind: 'serveGuests', label: 'Check in guests', target: 12, reward: { gems: 2 } },
  { kind: 'cleanCabins', label: 'Clean cabins', target: 8, reward: { gems: 10 } },
  { kind: 'fulfilRequests', label: 'Fulfil requests', target: 10, reward: { gems: 2 } },
  { kind: 'loadLuggage', label: 'Load luggage', target: 10, reward: { gems: 10 } },
  { kind: 'cleanStops', label: 'Perfect station stops', target: 2, reward: { gems: 2 } },
];

export interface ProductDef {
  id: string;
  name: string;
  kind: 'consumable' | 'nonConsumable';
  price: string;
  discountPrice?: string;
  description: string;
  grants: { gems?: number; noForcedAds?: boolean; scooter?: boolean };
}

export const PRODUCTS: ProductDef[] = [
  {
    id: 'first_class_ticket', name: 'First Class Ticket', kind: 'nonConsumable', price: '$4.99', discountPrice: '$2.99',
    description: 'No forced ads, ever, on every route. Plus 300 gems.',
    grants: { noForcedAds: true, gems: 300 },
  },
  {
    id: 'conductor_scooter', name: "Conductor's Scooter", kind: 'nonConsumable', price: '$6.99',
    description: 'A shiny rail scooter: +25% speed, forever, plus a brass-trimmed look.',
    grants: { scooter: true },
  },
  { id: 'gems_tier_1', name: 'Pocket of Gems', kind: 'consumable', price: '$0.99', description: '80 gems', grants: { gems: 80 } },
  { id: 'gems_tier_2', name: 'Pouch of Gems', kind: 'consumable', price: '$4.99', description: '500 gems', grants: { gems: 500 } },
  { id: 'gems_tier_3', name: 'Satchel of Gems', kind: 'consumable', price: '$9.99', description: '1,100 gems', grants: { gems: 1100 } },
  { id: 'gems_tier_4', name: 'Trunk of Gems', kind: 'consumable', price: '$19.99', description: '2,400 gems', grants: { gems: 2400 } },
  { id: 'gems_tier_5', name: 'Vault of Gems', kind: 'consumable', price: '$49.99', description: '6,500 gems', grants: { gems: 6500 } },
  { id: 'gems_tier_6', name: 'Station of Gems', kind: 'consumable', price: '$99.99', description: '14,000 gems', grants: { gems: 14000 } },
];

export const SCOOTER_SPEED_BONUS = 0.25;

/** Gems → Fares exchange in the store, scaled to the next tile so it always feels useful. */
export const GEM_EXCHANGE = { gems: 20, fractionOfNextTile: 1.0, minCash: 60 };
