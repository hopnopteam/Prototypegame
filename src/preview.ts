import type { CarriageType } from './core/types';
import type { ComfortKey } from './config/content';
import * as THREE from 'three';
import { ARCHETYPES, DEFAULT_TRAIN } from './config/content';
import { BED_TOP, CarriageView, FLOOR_Y } from './world/CarriageView';
import { CharacterView, CONDUCTOR_LOOK, STAFF_LOOKS } from './world/CharacterView';
import { carriageOriginZ, getLayout } from './world/layout';
import { ExteriorView } from './world/ExteriorView';
import { LocomotiveView } from './world/LocomotiveView';
import { Particles } from './world/Particles';
import { PlatformView } from './world/PlatformView';
import { Scenery } from './world/Scenery';
import { Stage } from './world/Stage';
import { JobMarker, TileView } from './world/ZoneViews';
import { CashView } from './world/CashView';
import { setLivery } from './world/materials';
import { liveryFor } from './world/palette';
import { loadDetailTextures } from './world/detailTextures';

// The page's loading screen is the game's (session 26); the preview has nothing to load behind it.
document.getElementById('loader')?.remove();
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);
const quality = params.get('quality');
const stage = new Stage(canvas, quality === 'low' || quality === 'medium' || quality === 'high' || quality === 'ultra' ? quality : 'auto', null);
const time = Number(params.get('t') ?? '0.2');
const camZ = Number(params.get('z') ?? '4');
const camX = Number(params.get('x') ?? '0');
const platform = params.get('platform') === '1';
stage.lighting.setTime(time);
void loadDetailTextures();
const scenery = new Scenery();
stage.scene.add(scenery.group);
// For shot scripts: `window.__preview.scenery.devShowPiece('village', z)`, `__preview.stage.rig.place(…)`.
(window as unknown as { __preview: unknown }).__preview = { scenery, stage };
const loco = new LocomotiveView();
stage.scene.add(loco.group);
loco.setName(params.get('name') ?? 'The Night Owl');
document.fonts?.ready.then(() => loco.refreshName()).catch(() => undefined);
const count = Number(params.get('n') ?? '5');
const views: CarriageView[] = [];
// ?tier=2 shows every carriage at one tier; ?tiers=0123 sets them one by one. ?level= picks the livery.
const tierParam = params.get('tier');
const tiers = params.get('tiers') ?? '';
const liv = liveryFor(Number(params.get('level') ?? '1'));
setLivery(liv.body, liv.trim);
// ?train=cafe,bar shows those carriage types in that order (default: the recommended train).
const trainParam = params.get('train');
const trainTypes = trainParam ? (trainParam.split(',') as CarriageType[]) : DEFAULT_TRAIN;
trainTypes.map((type) => ({ type })).slice(0, count).forEach((c, i) => {
  const tier = tierParam !== null ? Number(tierParam) : Number(tiers[i] ?? '0');
  const view = new CarriageView(getLayout(c.type, tier), i, tier);
  view.group.position.z = carriageOriginZ(i);
  if (c.type === 'lobby') {
    if (tier <= 1) view.setCabinLocked(1, true);
    view.setDirt(0, [true]);
    // `?rack=0|1|2`: the lobby rack at an upgrade level (session 26), with `?bags=N` on it.
    view.setRackLevel(Number(params.get('rack') ?? '0'));
    view.setLuggageCount(Number(params.get('bags') ?? '3'));
    // ?clean=0.5 poses the used room halfway through its tidy; ?clean=arrive plays its arrival.
    const clean = params.get('clean');
    if (clean === 'arrive') view.playMessArrival(0);
    else if (clean !== null) view.setDirtFade(0, 0, Number(clean));
  }
  if (c.type === 'bathroom') { view.setBathroomLocked(1, true); view.setBathroomStock(0, 3, 2); }
  if (c.type === 'supply') view.setShelfStock(10, 12);
  // Venues: every table open and every extra bought (?venue=0 shows only what a new one comes with).
  const venue = view.layout.venue;
  if (venue) {
    const full = params.get('venue') !== '0';
    for (const g of venue.groups) view.setVenueGroupOpen(g.index, full || g.index < venue.openGroups);
    if (full) {
      // ?extras=0: every table open but nothing from the menu and station tiles (before/after shots of them).
      view.setVenueExtras(params.get('extras') === '0' ? [] : venue.extras.map((e) => e.key));
      view.setVenueDirty(1, true);
      view.setVenuePass(2);
      view.setVenueSign('party', 0.6, false);
      // ?film=0 shows the cinema with no film on.
      if (params.get('film') !== '0') view.setVenueFilm(0.4);
    }
  }
  // ?comforts=lamp,flowers,radio,soap,rail dresses the rooms.
  const comforts = params.get('comforts');
  if (comforts) view.setComforts(comforts.split(',') as ComfortKey[]);
  if (platform) view.setDoorOpen(1);
  stage.scene.add(view.group);
  views.push(view);
});
scenery.setSpan(carriageOriginZ(count - 1) + 14);
// ?exterior=1 dresses the outside with every station upgrade (the painted name included).
if (params.get('exterior') === '1') {
  const exterior = new ExteriorView();
  exterior.build(trainTypes.slice(0, count), { windowboxes: true, lamps: true, lining: true, nameboards: true, redcarpet: true }, params.get('name') ?? 'The Night Owl');
  exterior.setCarpet(platform ? 1 : 0);
  stage.scene.add(exterior.group);
}
if (platform) {
  const p = new PlatformView();
  p.build(carriageOriginZ(count - 1) + 14, count > 2 ? 2 : null, count > 3 ? 3 : null);
  p.setStationName('Millbrook');
  p.group.visible = true;
  stage.scene.add(p.group);
}
// A sleeper in the lobby's first cabin.
if (params.get('sleeper') !== '0') {
  const cabin = getLayout('lobby', tierParam !== null ? Number(tierParam) : Number(tiers[0] ?? '0')).cabins[0];
  const sleeper = new CharacterView({ ...ARCHETYPES[0].colors, accessory: 'none' });
  sleeper.setPose('sleep', '#7D9CBB');
  sleeper.setPosition((cabin.bed.x0 + cabin.bed.x1) / 2, FLOOR_Y + BED_TOP, cabin.bed.z0 + 0.27 + 1.02);
  sleeper.showBubble('zzz', 'plain', 1.0);
  stage.scene.add(sleeper.root);
}
const player = new CharacterView(CONDUCTOR_LOOK);
player.setPosition(-0.7, FLOOR_Y, 4.4);
player.setCarrying(true);
stage.scene.add(player.root);
// ?people=0 leaves out the demo guests, staff, pad and tile (to see a room's furniture).
const people = params.get('people') !== '0';
if (people) ARCHETYPES.forEach((a, i) => {
  const g = new CharacterView({ ...a.colors, ...a.figure, accessory: a.accessory === 'child' ? 'none' : a.accessory, hat: a.hat ?? 'none', hatColor: a.hatColor });
  g.setPosition(-0.15 + (i % 3) * 0.7, FLOOR_Y, 2.8 + Math.floor(i / 3) * 0.75);
  g.setFacing(-Math.PI / 2);
  if (i === 0) g.showBubble('tea');
  stage.scene.add(g.root);
});
if (people) (['attendant', 'porter', 'runner'] as const).forEach((r, i) => {
  const s = new CharacterView(STAFF_LOOKS[r]);
  s.setPosition(-1.4, FLOOR_Y, 7 + i * 1.2);
  stage.scene.add(s.root);
});
const marker = new JobMarker('person');
marker.setPosition(-1.68, 2.8); marker.progress = 0.6; marker.working = true; if (people) stage.scene.add(marker.group);
const tile = new TileView();
tile.setPosition(0.2, 11.6); tile.face.draw('bed', 28, 0.3, true, false); if (people) stage.scene.add(tile.group);
const cash = new CashView(); stage.scene.add(cash.mesh);
cash.createPile('desk', -1.62, FLOOR_Y, 3.95); cash.setPileCount('desk', 9);
const particles = new Particles(); stage.scene.add(particles.points); stage.attachParticles(particles);
particles.emit('smoke', loco.chimneyTop.x, loco.chimneyTop.y, loco.chimneyTop.z, 6);
stage.rig.clampZ = [-40, 400];
stage.rig.snapTo(camX, camZ);
stage.rig.setZoom(Number(params.get('zoom') ?? '1'));
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  scenery.update(dt, platform || params.get('still') === '1' ? 0 : 14);
  for (const v of views) v.animate(dt);
  loco.update(dt, 14);
  player.update(dt, 0); particles.update(dt); cash.update(dt); marker.update(dt); tile.update(dt, true, false);
  stage.rig.update(dt, camX, camZ);
  stage.render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
(window as unknown as { __ready: boolean }).__ready = true;
void THREE;
