import * as THREE from 'three';
import type { Rect } from '../core/types';
import type { GeoBuilder, PartStyle } from './geo';
import { PATTERN } from './materials';
import { modelEntry, type ModelId } from './models/library';
import { PALETTE, shadeHex, type CarriageTheme } from './palette';

/**
 * The upgrades you buy from a venue's menu and station tiles, drawn so they are seen and recognised the moment they
 * arrive (owner, after the final audit: "they are added… but aren't noticed when bought… aesthetically visible…
 * realistic in how they are to their real life counterpart but fit into our game world").
 *
 * Each piece is its real-life counterpart in our toy-like style, sized and coloured to read from the gameplay camera
 * over a counter or a wall: a domed lever espresso machine with its eagle and grinder, a tiered stand of macarons
 * and a frosted layer cake, a chef's range with copper pots on lit burners and pans on a rail, a lit back-bar of
 * bottles, art-deco cinema speakers with a sunburst grille; on the coast a cold-press juice bar, a gelato cone stand,
 * a charcoal grill of fish and skewers, a sundae cart under a striped canopy, the puppet theatre's marquee lights
 * and curtains, hot-stone warmers by the massage tables and striped cabanas over the loungers.
 *
 * Every piece stays inside its own footprint (the clipping audit checks it against its neighbours) and nothing
 * stands taller than the cut-away walls where it would hide the floor from the camera.
 */

const Y = 0.55;
/** The café counter's top over the floor (VenueProps' counter: 0.92 + its 0.03 top). */
const COUNTER = Y + 0.95;
const FLAT: PartStyle = { shade: 1 };
/** Glowing coals: their own orange, lit from inside (under the bloom threshold, so it never flares). */
const EMBER: PartStyle = { shade: 1, surface: { roughness: 0.9, metalness: 0, glow: 0.45 } };

/** A model at its own proportions, its largest side at most `size` and at most `h` tall; returns the height used. */
function put(b: GeoBuilder, id: ModelId, x: number, y: number, z: number, size: number, h: number, rotY = 0, surface: PartStyle['surface'] = 'matte'): number {
  const e = modelEntry(id);
  const s = Math.min(size / Math.max(e.max[0] - e.min[0], e.max[2] - e.min[2]), h / (e.max[1] - e.min[1]));
  b.model(id, x, y, z, rotY, s, s, s, { shade: 0.95, surface });
  return (e.max[1] - e.min[1]) * s;
}

/** A rod from a point, `length` long, tipped `tilt` radians from upright toward `out` across x. */
function rod(b: GeoBuilder, x: number, y: number, z: number, length: number, r0: number, r1: number, tilt: number, out: number, color: string, style: PartStyle): [number, number] {
  const dx = out * Math.sin(tilt);
  const dy = Math.cos(tilt);
  b.add(new THREE.CylinderGeometry(r1, r0, length, 8), color, x + dx * length / 2, y + dy * length / 2, z, 0, 0, -out * tilt, style);
  return [x + dx * length, y + dy * length];
}

interface Finish { body: string; metal: string; metalStyle: PartStyle; wood: string }

function finish(theme: CarriageTheme, tier: number): Finish {
  const metalStyle: PartStyle = { shade: 0.95, surface: tier >= 2 ? 'brass' : 'steel' };
  if (tier <= 0) return { body: '#868A90', metal: PALETTE.chrome, metalStyle: { shade: 0.95, surface: 'iron' }, wood: '#9C8570' };
  if (tier === 1) return { body: '#EFE6D2', metal: PALETTE.chrome, metalStyle, wood: PALETTE.walnut };
  if (tier === 2) return { body: theme.deep, metal: PALETTE.brass, metalStyle, wood: PALETTE.walnut };
  return { body: '#1F1D1C', metal: PALETTE.gold, metalStyle, wood: PALETTE.walnutDark };
}

/**
 * The Coffee Machine (the café's second station): a grand domed lever espresso machine, the kind that crowns an
 * Italian bar. A body in enamel with a polished band, two group heads with their portafilters and tall levers ending
 * in wooden knobs, a drip tray with two cups on it, a steam wand, a boiler dome with an eagle on top, cups warming on
 * the top, and beside it a burr grinder with its hopper full of dark beans. About 0.75 m tall from the counter, so it
 * stands over everything else on it.
 */
export function leverEspresso(b: GeoBuilder, lamps: GeoBuilder, r: Rect, out: number, theme: CarriageTheme, tier: number): void {
  const f = finish(theme, tier);
  const top = COUNTER;
  const cx = (r.x0 + r.x1) / 2;
  const W = 0.34;
  const D = 0.44;
  const H = 0.3;
  const mx = cx - out * 0.03;
  const mz = r.z0 + 0.25;
  const knob = tier >= 3 ? '#2A1D16' : '#5C3A24';
  b.box(mx, top + 0.02, mz, W + 0.04, 0.04, D + 0.04, f.metal, 0, f.metalStyle);
  b.rounded(mx, top + 0.04 + H / 2, mz, W, H, D, 0.035, f.body, { shade: 0.9, surface: tier >= 3 ? 'varnish' : 'paint' });
  b.box(mx, top + 0.04 + H - 0.045, mz, W + 0.014, 0.034, D + 0.014, f.metal, 0, f.metalStyle);
  // The front: a nameplate band with a pressure gauge, the group heads, levers, the drip tray and cups.
  const fx = mx + out * (W / 2);
  b.box(fx + out * 0.006, top + 0.24, mz, 0.012, 0.05, D - 0.08, f.metal, 0, f.metalStyle);
  b.cylinder(fx + out * 0.012, top + 0.24, mz, 0.034, 0.034, 0.012, f.metal, 16, 'x', f.metalStyle);
  b.cylinder(fx + out * 0.02, top + 0.24, mz, 0.027, 0.027, 0.006, '#F6F1E4', 16, 'x', FLAT);
  b.box(fx + out * 0.024, top + 0.245, mz + 0.006, 0.003, 0.004, 0.022, '#B02A2A', 0, FLAT);
  lamps.sphere(fx + out * 0.012, top + 0.15, mz, 0.011, '#FFB765', 0, 1, FLAT);
  for (const dz of [-0.125, 0.125]) {
    const gz = mz + dz;
    b.box(fx + out * 0.03, top + 0.2, gz, 0.06, 0.05, 0.075, f.metal, 0, f.metalStyle);
    b.cylinder(fx + out * 0.045, top + 0.155, gz, 0.034, 0.03, 0.035, f.metal, 12, 'y', f.metalStyle);
    b.cylinder(fx + out * 0.11, top + 0.155, gz, 0.011, 0.013, 0.1, '#231E1C', 8, 'x', { shade: 0.95, surface: 'varnish' });
    const [lx, ly] = rod(b, fx + out * 0.04, top + 0.22, gz, 0.34, 0.016, 0.011, 0.38, out, f.metal, f.metalStyle);
    b.sphere(lx, ly, gz, 0.026, knob, 1, 1.25, { shade: 0.95, surface: 'varnish' });
    b.cylinder(fx + out * 0.06, top + 0.075, gz, 0.024, 0.02, 0.04, PALETTE.porcelain, 12, 'y', { surface: 'ceramic' });
  }
  b.box(fx + out * 0.06, top + 0.05, mz, 0.11, 0.02, D - 0.06, f.metal, 0, f.metalStyle);
  b.add(new THREE.CylinderGeometry(0.007, 0.007, 0.17, 6), f.metal, fx + out * 0.045, top + 0.17, mz + D / 2 - 0.02, 0, 0, -out * 0.35, f.metalStyle);
  // The boiler and its dome, the eagle on top.
  const by = top + 0.04 + H;
  b.cylinder(mx, by + 0.05, mz, 0.135, 0.14, 0.1, f.metal, 20, 'y', f.metalStyle);
  b.add(new THREE.SphereGeometry(0.135, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), f.metal, mx, by + 0.1, mz, 0, 0, 0, f.metalStyle);
  b.cylinder(mx, by + 0.26, mz, 0.013, 0.02, 0.06, f.metal, 8, 'y', f.metalStyle);
  b.sphere(mx, by + 0.31, mz, 0.03, f.metal, 1, 1.1, f.metalStyle);
  for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.045, 10, 6).scale(0.3, 0.45, 1), f.metal, mx, by + 0.33, mz + s * 0.045, s * 0.7, 0, 0, f.metalStyle);
  // Cups warming in the corners of the top.
  for (const cz of [r.z0 + 0.06, r.z0 + 0.44]) for (const dx of [-0.08, 0.08]) b.cylinder(mx + dx, by + 0.025, cz, 0.022, 0.018, 0.035, PALETTE.porcelain, 12, 'y', { surface: 'ceramic' });
  // The grinder: a base, a motor body, the spout and a hopper of beans.
  const gx = cx;
  const gz = r.z1 - 0.1;
  b.rounded(gx, top + 0.025, gz, 0.13, 0.05, 0.13, 0.02, f.body, { shade: 0.9, surface: 'paint' });
  b.cylinder(gx, top + 0.13, gz, 0.05, 0.056, 0.16, f.body, 16, 'y', { shade: 0.9, surface: tier >= 3 ? 'varnish' : 'paint' });
  b.cylinder(gx, top + 0.215, gz, 0.058, 0.058, 0.014, f.metal, 16, 'y', f.metalStyle);
  b.box(gx + out * 0.06, top + 0.12, gz, 0.05, 0.03, 0.035, f.metal, 0, f.metalStyle);
  b.add(new THREE.CylinderGeometry(0.072, 0.034, 0.14, 18, 1, true), '#D3E4EA', gx, top + 0.29, gz, 0, 0, 0, { shade: 1, surface: 'glass' });
  b.cylinder(gx, top + 0.275, gz, 0.064, 0.036, 0.11, '#3E2416', 14, 'y', { shade: 0.9, surface: 'coal' });
  b.add(new THREE.TorusGeometry(0.072, 0.005, 5, 18), f.metal, gx, top + 0.36, gz, Math.PI / 2, 0, 0, f.metalStyle);
}

/**
 * Pastries (the café's menu): a three-tier porcelain stand on a brass rod, macarons on the bottom plate, little fruit
 * tarts on the middle one and a frosted cupcake on top, and beside it a layer cake on a pedestal: chocolate sponge
 * with a cream filling, pink frosting, piped rosettes and cherries. In the gap on the counter, in full view.
 */
export function pastryDisplay(b: GeoBuilder, r: Rect, tier: number): void {
  const top = COUNTER;
  const cx = (r.x0 + r.x1) / 2;
  const rim = tier >= 2 ? PALETTE.gold : '#E9E1D2';
  const rimStyle: PartStyle = { shade: 1, surface: tier >= 2 ? 'brass' : 'ceramic' };
  const china: PartStyle = { shade: 1, surface: 'ceramic' };
  // The stand.
  const sz = r.z0 + 0.17;
  b.cylinder(cx, top + 0.01, sz, 0.07, 0.08, 0.02, rim, 16, 'y', rimStyle);
  b.cylinder(cx, top + 0.21, sz, 0.008, 0.008, 0.38, rim, 8, 'y', rimStyle);
  b.add(new THREE.TorusGeometry(0.022, 0.005, 6, 14), rim, cx, top + 0.425, sz, 0, Math.PI / 2, 0, rimStyle);
  const plates: [number, number][] = [[0.06, 0.135], [0.19, 0.105], [0.31, 0.075]];
  for (const [py, pr] of plates) {
    b.cylinder(cx, top + py, sz, pr, pr - 0.01, 0.012, PALETTE.porcelain, 22, 'y', china);
    b.add(new THREE.TorusGeometry(pr, 0.004, 4, 24), rim, cx, top + py + 0.006, sz, Math.PI / 2, 0, 0, rimStyle);
  }
  const macarons = ['#F2A7B5', '#B8DCC6', '#F6D27A', '#C9B6E4', '#F4B68C', '#A9CDEB', '#F2A7B5', '#F6D27A'];
  macarons.forEach((c, i) => {
    const a = (i / macarons.length) * Math.PI * 2;
    const mx = cx + Math.cos(a) * 0.095;
    const mz = sz + Math.sin(a) * 0.095;
    b.sphere(mx, top + 0.083, mz, 0.021, c, 1, 0.42, { shade: 0.95 });
    b.sphere(mx, top + 0.094, mz, 0.02, '#FBF4E8', 1, 0.2, FLAT);
    b.sphere(mx, top + 0.104, mz, 0.021, c, 1, 0.42, { shade: 0.95 });
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const tx = cx + Math.cos(a) * 0.066;
    const tz = sz + Math.sin(a) * 0.066;
    b.cylinder(tx, top + 0.208, tz, 0.028, 0.024, 0.022, '#D9A25E', 12, 'y', { shade: 0.95 });
    b.cylinder(tx, top + 0.221, tz, 0.022, 0.022, 0.006, '#FBF0DA', 12, 'y', FLAT);
    b.sphere(tx, top + 0.232, tz, 0.012, i % 2 ? '#C0233A' : '#5B3A8E', 1, 1, { shade: 1, surface: 'glass' });
  }
  b.cylinder(cx, top + 0.34, sz, 0.03, 0.024, 0.045, '#C98A4E', 12, 'y', { shade: 0.95 });
  b.sphere(cx, top + 0.37, sz, 0.032, '#F6C3CF', 1, 0.75, { shade: 1 });
  b.sphere(cx, top + 0.4, sz, 0.011, '#C0233A', 1, 1, { shade: 1, surface: 'glass' });
  // The cake on its pedestal.
  const kz = r.z1 - 0.16;
  b.cylinder(cx, top + 0.008, kz, 0.06, 0.07, 0.016, PALETTE.porcelain, 18, 'y', china);
  b.cylinder(cx, top + 0.05, kz, 0.018, 0.026, 0.07, PALETTE.porcelain, 12, 'y', china);
  b.cylinder(cx, top + 0.09, kz, 0.135, 0.12, 0.014, PALETTE.porcelain, 24, 'y', china);
  b.cylinder(cx, top + 0.122, kz, 0.105, 0.105, 0.05, '#5A3020', 24, 'y', { shade: 0.95 });
  b.cylinder(cx, top + 0.152, kz, 0.107, 0.107, 0.012, '#F6EAD2', 24, 'y', FLAT);
  b.cylinder(cx, top + 0.182, kz, 0.105, 0.105, 0.048, '#5A3020', 24, 'y', { shade: 0.95 });
  b.cylinder(cx, top + 0.214, kz, 0.109, 0.107, 0.018, '#F2A7B5', 24, 'y', { shade: 1, surface: 'varnish' });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.sphere(cx + Math.cos(a) * 0.088, top + 0.228, kz + Math.sin(a) * 0.088, 0.014, '#FBF4E8', 1, 0.9, FLAT);
  }
  for (const [dx, dz] of [[0, 0], [0.03, -0.025], [-0.028, 0.02]]) b.sphere(cx + dx, top + 0.235, kz + dz, 0.014, '#B01E35', 1, 1, { shade: 1, surface: 'glass' });
}

/**
 * The Second Stove (Countryside): a chef's range like the first, dressed for a busy service: a big copper stockpot,
 * a sauté pan with its handle out, a saucepan on gas flames, a tiled splashback against the wall with a rail of
 * hanging copper pans. Drawn over the range VenueProps builds.
 */
export function chefsRange(b: GeoBuilder, lamps: GeoBuilder, r: Rect, out: number, tier: number): void {
  const cx = (r.x0 + r.x1) / 2;
  const d = r.z1 - r.z0;
  const hob = Y + 0.92;
  const copper = '#C27A55';
  const cs: PartStyle = { shade: 0.95, surface: 'brass' };
  const back = out > 0 ? r.x0 : r.x1;
  // A tiled splashback against the wall, a brass rail along it and copper pans hanging from it.
  const sx = back + out * 0.036;
  b.box(sx, Y + 1.0, (r.z0 + r.z1) / 2, 0.02, 0.16, d - 0.08, tier >= 2 ? '#EAF0EE' : '#E9E4D8', 0, { pattern: PATTERN.checker, color2: tier >= 2 ? '#2F6F6A' : '#B9B2A2', scale: 0.08, shade: 0.95, surface: 'ceramic' });
  b.cylinder(sx + out * 0.03, Y + 1.06, (r.z0 + r.z1) / 2, 0.008, 0.008, d - 0.16, PALETTE.brass, 8, 'z', cs);
  const pans = Math.max(3, Math.floor((d - 0.2) / 0.3));
  for (let i = 0; i < pans; i++) {
    const pz = r.z0 + 0.1 + (d - 0.2) * ((i + 0.5) / pans);
    const pr = 0.05 + (i % 3) * 0.012;
    b.cylinder(sx + out * 0.045, Y + 1.0 - pr * 0.2, pz, pr, pr, 0.018, copper, 16, 'x', cs);
    b.box(sx + out * 0.042, Y + 1.04 + 0.01, pz, 0.01, 0.06, 0.012, PALETTE.iron, 0, FLAT);
  }
  // On the hobs.
  const flame = (z: number, rad: number): void => {
    lamps.add(new THREE.TorusGeometry(rad, 0.008, 4, 18), '#FF8A45', cx, hob + 0.004, z, Math.PI / 2, 0, 0, FLAT);
  };
  const z1 = r.z0 + d * 0.22;
  const z2 = r.z0 + d * 0.55;
  const z3 = r.z0 + d * 0.84;
  flame(z1, 0.11);
  b.cylinder(cx, hob + 0.11, z1, 0.125, 0.115, 0.2, copper, 22, 'y', cs);
  b.cylinder(cx, hob + 0.215, z1, 0.128, 0.128, 0.012, shadeHex(copper, -10), 22, 'y', cs);
  b.cylinder(cx, hob + 0.235, z1, 0.014, 0.018, 0.03, PALETTE.brass, 8, 'y', cs);
  for (const s of [-1, 1]) b.add(new THREE.TorusGeometry(0.03, 0.006, 5, 10, Math.PI), PALETTE.brass, cx, hob + 0.17, z1 + s * 0.13, 0, s > 0 ? 0 : Math.PI, 0, cs);
  flame(z2, 0.1);
  b.cylinder(cx, hob + 0.03, z2, 0.12, 0.105, 0.045, PALETTE.iron, 20, 'y', { shade: 0.9, surface: 'iron' });
  b.cylinder(cx, hob + 0.06, z2, 0.1, 0.1, 0.008, '#E3B46A', 20, 'y', { shade: 1 });
  for (const [dx, dz, c] of [[0.04, -0.03, '#7FA66B'], [-0.03, 0.04, '#C0485C'], [-0.04, -0.04, '#E5B452']] as [number, number, string][]) b.sphere(cx + dx, hob + 0.072, z2 + dz, 0.022, c, 1, 0.6, { shade: 1 });
  b.cylinder(cx + out * 0.19, hob + 0.04, z2, 0.012, 0.014, 0.16, '#2B2A2E', 8, 'x', { shade: 0.9, surface: 'varnish' });
  flame(z3, 0.08);
  b.cylinder(cx, hob + 0.06, z3, 0.085, 0.08, 0.11, copper, 18, 'y', cs);
  b.cylinder(cx + out * 0.16, hob + 0.1, z3, 0.01, 0.012, 0.14, PALETTE.brass, 8, 'x', cs);
}

/**
 * The Second Grill (the Riviera's seafood diner): a charcoal grill in whitewashed brick under a terracotta lip, the
 * coals glowing between the bars of its grate, whole fish and prawn skewers grilling on it, lemon halves at the side.
 */
export function charcoalGrill(b: GeoBuilder, r: Rect, out: number, tier: number): void {
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const h = 0.82;
  const brick = tier <= 0 ? '#C9BBA2' : '#F2ECE0';
  b.box(cx, Y + h / 2, cz, w - 0.06, h, d - 0.04, brick, 0, { pattern: PATTERN.stripesZ, color2: shadeHex(brick, -14), scale: 0.09, shade: 0.85, surface: 'stone' });
  b.box(cx, Y + h + 0.02, cz, w - 0.02, 0.04, d, '#C76A44', 0, { shade: 0.9, surface: 'stone' });
  const front = out > 0 ? r.x1 : r.x0;
  b.box(front - out * 0.02, Y + 0.38, cz, 0.02, 0.24, d - 0.5, '#2B2522', 0, FLAT);
  b.box(front - out * 0.026, Y + 0.33, cz, 0.012, 0.08, d - 0.6, '#E0602A', 0, EMBER);
  // The firebox: glowing coals under an iron grate.
  const fw = w - 0.24;
  const fd = d - 0.24;
  b.box(cx, Y + h + 0.035, cz, fw + 0.04, 0.03, fd + 0.04, '#2B2522', 0, FLAT);
  // Coals: dark lumps with a glow between them (a lit surface in the coals' own orange, not the lamps' cream).
  b.box(cx, Y + h + 0.052, cz, fw, 0.006, fd, '#D9541F', 0, EMBER);
  for (let i = 0; i < 14; i++) b.sphere(cx - fw / 2 + 0.04 + ((i * 37) % 100) / 100 * (fw - 0.08), Y + h + 0.06, r.z0 + 0.16 + ((i * 61) % 100) / 100 * (fd - 0.08), 0.022, '#2A2422', 0, 0.6, { shade: 0.9, surface: 'coal' });
  for (let i = 0, n = Math.floor(fw / 0.05); i <= n; i++) b.box(cx - fw / 2 + (fw / n) * i, Y + h + 0.075, cz, 0.008, 0.01, fd, PALETTE.iron, 0, { shade: 0.9, surface: 'iron' });
  const goods = Math.max(2, Math.floor(fd / 0.34));
  for (let i = 0; i < goods; i++) {
    const pz = r.z0 + 0.12 + fd * ((i + 0.5) / goods);
    if (i % 2 === 0) put(b, 'fish', cx, Y + h + 0.08, pz, Math.min(fw, 0.3), 0.07, Math.PI / 2);
    else put(b, 'skewer', cx, Y + h + 0.08, pz, Math.min(fw, 0.32), 0.05, Math.PI / 2);
  }
  put(b, 'lemon_half', cx - out * (w / 2 - 0.06), Y + h + 0.04, r.z0 + 0.08, 0.08, 0.05);
  put(b, 'lemon_half', cx - out * (w / 2 - 0.06), Y + h + 0.04, r.z1 - 0.08, 0.08, 0.05);
}

/**
 * The cocktail list (the bar's menu): a three-step riser on the back-bar crowded with real bottles (amber whisky,
 * green gin, clear vodka, red bitters, blue curaçao, dark rum, gold liqueur) lit from below, with coupes of bright
 * cocktails and shakers in front. At Luxury the bottles stand in the glass cabinet's base, one row.
 */
export function cocktailBackBar(b: GeoBuilder, lamps: GeoBuilder, r: Rect, out: number, tier: number): void {
  const back = out > 0 ? r.x0 : r.x1;
  const d = r.z1 - r.z0;
  const base = tier >= 3 ? Y + 0.73 : tier <= 0 ? Y + 0.66 : Y + 0.81;
  const spirits = ['#B5651D', '#3F7F5A', '#DCE6EA', '#B3202E', '#2F6FB0', '#5A2E1A', '#D9A441', '#7FA66B', '#E5B452'];
  const caps = ['#2B2A2E', PALETTE.gold, '#B3202E', PALETTE.chrome];
  const glass: PartStyle = { shade: 1, surface: 'glass' };
  const bottle = (x: number, y: number, z: number, i: number, scale = 1): void => {
    const c = spirits[i % spirits.length];
    const s = scale;
    b.cylinder(x, y + 0.075 * s, z, 0.03 * s, 0.03 * s, 0.15 * s, c, 10, 'y', glass);
    b.cylinder(x, y + 0.075 * s, z, 0.03 * s + 0.004, 0.03 * s + 0.004, 0.05 * s, i % 3 ? '#F4ECD8' : '#2B2A2E', 10, 'y', FLAT);
    b.cylinder(x, y + 0.17 * s, z, 0.011 * s, 0.03 * s, 0.04 * s, c, 10, 'y', glass);
    b.cylinder(x, y + 0.215 * s, z, 0.01 * s, 0.011 * s, 0.05 * s, c, 8, 'y', glass);
    b.cylinder(x, y + 0.245 * s, z, 0.012 * s, 0.012 * s, 0.014 * s, caps[i % caps.length], 8, 'y', { shade: 1, surface: 'brass' });
  };
  const coupe = (x: number, y: number, z: number, drink: string): void => {
    b.cylinder(x, y + 0.004, z, 0.028, 0.03, 0.008, '#DDEAF0', 12, 'y', glass);
    b.cylinder(x, y + 0.045, z, 0.005, 0.005, 0.08, '#DDEAF0', 6, 'y', glass);
    b.add(new THREE.CylinderGeometry(0.045, 0.012, 0.035, 14, 1, true), '#DDEAF0', x, y + 0.1, z, 0, 0, 0, glass);
    b.cylinder(x, y + 0.105, z, 0.034, 0.03, 0.006, drink, 14, 'y', { shade: 1, surface: 'glass' });
    b.sphere(x + 0.02, y + 0.12, z, 0.009, '#B01E35', 1, 1, glass);
  };
  const drinks = ['#E86A3C', '#F2C14E', '#E05A73', '#6FC3D9'];
  if (tier >= 3) {
    // Inside the glass cabinet's base: one row of bottles, coupes between them.
    for (let i = 0, z = r.z0 + 0.12; z < r.z1 - 0.1; z += 0.14, i++) {
      if (i % 4 === 3) coupe(back + out * 0.2, base, z, drinks[i % drinks.length]);
      else bottle(back + out * 0.14, base, z, i, 0.85);
    }
    return;
  }
  // The riser: three steps against the wall, a strip of light under the bottom step.
  const steps = [0.02, 0.1, 0.18];
  const wood = tier <= 0 ? '#9A7F61' : tier === 2 ? PALETTE.walnut : PALETTE.walnutDark;
  steps.forEach((dx, i) => b.box(back + out * (dx + 0.04), base + 0.02 + (2 - i) * 0.05, (r.z0 + r.z1) / 2, 0.08, 0.04 + (2 - i) * 0.1, d - 0.08, wood, 0, { shade: 0.85, surface: 'varnish' }));
  lamps.box(back + out * 0.215, base + 0.015, (r.z0 + r.z1) / 2, 0.012, 0.01, d - 0.12, '#FFD9A0', 0, FLAT);
  let n = 0;
  steps.forEach((dx, row) => {
    const sy = base + 0.04 + (2 - row) * 0.1;
    for (let z = r.z0 + 0.1 + row * 0.035; z < r.z1 - 0.08; z += 0.085) bottle(back + out * (dx + 0.04), sy, z, n++ * 7 + row, 0.82 - row * 0.06);
  });
  // In front: coupes, a Boston shaker and a board of lemons every metre.
  for (let i = 0, z = r.z0 + 0.35; z < r.z1 - 0.2; z += 1.0, i++) {
    const fx = back + out * 0.31;
    coupe(fx, base, z - 0.1, drinks[i % drinks.length]);
    coupe(fx, base, z + 0.02, drinks[(i + 1) % drinks.length]);
    b.cylinder(fx, base + 0.085, z + 0.15, 0.03, 0.026, 0.17, PALETTE.chrome, 12, 'y', { shade: 0.95, surface: 'steel' });
    b.cylinder(fx, base + 0.185, z + 0.15, 0.022, 0.03, 0.03, PALETTE.chrome, 12, 'y', { shade: 0.95, surface: 'steel' });
  }
}

/**
 * A cocktail station on the bar's mixing end (the cocktail list): a walnut board with a shaker, a jigger, a strainer,
 * two coupes of bright cocktails, lemon and orange slices and a jar of cherries.
 */
export function cocktailTray(b: GeoBuilder, r: Rect, top: number): void {
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const glass: PartStyle = { shade: 1, surface: 'glass' };
  b.rounded(cx, top + 0.01, cz, w - 0.04, 0.02, d - 0.04, 0.02, PALETTE.walnut, { shade: 0.95, surface: 'varnish' });
  const t = top + 0.02;
  b.cylinder(cx - 0.09, t + 0.085, cz - 0.1, 0.032, 0.026, 0.17, PALETTE.chrome, 14, 'y', { shade: 0.95, surface: 'steel' });
  b.cylinder(cx - 0.09, t + 0.19, cz - 0.1, 0.02, 0.03, 0.04, PALETTE.chrome, 12, 'y', { shade: 0.95, surface: 'steel' });
  b.cylinder(cx - 0.09, t + 0.218, cz - 0.1, 0.01, 0.012, 0.016, PALETTE.chrome, 8, 'y', { shade: 0.95, surface: 'steel' });
  b.cylinder(cx + 0.02, t + 0.022, cz - 0.14, 0.016, 0.01, 0.044, PALETTE.brass, 10, 'y', { shade: 1, surface: 'brass' });
  [['#E86A3C', -0.02], ['#6FC3D9', 0.1]].forEach(([drink, dz]) => {
    const x = cx + 0.06;
    const z = cz + (dz as number);
    b.cylinder(x, t + 0.004, z, 0.028, 0.03, 0.008, '#DDEAF0', 12, 'y', glass);
    b.cylinder(x, t + 0.045, z, 0.005, 0.005, 0.08, '#DDEAF0', 6, 'y', glass);
    b.add(new THREE.CylinderGeometry(0.045, 0.012, 0.035, 14, 1, true), '#DDEAF0', x, t + 0.1, z, 0, 0, 0, glass);
    b.cylinder(x, t + 0.105, z, 0.034, 0.03, 0.006, drink as string, 14, 'y', glass);
    b.add(new THREE.CylinderGeometry(0.02, 0.02, 0.004, 12, 1, false, 0, Math.PI), '#F6D04D', x + 0.03, t + 0.13, z, Math.PI / 2, 0, 0, FLAT);
  });
  for (const [dz, c] of [[0.0, '#F6D04D'], [0.05, '#F29A3B'], [0.1, '#9BCB5C']] as [number, string][]) b.cylinder(cx - 0.1, t + 0.004, cz + dz, 0.022, 0.022, 0.008, c, 12, 'y', FLAT);
  b.cylinder(cx - 0.1, t + 0.04, cz + 0.17, 0.026, 0.026, 0.08, '#DDEAF0', 12, 'y', glass);
  b.cylinder(cx - 0.1, t + 0.03, cz + 0.17, 0.022, 0.022, 0.05, '#B01E35', 12, 'y', FLAT);
}

/**
 * The cinema's Speakers: a pair of art-deco theatre speakers, tall walnut cabinets with a stepped crown, a cream
 * grille cloth behind fanned brass slats (a sunburst) and a lit badge at its heart.
 */
export function decoSpeaker(b: GeoBuilder, lamps: GeoBuilder, r: Rect, out: number, theme: CarriageTheme, tier: number): void {
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const wood = tier >= 3 ? '#5A2C1E' : tier === 2 ? shadeHex(theme.deep, -6) : PALETTE.walnut;
  const metal = tier >= 3 ? PALETTE.gold : PALETTE.brass;
  const ms: PartStyle = { shade: 1, surface: 'brass' };
  const h = 1.16;
  b.box(cx, Y + 0.04, cz, w - 0.02, 0.08, d - 0.02, '#2B2420', 0, { shade: 0.8, surface: 'varnish' });
  b.rounded(cx, Y + 0.08 + (h - 0.08) / 2, cz, w - 0.06, h - 0.08, d - 0.06, 0.03, wood, { shade: 0.85, surface: 'varnish' });
  // The stepped crown.
  for (let i = 0; i < 3; i++) b.box(cx, Y + h + 0.025 + i * 0.05, cz, w - 0.08 - i * 0.07, 0.05, d - 0.08 - i * 0.12, i === 1 ? metal : wood, 0, i === 1 ? ms : { shade: 0.85, surface: 'varnish' });
  // The grille: cream cloth with a fan of brass slats rising from its foot, and the lit badge.
  const front = out > 0 ? r.x1 - 0.03 : r.x0 + 0.03;
  const gy0 = Y + 0.2;
  const gh = 0.82;
  b.box(front + out * 0.004, gy0 + gh / 2, cz, 0.008, gh, d - 0.16, tier >= 3 ? '#E8C9A0' : '#EADFC6', 0, { shade: 1, surface: 'fabric' });
  // Each slat runs from the badge at the grille's foot to the grille's edge (its top, or its side for the outer ones).
  const half = (d - 0.16) / 2 - 0.02;
  const slats = 11;
  for (let i = 0; i < slats; i++) {
    const a = -1.15 + (2.3 * i) / (slats - 1);
    const len = Math.min((gh - 0.06) / Math.cos(a), Math.abs(Math.sin(a)) > 0.01 ? half / Math.abs(Math.sin(a)) : 9) - 0.07;
    b.add(new THREE.BoxGeometry(0.008, len, 0.012), metal, front + out * 0.01, gy0 + 0.05 + Math.cos(a) * (0.07 + len / 2), cz + Math.sin(a) * (0.07 + len / 2), a, 0, 0, ms);
  }
  b.box(front + out * 0.012, gy0 + 0.02, cz, 0.012, 0.03, d - 0.16, metal, 0, ms);
  b.add(new THREE.TorusGeometry(0.06, 0.012, 6, 20), metal, front + out * 0.03, gy0 + 0.05, cz, 0, Math.PI / 2, 0, ms);
  lamps.cylinder(front + out * 0.03, gy0 + 0.05, cz, 0.05, 0.05, 0.006, '#FFE3A8', 16, 'x', FLAT);
}

/**
 * The Second Blender (the Smoothie Bar's second station): a cold-press juice bar. A crate of fresh fruit (a pineapple,
 * oranges, lemons, limes), a chrome lever citrus press, a big glass jar of orange juice with a tap, and three glasses
 * of juice ready to go.
 */
export function juicePress(b: GeoBuilder, lamps: GeoBuilder, r: Rect, out: number, look: number): void {
  void lamps;
  const top = COUNTER;
  const cx = (r.x0 + r.x1) / 2;
  const wood = look >= 3 ? '#6B4426' : look === 2 ? '#C9A65E' : '#C9BBA2';
  // The fruit crate at the far end.
  const kz = r.z0 + 0.15;
  b.box(cx, top + 0.06, kz, 0.3, 0.12, 0.24, wood, 0, { pattern: PATTERN.stripesX, color2: shadeHex(wood, -16), scale: 0.06, shade: 0.9, surface: 'wood' });
  put(b, 'pineapple', cx - 0.06, top + 0.08, kz, 0.14, 0.3);
  const fruit = ['#F29A3B', '#F6D04D', '#9BCB5C', '#F29A3B', '#F6D04D'];
  fruit.forEach((c, i) => b.sphere(cx + 0.05 + (i % 2) * 0.05, top + 0.13 + Math.floor(i / 2) * 0.012, kz - 0.07 + (i % 3) * 0.07, 0.035, c, 1, 0.95, { shade: 1 }));
  // The lever press.
  const pz = r.z0 + 0.38;
  b.cylinder(cx, top + 0.015, pz, 0.08, 0.085, 0.03, PALETTE.chrome, 18, 'y', { shade: 0.95, surface: 'steel' });
  b.cylinder(cx - out * 0.06, top + 0.18, pz, 0.016, 0.016, 0.3, PALETTE.chrome, 10, 'y', { shade: 0.95, surface: 'steel' });
  b.cylinder(cx, top + 0.07, pz, 0.06, 0.04, 0.05, PALETTE.chrome, 16, 'y', { shade: 0.95, surface: 'steel' });
  b.cylinder(cx, top + 0.2, pz, 0.055, 0.055, 0.06, PALETTE.chrome, 16, 'y', { shade: 0.95, surface: 'steel' });
  rod(b, cx - out * 0.06, top + 0.32, pz, 0.24, 0.012, 0.01, 1.05, out, PALETTE.chrome, { shade: 0.95, surface: 'steel' });
  b.sphere(cx + out * 0.16, top + 0.4, pz, 0.025, '#E2304F', 1, 1, { shade: 1, surface: 'varnish' });
  b.cylinder(cx, top + 0.06, pz + 0.12, 0.03, 0.026, 0.09, '#DDEAF0', 12, 'y', { shade: 1, surface: 'glass' });
  b.cylinder(cx, top + 0.05, pz + 0.12, 0.026, 0.024, 0.06, '#F7A440', 12, 'y', { shade: 1 });
  // The juice jar on a stand, its tap toward the room.
  const jz = r.z1 - 0.12;
  b.cylinder(cx, top + 0.03, jz, 0.08, 0.085, 0.06, wood, 16, 'y', { shade: 0.9, surface: 'wood' });
  b.cylinder(cx, top + 0.18, jz, 0.08, 0.075, 0.24, '#DDEAF0', 18, 'y', { shade: 1, surface: 'glass' });
  b.cylinder(cx, top + 0.17, jz, 0.074, 0.072, 0.2, '#F7A440', 18, 'y', { shade: 1, surface: 'varnish' });
  b.cylinder(cx, top + 0.305, jz, 0.06, 0.07, 0.014, PALETTE.chrome, 16, 'y', { shade: 0.95, surface: 'steel' });
  b.cylinder(cx + out * 0.09, top + 0.08, jz, 0.01, 0.01, 0.04, PALETTE.chrome, 8, 'x', { shade: 0.95, surface: 'steel' });
  for (const dz of [-0.06, 0.06]) {
    b.cylinder(cx + out * 0.1, top + 0.05, jz + dz + (dz > 0 ? 0.02 : -0.02), 0.025, 0.022, 0.09, '#DDEAF0', 12, 'y', { shade: 1, surface: 'glass' });
    b.cylinder(cx + out * 0.1, top + 0.04, jz + dz + (dz > 0 ? 0.02 : -0.02), 0.021, 0.02, 0.06, dz > 0 ? '#F25C54' : '#9BCB5C', 12, 'y', { shade: 1 });
  }
}

/**
 * The Gelato menu (the Smoothie Bar's): a wooden cone stand holding six waffle cones of gelato in bright flavours,
 * and a tall sundae glass with wafers and a cherry beside it.
 */
export function gelatoStand(b: GeoBuilder, r: Rect, look: number): void {
  const top = COUNTER;
  const cx = (r.x0 + r.x1) / 2;
  const wood = look >= 3 ? '#6B4426' : look === 2 ? '#C9A65E' : '#C9BBA2';
  const sz = r.z0 + 0.22;
  b.rounded(cx, top + 0.06, sz, 0.16, 0.12, 0.36, 0.02, wood, { shade: 0.9, surface: 'wood' });
  const flavours = ['#F7C8D8', '#F7E3A1', '#C9E8B0', '#8B5A3C', '#B8DCEF', '#F2B28C'];
  flavours.forEach((c, i) => {
    const x = cx + (i % 2 ? 0.04 : -0.04);
    const z = sz - 0.12 + Math.floor(i / 2) * 0.12;
    b.add(new THREE.ConeGeometry(0.028, 0.1, 10).rotateX(Math.PI), '#D9A65E', x, top + 0.15, z, 0, 0, 0, { pattern: PATTERN.checker, color2: '#B8834A', scale: 0.02, shade: 0.95 });
    b.sphere(x, top + 0.215, z, 0.034, c, 1, 0.95, { shade: 1 });
    if (i % 3 === 0) b.sphere(x, top + 0.25, z, 0.01, '#B01E35', 1, 1, { shade: 1, surface: 'glass' });
  });
  const gz = r.z1 - 0.13;
  b.cylinder(cx, top + 0.01, gz, 0.045, 0.05, 0.02, '#DDEAF0', 14, 'y', { shade: 1, surface: 'glass' });
  b.cylinder(cx, top + 0.06, gz, 0.008, 0.008, 0.08, '#DDEAF0', 8, 'y', { shade: 1, surface: 'glass' });
  b.cylinder(cx, top + 0.15, gz, 0.06, 0.035, 0.1, '#DDEAF0', 16, 'y', { shade: 1, surface: 'glass' });
  ['#F7C8D8', '#C9E8B0', '#F7E3A1'].forEach((c, i) => b.sphere(cx + (i - 1) * 0.025, top + 0.21 + (i % 2) * 0.02, gz + (i - 1) * 0.012, 0.03, c, 1, 0.9, { shade: 1 }));
  b.sphere(cx, top + 0.26, gz, 0.022, '#FBF4E8', 1, 0.8, FLAT);
  b.sphere(cx, top + 0.285, gz, 0.012, '#B01E35', 1, 1, { shade: 1, surface: 'glass' });
  b.box(cx + 0.03, top + 0.27, gz - 0.01, 0.012, 0.08, 0.03, '#E8C28A', 0, FLAT);
}

/**
 * Sundaes (the Kids' Play Car's menu): a wooden sundae cart on big wheels under a striped scalloped canopy, its top
 * set out with tall sundae glasses, a stack of cones and a jar of sprinkles; a bucket of lollies hangs at its side.
 */
export function sundaeCart(b: GeoBuilder, lamps: GeoBuilder, r: Rect, out: number, look: number): void {
  void lamps;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const body = look >= 3 ? '#F28C6B' : look === 2 ? '#7FD1C8' : '#F2D7C9';
  const trim = look >= 3 ? '#FBEFD9' : '#FFFFFF';
  const h = 0.78;
  b.rounded(cx, Y + 0.16 + (h - 0.16) / 2, cz, w - 0.12, h - 0.16, d - 0.14, 0.04, body, { pattern: PATTERN.stripesZ, color2: shadeHex(body, 10), scale: 0.1, shade: 0.9, surface: 'paint' });
  b.box(cx, Y + h + 0.015, cz, w - 0.06, 0.03, d - 0.08, trim, 0, { shade: 1, surface: 'varnish' });
  // Two big spoked wheels at the room end.
  const wx = out > 0 ? r.x1 - 0.06 : r.x0 + 0.06;
  for (const wz of [r.z0 + 0.2, r.z1 - 0.2]) {
    b.cylinder(wx, Y + 0.17, wz, 0.16, 0.16, 0.03, '#3B3A40', 18, 'x', { shade: 0.9, surface: 'paint' });
    b.cylinder(wx, Y + 0.17, wz, 0.13, 0.13, 0.05, trim, 18, 'x', FLAT);
    b.cylinder(wx, Y + 0.17, wz, 0.03, 0.03, 0.064, '#E2304F', 10, 'x', FLAT);
  }
  // Canopy on four posts.
  const ch = 1.36;
  for (const px of [r.x0 + 0.08, r.x1 - 0.08]) for (const pz of [r.z0 + 0.1, r.z1 - 0.1]) b.cylinder(px, Y + h + (ch - h) / 2, pz, 0.012, 0.012, ch - h, trim, 8, 'y', { shade: 1, surface: 'paint' });
  b.box(cx, Y + ch + 0.04, cz, w - 0.02, 0.05, d, '#FFFFFF', 0, { pattern: PATTERN.stripesZ, color2: '#E2304F', scale: 0.12, shade: 1, surface: 'fabric' });
  b.prism(cx, Y + ch + 0.065, cz, w - 0.02, 0.12, d, '#FFFFFF', { pattern: PATTERN.stripesZ, color2: '#E2304F', scale: 0.12, shade: 0.95, surface: 'fabric' });
  for (let i = 0, n = Math.max(4, Math.round(d / 0.14)); i < n; i++) {
    for (const side of [r.x0 + 0.01, r.x1 - 0.01]) b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 10, 1, false, 0, Math.PI), i % 2 ? '#E2304F' : '#FFFFFF', side, Y + ch + 0.015, r.z0 + (d / n) * (i + 0.5), Math.PI / 2, Math.PI / 2, 0, FLAT);
  }
  // On top: sundaes, cones and sprinkles.
  const top = Y + h + 0.03;
  const n = Math.max(2, Math.floor((d - 0.2) / 0.22));
  for (let i = 0; i < n; i++) put(b, i % 2 ? 'ice_cream' : 'sundae', cx - out * 0.08, top, r.z0 + 0.12 + (d - 0.24) * ((i + 0.5) / n), 0.17, i % 2 ? 0.2 : 0.26);
  for (let i = 0; i < 4; i++) b.add(new THREE.ConeGeometry(0.03, 0.09, 10).rotateX(Math.PI), '#D9A65E', cx + out * 0.12, top + 0.05 + i * 0.022, r.z1 - 0.2, 0, 0, 0, { shade: 0.95 });
  b.cylinder(cx + out * 0.12, top + 0.05, r.z0 + 0.22, 0.035, 0.035, 0.1, '#DDEAF0', 12, 'y', { shade: 1, surface: 'glass' });
  b.cylinder(cx + out * 0.12, top + 0.04, r.z0 + 0.22, 0.031, 0.031, 0.07, '#F7C8D8', 12, 'y', { pattern: PATTERN.dots, color2: '#6FB7D9', scale: 0.02, shade: 1 });
}

/**
 * The Puppet Show (the Kids' Play Car's menu): the theatre dressed for a show: red velvet curtains tied back either
 * side of the stage, a row of marquee bulbs along its top, a gold star of bulbs crowning it and bunting along its
 * front. Hung on the theatre's room-facing face, inside its footprint.
 */
export function puppetDressing(b: GeoBuilder, lamps: GeoBuilder, r: Rect, out: number): void {
  const cz = (r.z0 + r.z1) / 2;
  const d = r.z1 - r.z0;
  const face = (out > 0 ? r.x1 : r.x0) - out * 0.035;
  const velvet = '#B0283A';
  const vs: PartStyle = { shade: 0.9, surface: 'velvet' };
  // The curtains: gathered drapes either side, tied back with gold.
  for (const s of [-1, 1]) {
    const z = cz + s * (d / 2 - 0.2);
    b.add(new THREE.CylinderGeometry(0.06, 0.12, 0.9, 10).scale(0.5, 1, 1), velvet, face, Y + 0.92, z, 0, 0, 0, vs);
    b.add(new THREE.TorusGeometry(0.07, 0.012, 6, 14), PALETTE.gold, face + out * 0.01, Y + 0.72, z, 0, Math.PI / 2, 0, { shade: 1, surface: 'brass' });
  }
  // The valance and the marquee along the top of the stage.
  b.box(face, Y + 1.32, cz, 0.04, 0.08, d - 0.18, velvet, 0, vs);
  b.box(face + out * 0.018, Y + 1.37, cz, 0.012, 0.018, d - 0.16, PALETTE.gold, 0, { shade: 1, surface: 'brass' });
  const bulbs = Math.max(6, Math.round((d - 0.2) / 0.12));
  for (let i = 0; i < bulbs; i++) lamps.sphere(face + out * 0.02, Y + 1.4, r.z0 + 0.1 + ((d - 0.2) * (i + 0.5)) / bulbs, 0.018, '#FFE3A8', 0, 1, FLAT);
  // Bunting along the front, below the valance.
  const flags = Math.max(6, Math.round((d - 0.3) / 0.13));
  const colours = ['#E2304F', '#F6D04D', '#2EB3B0', '#F28C6B', '#7FA66B'];
  for (let i = 0; i < flags; i++) {
    const z = r.z0 + 0.15 + ((d - 0.3) * (i + 0.5)) / flags;
    const sag = Math.sin(((i + 0.5) / flags) * Math.PI) * 0.05;
    b.add(new THREE.ConeGeometry(0.04, 0.09, 3).rotateX(Math.PI), colours[i % colours.length], face + out * 0.01, Y + 1.22 - sag, z, 0, Math.PI / 2, 0, FLAT);
  }
  // The star on top.
  const sy = Y + 1.62;
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const rad = i % 2 ? 0.06 : 0.14;
    const p = [Math.cos(a) * rad, Math.sin(a) * rad] as const;
    if (i === 0) star.moveTo(p[0], p[1]);
    else star.lineTo(p[0], p[1]);
  }
  star.closePath();
  const geo = new THREE.ExtrudeGeometry(star, { depth: 0.03, bevelEnabled: false }).translate(0, 0, -0.015);
  b.add(geo, PALETTE.gold, face - out * 0.1, sy, cz, 0, Math.PI / 2, 0, { shade: 1, surface: 'brass' });
  b.cylinder(face - out * 0.1, Y + 1.5, cz, 0.012, 0.012, 0.06, PALETTE.gold, 6, 'y', { shade: 1, surface: 'brass' });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
    lamps.sphere(face - out * 0.1 + out * 0.02, sy + Math.sin(a) * 0.12, cz + Math.cos(a) * 0.12, 0.014, '#FFE3A8', 0, 1, FLAT);
  }
}

/**
 * Hot Stones (the Spa Car's menu): a stone warmer by the head of each massage table: a teak stand with rolled towels on
 * its shelf, a steel heater on top holding glossy black basalt stones in warm water, its lit dial, a bottle of oil and
 * a candle.
 */
export function stoneWarmer(b: GeoBuilder, lamps: GeoBuilder, r: Rect, look: number): void {
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const wood = look >= 3 ? '#B58A5E' : look === 2 ? '#C9A65E' : '#B89A74';
  const h = 0.6;
  b.box(cx, Y + h - 0.015, cz, w - 0.02, 0.03, d - 0.02, wood, 0, { shade: 0.95, surface: 'varnish' });
  b.box(cx, Y + 0.12, cz, w - 0.1, 0.025, d - 0.1, wood, 0, { shade: 0.9, surface: 'varnish' });
  for (const px of [r.x0 + 0.04, r.x1 - 0.04]) for (const pz of [r.z0 + 0.04, r.z1 - 0.04]) b.box(px, Y + (h - 0.03) / 2, pz, 0.035, h - 0.03, 0.035, shadeHex(wood, -12), 0, { shade: 0.9, surface: 'varnish' });
  for (let i = 0; i < 3; i++) b.cylinder(r.x0 + 0.12 + i * ((w - 0.24) / 2), Y + 0.18, cz, 0.045, 0.045, d - 0.12, i === 1 ? '#7FD1C8' : '#FBF7EE', 12, 'z', { shade: 0.95, surface: 'fabric' });
  // The heater: a steel tub of warm water and black stones.
  const top = Y + h;
  const hw = w - 0.16;
  const hd = d - 0.1;
  b.rounded(cx - 0.04, top + 0.04, cz, hw, 0.08, hd, 0.03, '#D3D8DD', { shade: 0.95, surface: 'steel' });
  // The tub's rim stands round the water (the water a little below it).
  for (const sgn of [-1, 1]) {
    b.box(cx - 0.04 + sgn * (hw / 2 - 0.012), top + 0.095, cz, 0.024, 0.03, hd, '#D3D8DD', 0, { shade: 0.95, surface: 'steel' });
    b.box(cx - 0.04, top + 0.095, cz + sgn * (hd / 2 - 0.012), hw - 0.06, 0.03, 0.024, '#D3D8DD', 0, { shade: 0.95, surface: 'steel' });
  }
  b.box(cx - 0.04, top + 0.088, cz, hw - 0.05, 0.006, hd - 0.05, '#5E9FA0', 0, { shade: 1, surface: 'glass' });
  const stones = 6;
  for (let i = 0; i < stones; i++) {
    const sx = cx - 0.04 + ((i % 3) - 1) * (hw / 3.4);
    const sz = cz + (i < 3 ? -1 : 1) * hd * 0.2;
    b.sphere(sx, top + 0.108, sz, 0.04 - (i % 2) * 0.006, '#1E1F22', 1, 0.5, { shade: 1, surface: 'ceramic' });
  }
  lamps.sphere(cx - 0.04 + hw / 2 + 0.002, top + 0.05, cz, 0.012, '#FFB765', 0, 1, FLAT);
  put(b, 'spa_bottle', r.x1 - 0.06, top, r.z0 + 0.07, 0.07, 0.12);
  b.cylinder(r.x1 - 0.06, top + 0.03, r.z1 - 0.07, 0.025, 0.025, 0.06, '#FBF7EE', 12, 'y', { shade: 1 });
  lamps.sphere(r.x1 - 0.06, top + 0.075, r.z1 - 0.07, 0.01, '#FFD08A', 0, 1.4, FLAT);
}

/**
 * Cabanas (the Pool Car's menu): a striped cabana hood over the head of each lounger, against the wall: four posts, a
 * sloping roof under the walls' height with a scalloped valance, and drapes tied back at the front posts.
 */
export function cabana(b: GeoBuilder, r: Rect, out: number, look: number): void {
  const cz = (r.z0 + r.z1) / 2;
  const d = r.z1 - r.z0;
  const stripe = look >= 3 ? '#F28C6B' : look === 2 ? '#2EB3B0' : '#2F4E6E';
  const pole = look >= 3 ? '#6B4426' : look === 2 ? '#C9A65E' : '#E9E1D0';
  const ps: PartStyle = { shade: 0.95, surface: 'wood' };
  const wall = out > 0 ? r.x0 : r.x1;
  const frontX = out > 0 ? r.x1 - 0.03 : r.x0 + 0.03;
  const backX = wall + out * 0.03;
  const hBack = 1.06;
  const hFront = 0.96;
  for (const px of [backX, frontX]) for (const pz of [r.z0 + 0.03, r.z1 - 0.03]) {
    const ph = px === frontX ? hFront : hBack;
    b.cylinder(px, Y + ph / 2, pz, 0.017, 0.02, ph, pole, 8, 'y', ps);
  }
  // The roof: a striped panel from the wall down to the front posts.
  const run = Math.abs(frontX - backX);
  const slope = Math.atan2(hBack - hFront, run);
  b.add(new THREE.BoxGeometry(run + 0.06, 0.02, d), '#FFFFFF', (frontX + backX) / 2, Y + (hBack + hFront) / 2 + 0.02, cz, 0, 0, out * slope, { pattern: PATTERN.stripesZ, color2: stripe, scale: 0.12, shade: 1, surface: 'fabric' });
  const scallops = Math.max(4, Math.round(d / 0.12));
  for (let i = 0; i < scallops; i++) {
    b.add(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 10, 1, false, 0, Math.PI), i % 2 ? stripe : '#FFFFFF', frontX + out * 0.015, Y + hFront + 0.01, r.z0 + (d / scallops) * (i + 0.5), Math.PI / 2, Math.PI / 2, 0, FLAT);
  }
  // Drapes tied back to the front posts.
  for (const s of [-1, 1]) {
    const z = s < 0 ? r.z0 + 0.07 : r.z1 - 0.07;
    b.add(new THREE.CylinderGeometry(0.03, 0.06, 0.78, 10).scale(1, 1, 0.7), '#FBF7EE', frontX - out * 0.04, Y + 0.56, z, 0, 0, 0, { shade: 0.95, surface: 'fabric' });
    b.cylinder(frontX - out * 0.04, Y + 0.6, z, 0.042, 0.042, 0.02, stripe, 10, 'y', FLAT);
  }
}
