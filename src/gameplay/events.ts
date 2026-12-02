import type { ClassId, ServiceNeed } from '../config/classes';
import type { CurrencyKind, ItemKind, JourneyPhase, StaffRole, VenueKind } from '../core/types';

/** Every gameplay event. UI, audio, analytics, quests and FTUE all listen here instead of reaching in. */
export interface GameEvents {
  'currency.changed': { kind: CurrencyKind; amount: number; delta: number; source: string };
  'cash.collected': { amount: number; x: number; z: number };
  'guest.checkedIn': { fare: number; x: number; z: number; byPlayer: boolean };
  /** Session 24: a ticketed guest was handed their cabin key at the desk (and perhaps booked a table). */
  'guest.keyed': { x: number; z: number; byPlayer: boolean; booked: boolean };
  'guest.boarded': { byPlayer: boolean };
  'guest.alighted': { tip: number };
  'request.fulfilled': { item: ServiceNeed; tip: number; x: number; z: number; byPlayer: boolean; speedy: boolean };
  'cabin.cleaned': { byPlayer: boolean; x: number; z: number };
  'spot.cleaned': { x: number; z: number; byPlayer: boolean };
  /** Session 24, the night shift: a sleeping guest's shoes were polished. */
  'shoes.shined': { x: number; z: number; byPlayer: boolean };
  /** Fix list 4.6: a guest bought a snack from their room's minibar. */
  'minibar.sold': { price: number };
  /** Session 22: the opening's covered carriage opened. */
  'carriage.opened': Record<string, never>;
  'item.picked': { item: ItemKind; byPlayer: boolean };
  'item.dropped': { item: ItemKind; byPlayer: boolean };
  'item.returned': { item: ItemKind; byPlayer: boolean };
  'luggage.loaded': { byPlayer: boolean };
  /** Session 29: the station bell rung to call the latecomers aboard. */
  'station.bell': { byPlayer: boolean; x: number; z: number };
  'station.restocked': { items: number; helper?: boolean };
  'guest.reviewed': { stars: number; guest: number };
  'station.sheepShooed': Record<string, never>;
  /** Phase 2: a natural break for the ad layer (`break:departure`, `break:arrival`, …); see gameplay/Breaks.ts. */
  break: { kind: 'departure' | 'arrival' | 'bonusClosed' | 'levelUpClosed' | 'revealEnded' };
  /** A break whose moment passed with the conductor never free (the departure's forced ad is skipped, never late). */
  'break.dropped': { kind: 'departure' | 'arrival' | 'bonusClosed' | 'levelUpClosed' | 'revealEnded' };
  /** Session 29: the hand work behind a tile is done; it can be bought now. */
  'work.earned': { id: string };
  'unlock.completed': { id: string; price: number; x: number; z: number };
  'tile.draining': { x: number; z: number };
  'carriage.coupled': { index: number; type: string };
  'carriage.refurbished': { index: number; type: string; tier: number };
  'carriage.classUp': { index: number; cls: ClassId };
  'staff.hired': { role: StaffRole; carriage: number };
  'stars.added': { amount: number; source: string; x?: number; z?: number };
  'level.up': { level: number };
  'livery.changed': { name: string; level: number };
  'journey.phase': { phase: JourneyPhase; previous: JourneyPhase; station: number };
  'journey.lastCall': Record<string, never>;
  'station.result': StationResult;
  'rush.bonus': { streak: number; cash: number };
  'conductor.upgraded': { key: string; level: number };
  /** Gems v2: a boost started (an ad or gems). */
  'boost.started': { id: string; seconds: number };
  /** Gems v2: a VIP of the VIP beat got off (`share` of the big tip paid). */
  'vip.left': { guest: number; share: number };
  'vip.boarding': { guest: number };
  'mail.arrived': { seconds: number };
  /** Gems v2: gems spent on something (the counter's fly-out, §7). */
  'gems.spent': { amount: number; sink: string };
  /** A gem pack was delivered (the gems pour into the counter). */
  'gems.bought': { id: string; gems: number };
  'bathroom.used': { tipped: boolean };
  /** Session 20, the venue carriages: something served at a venue (and what it paid). */
  'venue.served': { kind: VenueKind; item: ItemKind | 'usher' | 'film' | 'show' | 'massage' | 'skim'; amount: number; x: number; z: number; byPlayer: boolean };
  /** Phase 4: the Kids' Play Car went loud (the cabins next door hear it) and is calm again after `seconds`. */
  'venue.noise': { loud: boolean; seconds: number };
  /** Phase 4: a do-not-disturb sign in the Honeymoon Suites came down, respected or not. */
  'honeymoon.dnd': { respected: boolean; carriage: number };
  /** Phase 4: a spa massage given, the pool skimmed. */
  'venue.massage': { byPlayer: boolean; fee: number };
  'venue.skimmed': { byPlayer: boolean };
  'venue.cleared': { kind: VenueKind; byPlayer: boolean };
  'venue.happyHour': { seconds: number };
  'venue.scenic': { guests: number; amount: number };
  /** A film ended at the cinema: everyone who watched paid their ticket. */
  'venue.film': { guests: number; amount: number };
  'venue.opened': { kind: VenueKind; carriage: number };
  'bathroom.restocked': { byPlayer: boolean };
  'crate.delivered': Record<string, never>;
  'ftue.step': { step: string };
  'postcard.collected': { id: string; name: string };
  'boost.changed': Record<string, never>;
  'toast': { text: string; icon?: string };
  'train.named': { name: string };
  'awards.presented': { level: number; won: number };
  'rival.taunted': { rival: string };
  /** Session 24: the rival's dare was met before its deadline (the front page follows in the next calm). */
  'rival.dareMet': { rival: string };
  /** You passed a rival in the league (session 18): their spoils are paid and their pennant goes up. */
  'rival.overtaken': { index: number; rank: number };
}

export interface StationResult {
  stationName: string;
  boarded: number;
  waiting: number;
  /** Guests who wanted to travel but found no free bed (a sign the train needs cabins). */
  leftBehind: number;
  alighted: number;
  tips: number;
  luggageLoaded: number;
  luggageTotal: number;
  stars: number;
  clean: boolean;
  bonusCash: number;
  /** Session 24, the result card: 1–3 stars (everyone with a bed aboard, the bags loaded; both is a perfect 3). */
  rating: number;
  /** Fares sold at this stop plus the tips left by those who got off. */
  earned: number;
  /** Perfect stops in a row, this one included (0 after any other stop). */
  streak: number;
  /** The share of `bonusCash` the streak added. */
  streakBonus: number;
  /** The Train Rating after this stop (1..5) and how much this stop moved it (fix list 4.2). */
  rating5: number;
  ratingDelta: number;
  /** What the travellers who missed the train would have paid (shown, never taken). */
  missedFare: number;
  /** Session 30: bags left on the platform this stop and the refund paid to their owners. */
  bagsLeft: number;
  bagRefund: number;
  /** The misses are shown (the soft cues are on): the red line, the "aww", the glance at the platform. */
  showMissed: boolean;
  /** Phase 2: the stop's second and third stars (the train restocked, every guest happy), its length, the grumpy. */
  restocked: boolean;
  happy: boolean;
  seconds: number;
  grumpy: number;
}
