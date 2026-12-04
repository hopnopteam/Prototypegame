// Art iteration page for the characters (session 30): every guest type, its looks, the staff and the conductor on a
// plain floor. Build with ENTRY=src/lineup.ts OUT=lineup.html node scripts/build.mjs.
import * as THREE from 'three';
import { ARCHETYPES } from './config/content';
import { CharacterView, CONDUCTOR_LOOK, STAFF_LOOKS, type CharacterLook } from './world/CharacterView';
import { GeoBuilder } from './world/geo';
import { MATERIALS } from './world/materials';
import { Stage } from './world/Stage';
import { guestLook } from './gameplay/guestLook';
import { CarryStack } from './gameplay/CarryStack';
import { Tweens } from './core/Tween';
import type { ItemKind } from './core/types';

document.getElementById('loader')?.remove();
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);
const stage = new Stage(canvas, (params.get('quality') as 'low' | 'medium' | 'high') ?? 'medium', null);
stage.lighting.setTime(Number(params.get('t') ?? '0.25'));
const floor = new THREE.Mesh(new GeoBuilder().box(0, -0.05, 0, 80, 0.1, 80, '#8C8F96', 0, { shade: 1 }).build(), MATERIALS.solid);
floor.receiveShadow = true;
stage.scene.add(floor);
const looks: { look: CharacterLook; scale?: number; id?: string }[] = [];
const variants = Number(params.get('v') ?? '1');
for (const a of ARCHETYPES) {
  const base: CharacterLook = { ...a.colors, ...a.figure, accessory: a.accessory === 'child' ? 'none' : a.accessory, hat: a.hat ?? 'none', hatColor: a.hatColor };
  for (let v = 0; v < variants; v++) looks.push({ look: guestLook(base, a, v), id: a.id });
}
looks.push({ look: CONDUCTOR_LOOK, scale: 1.1, id: 'conductor' });
for (const r of Object.keys(STAFF_LOOKS) as (keyof typeof STAFF_LOOKS)[]) looks.push({ look: STAFF_LOOKS[r], id: r });
// ?who=chef: one figure by archetype id, staff role or 'conductor' (the store-art export, session 87).
const who = params.get('who');
if (who) { const keep = looks.filter((l) => l.id === who).slice(0, 1); looks.splice(0, looks.length, ...keep); }
// ?conductor=1: the conductor alone.
if (params.get('conductor') === '1') looks.splice(0, looks.length - Object.keys(STAFF_LOOKS).length - 1, ), looks.splice(1);
const from = Number(params.get('from') ?? '0');
const count = Number(params.get('n') ?? '99');
looks.splice(0, from);
looks.splice(count);
const cols = Number(params.get('cols') ?? '4');
const views: CharacterView[] = [];
const tweens = new Tweens();
const stacks: [CarryStack, CharacterView][] = [];
// ?items=luggage,luggage,towel: what each figure carries (bags go into the hands, the rest on the stack).
const items = (params.get('items') ?? '').split(',').filter(Boolean) as ItemKind[];
const walk = params.get('walk') === '1';
looks.forEach((l, i) => {
  const c = new CharacterView(l.look, l.scale ?? 1);
  c.leans = false;
  c.setPosition((i % cols - (cols - 1) / 2) * 1.0, 0, Math.floor(i / cols) * 1.2);
  c.setFacing(Number(params.get('face') ?? '0.35'));
  if (params.get('carry') === '1' && i % 3 === 0) c.setCarrying(true);
  if (params.get('board') === '1') c.setCarrying(false, true);
  const pose = params.get('pose');
  if (pose === 'sleep' || pose === 'sit') c.setPose(pose);
  if (params.get('act')) c.act(params.get('act') as never, 99);
  stage.scene.add(c.root);
  views.push(c);
  if (items.length || params.get('box') === '1') {
    const st = new CarryStack(c.stackAnchor, stage.scene, tweens, 12, c.boardAnchor, c);
    // ?box=1: the supplies box at the bottom of the stack (Station.takeSupplies).
    if (params.get('box') === '1') st.setSupply(true);
    st.trolley = params.get('trolley') === '1';
    for (const k of items) st.add(k);
    stacks.push([st, c]);
  }
});
stage.rig.clampZ = [-40, 400];
const camX = Number(params.get('x') ?? '0');
const camZ = Number(params.get('z') ?? '2');
stage.rig.snapTo(camX, camZ);
stage.rig.setZoom(Number(params.get('zoom') ?? '0.45'));
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const again = params.get('act');
  tweens.update(dt);
  for (const [st, c] of stacks) {
    c.setCarrying(st.stacked > 0, st.board);
    if (st.stacked > 0) c.setGrip(st.gripHalf);
    c.stackCount = st.stacked;
    c.setHandBags(st.handBags(0), st.handBags(1));
    c.setTrolley(st.onTrolley);
    c.stackReach = st.reach;
    st.update(dt, walk, now / 1000);
  }
  for (const v of views) {
    if (again && params.get('loop') === '1' && v.currentAction === 'none') v.act(again as never, 99);
    v.update(dt, walk ? Number(params.get('speed') ?? '1.6') : 0);
  }
  stage.rig.update(dt, camX, camZ);
  const rows = Math.ceil(looks.length / cols);
  const cz = ((rows - 1) * 1.2) / 2;
  const cam = stage.rig.camera;
  const d = Number(params.get('d') ?? '1');
  cam.fov = 30; cam.near = 0.3; cam.aspect = canvas.clientWidth / canvas.clientHeight; cam.updateProjectionMatrix();
  const dist = d * (1.5 + rows * 2.2 + cols * 0.6);
  cam.position.set(0.15 * dist, 0.75 * dist, cz + 0.75 * dist);
  cam.lookAt(Number(params.get('lx') ?? '0'), Number(params.get('ty') ?? '0.5'), cz);
  stage.render(dt);
  if (params.get('manual') !== '1') requestAnimationFrame(frame);
}
if (params.get('manual') !== '1') requestAnimationFrame(frame);
(window as unknown as { __frame: (n: number) => void }).__frame = (n: number) => { for (let i = 0; i < n; i++) frame(last + 1000 / 60); };
(window as unknown as { __ready: boolean }).__ready = true;

/**
 * Store art (session 87): every visible mesh of the figures and what they carry, in world space, with its vertex
 * colours, for a Cycles render in Blender (art/blender/store_characters.py).
 */
(window as unknown as { __export: () => unknown }).__export = () => {
  const out: { position: number[]; color: number[] | null; index: number[] | null; name: string }[] = [];
  const v3 = new THREE.Vector3();
  for (const view of views) {
    view.root.updateMatrixWorld(true);
    view.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (!p.visible) return;
      const g = mesh.geometry;
      const pos = g.getAttribute('position');
      if (!pos || pos.count === 0) return;
      // The blob shadow under the feet is not part of the figure.
      if (mesh.userData.noAudit || /shadow/i.test(mesh.name)) return;
      const col = g.getAttribute('color');
      const position: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        v3.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        position.push(v3.x, v3.y, v3.z);
      }
      let color: number[] | null = null;
      if (col) {
        color = [];
        for (let i = 0; i < col.count; i++) color.push(col.getX(i), col.getY(i), col.getZ(i));
      } else {
        const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
        if (m?.color) { color = []; for (let i = 0; i < pos.count; i++) color.push(m.color.r, m.color.g, m.color.b); }
      }
      const index = g.index ? Array.from(g.index.array as ArrayLike<number>) : null;
      out.push({ position, color, index, name: mesh.name || mesh.parent?.name || 'part' });
    });
  }
  return out;
};
