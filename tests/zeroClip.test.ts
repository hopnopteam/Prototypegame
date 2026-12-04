import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LabelLayout, registerLabel } from '../src/world/LabelLayout';
import { WORLD_UI_LAYER } from '../src/world/CameraRig';
import { SolidField } from '../src/world/SolidField';
import { Particles } from '../src/world/Particles';
import { GeoBuilder } from '../src/world/geo';
import { Walkable } from '../src/sim/Walkable';
import { rect } from '../src/core/types';

/**
 * Zero clipping regression tests (docs/CLIPPING_AUDIT.md): each guards a root cause found by the detectors, so it
 * cannot come back unnoticed.
 */

const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);

function label(scene: THREE.Scene, name: string, x: number, y: number, z: number, size = 0.4): THREE.Sprite {
  const s = registerLabel(new THREE.Sprite(new THREE.SpriteMaterial({ map: tex })));
  s.name = name;
  s.scale.setScalar(size);
  s.position.set(x, y, z);
  s.layers.set(WORLD_UI_LAYER);
  scene.add(s);
  return s;
}

function screenBox(s: THREE.Sprite, camera: THREE.PerspectiveCamera, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } {
  const p = s.getWorldPosition(new THREE.Vector3());
  const depth = -p.clone().applyMatrix4(camera.matrixWorldInverse).z;
  const k = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / depth;
  const sw = s.scale.x * k, sh = s.scale.y * k;
  p.project(camera);
  const sx = (p.x + 1) / 2 * w, sy = (1 - p.y) / 2 * h;
  const x0 = sx - sw * s.center.x, y1 = sy + sh * s.center.y;
  return { x0, y0: y1 - sh, x1: x0 + sw, y1 };
}

const overlap = (a: { x0: number; y0: number; x1: number; y1: number }, b: typeof a): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

describe('zero clipping: world labels (LabelLayout)', () => {
  const W = 390, H = 844;
  const camera = new THREE.PerspectiveCamera(33, W / H, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();

  it('stacks two labels at the same spot so they no longer overlap', () => {
    const scene = new THREE.Scene();
    const a = label(scene, 'bubble', 0, 0, 0);
    const b = label(scene, 'job-badge', 0.05, 0, 0);
    scene.updateMatrixWorld(true);
    expect(overlap(screenBox(a, camera, W, H), screenBox(b, camera, W, H))).toBeGreaterThan(0);
    new LabelLayout().update(camera, W, H, []);
    const shown = [a, b].filter((s) => s.layers.mask & (1 << WORLD_UI_LAYER));
    if (shown.length === 2) expect(overlap(screenBox(a, camera, W, H), screenBox(b, camera, W, H))).toBeLessThan(4);
    // The more important one (the job badge) keeps its place.
    expect(b.center.x).toBeCloseTo(0.5);
    expect(b.center.y).toBeCloseTo(0.5);
  });

  it('moves a label off the HUD and back inside the screen', () => {
    const scene = new THREE.Scene();
    const s = label(scene, 'bubble', 0, 0, 0);
    scene.updateMatrixWorld(true);
    const box = screenBox(s, camera, W, H);
    // A HUD bar over the label.
    const hud = { x0: 0, y0: box.y0 - 2, x1: W, y1: box.y1 + 2 };
    new LabelLayout().update(camera, W, H, [hud]);
    if (s.layers.mask & (1 << WORLD_UI_LAYER)) expect(overlap(screenBox(s, camera, W, H), hud)).toBe(0);
    // At the screen's edge it is nudged inside.
    const edge = label(scene, 'cash-badge', -1.3, 2.8, 0);
    scene.updateMatrixWorld(true);
    new LabelLayout().update(camera, W, H, []);
    if (edge.layers.mask & (1 << WORLD_UI_LAYER)) {
      const e = screenBox(edge, camera, W, H);
      expect(e.x0).toBeGreaterThanOrEqual(0);
      expect(e.y0).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('zero clipping: effects keep out of solid things', () => {
  it('lifts a particle emitted inside a solid and kills one that flies into it', () => {
    const g = new GeoBuilder();
    g.object('bed');
    g.box(0, 0.5, 0, 1, 1, 1, '#FFFFFF');
    g.endObject();
    const group = new THREE.Group();
    group.add(new THREE.Mesh(g.build(), new THREE.MeshBasicMaterial()));
    const field = new SolidField();
    field.refresh([group], () => []);
    expect(field.topAt(0, 0.5, 0)).toBeCloseTo(1);
    expect(Number.isNaN(field.topAt(2, 0.5, 0))).toBe(true);
    const p = new Particles(8);
    p.solids = field;
    p.emit('sparkle', 0, 0.5, 0, 1, 0);
    const pos = (p as unknown as { position: Float32Array }).position;
    expect(pos[1]).toBeGreaterThan(1);
  });

  it('notices a mesh rebuilt or moved inside a nested group', () => {
    const outer = new THREE.Group();
    const inner = new THREE.Group();
    outer.add(inner);
    const field = new SolidField();
    field.refresh([outer], () => []);
    expect(Number.isNaN(field.topAt(0, 0.5, 0))).toBe(true);
    const g = new GeoBuilder();
    g.object('bed');
    g.box(0, 0.5, 0, 1, 1, 1, '#FFFFFF');
    g.endObject();
    inner.add(new THREE.Mesh(g.build(), new THREE.MeshBasicMaterial()));
    field.refresh([outer], () => []);
    expect(field.topAt(0, 0.5, 0)).toBeCloseTo(1);
  });
});

describe('zero clipping: a carried load clears walls and furniture', () => {
  it('tells a point in the open from one in a wall or furniture', () => {
    const walk = new Walkable(0.26, 0.31);
    walk.rebuild([{ layout: { rooms: [rect(-1, 0, 1, 4)], connectors: [], blocked: [rect(0.4, 2, 1, 3)] } as never, originZ: 0 }], {} as never);
    expect(walk.clearOfWalls(0, 1, 0.03)).toBe(true);
    expect(walk.clearOfWalls(0, -0.1, 0.03)).toBe(false);
    expect(walk.clearOfFurniture(0, 1, 0.03)).toBe(true);
    expect(walk.clearOfFurniture(0.7, 2.5, 0.03)).toBe(false);
  });
});

describe('zero clipping: an umbrella canopy over a grown-up head', () => {
  it('liftLast stretches what is above the cut and leaves what is below', () => {
    const b = new GeoBuilder();
    b.box(0, 0.5, 0, 0.1, 1, 0.1, '#FFFFFF');
    b.liftLast(0.6, 0.55);
    const g = b.build();
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeCloseTo(0);
    expect(g.boundingBox!.max.y).toBeCloseTo(1.55);
  });
});

describe('zero clipping: people are drawn apart', () => {
  it('parts two figures on one spot, never moves the conductor, and leaves play positions alone', async () => {
    const { PersonalSpace } = await import('../src/world/PersonalSpace');
    const space = new PersonalSpace();
    const conductor = new THREE.Object3D();
    const guest = new THREE.Object3D();
    const other = new THREE.Object3D();
    conductor.position.set(0, 0, 0);
    guest.position.set(0.1, 0, 0);
    other.position.set(5, 0, 5);
    const people = [{ root: conductor, fixed: true }, { root: guest, fixed: false }, { root: other, fixed: false }];
    for (let i = 0; i < 120; i++) space.apply(people, () => true, 1 / 60);
    expect(conductor.position.x).toBe(0);
    expect(guest.position.x - conductor.position.x).toBeGreaterThan(0.4);
    expect(other.position.x).toBe(5);
    // Play moves the guest: the offset rides on its new spot, never accumulating.
    guest.position.set(3, 0, 3);
    for (let i = 0; i < 120; i++) space.apply(people, () => true, 1 / 60);
    expect(guest.position.x).toBeCloseTo(3, 3);
    // A wall in the way: the figure stays on its spot.
    guest.position.set(0.1, 0, 0);
    const wallSpace = new PersonalSpace();
    for (let i = 0; i < 60; i++) wallSpace.apply(people, (x) => x < 0.11, 1 / 60);
    expect(guest.position.x).toBeLessThanOrEqual(0.11);
  });
});

describe('zero clipping: a geometry moved after it is built keeps its solid boxes in place', () => {
  it('shifts the object boxes with the geometry (comforts and beds are built, then moved to a pivot)', async () => {
    const { shiftObjectBoxes } = await import('../src/world/geo');
    const g = new GeoBuilder();
    g.object('comfort:nightstand');
    g.box(2, 0.25, 9, 0.3, 0.5, 0.3, '#FFFFFF');
    g.endObject();
    const geometry = g.build();
    geometry.translate(-2, 0, -9);
    shiftObjectBoxes(geometry, -2, 0, -9);
    const group = new THREE.Group();
    group.position.set(2, 0, 9);
    group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
    const field = new SolidField();
    field.refresh([group], () => []);
    expect(field.topAt(2, 0.2, 9)).toBeCloseTo(0.5);
    expect(Number.isNaN(field.topAt(4, 0.2, 18))).toBe(true);
  });
});

describe('zero clipping: walkers in single file', () => {
  it('draws two walking one behind the other side by side, never along the line', async () => {
    const { PersonalSpace } = await import('../src/world/PersonalSpace');
    const space = new PersonalSpace();
    const a = new THREE.Object3D();
    const b = new THREE.Object3D();
    const people = [{ root: a, fixed: false }, { root: b, fixed: false }];
    for (let i = 0; i < 90; i++) {
      // Play walks both along +z, 0.3 m apart.
      const z = i * 0.02;
      a.position.set(0, 0, z + 0.3);
      b.position.set(0, 0, z);
      space.apply(people, () => true, 1 / 60);
    }
    const apart = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
    expect(apart).toBeGreaterThan(0.6);
    expect(Math.abs(a.position.x - b.position.x)).toBeGreaterThan(0.4);
  });
});

describe('zero clipping: the Family Sleeper desk line (G1, owner-approved)', () => {
  it('waits past its two places on open floor, each spot reached in a straight line from the door', async () => {
    const { TrainMap } = await import('../src/sim/TrainMap');
    const { ECONOMY } = await import('../src/config/economy');
    const { DEFAULT_TRAIN } = await import('../src/config/content');
    const map = new TrainMap(ECONOMY.player.radius, ECONOMY.player.wallClearance, ECONOMY.player.npcWallClearance);
    const train = [...DEFAULT_TRAIN];
    map.rebuild(train, false);
    const index = train.indexOf('familySleeper');
    expect(index).toBeGreaterThan(0);
    const layout = map.carriages[index].layout;
    const spots = layout.queueOverflow ?? [];
    expect(spots.length).toBeGreaterThanOrEqual(4);
    const local = layout.doors[0].inside;
    for (const s of spots) {
      const w = map.toWorld(index, s);
      expect(map.walk.clearOfFurniture(w.x, w.z, 0.33), `${s.x},${s.z} clear of furniture`).toBe(true);
      expect(map.walk.clearOfWalls(w.x, w.z, 0.33), `${s.x},${s.z} clear of walls`).toBe(true);
      // Walked to straight from inside the door: every point on the way keeps a body clear of the desk.
      const from = map.toWorld(index, local);
      for (let t = 0; t <= 1; t += 0.05) {
        const x = from.x + (w.x - from.x) * t;
        const z = from.z + (w.z - from.z) * t;
        expect(map.walk.clearOfFurniture(x, z, 0.2), `path to ${s.x},${s.z} at ${t.toFixed(2)}`).toBe(true);
      }
    }
    // Apart from one another (no two waiting guests drawn into each other).
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      expect(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z)).toBeGreaterThanOrEqual(0.5);
    }
  });
});
