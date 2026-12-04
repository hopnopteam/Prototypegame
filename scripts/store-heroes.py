# Store art (session 87b): the owner's painted characters, cut out (rembg, isnet-general-use) into store/characters/cut,
# placed on 780x1200 canvases for scripts/store-compose.mjs. Usage: python3.11 -I scripts/store-heroes.py store/characters/cut store/characters
# Puts each cutout on a 780x1200 canvas at a common scale: the figure's feet (estimated where the art crops above
# them) on the canvas's bottom edge, so heads read the same size and any crop line stays below the screen.
import sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
W, H = 780, 1200
# name: (scale, estimated feet y in the source, mirror)
P = {
 'conductor': (0.78, 1332, False), 'attendant': (0.80, 1400, False), 'barista': (0.76, 1480, False),
 'chef': (0.70, 1760, True), 'bartender': (0.68, 1700, False), 'porter': (0.82, 1310, False),
 'surfer': (0.86, 1275, False), 'lifeguard': (0.88, 1229, False),
}
MAX_LIFT = 300  # the hero canvas hangs 330 px below the screen; keep any crop edge out of sight
for n, (s, feet, mirror) in P.items():
    im = Image.open(f'{src}/{n}.png').convert('RGBA')
    bb = im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
    im = im.crop(bb)
    if mirror: im = im.transpose(Image.FLIP_LEFT_RIGHT)
    w, h = round(im.width * s), round(im.height * s)
    im = im.resize((w, h), Image.LANCZOS)
    lift = min(MAX_LIFT, round((feet - bb[3]) * s))
    c = Image.new('RGBA', (W, H))
    c.alpha_composite(im, ((W - w) // 2, H - lift - h) if H - lift - h >= 0 else ((W - w) // 2, 0))
    c.save(f'{out}/{n}.png'); print(n, w, h, 'lift', lift, 'top', H - lift - h)
