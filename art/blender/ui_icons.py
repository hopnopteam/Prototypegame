"""The UI's 3D icons (gems v2, owner: "shiny and 3D… popped up and with depth… high quality Blender"): every icon in the
shop, on the HUD and in the menu is a small glossy model, rendered in Cycles under one studio light with a soft sky in
its reflections, on a transparent background. scripts/assets/pack_ui_icons.py then outlines each in ink and packs them
into assets/icons/ui3d.webp (the game draws these first, ui/iconImages.ts).

Run with Python 3.11 and the `bpy` module (pip install bpy==5.0.1):
    python3.11 art/blender/ui_icons.py <out dir> [name ...]
"""
import math
import os
import sys

import bpy  # first: bmesh and mathutils come with it
import bmesh
from mathutils import Matrix, Vector

OUT = sys.argv[1] if len(sys.argv) > 1 else 'ui_icons'
ONLY = set(sys.argv[2:])
SIZE = 512
SAMPLES = 48
FONTS = ('/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf', '/usr/share/fonts/opentype/inter/Inter-Bold.otf')

# ── Colours (sRGB hex → linear) ──────────────────────────────────────────────


def lin(hexstr):
    h = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


GEM = '#36C8F4'
GOLD = '#F7BF2A'
GOLD_DEEP = '#E59A12'
NAVY = '#24406E'
RED = '#E8483F'
WHITE = '#F7F4EC'
GREEN = '#4DBA3A'
WOOD = '#B9733A'
PURPLE = '#8E52E6'
PINK = '#F06C9A'
SKIN = '#F2C29A'
STEEL = '#B9C6D6'
CREAM = '#FFF1CF'

_mats = {}


def mat(name, color, rough=0.28, coat=0.7, metal=0.0, glow=0.0, flat=False, spec=0.5):
    key = (name, color, rough, coat, metal, glow, spec)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = lin(color)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    p.inputs['Coat Weight'].default_value = coat
    p.inputs['Coat Roughness'].default_value = 0.06
    p.inputs['Specular IOR Level'].default_value = spec
    if glow > 0:
        p.inputs['Emission Color'].default_value = lin(color)
        p.inputs['Emission Strength'].default_value = glow
    _mats[key] = m
    return m


def gold():
    return mat('gold', GOLD, rough=0.22, coat=0.5, metal=0.85, glow=0.08)


def gem_mat(color=GEM):
    return mat('gem', color, rough=0.04, coat=1.0, glow=0.22)

# ── Scene ────────────────────────────────────────────────────────────────────


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 6
    sc.render.film_transparent = True
    sc.render.resolution_x = SIZE
    sc.render.resolution_y = SIZE
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0.0
    # A soft sky for the reflections: pale blue above, warm below, so glossy faces show a highlight and a floor bounce.
    w = bpy.data.worlds.new('sky')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes['Background']
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = lin('#C9A57E')
    ramp.color_ramp.elements[1].position = 0.75
    ramp.color_ramp.elements[1].color = lin('#EAF4FF')
    mapr = nt.nodes.new('ShaderNodeMapRange')
    mapr.inputs['From Min'].default_value = -1
    mapr.inputs['From Max'].default_value = 1
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    nt.links.new(tc.outputs['Normal'], sep.inputs[0])
    nt.links.new(sep.outputs['Z'], mapr.inputs['Value'])
    nt.links.new(mapr.outputs['Result'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 0.6
    light('key', (-3.2, -4.0, 6.0), 900, 4.0, '#FFF6E8')
    light('fill', (5.0, -3.0, 2.0), 260, 5.0, '#DDEBFF')
    light('rim', (1.5, 5.0, 4.0), 600, 3.0, '#FFFFFF')


def light(name, loc, power, size, color):
    d = bpy.data.lights.new(name, 'AREA')
    d.energy = power
    d.size = size
    d.color = lin(color)[:3]
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def mesh_obj(name, bm, m, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = smooth
    o = bpy.data.objects.new(name, me)
    me.materials.append(m)
    return link(o)


def bevel(o, width=0.05, segments=4, angle=None):
    b = o.modifiers.new('bevel', 'BEVEL')
    b.width = width
    b.segments = segments
    if angle is not None:
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(angle)
    return o


def subsurf(o, levels=2):
    s = o.modifiers.new('sub', 'SUBSURF')
    s.levels = levels
    s.render_levels = levels
    return o


def place(o, loc=(0, 0, 0), rot=(0, 0, 0), scale=None):
    o.location = loc
    o.rotation_euler = [math.radians(a) for a in rot]
    if scale is not None:
        o.scale = scale if isinstance(scale, (tuple, list)) else (scale, scale, scale)
    return o


def box(size, m, loc=(0, 0, 0), rot=(0, 0, 0), bev=0.08, seg=4):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    o = mesh_obj('box', bm, m)
    o.scale = size
    bpy.context.view_layer.update()
    apply_scale(o)
    if bev:
        bevel(o, bev, seg)
    return place(o, loc, rot)


def apply_scale(o):
    o.data.transform(Matrix.Diagonal((*o.scale, 1)))
    o.scale = (1, 1, 1)


def cyl(r, depth, m, loc=(0, 0, 0), rot=(0, 0, 0), verts=48, bev=0.03, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    o = mesh_obj('cyl', bm, m)
    if bev:
        bevel(o, bev, 3, angle=40)
    return place(o, loc, rot)


def sphere(r, m, loc=(0, 0, 0), scale=None, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=r)
    o = mesh_obj('sphere', bm, m)
    return place(o, loc, rot, scale)


def torus(R, r, m, loc=(0, 0, 0), rot=(0, 0, 0), arc=360):
    bm = bmesh.new()
    seg, ring = 64, 16
    verts = []
    for i in range(seg + (0 if arc == 360 else 1)):
        a = math.radians(arc) * i / seg
        row = []
        for j in range(ring):
            b = 2 * math.pi * j / ring
            x = (R + r * math.cos(b)) * math.cos(a)
            y = (R + r * math.cos(b)) * math.sin(a)
            z = r * math.sin(b)
            row.append(bm.verts.new((x, y, z)))
        verts.append(row)
    n = len(verts)
    for i in range(n if arc == 360 else n - 1):
        for j in range(ring):
            a, b = verts[i][j], verts[i][(j + 1) % ring]
            c, d = verts[(i + 1) % n][(j + 1) % ring], verts[(i + 1) % n][j]
            bm.faces.new((a, b, c, d))
    o = mesh_obj('torus', bm, m)
    return place(o, loc, rot)


def extrude_poly(points, depth, m, loc=(0, 0, 0), rot=(0, 0, 0), bev=0.06):
    """A flat outline (x, y) extruded along z, bevelled round its edges."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, -depth / 2)) for x, y in points]
    f = bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=[f])
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    top = [v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top, vec=(0, 0, depth))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o = mesh_obj('poly', bm, m)
    if bev:
        bevel(o, bev, 4, angle=30)
    return place(o, loc, rot)


def text(s, size, depth, m, loc=(0, 0, 0), rot=(0, 0, 0)):
    cu = bpy.data.curves.new('t', 'FONT')
    cu.body = s
    cu.size = size
    cu.extrude = depth
    cu.bevel_depth = depth * 0.3
    cu.bevel_resolution = 3
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    for path in FONTS:
        if os.path.exists(path):
            cu.font = bpy.data.fonts.load(path)
            break
    o = bpy.data.objects.new('t', cu)
    o.data.materials.append(m)
    link(o)
    return place(o, loc, rot)


def gem(scale=1.0, loc=(0, 0, 0), rot=(0, 0, 0), color=GEM):
    """A brilliant-cut gem: an eight-sided crown round a table, a pointed pavilion, flat facets in three tones (a bright
    table, a mid crown, a deep pavilion) so it sparkles instead of reading as one flat colour."""
    bm = bmesh.new()
    n = 8
    girdle = [bm.verts.new((math.cos(2 * math.pi * i / n), math.sin(2 * math.pi * i / n), 0)) for i in range(n)]
    table = [bm.verts.new((0.6 * math.cos(2 * math.pi * (i + 0.5) / n), 0.6 * math.sin(2 * math.pi * (i + 0.5) / n), 0.42)) for i in range(n)]
    tip = bm.verts.new((0, 0, -0.95))
    faces = [(bm.faces.new(table), 0)]
    for i in range(n):
        j = (i + 1) % n
        faces.append((bm.faces.new((girdle[i], girdle[j], table[i])), 1))
        faces.append((bm.faces.new((table[i], girdle[j], table[j])), 1 if i % 2 else 3))
        faces.append((bm.faces.new((girdle[j], girdle[i], tip)), 2 if i % 2 else 4))
    for f, k in faces:
        f.material_index = k
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o = mesh_obj('gem', bm, mat('gem_table', '#58D6F7', rough=0.1, coat=0.35, glow=0.14), smooth=False)
    for m in (mat('gem_crown', '#3CCBF5', rough=0.1, coat=0.35, glow=0.18), mat('gem_pav', '#168EF2', rough=0.1, coat=0.35, glow=0.12),
              mat('gem_crown2', '#68DDFA', rough=0.1, coat=0.35, glow=0.22), mat('gem_pav2', '#1258B8', rough=0.1, coat=0.35, glow=0.1)):
        o.data.materials.append(m)
    bevel(o, 0.012, 1)
    return place(o, loc, rot, scale)


def sparkle(loc, s=0.25):
    pts = []
    for i in range(8):
        a = math.pi / 2 + math.pi * i / 4
        r = s if i % 2 == 0 else s * 0.28
        pts.append((r * math.cos(a), r * math.sin(a)))
    return extrude_poly(pts, 0.05, mat('spark', '#FFE27A', rough=0.1, coat=0, glow=1.6), loc, (90, 0, 0), bev=0.01)

# ── Camera framing ───────────────────────────────────────────────────────────


def frame(pitch=24, yaw=-28, margin=1.08, name='icon'):
    bpy.context.view_layer.update()
    cam_d = bpy.data.cameras.new('cam')
    cam_d.type = 'ORTHO'
    cam = bpy.data.objects.new('cam', cam_d)
    link(cam)
    bpy.context.scene.camera = cam
    p, y = math.radians(pitch), math.radians(yaw)
    direction = Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))
    cam.location = direction * 30
    cam.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted()
    dg = bpy.context.evaluated_depsgraph_get()
    xs, ys = [], []
    for o in bpy.context.scene.objects:
        if o.type not in ('MESH', 'FONT', 'CURVE') or o.hide_render:
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        for v in me.vertices:
            q = inv @ (ev.matrix_world @ v.co)
            xs.append(q.x)
            ys.append(q.y)
        ev.to_mesh_clear()
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    span = max(max(xs) - min(xs), max(ys) - min(ys))
    cam.location = cam.matrix_world @ Vector((cx, cy, 0))
    cam_d.ortho_scale = span * margin
    cam_d.clip_end = 100


def render(name):
    bpy.context.scene.render.filepath = os.path.join(OUT, f'{name}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', name, flush=True)

# ── The icons ────────────────────────────────────────────────────────────────


def pile(n, spread, base_z=0, seed=1):
    """A heap of gems on a golden-angle spiral, the middle higher, each tipped toward the camera so its table shows."""
    import random
    rnd = random.Random(seed)
    for i in range(n):
        a = i * 2.39996 + seed
        r = spread * math.sqrt((i + 0.5) / n)
        z = base_z + 0.3 + (spread - r) * 1.1
        gem(0.4, (r * math.cos(a), r * math.sin(a), z), (rnd.uniform(8, 38), rnd.uniform(-22, 22), rnd.uniform(0, 45)))


def pouch(color, s=1.0, loc=(0, 0, 0)):
    x, y, z = loc
    body = sphere(1.0 * s, mat('velvet', color, rough=0.55, coat=0.25), (x, y, z + 0.95 * s), (1.0, 1.0, 0.92))
    subsurf(body, 1)
    neck = cyl(0.42 * s, 0.5 * s, mat('velvet', color, rough=0.55, coat=0.25), (x, y, z + 1.95 * s), r2=0.62 * s, bev=0.06)
    torus(0.46 * s, 0.09 * s, gold(), (x, y, z + 1.78 * s))
    knot = sphere(0.13 * s, gold(), (x + 0.44 * s, y - 0.18 * s, z + 1.74 * s))
    # Gems peeking out of the mouth.
    gem(0.3 * s, (x - 0.12 * s, y, z + 2.28 * s), (20, -15, 10))
    gem(0.26 * s, (x + 0.2 * s, y + 0.05 * s, z + 2.24 * s), (-25, 20, 30))
    return body, neck, knot


def chest(s=1.0, open_=True, heap=True):
    wood = mat('wood', WOOD, rough=0.42, coat=0.35)
    band = gold()
    box((2.4 * s, 1.5 * s, 1.15 * s), wood, (0, 0, 0.58 * s), bev=0.08)
    for x in (-0.95, 0.95):
        box((0.18 * s, 1.56 * s, 1.2 * s), band, (x * s, 0, 0.6 * s), bev=0.04)
    box((2.46 * s, 1.56 * s, 0.14 * s), band, (0, 0, 1.12 * s), bev=0.03)
    if open_:
        # The lid stands up behind the box, tipped back a little: a wooden slab with a gold rim.
        box((2.4 * s, 0.22 * s, 1.25 * s), wood, (0, 0.86 * s, 1.72 * s), (-14, 0, 0), bev=0.08)
        box((2.48 * s, 0.26 * s, 0.14 * s), band, (0, 0.95 * s, 2.32 * s), (-14, 0, 0), bev=0.04)
        for x in (-0.95, 0.95):
            box((0.18 * s, 0.26 * s, 1.27 * s), band, (x * s, 0.87 * s, 1.72 * s), (-14, 0, 0), bev=0.04)
        if heap:
            for i in range(15):
                a = i * 2.39996
                r = 0.8 * math.sqrt((i + 0.5) / 15)
                gem(0.32 * s, (r * math.cos(a) * 1.3 * s, r * math.sin(a) * 0.62 * s - 0.05 * s, 1.32 * s + (0.8 - r) * 0.55 * s), (18 + math.sin(i) * 20, math.cos(i * 1.7) * 25, i * 25))
    else:
        lid = cyl(0.75 * s, 2.4 * s, wood, (0, 0, 1.15 * s), (0, 90, 0), bev=0.05)
        lid.scale = (1, 1, 0.62)
        box((0.18 * s, 1.56 * s, 0.2 * s), band, (0, 0, 1.6 * s), bev=0.03).scale = (1, 1, 1)
        for x in (-0.95, 0.95):
            cyl(0.78 * s, 0.18 * s, band, (x * s, 0, 1.15 * s), (0, 90, 0), bev=0.03).scale = (1, 1, 0.64)
        box((0.36 * s, 0.14 * s, 0.42 * s), band, (0, -0.8 * s, 1.0 * s), bev=0.05)
    return None




def hemisphere(r, m, loc=(0, 0, 0), sz=1.0):
    """The top half of a sphere (a bell's dome, a crown's velvet cap), flat underneath."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=r)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context='VERTS')
    o = mesh_obj('dome', bm, m)
    return place(o, loc, (0, 0, 0), (1, 1, sz))


def crown(s=1.0, loc=(0, 0, 0)):
    """Owner (1 Dec: the icons "feel AI generated… make them look human made"): a real crown, a gold band with a rim
    top and bottom, five pointed spires each tipped with a pearl, a red velvet cap inside and jewels set in the band."""
    x, y, z = loc
    g = gold()
    cyl(0.95 * s, 0.5 * s, g, (x, y, z + 0.25 * s), bev=0.04, verts=64)
    for zz in (0.02, 0.5):
        torus(0.97 * s, 0.07 * s, g, (x, y, z + zz * s))
    hemisphere(0.86 * s, mat('velvet', '#B3263A', rough=0.55, coat=0.25), (x, y, z + 0.5 * s), 0.6)
    for i in range(5):
        a = 2 * math.pi * i / 5 + math.pi / 2
        r = 0.93 * s
        extrude_poly([(-0.36 * s, 0), (0.36 * s, 0), (0.02 * s, 0.8 * s), (-0.02 * s, 0.8 * s)], 0.1 * s, g,
                     (x + r * math.cos(a), y + r * math.sin(a), z + 0.52 * s), (90, 0, math.degrees(a) + 90), bev=0.035 * s)
        sphere(0.13 * s, mat('pearl', '#FFF7EC', rough=0.15, coat=1), (x + r * math.cos(a), y + r * math.sin(a), z + 1.38 * s))
    for i, c in enumerate((RED, GEM, GREEN, GEM, RED)):
        a = 2 * math.pi * i / 5 + math.pi / 2 + math.pi / 5
        px, py = x + 0.99 * s * math.cos(a), y + 0.99 * s * math.sin(a)
        torus(0.13 * s, 0.035 * s, g, (px, py, z + 0.26 * s), (90, 0, math.degrees(a) + 90))
        sphere(0.11 * s, mat('jewel', c, rough=0.05, coat=1, glow=0.3), (px, py, z + 0.26 * s), (1, 1, 1))


def bill(m_paper, m_print, loc, rz):
    """A banknote: green paper, a paler printed border, a dark medallion in the middle with a gold star."""
    x, y, z = loc
    box((1.95, 1.05, 0.12), m_paper, (x, y, z), (0, 0, rz), bev=0.03)
    box((1.75, 0.85, 0.02), m_print, (x, y, z + 0.065), (0, 0, rz), bev=0.005)
    box((1.6, 0.7, 0.025), m_paper, (x, y, z + 0.075), (0, 0, rz), bev=0.005)
    cyl(0.27, 0.04, mat('medal', '#2F7D2A', rough=0.4, coat=0.5), (x, y, z + 0.09), (0, 0, rz), bev=0.01)
    star_shape(mat('bstar', '#F2C94C', rough=0.3, coat=0.6, metal=0.3), 0.17, (x, y, z + 0.115), (0, 0, rz), depth=0.06)


def bill_stack(n=3, loc=(0, 0, 0)):
    x, y, z = loc
    paper = mat('bill', '#5DC24A', rough=0.45, coat=0.45)
    printed = mat('bill2', '#A8E392', rough=0.45, coat=0.45)
    for i in range(n):
        bill(paper, printed, (x + (i % 2) * 0.07, y + i * 0.05, z + 0.07 + i * 0.15), (i % 3 - 1) * 5)
    box((0.42, 1.12, 0.06), mat('band', CREAM, rough=0.35, coat=0.6), (x + 0.02, y + 0.06, z + n * 0.15 + 0.04), bev=0.02)


def coin(r, loc, rot=(70, 0, 0), label=None, plain=False):
    """A gold coin with a raised rim and an embossed star (or a label)."""
    g = gold()
    cyl(r, r * 0.26, g, loc, rot, bev=r * 0.07, verts=64)
    torus(r * 0.86, r * 0.055, mat('coinrim', GOLD_DEEP, rough=0.25, metal=0.85, coat=0.5), loc, rot)
    if label:
        text(label, r * 1.0, r * 0.06, mat('ink', GOLD_DEEP, rough=0.3, metal=0.6, coat=0.6), loc, rot)
    elif not plain:
        # The star stands proud of the face toward the camera (the face's normal is the cylinder's axis).
        rx = math.radians(rot[0])
        n = (0, -math.sin(rx) * r * 0.14, math.cos(rx) * r * 0.14)
        star_shape(mat('coinstar', GOLD_DEEP, rough=0.22, metal=0.85, coat=0.6), r * 0.48, (loc[0] + n[0], loc[1] + n[1], loc[2] + n[2]), rot, depth=0.12)


def lightning(m, loc=(0, 0, 0), s=1.0, rot=(90, 0, 0)):
    pts = [(-0.15, 1.2), (0.65, 1.2), (0.15, 0.25), (0.6, 0.25), (-0.45, -1.25), (-0.05, -0.15), (-0.5, -0.15)]
    return extrude_poly([(a * s, b * s) for a, b in pts], 0.42 * s, m, loc, rot, bev=0.09 * s)


def star_shape(m, s=1.0, loc=(0, 0, 0), rot=(90, 0, 0), depth=0.4):
    pts = []
    for i in range(10):
        a = math.pi / 2 + math.pi * i / 5
        r = s if i % 2 == 0 else s * 0.46
        pts.append((r * math.cos(a), r * math.sin(a)))
    return extrude_poly(pts, depth * s, m, loc, rot, bev=0.12 * s)


def heart_shape(m, s=1.0, loc=(0, 0, 0), rot=(90, 0, 0)):
    pts = []
    for i in range(48):
        t = 2 * math.pi * i / 48
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x / 16 * s, y / 16 * s))
    return extrude_poly(pts, 0.5 * s, m, loc, rot, bev=0.16 * s)


ICONS = {}


def icon(name, **kw):
    def wrap(fn):
        ICONS[name] = (fn, kw)
        return fn
    return wrap


@icon('gem', pitch=18, yaw=-10)
def _gem():
    gem(1.0, rot=(0, 0, 22.5))


@icon('pack_200', pitch=20, yaw=-15, margin=1.25)
def _p200():
    gem(1.0, rot=(-8, 10, 22.5))
    sparkle((0.95, -0.6, 0.75), 0.32)


@icon('pack_600', pitch=22, yaw=-15, margin=1.12)
def _p600():
    gem(0.66, (-1.15, 0.3, 0.0), (30, -24, 10))
    gem(0.66, (1.15, 0.3, 0.0), (30, 24, 30))
    gem(0.85, (0, -0.5, 0.75), (26, 0, 22.5))
    sparkle((1.3, -0.7, 1.2), 0.28)


@icon('pack_950', pitch=26, yaw=-15)
def _p950():
    pile(11, 0.8, seed=2)
    sparkle((0.95, -0.6, 1.3), 0.3)


@icon('pack_1400', pitch=18, yaw=-18)
def _p1400():
    pouch(PURPLE, 1.0)
    gem(0.4, (-1.0, -0.65, 0.25), (10, 25, 10))
    gem(0.36, (1.05, -0.55, 0.22), (-15, -20, 35))


@icon('pack_3200', pitch=20, yaw=-18)
def _p3200():
    pouch(PURPLE, 1.0, (0.35, 0.2, 0))
    pile(7, 0.95, seed=3)
    for o in list(bpy.context.scene.objects):
        pass
    gem(0.42, (-1.35, -0.4, 0.3), (10, 25, 10))


@icon('pack_5500', pitch=24, yaw=-24)
def _p5500():
    wood = mat('crate', '#C98A4B', rough=0.45, coat=0.35)
    dark = mat('crate2', '#9A5F2C', rough=0.5, coat=0.3)
    box((2.6, 1.8, 1.25), wood, (0, 0, 0.62), bev=0.06)
    for zz in (0.25, 0.62, 0.99):
        box((2.64, 1.84, 0.08), dark, (0, 0, zz), bev=0.02)
    for x in (-1.2, 1.2):
        box((0.16, 1.86, 1.3), dark, (x, 0, 0.64), bev=0.03)
    for i in range(16):
        a = i * 2.39996
        r = math.sqrt((i + 0.5) / 16)
        gem(0.36, (r * math.cos(a) * 1.05, r * math.sin(a) * 0.7, 1.45 + (1 - r) * 0.45), (math.sin(i) * 40, math.cos(i * 1.7) * 40, i * 25))


@icon('pack_9500', pitch=24, yaw=-24)
def _p9500():
    chest(1.0, open_=True)
    gem(0.4, (-1.45, -0.9, 0.25), (10, 25, 10))
    gem(0.36, (1.5, -0.85, 0.22), (-15, -20, 35))
    sparkle((1.4, -0.8, 2.3), 0.34)


@icon('pack_20000', pitch=24, yaw=-24)
def _p20000():
    chest(1.0, open_=True)
    crown(0.55, (0.05, -0.05, 1.95))
    for i, (x, yy) in enumerate(((-1.6, -0.9), (1.6, -0.85), (-1.15, -1.25), (1.2, -1.25), (0, -1.35))):
        gem(0.42 - (i % 2) * 0.05, (x, yy, 0.25), (i * 17 - 20, 25 - i * 11, i * 40))
    sparkle((1.5, -0.8, 2.6), 0.36)
    sparkle((-1.5, -0.6, 2.2), 0.26)


@icon('bag', pitch=16, yaw=-22)
def _bag():
    pink = mat('bag', PINK, rough=0.35, coat=0.8)
    box((1.9, 1.0, 1.85), pink, (0, 0, 0.93), bev=0.14)
    box((1.94, 1.04, 0.22), mat('bagtop', '#D84F83', rough=0.35, coat=0.8), (0, 0, 1.75), bev=0.06)
    for x in (-0.48, 0.48):
        torus(0.32, 0.075, gold(), (x, 0, 1.9), (90, 0, 0), arc=180)
    gem(0.4, (0, -0.55, 0.95), (90, 0, 22.5))


@icon('cash', pitch=30, yaw=-20)
def _cash():
    bill_stack(3)
    coin(0.46, (1.0, -0.6, 0.48), (70, 0, 18))


@icon('person', pitch=24, yaw=-22)
def _person():
    """Busy staff: the brass service bell on the desk, a walnut base, a polished dome and its plunger (owner, 1 Dec:
    the little bellhop figure read as AI-made)."""
    wood = mat('base', '#7A4424', rough=0.38, coat=0.55)
    cyl(1.28, 0.34, wood, (0, 0, 0.17), bev=0.1, verts=64)
    for i in range(10):
        a = 2 * math.pi * i / 10
        sphere(0.045, gold(), (1.16 * math.cos(a), 1.16 * math.sin(a), 0.35))
    torus(0.98, 0.07, gold(), (0, 0, 0.36))
    hemisphere(0.97, gold(), (0, 0, 0.36), 0.78)
    cyl(0.09, 0.32, gold(), (0, 0, 1.2), bev=0.02)
    sphere(0.2, gold(), (0, 0, 1.4), (1, 1, 0.75))

@icon('skate', pitch=16, yaw=-58)
def _skate():
    """Roller skates: a pink boot with a white cuff and crossed laces, a rounded toe with its stop, four wheels on gold hubs."""
    pink = mat('skate', PINK, rough=0.32, coat=0.75)
    white = mat('cuff', WHITE, rough=0.4, coat=0.5)
    box((1.6, 0.95, 0.5), pink, (0.1, 0, 0.72), bev=0.2)
    sphere(1.0, pink, (0.85, 0, 0.75), (0.45, 0.47, 0.3))
    box((0.95, 0.9, 1.3), pink, (-0.38, 0, 1.3), bev=0.26)
    box((1.02, 0.96, 0.2), white, (-0.38, 0, 1.98), bev=0.08)
    for i in range(4):
        z = 1.0 + i * 0.22
        box((0.06, 0.62, 0.06), white, (0.06, -0.02, z), (0, 0, 35), bev=0.02)
        box((0.06, 0.62, 0.06), white, (0.06, 0.02, z), (0, 0, -35), bev=0.02)
    box((2.05, 1.0, 0.14), mat('sole', '#F4F1EA', rough=0.4, coat=0.4), (0.1, 0, 0.42), bev=0.05)
    sphere(0.2, mat('stop', '#E0A23A', rough=0.4, coat=0.4), (1.2, 0, 0.32), (1, 1, 0.8))
    for x in (-0.62, 0.72):
        for yy in (-0.46, 0.46):
            cyl(0.27, 0.2, mat('wheel', WHITE, rough=0.3, coat=0.7), (x, yy, 0.17), (90, 0, 0), bev=0.07)
            cyl(0.12, 0.24, gold(), (x, yy, 0.17), (90, 0, 0), bev=0.03)

@icon('box', pitch=26, yaw=-28)
def _box():
    card = mat('card', '#D59A5A', rough=0.48, coat=0.35)
    box((1.8, 1.5, 1.3), card, (0, 0, 0.65), bev=0.07)
    box((0.36, 1.54, 0.05), mat('tape', '#F2DDB0', rough=0.35, coat=0.5), (0, 0, 1.31), bev=0.01)
    box((0.36, 0.05, 0.5), mat('tape', '#F2DDB0', rough=0.35, coat=0.5), (0, -0.765, 1.06), bev=0.01)


@icon('double', pitch=8, yaw=-12)
def _double():
    coin(1.0, (0, 0, 0), (82, 0, 0), plain=True)
    text('×2', 1.05, 0.1, mat('x2', '#C2361E', rough=0.25, coat=0.8), (0, -0.2, -0.04), (82, 0, 0))


@icon('crown', pitch=18, yaw=-12)
def _crown():
    crown(1.0)


@icon('flag', pitch=10, yaw=-18)
def _flag():
    cyl(0.1, 2.8, gold(), (-0.8, 0, 1.4), bev=0.03)
    sphere(0.16, gold(), (-0.8, 0, 2.86))
    pts = [(0, 0), (1.9, -0.25), (2.1, -0.6), (0, -1.15)]
    extrude_poly(pts, 0.18, mat('pennant', RED, rough=0.3, coat=0.8), (-0.78, 0, 2.62), (90, 0, 0), bev=0.04)
    cyl(0.45, 0.12, mat('base', NAVY, rough=0.35, coat=0.6), (-0.8, 0, 0.06), bev=0.04)


@icon('zzz', pitch=6, yaw=-8)
def _zzz():
    """The night shift: a crescent moon (a disc with a second disc cut out of it) and two Zs."""
    moon = mat('moon', '#FFD86A', rough=0.3, coat=0.7, glow=0.15)
    disc = cyl(1.0, 0.42, moon, (-0.25, 0, 0), (90, 0, 0), bev=0)
    cut = cyl(0.84, 1.0, moon, (0.2, 0, 0.32), (90, 0, 0), bev=0)
    cut.hide_render = True
    boo = disc.modifiers.new('cut', 'BOOLEAN')
    boo.operation = 'DIFFERENCE'
    boo.object = cut
    bevel(disc, 0.08, 4, angle=30)
    zm = mat('z', '#7FA8FF', rough=0.3, coat=0.7)
    text('Z', 0.85, 0.1, zm, (0.75, -0.1, 0.45), (90, 0, 0))
    text('z', 0.55, 0.08, zm, (1.3, -0.1, 1.05), (90, 0, 0))


@icon('bolt', pitch=8, yaw=-14)
def _bolt():
    lightning(mat('bolt', '#FFD22E', rough=0.22, coat=0.9, glow=0.12))


@icon('conductor', pitch=40, yaw=-14)
def _cap():
    navy = mat('cap', NAVY, rough=0.62, coat=0.0, spec=0.1)
    crownp = cyl(0.95, 0.75, navy, (0, 0, 0.6), r2=1.05, bev=0.12)
    cyl(0.97, 0.22, mat('band', RED, rough=0.3, coat=0.8), (0, 0, 0.33), bev=0.04)
    peak = sphere(0.9, mat('peak', '#1B2338', rough=0.2, coat=1), (0, -0.62, 0.22), (1.0, 0.75, 0.16))
    badge = sphere(0.2, gold(), (0, -0.92, 0.55), (1, 0.45, 1))


@icon('ad', pitch=6, yaw=-14)
def _ad():
    box((2.0, 0.55, 1.5), mat('adbox', '#FFC93C', rough=0.25, coat=0.9), (0, 0, 0), bev=0.26)
    extrude_poly([(-0.32, 0.42), (0.48, 0), (-0.32, -0.42)], 0.16, mat('play', '#2A3B66', rough=0.3, coat=0.6), (0.04, -0.3, 0), (90, 0, 0), bev=0.07)


@icon('clock', pitch=10, yaw=-12)
def _clock():
    cyl(1.0, 0.4, gold(), (0, 0, 0), (90, 0, 0), bev=0.1)
    cyl(0.84, 0.1, mat('face', WHITE, rough=0.35, coat=0.6), (0, -0.2, 0), (90, 0, 0), bev=0.03)
    cyl(0.2, 0.3, gold(), (0, 0, 1.12), bev=0.04)
    cyl(0.32, 0.14, gold(), (0, 0, 1.3), bev=0.04)
    hand = mat('hand', NAVY, rough=0.3, coat=0.5)
    box((0.09, 0.06, 0.6), hand, (0, -0.28, 0.27), bev=0.02)
    box((0.45, 0.06, 0.09), hand, (0.2, -0.28, 0), bev=0.02)
    sphere(0.08, mat('pin', RED, rough=0.2), (0, -0.3, 0))


@icon('ticket', pitch=12, yaw=-20)
def _ticket():
    w, hgt = 1.6, 0.95
    pts = [(-w, hgt), (w, hgt), (w, 0.2)]
    for i in range(1, 12):
        a = math.radians(90 + 180 * i / 12)
        pts.append((w + 0.2 * math.cos(a), 0.2 * math.sin(a)))
    pts += [(w, -0.2), (w, -hgt), (-w, -hgt), (-w, -0.2)]
    for i in range(1, 12):
        a = math.radians(-90 + 180 * i / 12)
        pts.append((-w + 0.2 * math.cos(a), 0.2 * math.sin(a)))
    pts.append((-w, 0.2))
    extrude_poly(pts, 0.2, mat('ticket', '#FFCF45', rough=0.3, coat=0.8), (0, 0, 0), (90, 0, -8), bev=0.07)
    star_shape(mat('tstar', RED, rough=0.25, coat=0.8), 0.48, (-0.2, -0.16, 0.0), (90, 0, -8), depth=0.25)


@icon('shoe', pitch=14, yaw=-18)
def _shoe():
    """Quick feet: a red running shoe with a thick white sole, a toe cap, white laces, a gold stripe and a little white
    wing at the heel (owner, 1 Dec: it should read as speed at a glance)."""
    red = mat('shoe', '#E8483F', rough=0.3, coat=0.8)
    white = mat('sole', '#F7F4EC', rough=0.38, coat=0.5)
    box((2.4, 0.9, 0.34), white, (0.1, 0, 0.17), bev=0.16)
    box((1.15, 0.82, 1.3), red, (-0.5, 0, 0.92), bev=0.4)
    sphere(1.0, mat('opening', '#4A1A14', rough=0.5), (-0.55, 0, 1.52), (0.42, 0.3, 0.08))
    box((1.1, 0.8, 0.55), red, (0.15, 0, 0.72), (0, -24, 0), bev=0.25)
    sphere(1.0, red, (0.45, 0, 0.5), (0.95, 0.41, 0.42))
    sphere(1.0, white, (0.95, 0, 0.38), (0.42, 0.405, 0.27))
    for i in range(3):
        box((0.12, 0.86, 0.1), white, (-0.05 + i * 0.27, 0, 1.18 - i * 0.13), (0, -24, 0), bev=0.04)
    box((1.5, 0.05, 0.16), gold(), (-0.15, -0.42, 0.55), (0, -14, 0), bev=0.05)
    box((0.18, 0.5, 0.42), white, (-1.08, 0, 1.38), bev=0.07)
    wing = mat('wing', '#FFFFFF', rough=0.35, coat=0.6)
    for k, (dz, ln) in enumerate(((0.25, 1.0), (0.0, 0.85), (-0.25, 0.7))):
        extrude_poly([(0, -0.12), (ln, 0.02), (ln * 0.9, 0.16), (0, 0.12)], 0.08, wing, (-1.05, -0.46, 1.15 + dz), (90, 0, 160 - k * 6), bev=0.03)

@icon('chest', pitch=20, yaw=-24)
def _chest():
    """A treasure chest: planked wood, gold corner brackets and bands, rivets and a keyhole plate."""
    chest(1.0, open_=False)
    plank = mat('groove', '#7A4A24', rough=0.5, coat=0.2)
    for zz in (0.32, 0.7):
        box((2.3, 0.02, 0.035), plank, (0, -0.76, zz), bev=0.005)
    for x in (-1.21, 1.21):
        for zz in (0.06, 1.08):
            box((0.24, 1.6, 0.24), gold(), (x * 0.97, 0, zz), bev=0.05)
    for x in (-0.95, 0.95):
        for zz in (0.25, 0.55, 0.85):
            sphere(0.045, mat('rivet', GOLD_DEEP, rough=0.25, metal=0.85, coat=0.4), (x, -0.79, zz))
    box((0.46, 0.08, 0.56), gold(), (0, -0.8, 0.92), bev=0.05)
    cyl(0.07, 0.1, mat('keyhole', '#3A2410', rough=0.5), (0, -0.85, 0.98), (90, 0, 0), bev=0)
    box((0.06, 0.1, 0.16), mat('keyhole', '#3A2410', rough=0.5), (0, -0.85, 0.86), bev=0)


@icon('star', pitch=8, yaw=-12)
def _star():
    star_shape(mat('star', '#FFC92E', rough=0.22, coat=0.9, glow=0.1), 1.2)


@icon('heart', pitch=8, yaw=-12)
def _heart():
    heart_shape(mat('heart', '#F04A63', rough=0.2, coat=0.9, glow=0.08), 1.1)


@icon('trophy', pitch=14, yaw=-12)
def _trophy():
    g = gold()
    cup = cyl(0.95, 1.2, g, (0, 0, 1.6), r2=0.45, verts=48, bev=0.08)
    cup.rotation_euler = (math.radians(180), 0, 0)
    for x in (-1.0, 1.0):
        torus(0.42, 0.1, g, (x, 0, 1.75), (90, 0, 0), arc=360)
    cyl(0.14, 0.55, g, (0, 0, 0.82), bev=0.03)
    box((1.3, 0.9, 0.5), mat('plinth', '#6B3E22', rough=0.3, coat=0.8), (0, 0, 0.3), bev=0.08)
    star_shape(mat('tstar', '#FFFFFF', rough=0.2, coat=0.8), 0.32, (0, -0.86, 1.62), (98, 0, 0), depth=0.2)


@icon('calendar', pitch=10, yaw=-16)
def _calendar():
    """The daily calendar: a red header, a spiral of gold rings, a white page with the day and a row of little dates."""
    box((1.9, 0.3, 1.7), mat('page', WHITE, rough=0.4, coat=0.5), (0, 0, 0), bev=0.12)
    box((1.92, 0.34, 0.5), mat('top', RED, rough=0.3, coat=0.8), (0, 0, 0.7), bev=0.12)
    for i in range(6):
        torus(0.11, 0.035, gold(), (-0.7 + i * 0.28, 0, 0.98), (0, 90, 90))
    text('7', 0.85, 0.06, mat('num', NAVY, rough=0.3, coat=0.5), (0, -0.19, -0.05), (90, 0, 0))
    for i in range(5):
        box((0.18, 0.03, 0.12), mat('date', '#C9D3E2', rough=0.4), (-0.6 + i * 0.3, -0.17, -0.62), bev=0.01)

@icon('gear', pitch=14, yaw=-16)
def _gear():
    pts = []
    teeth = 8
    for i in range(teeth * 4):
        a = 2 * math.pi * i / (teeth * 4)
        r = 1.05 if (i % 4) in (1, 2) else 0.8
        pts.append((r * math.cos(a), r * math.sin(a)))
    extrude_poly(pts, 0.42, mat('steel', STEEL, rough=0.22, coat=0.6, metal=0.7), (0, 0, 0), (90, 0, 0), bev=0.06)
    cyl(0.32, 0.5, mat('hub', NAVY, rough=0.3, coat=0.6), (0, 0, 0), (90, 0, 0), bev=0.06)


@icon('album', pitch=12, yaw=-24)
def _album():
    """The postcard album: a green book standing up, its cream pages showing, a stamp on its cover."""
    box((1.55, 0.42, 2.0), mat('cover', '#3E7C59', rough=0.32, coat=0.75), (0, 0, 1.0), bev=0.1)
    box((1.42, 0.34, 1.86), mat('pages', CREAM, rough=0.5, coat=0.2), (0.1, 0.0, 1.0), bev=0.03)
    box((0.9, 0.06, 1.1), mat('stamp', '#FFF8E8', rough=0.4, coat=0.4), (0.0, -0.24, 1.05), (0, 4, 0), bev=0.02)
    box((0.7, 0.07, 0.55), mat('sky', '#6FB8EC', rough=0.35, coat=0.5), (0.0, -0.25, 1.22), (0, 4, 0), bev=0.02)
    box((0.7, 0.07, 0.32), mat('hill', '#6CC255', rough=0.35, coat=0.5), (0.0, -0.25, 0.8), (0, 4, 0), bev=0.02)
    for x, z in ((-0.68, 1.92), (0.68, 1.92), (-0.68, 0.08), (0.68, 0.08)):
        sphere(0.11, gold(), (x, -0.22, z))


@icon('paint', pitch=22, yaw=-22)
def _paint():
    can = cyl(0.75, 1.2, mat('tin', STEEL, rough=0.25, coat=0.5, metal=0.7), (0, 0, 0.6), bev=0.05)
    cyl(0.68, 0.06, mat('paint', '#3A7BEA', rough=0.15, coat=1), (0, 0, 1.22), bev=0.02)
    cyl(0.77, 0.5, mat('label', RED, rough=0.3, coat=0.7), (0, 0, 0.6), bev=0.02)
    torus(0.78, 0.06, mat('handle', '#6C7A8C', rough=0.3, metal=0.8), (0, 0, 1.22), (90, 0, 0), arc=180)
    brush = box((0.22, 0.22, 1.5), mat('brush', WOOD, rough=0.4, coat=0.6), (0.45, 0.1, 1.55), (0, 30, 0), bev=0.08)
    box((0.3, 0.3, 0.4), mat('bristle', '#3A7BEA', rough=0.2, coat=1), (0.1, 0.1, 1.0), (0, 30, 0), bev=0.1)


@icon('carriage', pitch=16, yaw=-30)
def _carriage():
    """The mail carriage: a red coach with a rounded navy roof, framed lit windows, a gold stripe, a door and bogies."""
    red = mat('coach', '#D8453C', rough=0.3, coat=0.8)
    box((2.7, 1.2, 1.05), red, (0, 0, 0.98), bev=0.1)
    roof = cyl(0.7, 2.8, mat('roof', NAVY, rough=0.32, coat=0.7), (0, 0, 1.45), (0, 90, 0), bev=0.05)
    roof.scale = (0.55, 0.92, 1)
    box((2.74, 1.24, 0.07), gold(), (0, 0, 0.66), bev=0.02)
    frame_m = mat('frame', CREAM, rough=0.35, coat=0.6)
    for x in (-0.85, -0.3, 0.6):
        box((0.42, 0.06, 0.42), frame_m, (x, -0.6, 1.12), bev=0.03)
        box((0.32, 0.07, 0.32), mat('win', '#FFE9A8', rough=0.2, coat=0.6, glow=0.7), (x, -0.62, 1.12), bev=0.02)
    box((0.36, 0.06, 0.78), mat('door', '#B8392F', rough=0.3, coat=0.7), (1.08, -0.6, 0.98), bev=0.03)
    sphere(0.04, gold(), (0.96, -0.65, 0.95))
    box((2.3, 0.8, 0.14), mat('frame2', '#2A3550', rough=0.35, coat=0.5), (0, 0, 0.42), bev=0.03)
    for x in (-0.85, 0.85):
        for yy in (-0.48, 0.48):
            cyl(0.27, 0.16, mat('wheel', '#2A3550', rough=0.3, coat=0.6), (x, yy, 0.27), (90, 0, 0), bev=0.04)
            cyl(0.1, 0.18, gold(), (x, yy, 0.27), (90, 0, 0), bev=0.02)

@icon('quest', pitch=12, yaw=-16)
def _quest():
    box((1.5, 0.2, 1.95), mat('board', WOOD, rough=0.4, coat=0.6), (0, 0, 0), bev=0.08)
    box((1.25, 0.1, 1.6), mat('sheet', WHITE, rough=0.45, coat=0.3), (0, -0.12, -0.08), bev=0.02)
    box((0.7, 0.2, 0.28), mat('clip', STEEL, rough=0.25, coat=0.5, metal=0.7), (0, -0.08, 0.95), bev=0.06)
    tick = mat('tick', GREEN, rough=0.3, coat=0.8)
    for i in range(3):
        extrude_poly([(-0.2, 0.0), (-0.12, -0.08), (0.0, 0.05), (0.18, -0.15), (0.25, -0.08), (0.0, 0.2)], 0.05, tick, (-0.32, -0.19, 0.45 - i * 0.45), (90, 0, 0), bev=0.015)
        box((0.6, 0.05, 0.08), mat('line', '#9DB0C8', rough=0.4), (0.25, -0.18, 0.47 - i * 0.45), bev=0.02)


@icon('check', pitch=6, yaw=-12)
def _check():
    extrude_poly([(-1.0, 0.1), (-0.6, 0.5), (-0.25, 0.12), (0.75, 1.0), (1.1, 0.62), (-0.25, -0.75)], 0.45, mat('ok', GREEN, rough=0.22, coat=0.9), (0, 0, 0), (90, 0, 0), bev=0.12)


@icon('lock', pitch=10, yaw=-14)
def _lock():
    box((1.5, 0.7, 1.15), gold(), (0, 0, 0), bev=0.14)
    torus(0.48, 0.13, mat('shackle', STEEL, rough=0.2, metal=0.8, coat=0.5), (0, 0, 0.6), (90, 0, 0), arc=180)
    cyl(0.14, 0.2, mat('hole', '#4A3208', rough=0.4), (0, -0.33, 0.05), (90, 0, 0), bev=0.02)


@icon('megaphone', pitch=10, yaw=-25)
def _mega():
    """Advertising: a red megaphone with a white rim and throat, a navy grip with its trigger."""
    cyl(0.25, 1.6, mat('horn', RED, rough=0.3, coat=0.8), (0, 0, 0), (0, 90, 0), r2=0.85, bev=0.05)
    torus(0.86, 0.08, mat('rim', WHITE, rough=0.3, coat=0.7), (0.8, 0, 0), (0, 90, 0))
    cyl(0.7, 0.05, mat('throat', '#5A1A16', rough=0.5), (0.79, 0, 0), (0, 90, 0), bev=0)
    cyl(0.29, 0.25, mat('mouth', NAVY, rough=0.3, coat=0.6), (-0.85, 0, 0), (0, 90, 0), bev=0.05)
    cyl(0.16, 0.6, mat('handle', NAVY, rough=0.3), (-0.4, 0, -0.45), bev=0.06)
    box((0.12, 0.1, 0.22), mat('trigger', '#FFC93C', rough=0.3, coat=0.7), (-0.25, 0, -0.3), bev=0.03)


def build(name):
    fn, kw = ICONS[name]
    reset()
    fn()
    frame(**kw)
    render(name)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for n in ICONS:
        if ONLY and n not in ONLY:
            continue
        build(n)
