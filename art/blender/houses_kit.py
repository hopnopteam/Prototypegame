"""The countryside's houses (owner, 1 Dec: "we need far more better model of those houses outside the train"), made in
Blender to replace the box-and-prism cottages, boathouse and fishing hut in world/Lakeside.ts.

Each house is built like a real one at toy scale (the people are 1.2 m tall, so a cottage's eaves are about 2 m up):
a stone plinth, plastered walls with dark timber framing on the upper storey, corner boards, framed windows with
glazing bars, sills, shutters and flower boxes, a panelled door under a little hood, an overhanging roof of tile
courses with a ridge, bargeboards and a dormer, and chimneys of brick with a cap and pots. The boathouse stands on
piles over the water with plank walls, a big boat door and a shingled roof; the fishing hut is a weatherboarded shed
with a lean-to of crates and a lantern.

Colours are flat per material role (scripts/assets/bake_models.py `HS` paints them). The game varies each house through
pure-hue keys: `keyA` (red band) the walls' plaster, `keyB` (green band) the roof, `keyC` (blue band) the door and
shutters. Window glass is its own model per house (`<id>_glass`), drawn with the game's lamp glow so it lights at night.

Run (Blender 5.x as the `bpy` module): python3.11 art/blender/houses_kit.py
Writes assets/models/src/houses-kit/<id>.glb. Built z-up, the game's +x as +x (the side facing the train) and the
game's +z as Blender -y; the exporter turns them y-up. Each house's footprint is centred on the origin, its floor at 0.
"""
import math
import os
import random
import bpy
import bmesh  # after bpy: the module brings bmesh onto the path

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'assets', 'models', 'src', 'houses-kit')
os.makedirs(OUT, exist_ok=True)
R = random.Random(1861)


def clear():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)


def mat(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def tag(o, name):
    o.data.materials.clear()
    o.data.materials.append(mat(name))
    return o


def active():
    return bpy.context.object


def bevel(o, width=0.01, segments=1):
    m = o.modifiers.new('bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    return o


def box(size, loc, name, rot=(0, 0, 0), bev=0.012):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = active()
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    tag(o, name)
    # Only the big masses (walls, plinths, chimneys) are bevelled: on small parts a bevel is triangles nobody sees.
    if bev and min(size) > 0.09 and max(size) > 0.35:
        bevel(o, min(bev, min(size) * 0.3))
    return o


def cyl(r, h, loc, name, verts=10, rot=(0, 0, 0), r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=loc, rotation=rot, vertices=verts)
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=h, location=loc, rotation=rot, vertices=verts)
    return tag(active(), name)


def export(name, only=None):
    """Exports the scene (or just the objects whose material is in `only`, for the glass)."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        mats = {m.name for m in o.data.materials} if o.type == 'MESH' else set()
        keep = (only is None and 'glass' not in mats) or (only is not None and mats & only)
        o.select_set(bool(keep))
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True, use_selection=True)
    print('wrote', path)


# ─── Parts ───────────────────────────────────────────────────────────────────────────────────────────────────────────
# Walls run along x (a "front" facing ±y) or y (a "side" facing ±x). Openings are drawn on the wall's outer face.


def window(cx, cy, cz, face, w=0.42, h=0.5, shutters=True, box_=True):
    """A window on a wall face. `face`: '+x', '-x', '+y', '-y' (the direction it looks out). Glass set in a frame with
    glazing bars, a stone sill, shutters either side and a flower box under it."""
    nx = {'+x': (1, 0), '-x': (-1, 0), '+y': (0, 1), '-y': (0, -1)}[face]
    along = (0, 1) if nx[0] else (1, 0)
    rotz = math.atan2(nx[1], nx[0])

    def at(a, out, z, size, name, b=0.006):
        loc = (cx + along[0] * a + nx[0] * out, cy + along[1] * a + nx[1] * out, cz + z)
        o = box(size, loc, name, bev=b)
        o.rotation_euler = (0, 0, rotz)
        return o
    # Glass (its own model), recessed a touch, then the frame round it and the bars across it.
    at(0, 0.008, 0, (0.01, w, h), 'glass', 0)
    t = 0.045
    at(0, 0.03, h / 2 + t / 2, (0.05, w + 2 * t, t), 'trim')
    at(0, 0.03, -h / 2 - t / 2, (0.05, w + 2 * t, t), 'trim')
    for s in (-1, 1):
        at(s * (w / 2 + t / 2), 0.03, 0, (0.05, t, h), 'trim')
    at(0, 0.024, 0, (0.03, 0.022, h), 'trim', 0)
    at(0, 0.024, h * 0.1, (0.03, w, 0.022), 'trim', 0)
    # The sill, proud of the wall.
    at(0, 0.06, -h / 2 - t - 0.025, (0.12, w + 0.16, 0.05), 'stone')
    if shutters:
        for s in (-1, 1):
            sh = at(s * (w / 2 + t + 0.13), 0.04, 0, (0.035, 0.22, h + 0.06), 'keyC')
            for k in (-1, 0, 1):
                at(s * (w / 2 + t + 0.13), 0.06, k * h * 0.3, (0.012, 0.2, 0.025), 'keyCdark', 0)
    if box_:
        at(0, 0.12, -h / 2 - t - 0.13, (0.16, w + 0.06, 0.14), 'timber')
        for k in range(5):
            a = -w / 2 + 0.03 + k * (w - 0.06) / 4
            bpy.ops.mesh.primitive_ico_sphere_add(radius=0.055, subdivisions=0, location=(cx + along[0] * a + nx[0] * 0.14, cy + along[1] * a + nx[1] * 0.14, cz - h / 2 - t - 0.05))
            tag(active(), R.choice(['flowerRed', 'flowerPink', 'flowerYellow', 'leaf']))


def door(cx, cy, z0, face, w=0.5, h=0.95, hood=True):
    nx = {'+x': (1, 0), '-x': (-1, 0), '+y': (0, 1), '-y': (0, -1)}[face]
    along = (0, 1) if nx[0] else (1, 0)
    rotz = math.atan2(nx[1], nx[0])

    def at(a, out, z, size, name, b=0.006):
        o = box(size, (cx + along[0] * a + nx[0] * out, cy + along[1] * a + nx[1] * out, z0 + z), name, bev=b)
        o.rotation_euler = (0, 0, rotz)
        return o
    at(0, 0.02, h / 2, (0.04, w, h), 'keyC')
    # Panels and a knob.
    for k in (0.27, 0.7):
        at(0, 0.045, h * k, (0.012, w * 0.7, h * 0.3), 'keyCdark', 0)
    at(w * 0.32, 0.06, h * 0.5, (0.04, 0.04, 0.04), 'brass', 0)
    # Frame, step and a fanlight.
    t = 0.05
    at(0, 0.035, h + t / 2, (0.06, w + 2 * t, t), 'trim')
    for s in (-1, 1):
        at(s * (w / 2 + t / 2), 0.035, h / 2, (0.06, t, h), 'trim')
    at(0, 0.14, -0.04, (0.3, w + 0.3, 0.08), 'stone')
    if hood:
        # A little canopy on two brackets.
        hood_o = at(0, 0.2, h + 0.16, (0.34, w + 0.34, 0.05), 'keyB', 0.01)
        # Sloping down and away from the wall.
        hood_o.rotation_euler = (0, 0.25, rotz)
        for s in (-1, 1):
            at(s * (w / 2 + 0.1), 0.14, h + 0.06, (0.22, 0.04, 0.04), 'timber', 0)


def gable_roof(x0, x1, y0, y1, eaves, pitch_h, over=0.18, along='x', tiles=True, name='keyB'):
    """A pitched roof over the rectangle [x0,x1]×[y0,y1], its ridge along `along`, eaves at height `eaves`, rising
    `pitch_h`. Built as two slabs of tile courses with a ridge cap and bargeboards on the gables."""
    if along == 'x':
        span = (y1 - y0) / 2 + over
        length = (x1 - x0) + 2 * over
        cxm, cym = (x0 + x1) / 2, (y0 + y1) / 2
    else:
        span = (x1 - x0) / 2 + over
        length = (y1 - y0) + 2 * over
        cxm, cym = (x0 + x1) / 2, (y0 + y1) / 2
    hw = span - over                      # the wall line's distance from the ridge
    slope = math.atan2(pitch_h, hw)
    top = eaves + pitch_h
    tan = math.tan(slope)
    courses = max(4, int(span / math.cos(slope) / 0.16))
    step = span / courses
    for side in (-1, 1):
        for c in range(courses):
            d = (c + 0.5) * step              # from the ridge out
            z = top - d * tan + 0.03 + 0.012 * (c % 2)
            width = step / math.cos(slope) + 0.03
            size = (length, width, 0.05) if along == 'x' else (width, length, 0.05)
            loc = (cxm, cym + side * d, z) if along == 'x' else (cxm + side * d, cym, z)
            # Each course falls away from the ridge (about x: +y down for side +1; about y: +x down for side +1).
            rot = (-side * slope, 0, 0) if along == 'x' else (0, side * slope, 0)
            box(size, loc, name if (c % 3) else name + 'dark', rot=rot, bev=0.008)
    # Ridge cap.
    if along == 'x':
        box((length + 0.04, 0.14, 0.1), (cxm, cym, top + 0.06), 'ridge', bev=0.02)
    else:
        box((0.14, length + 0.04, 0.1), (cxm, cym, top + 0.06), 'ridge', bev=0.02)
    # Bargeboards along the two gable ends' rafters.
    rafter = span / math.cos(slope)
    for e in (-1, 1):
        for side in (-1, 1):
            zc = top - span / 2 * tan
            if along == 'x':
                box((0.05, rafter, 0.12), (cxm + e * (length / 2 + 0.015), cym + side * span / 2, zc), 'trim', rot=(-side * slope, 0, 0), bev=0.008)
            else:
                box((rafter, 0.05, 0.12), (cxm + side * span / 2, cym + e * (length / 2 + 0.015), zc), 'trim', rot=(0, side * slope, 0), bev=0.008)
    return top


def gable_wall(x0, x1, y, z0, h, face):
    """The triangle under a gable (a prism of plaster), on the wall line y (a front) between x0..x1."""
    # Its outer face on the wall's (inset by half its thickness), so windows set on the wall stand proud of it.
    y = y - 0.06 if y > 0 else y + 0.06
    bm = bmesh.new()
    t = 0.12
    pts = []
    for dy in (-t / 2, t / 2):
        pts.append(bm.verts.new((x0, y + dy, z0)))
        pts.append(bm.verts.new((x1, y + dy, z0)))
        pts.append(bm.verts.new(((x0 + x1) / 2, y + dy, z0 + h)))
    bm.faces.new([pts[0], pts[1], pts[2]])
    bm.faces.new([pts[5], pts[4], pts[3]])
    bm.faces.new([pts[0], pts[3], pts[4], pts[1]])
    bm.faces.new([pts[1], pts[4], pts[5], pts[2]])
    bm.faces.new([pts[2], pts[5], pts[3], pts[0]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new('gable')
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('gable', me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat('keyA'))
    return o


def gable_wall_x(y0, y1, x, z0, h):
    """The same on a side wall (the ridge running along y)."""
    x = x - 0.06 if x > 0 else x + 0.06
    bm = bmesh.new()
    t = 0.12
    pts = []
    for dx in (-t / 2, t / 2):
        pts.append(bm.verts.new((x + dx, y0, z0)))
        pts.append(bm.verts.new((x + dx, y1, z0)))
        pts.append(bm.verts.new((x + dx, (y0 + y1) / 2, z0 + h)))
    bm.faces.new([pts[0], pts[1], pts[2]])
    bm.faces.new([pts[5], pts[4], pts[3]])
    bm.faces.new([pts[0], pts[3], pts[4], pts[1]])
    bm.faces.new([pts[1], pts[4], pts[5], pts[2]])
    bm.faces.new([pts[2], pts[5], pts[3], pts[0]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new('gable')
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('gable', me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat('keyA'))
    return o


def chimney(x, y, z0, h):
    box((0.36, 0.36, h), (x, y, z0 + h / 2), 'brick', bev=0.015)
    # Courses picked out, a cap, and two pots.
    for k in range(int(h / 0.18)):
        box((0.38, 0.38, 0.02), (x, y, z0 + 0.12 + k * 0.18), 'brickDark', bev=0)
    box((0.46, 0.46, 0.07), (x, y, z0 + h + 0.035), 'stone', bev=0.01)
    for dx in (-0.08, 0.08):
        cyl(0.05, 0.16, (x + dx, y, z0 + h + 0.15), 'pot', verts=6, r2=0.06)


def walls(x0, x1, y0, y1, z0, h, timber_from=None):
    """Four plastered walls on a stone plinth, corner boards, a string course, and (from `timber_from` up) dark
    timber framing: posts, a rail and braces."""
    w = x1 - x0
    d = y1 - y0
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    box((w + 0.08, d + 0.08, 0.3), (cx, cy, z0 + 0.15), 'stone', bev=0.02)
    for k in range(int(w / 0.3)):
        box((0.26, 0.02, 0.12), (x0 + 0.17 + k * 0.3, y0 - 0.04, z0 + 0.08 + (k % 2) * 0.13), 'stoneDark', bev=0)
    box((w, d, h - 0.3), (cx, cy, z0 + 0.3 + (h - 0.3) / 2), 'keyA', bev=0.015)
    for sx in (x0, x1):
        for sy in (y0, y1):
            box((0.08, 0.08, h - 0.3), (sx, sy, z0 + 0.3 + (h - 0.3) / 2), 'trim', bev=0.01)
    if timber_from is not None:
        zt = z0 + timber_from
        # The string course under the framed storey.
        box((w + 0.06, d + 0.06, 0.06), (cx, cy, zt), 'timber', bev=0.01)
        top = z0 + h
        for face, (fy, n) in {'-y': (y0, 1), '+y': (y1, -1)}.items():
            k = 0
            for x in [x0 + i * (w / 4) for i in range(5)]:
                box((0.06, 0.04, top - zt), (x, fy - n * 0.02, (zt + top) / 2), 'timber', bev=0)
                if 0 < k < 4 and k % 2 == 1:
                    ln = math.hypot(w / 4, top - zt)
                    ang = math.atan2(top - zt, w / 4)
                    box((ln, 0.035, 0.05), (x + w / 8, fy - n * 0.022, (zt + top) / 2), 'timber', rot=(0, -ang, 0), bev=0)
                k += 1
        for face, (fx, n) in {'-x': (x0, 1), '+x': (x1, -1)}.items():
            for y in [y0 + i * (d / 3) for i in range(4)]:
                box((0.04, 0.06, top - zt), (fx - n * 0.02, y, (zt + top) / 2), 'timber', bev=0)


# ─── Cottage A: a two-storey cottage, gable to the train, timbered upstairs, a dormer and two chimneys ────────────────
clear()
W, D, H = 2.6, 2.2, 2.25
x0, x1, y0, y1 = -W / 2, W / 2, -D / 2, D / 2
walls(x0, x1, y0, y1, 0, H, timber_from=1.18)
top = gable_roof(x0, x1, y0, y1, H, 1.15, along='y')
gable_wall_x(y0, y1, x1, H, 1.15 - 0.05)
gable_wall_x(y0, y1, x0, H, 1.15 - 0.05)
# The train side (+x): door, windows either side, two upstairs.
door(x1 + 0.0, 0.25, 0.3, '+x')
window(x1, -0.62, 0.95, '+x')
window(x1, 0.62 + 0.25, 0.95, '+x', w=0.34)
window(x1, -0.5, 1.72, '+x', h=0.4, box_=False)
window(x1, 0.55, 1.72, '+x', h=0.4, box_=False)
window(x1, 0.0, H + 0.45, '+x', w=0.3, h=0.36, shutters=False, box_=False)
# The sides (the camera sees +y and -y in turn as the train passes).
for face, yy in (('+y', y1), ('-y', y0)):
    window(-0.55, yy, 0.95, face)
    window(0.55, yy, 0.95, face, w=0.36)
    window(0.0, yy, 1.72, face, h=0.4, box_=False)
chimney(0.0, y0 + 0.25, H + 0.2, top - H + 0.25)
chimney(x0 + 0.35, y1 - 0.3, H + 0.2, top - H + 0.05)
export('house_cottage_a')
export('house_cottage_a_glass', only={'glass'})

# ─── Cottage B: a long single-storey cottage, ridge along the line, a porch and a dormer ──────────────────────────────
clear()
W, D, H = 2.3, 3.4, 1.65
x0, x1, y0, y1 = -W / 2, W / 2, -D / 2, D / 2
walls(x0, x1, y0, y1, 0, H)
top = gable_roof(x0, x1, y0, y1, H, 1.25, along='y', over=0.22)
gable_wall(x0, x1, y0, H, 1.2, '-y')
gable_wall(x0, x1, y1, H, 1.2, '+y')
door(x1, -0.35, 0.3, '+x', hood=False)
# A timber porch over the door: posts, a little roof.
for dy in (-0.75, 0.05):
    box((0.07, 0.07, 1.25), (x1 + 0.55, -0.35 + dy + 0.35, 0.3 + 0.62), 'timber', bev=0.008)
box((0.75, 1.0, 0.06), (x1 + 0.3, -0.35, 1.6), 'keyB', rot=(0, 0.28, 0), bev=0.01)
box((0.8, 1.0, 0.08), (x1 + 0.35, -0.35, 0.34), 'timber', bev=0.01)
window(x1, 0.75, 0.95, '+x')
window(x1, -1.25, 0.95, '+x', w=0.36)
# A dormer on the train side of the roof.
dx = x1 - 0.55
box((0.5, 0.6, 0.55), (dx, 0.75, H + 0.55), 'keyA', bev=0.01)
box((0.7, 0.75, 0.05), (dx, 0.75, H + 0.88), 'keyB', rot=(0, 0.2, 0), bev=0.01)
window(dx + 0.25, 0.75, H + 0.55, '+x', w=0.28, h=0.32, shutters=False, box_=False)
for face, yy in (('+y', y1), ('-y', y0)):
    window(0.0, yy, 0.95, face)
    window(0.0, yy, H + 0.5, face, w=0.3, h=0.36, shutters=False, box_=False)
chimney(x0 + 0.5, y1 - 0.5, H + 0.3, top - H + 0.1)
chimney(x0 + 0.5, y0 + 0.6, H + 0.3, top - H)
export('house_cottage_b')
export('house_cottage_b_glass', only={'glass'})

# ─── Cottage C: a tall narrow house with a bay window ─────────────────────────────────────────────────────────────────
clear()
W, D, H = 2.0, 2.0, 2.55
x0, x1, y0, y1 = -W / 2, W / 2, -D / 2, D / 2
walls(x0, x1, y0, y1, 0, H)
top = gable_roof(x0, x1, y0, y1, H, 1.25, along='y', over=0.16)
gable_wall_x(y0, y1, x1, H, 1.2)
gable_wall_x(y0, y1, x0, H, 1.2)
# A bay on the train side: three faces of glass on a stone base, under a little lead roof.
box((0.4, 1.0, 0.55), (x1 + 0.2, 0.25, 0.3 + 0.27), 'stone', bev=0.02)
box((0.38, 0.98, 0.62), (x1 + 0.19, 0.25, 0.85 + 0.31), 'keyA', bev=0.01)
window(x1 + 0.38, 0.25, 1.15, '+x', w=0.6, h=0.42, shutters=False, box_=False)
box((0.5, 1.12, 0.07), (x1 + 0.22, 0.25, 1.5), 'lead', rot=(0, 0.3, 0), bev=0.01)
door(x1, -0.62, 0.3, '+x', w=0.42)
window(x1, 0.25, 1.95, '+x', h=0.42, box_=True)
window(x1, -0.55, 1.95, '+x', w=0.3, h=0.42, box_=False)
window(x1, 0.0, H + 0.5, '+x', w=0.28, h=0.34, shutters=False, box_=False)
for face, yy in (('+y', y1), ('-y', y0)):
    window(0.0, yy, 1.05, face)
    window(0.0, yy, 1.95, face, h=0.42, box_=False)
chimney(0.0, y1 - 0.25, H + 0.3, top - H + 0.3)
export('house_cottage_c')
export('house_cottage_c_glass', only={'glass'})

# ─── The boathouse: on piles over the water, plank walls, a boat door and a shingled roof ─────────────────────────────
clear()
W, D, H = 2.8, 3.2, 1.45
x0, x1, y0, y1 = -W / 2, W / 2, -D / 2, D / 2
# Piles and a deck at 0.5 (the water is under it).
for px in (x0 + 0.1, 0, x1 - 0.1):
    for py in (y0 + 0.1, y1 - 0.1):
        cyl(0.07, 1.4, (px, py, -0.2), 'timberDark', verts=8)
box((W + 0.6, D + 0.2, 0.08), (0.3, 0, 0.5), 'deck', bev=0.01)
for k in range(int((D + 0.2) / 0.16)):
    box((W + 0.6, 0.012, 0.012), (0.3, y0 - 0.1 + k * 0.16, 0.545), 'timberDark', bev=0)
# Plank walls (three: the lake side is the open boat door).
for face, yy in (('-y', y0), ('+y', y1)):
    box((W, 0.08, H), (0, yy, 0.54 + H / 2), 'plank', bev=0.008)
    for k in range(int(H / 0.14)):
        box((W + 0.01, 0.1, 0.012), (0, yy, 0.6 + k * 0.14), 'plankDark', bev=0)
    window(0.3, yy, 0.54 + H * 0.58, face, w=0.4, h=0.34, shutters=True, box_=False)
box((0.08, D, H), (x1, 0, 0.54 + H / 2), 'plank', bev=0.008)
for k in range(int(H / 0.14)):
    box((0.1, D + 0.01, 0.012), (x1, 0, 0.6 + k * 0.14), 'plankDark', bev=0)
window(x1, -0.6, 0.54 + H * 0.58, '+x', w=0.4, h=0.34, box_=False)
window(x1, 0.6, 0.54 + H * 0.58, '+x', w=0.4, h=0.34, box_=False)
# The boat door's frame on the lake side and its doors swung open.
box((0.1, 0.1, H), (x0, y0 + 0.05, 0.54 + H / 2), 'trim', bev=0.01)
box((0.1, 0.1, H), (x0, y1 - 0.05, 0.54 + H / 2), 'trim', bev=0.01)
box((0.1, D, 0.18), (x0, 0, 0.54 + H - 0.09), 'trim', bev=0.01)
for s in (-1, 1):
    box((0.7, 0.05, H * 0.8), (x0 - 0.35, s * (D / 2 + 0.03), 0.54 + H * 0.45), 'keyC', bev=0.008)
top = gable_roof(x0, x1, y0, y1, 0.54 + H, 0.95, along='x', over=0.2)
gable_wall(x0, x1, y0, 0.54 + H, 0.9, '-y')
gable_wall(x0, x1, y1, 0.54 + H, 0.9, '+y')
# A lantern over the door on the train side, a rope coil and a lifebuoy.
cyl(0.06, 0.12, (x1 + 0.12, 0, 0.54 + H - 0.2), 'glass', verts=8)
box((0.14, 0.14, 0.03), (x1 + 0.12, 0, 0.54 + H - 0.12), 'iron', bev=0)
bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.045, location=(x1 + 0.05, -1.15, 0.54 + 0.75), rotation=(0, math.pi / 2, 0))
tag(active(), 'buoyRed')
bpy.ops.mesh.primitive_torus_add(major_radius=0.12, minor_radius=0.03, location=(x1 + 0.25, 1.1, 0.6))
tag(active(), 'rope')
export('house_boathouse')
export('house_boathouse_glass', only={'glass'})

# ─── The fishing hut: weatherboarded, a lean-to, nets on a rack, a lantern ────────────────────────────────────────────
clear()
W, D, H = 1.3, 1.7, 1.35
x0, x1, y0, y1 = -W / 2, W / 2, -D / 2, D / 2
box((W + 0.1, D + 0.1, 0.12), (0, 0, 0.06), 'stone', bev=0.015)
box((W, D, H), (0, 0, 0.12 + H / 2), 'plank', bev=0.01)
for k in range(int(H / 0.12)):
    box((W + 0.012, D + 0.012, 0.014), (0, 0, 0.18 + k * 0.12), 'plankDark', bev=0)
for sx in (x0, x1):
    for sy in (y0, y1):
        box((0.06, 0.06, H), (sx, sy, 0.12 + H / 2), 'trim', bev=0.008)
door(x1, -0.3, 0.12, '+x', w=0.42, h=0.88, hood=False)
window(x1, 0.42, 0.12 + H * 0.6, '+x', w=0.3, h=0.3, shutters=False, box_=False)
window(0.0, y1, 0.12 + H * 0.6, '+y', w=0.32, h=0.3, shutters=False, box_=False)
top = gable_roof(x0, x1, y0, y1, 0.12 + H, 0.65, along='y', over=0.14)
gable_wall_x(y0, y1, x1, 0.12 + H, 0.62)
gable_wall_x(y0, y1, x0, 0.12 + H, 0.62)
# A lean-to on the lake side with crates and a net rack.
for py in (y0 + 0.1, y1 - 0.1):
    box((0.05, 0.05, 1.0), (x0 - 0.75, py, 0.5), 'timber', bev=0)
box((0.85, D + 0.1, 0.04), (x0 - 0.4, 0, 1.05), 'keyB', rot=(0, -0.22, 0), bev=0.008)
for k, (px, py) in enumerate(((x0 - 0.35, -0.45), (x0 - 0.55, -0.1), (x0 - 0.35, 0.3))):
    box((0.3, 0.3, 0.24), (px, py, 0.12 + 0.12 + (0.24 if k == 1 else 0)), 'crate', bev=0.01)
# (No net rack on the train side: the hut stands right by the line.)
cyl(0.05, 0.1, (x1 + 0.08, -0.72, 0.12 + H - 0.15), 'glass', verts=8)
chimney(0.0, y0 + 0.25, 0.12 + H + 0.2, top - H - 0.05)
export('house_hut')
export('house_hut_glass', only={'glass'})
