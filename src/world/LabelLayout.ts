import * as THREE from 'three';
import { WORLD_UI_LAYER } from './CameraRig';
import { FIRST_PERSON } from '../config/cameraStyle';

/**
 * The first-person build: a floating label's height on screen, as metres per metre of distance, at most (a badge a
 * metre from the eyes would fill the screen) and at least (one across the carriage would be a speck), within `FAR`.
 */
const FP_MAX = 0.17;
const FP_MIN = 0.07;
const FP_FAR = 14;

/**
 * Zero clipping (world UI, §2D): one layout pass over every floating label (guest bubbles, job badges, tile markers,
 * cash badges, class chips, signs, the guide arrow) just before the frame is drawn. Labels are placed in order of
 * importance; one that would cover a label already placed is stacked just above it, one under the HUD or a pop-up is
 * moved clear of it, one cut by the screen's edge is nudged inside, and one that cannot be placed readably is held
 * back for that frame. Visual only: it moves a label by its sprite's anchor (`center`, which nothing else animates)
 * and holds one back by its render layer (which nothing else changes), so the game's own code is never fought.
 */
const HELD_LAYER = 31;
/** Two labels may share this many pixels of edge; more is an overlap. */
const SLACK = 2;
/** The screen's safe margin, in CSS pixels. */
const EDGE = 4;
/** How far a label may be stacked up, in its own heights. */
const MAX_LIFT = 1.6;

/** Order of importance (lower first): what a player must see wins its place. */
const PRIORITY: Record<string, number> = {
  'guide-arrow': 0,
  'tile-marker': 1,
  'job-badge': 2,
  'job-fill': 2,
  bubble: 3,
  'cash-badge': 4,
  'dnd-sign': 5,
  'teaser-badge': 6,
  'class-chip': 7,
  'venue-sign': 8,
};

/** The first-person build: the labels a wall hides. */
const OCCLUDED = new Set(['bubble', 'job-badge', 'job-fill', 'cash-badge', 'dnd-sign', 'class-chip', 'venue-sign']);

export interface Box { x0: number; y0: number; x1: number; y1: number }

interface Unit { sprites: THREE.Sprite[]; key: THREE.Object3D; priority: number; box: Box; depthY: number }

/** Every label sprite there is (registered as it is made; detached ones are dropped as they are met). */
export const LABELS = new Set<THREE.Sprite>();

export function registerLabel<T extends THREE.Sprite>(sprite: T): T {
  LABELS.add(sprite);
  return sprite;
}

const v = new THREE.Vector3();
const v2 = new THREE.Vector3();
const scale = new THREE.Vector3();

const attached = (o: THREE.Object3D): boolean => {
  let n: THREE.Object3D | null = o;
  while (n.parent) { if (!n.visible) return false; n = n.parent; }
  return (n as THREE.Scene).isScene === true && n.visible;
};

export class LabelLayout {
  private readonly held: THREE.Sprite[] = [];
  private readonly units: Unit[] = [];
  private readonly placed: Box[] = [];
  enabled = true;

  /**
   * `obstacles` are screen boxes (canvas pixels) labels keep out of: the HUD's bars and rail, a pop-up. `width` and
   * `height` are the canvas's size in CSS pixels.
   */
  /** The first-person build: sprites resized for this frame, and their own scales (put back after the draw). */
  private readonly resized: THREE.Sprite[] = [];
  private readonly ownScale: THREE.Vector3[] = [];

  /** Puts back the scales the first-person build changed for the frame's draw. */
  afterRender(): void {
    for (let i = 0; i < this.resized.length; i++) this.resized[i]!.scale.copy(this.ownScale[i]!);
    this.resized.length = 0;
  }

  /**
   * The first-person build: whether a wall stands between the eyes and a point on the floor (set by the game). Guest
   * bubbles and job badges behind a wall are held back, so a carriage's every wish does not hang through its walls; the
   * guide arrow and the price markers always show (they are how things are found).
   */
  wallBetween: ((x: number, z: number) => boolean) | null = null;

  private fitFirstPerson(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    for (const s of LABELS) {
      if (!s.parent) continue;
      if (this.wallBetween && OCCLUDED.has(s.name) && s.layers.mask & (1 << WORLD_UI_LAYER)) {
        s.getWorldPosition(v);
        if (this.wallBetween(v.x, v.z)) {
          s.layers.set(HELD_LAYER);
          this.held.push(s);
          continue;
        }
      }
      const mat = s.material as THREE.SpriteMaterial;
      if (mat.sizeAttenuation === false) continue;
      s.getWorldPosition(v);
      v2.copy(v).applyMatrix4(camera.matrixWorldInverse);
      const depth = Math.max(camera.near, -v2.z);
      s.getWorldScale(scale);
      const hgt = Math.abs(scale.y);
      if (hgt < 1e-4) continue;
      let f = Math.min(1, (FP_MAX * depth) / hgt);
      if (depth < FP_FAR) f = Math.max(f, (FP_MIN * depth) / hgt);
      if (Math.abs(f - 1) < 0.02) continue;
      const i = this.resized.length;
      this.resized.push(s);
      (this.ownScale[i] ??= new THREE.Vector3()).copy(s.scale);
      s.scale.multiplyScalar(f);
    }
  }

  update(camera: THREE.PerspectiveCamera, width: number, height: number, obstacles: readonly Box[]): void {
    // Undo last frame's moves first.
    for (const s of this.held) s.layers.set(WORLD_UI_LAYER);
    this.held.length = 0;
    if (FIRST_PERSON) {
      this.afterRender();
      this.fitFirstPerson(camera);
    }
    for (const s of LABELS) {
      const base = s.userData.labelCenter as THREE.Vector2 | undefined;
      if (base) s.center.copy(base);
    }
    if (!this.enabled) return;
    const k = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    camera.updateMatrixWorld();
    // Group sprites into units (a job badge and its filling ring move as one).
    const byKey = new Map<THREE.Object3D, Unit>();
    this.units.length = 0;
    for (const s of LABELS) {
      if (!s.parent) { LABELS.delete(s); continue; }
      const p = PRIORITY[s.name];
      if (p === undefined || !attached(s) || !(s.layers.mask & (1 << WORLD_UI_LAYER))) continue;
      const mat = s.material as THREE.SpriteMaterial;
      if ((mat.opacity ?? 1) < 0.15 || !mat.map) continue;
      if (!s.userData.labelCenter) s.userData.labelCenter = s.center.clone();
      s.getWorldPosition(v);
      v2.copy(v).applyMatrix4(camera.matrixWorldInverse);
      const depth = -v2.z;
      if (depth <= camera.near) continue;
      s.getWorldScale(scale);
      const px = mat.sizeAttenuation === false ? k : k / depth;
      const w = Math.abs(scale.x) * px, h = Math.abs(scale.y) * px;
      if (w < 4 || h < 4) continue;
      v2.copy(v).project(camera);
      const sx = (v2.x + 1) / 2 * width, sy = (1 - v2.y) / 2 * height;
      const x0 = sx - w * s.center.x, y1 = sy + h * s.center.y;
      const box: Box = { x0, y0: y1 - h, x1: x0 + w, y1 };
      const key = s.name === 'job-badge' || s.name === 'job-fill' ? (s.parent as THREE.Object3D) : s;
      const unit = byKey.get(key);
      if (unit) {
        unit.sprites.push(s);
        unit.box = { x0: Math.min(unit.box.x0, box.x0), y0: Math.min(unit.box.y0, box.y0), x1: Math.max(unit.box.x1, box.x1), y1: Math.max(unit.box.y1, box.y1) };
        unit.priority = Math.min(unit.priority, p);
      } else {
        const u: Unit = { sprites: [s], key, priority: p, box, depthY: sy };
        byKey.set(key, u);
        this.units.push(u);
      }
    }
    // Most important first; among equals, the one nearer the camera (lower on screen) first.
    this.units.sort((a, b) => a.priority - b.priority || b.depthY - a.depthY);
    const placed = this.placed;
    placed.length = 0;
    for (const u of this.units) {
      const b = u.box;
      const w = b.x1 - b.x0, h = b.y1 - b.y0;
      // Wholly off screen: nothing to place.
      if (b.x1 < 0 || b.x0 > width || b.y1 < 0 || b.y0 > height) continue;
      let dx = 0;
      if (b.x0 < EDGE) dx = EDGE - b.x0;
      else if (b.x1 > width - EDGE) dx = width - EDGE - b.x1;
      if (Math.abs(dx) > w * 0.6) { this.hold(u); continue; }
      let dy = 0;
      if (b.y0 < EDGE) dy = EDGE - b.y0;
      else if (b.y1 > height - EDGE) dy = height - EDGE - b.y1;
      // Find the smallest lift (up, then down) that clears the HUD and every label already placed.
      const clear = (oy: number): boolean => {
        const x0 = b.x0 + dx, x1 = b.x1 + dx, y0 = b.y0 + oy, y1 = b.y1 + oy;
        if (y0 < EDGE || y1 > height - EDGE) return false;
        for (const o of obstacles) if (x1 > o.x0 && x0 < o.x1 && y1 > o.y0 && y0 < o.y1) return false;
        for (const o of placed) if (x1 - SLACK > o.x0 && x0 + SLACK < o.x1 && y1 - SLACK > o.y0 && y0 + SLACK < o.y1) return false;
        return true;
      };
      let found: number | null = clear(dy) ? dy : null;
      if (found === null) {
        const step = Math.max(2, h * 0.1);
        for (let lift = step; lift <= h * MAX_LIFT && found === null; lift += step) {
          if (clear(dy - lift)) found = dy - lift;
          else if (clear(dy + lift * 0.6)) found = dy + lift * 0.6;
        }
      }
      if (found === null) { this.hold(u); continue; }
      placed.push({ x0: b.x0 + dx, y0: b.y0 + found, x1: b.x1 + dx, y1: b.y1 + found });
      if (dx !== 0 || found !== 0) {
        // Move by the anchor: a sprite's centre is the point of it at its position, so shifting the centre moves it.
        for (const s of u.sprites) {
          const sw = (s.getWorldScale(scale), Math.abs(scale.x)), sh = Math.abs(scale.y);
          const mat = s.material as THREE.SpriteMaterial;
          s.getWorldPosition(v);
          v2.copy(v).applyMatrix4(camera.matrixWorldInverse);
          const px = mat.sizeAttenuation === false ? k : k / Math.max(camera.near, -v2.z);
          s.center.x -= dx / Math.max(1, sw * px);
          s.center.y += found / Math.max(1, sh * px);
        }
      }
    }
  }

  private hold(u: Unit): void {
    for (const s of u.sprites) {
      s.layers.set(HELD_LAYER);
      this.held.push(s);
    }
  }
}
