import shop from '../../assets/menu/shop.webp';
import album from '../../assets/menu/album.webp';
import daily from '../../assets/menu/daily.webp';

/**
 * Session 80 (owner: "SpriteCook develops things REALLY WELL… use that for some of the UI elements"): a sample of
 * painted menu-card pictures from SpriteCook (GPT 2.5 Flare, transparent, 1K, cropped and packed to 216 px WebP by
 * hand; assets/menu/CREDITS.md). Tiles with no painting keep their 3D icon.
 */
const ART: Record<string, string> = { 't-shop': shop, 't-album': album, 't-daily': daily };

/** The painted picture for a menu tile, or null when that tile has none. */
export function menuArt(tone: string, size: number): HTMLImageElement | null {
  const data = ART[tone];
  if (!data) return null;
  const img = document.createElement('img');
  img.src = `data:image/webp;base64,${data}`;
  img.className = 'mt-paint';
  img.width = size;
  img.height = size;
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  return img;
}
