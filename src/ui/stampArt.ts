/**
 * Painted pictures for the postcard stamps (owner: "stamps with depth, like the references"): one gouache painting per
 * station on the two lines, made with the SpriteCook image service (GPT-Image-2) from a prompt per station and saved
 * as 512 px JPEGs in assets/stamps. Keyed by the station's postcard scene; a scene without a painting (stations off
 * the current lines) keeps the drawn one. Decoded once, on first use, and kept.
 */
import cliffs from '../../assets/stamps/cliffs.jpg';
import coral from '../../assets/stamps/coral.jpg';
import fields from '../../assets/stamps/fields.jpg';
import ford from '../../assets/stamps/ford.jpg';
import harbour from '../../assets/stamps/harbour.jpg';
import lemons from '../../assets/stamps/lemons.jpg';
import marina from '../../assets/stamps/marina.jpg';
import mill from '../../assets/stamps/mill.jpg';
import ridge from '../../assets/stamps/ridge.jpg';
import villa from '../../assets/stamps/villa.jpg';
import wren from '../../assets/stamps/wren.jpg';

const SOURCES: Record<string, string> = { cliffs, coral, fields, ford, harbour, lemons, marina, mill, ridge, villa, wren };

const images = new Map<string, HTMLImageElement>();
const waiting = new Map<string, Promise<void>>();

/** The scene's painting, once decoded (null while it decodes, or for a scene without one). */
export function stampPainting(scene: string): HTMLImageElement | null {
  const img = images.get(scene);
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

/** Starts decoding the scene's painting; resolves when it can be drawn (at once for a scene without one). */
export function loadStampPainting(scene: string): Promise<void> {
  const src = SOURCES[scene];
  if (!src) return Promise.resolve();
  let p = waiting.get(scene);
  if (p) return p;
  const img = new Image();
  images.set(scene, img);
  img.src = `data:image/jpeg;base64,${src}`;
  p = (img.decode ? img.decode() : new Promise<void>((res) => { img.onload = () => res(); })).catch(() => undefined);
  waiting.set(scene, p);
  return p;
}

export function hasStampPainting(scene: string): boolean {
  return scene in SOURCES;
}
