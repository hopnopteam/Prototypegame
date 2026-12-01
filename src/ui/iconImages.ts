import sheet from '../../assets/icons/items.png';
import ui3d from '../../assets/icons/ui3d.webp';
import { ICON_CELL, ICON_MODELS } from './iconModels';
import type { IconName } from './icons';
import { UI3D_CELL, UI3D_COLS, UI3D_NAMES } from './ui3dIndex';

/**
 * Session 51: the item icons rendered from the models (assets/icons/items.png), decoded once at start-up before
 * anything draws an icon. drawIcon uses one when it has it; until then (or if it fails) the drawn icon stands in.
 * Gems v2: the UI's own icons are Blender models (art/blender/ui_icons.py, assets/icons/ui3d.webp), shiny and outlined
 * in ink; where both sheets have a name, the Blender one wins.
 */
let image: HTMLImageElement | null = null;
let ui3dImage: HTMLImageElement | null = null;
const cell = new Map<IconName, number>(ICON_MODELS.map((m, i) => [m.name, i]));
const ui3dCell = new Map<string, number>(UI3D_NAMES.map((n, i) => [n, i]));

async function decode(data: string, type = 'png'): Promise<HTMLImageElement | null> {
  try {
    const img = new Image();
    img.src = `data:image/${type};base64,${data}`;
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

export async function loadIconImages(): Promise<void> {
  [image, ui3dImage] = await Promise.all([decode(sheet), decode(ui3d, 'webp')]);
}

/** Draws a Blender icon by its sheet name into the 100 × 100 icon box; false when there is none. */
export function drawUi3d(ctx: CanvasRenderingContext2D, name: string): boolean {
  const i = ui3dCell.get(name);
  if (i === undefined || !ui3dImage) return false;
  ctx.drawImage(ui3dImage, (i % UI3D_COLS) * UI3D_CELL, Math.floor(i / UI3D_COLS) * UI3D_CELL, UI3D_CELL, UI3D_CELL, -2, -2, 104, 104);
  return true;
}

/** Draws the rendered icon into the 100 × 100 icon box; false when there is none for this name. */
export function drawIconImage(ctx: CanvasRenderingContext2D, name: IconName): boolean {
  if (drawUi3d(ctx, name)) return true;
  const i = cell.get(name);
  if (i === undefined || !image) return false;
  ctx.drawImage(image, i * ICON_CELL, 0, ICON_CELL, ICON_CELL, -4, -4, 108, 108);
  return true;
}
