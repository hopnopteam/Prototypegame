"""Store art, step 2 (session 87): the game's own figures, exported posed by scripts/store-characters.mjs, rendered big
in Cycles for the Google Play screenshots: a soft key light, two strong rim lights so the silhouette pops off any
backdrop, a glossy painted-toy finish, transparent background.

Usage: python3.11 art/blender/store_characters.py <dir with NAME.json> [names,comma,separated]
Writes <dir>/NAME.png (1200x1600, RGBA).
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

src = sys.argv[1]
only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
# Each figure turned a little toward the camera's left or right (degrees) so it reads in three-quarter view; the
# compose step mirrors nothing, so the turn is chosen per corner the figure stands in.
TURN = {
    'conductor': -22, 'attendant': 24, 'barista': -24, 'chef': 24, 'bartender': -22,
    'projectionist': 24, 'royal': -20, 'porter': 22, 'surfer': -26, 'lifeguard': 22,
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    preview = os.environ.get('PREVIEW') == '1'
    scene.cycles.samples = 24 if preview else 128
    scene.cycles.use_denoising = True
    scene.cycles.device = 'CPU'
    scene.render.film_transparent = True
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 1600
    scene.render.resolution_percentage = 30 if preview else 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = 0.35
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.62, 0.66, 0.78, 1)
    bg.inputs[1].default_value = 0.55
    return scene


def material():
    m = bpy.data.materials.new('toy')
    m.use_nodes = True
    nodes = m.node_tree.nodes
    bsdf = nodes['Principled BSDF']
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    # A touch more saturation than the game's palette: store art reads best a little richer.
    hsv = nodes.new('ShaderNodeHueSaturation')
    hsv.inputs['Saturation'].default_value = 1.12
    hsv.inputs['Value'].default_value = 1.02
    m.node_tree.links.new(attr.outputs['Color'], hsv.inputs['Color'])
    m.node_tree.links.new(hsv.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.42
    bsdf.inputs['Coat Weight'].default_value = 0.25
    bsdf.inputs['Coat Roughness'].default_value = 0.25
    bsdf.inputs['Sheen Weight'].default_value = 0.15
    return m


def load(name, mat):
    data = json.load(open(os.path.join(src, name + '.json')))
    objs = []
    for i, part in enumerate(data):
        p = part['position']
        # three.js is y-up looking down -z; Blender is z-up: (x, y, z) -> (x, -z, y).
        verts = [(p[k], -p[k + 2], p[k + 1]) for k in range(0, len(p), 3)]
        idx = part['index'] or list(range(len(verts)))
        faces = [(idx[k], idx[k + 1], idx[k + 2]) for k in range(0, len(idx) - 2, 3)]
        mesh = bpy.data.meshes.new(f'{name}_{i}')
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        col = part['color']
        if col:
            layer = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
            for v in range(len(verts)):
                layer.data[v].color = (col[v * 3], col[v * 3 + 1], col[v * 3 + 2], 1)
        # The blob shadow under the feet is a flat disc on the floor: not part of the figure.
        zs = [v[2] for v in verts]
        if max(zs) - min(zs) < 0.03 and max(zs) < 0.05:
            bpy.data.meshes.remove(mesh)
            continue
        obj = bpy.data.objects.new(f'{name}_{i}', mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(mat)
        objs.append(obj)
    for o in objs:
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
    bpy.ops.object.shade_auto_smooth(angle=math.radians(50))
    return objs


def bounds(objs):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    return lo, hi


def area(name, loc, energy, size, color, target):
    light = bpy.data.lights.new(name, 'AREA')
    light.energy = energy
    light.size = size
    light.color = color
    obj = bpy.data.objects.new(name, light)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    direction = Vector(target) - Vector(loc)
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


def render(name):
    scene = reset()
    mat = material()
    objs = load(name, mat)
    # Turn the whole figure about its own centre.
    lo, hi = bounds(objs)
    centre = (lo + hi) / 2
    pivot = bpy.data.objects.new('pivot', None)
    bpy.context.collection.objects.link(pivot)
    pivot.location = (centre.x, centre.y, 0)
    for o in objs:
        o.parent = pivot
        o.matrix_parent_inverse = pivot.matrix_world.inverted()
    pivot.rotation_euler = (0, 0, math.radians(TURN.get(name, 0)))
    bpy.context.view_layer.update()
    lo, hi = bounds(objs)
    centre = (lo + hi) / 2
    h = hi.z - lo.z
    w = max(hi.x - lo.x, hi.y - lo.y)
    # A slightly low, heroic camera, a long lens so the toy proportions are not distorted.
    cam_data = bpy.data.cameras.new('cam')
    cam_data.lens = 85
    cam = bpy.data.objects.new('cam', cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    span = max(h * 1.08, w * 1.08 * 1600 / 1200)
    dist = span * 85 / 36 * 1.0  # sensor 36 mm wide; portrait frame, so fit the height to the sensor width
    look = Vector((centre.x, centre.y, lo.z + h * 0.5))
    cam.location = look + Vector((0, -dist, h * 0.08))
    cam.rotation_euler = (look - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam_data.sensor_fit = 'VERTICAL'
    cam_data.sensor_height = 36
    t = (look.x, look.y, look.z)
    # Key: big and warm, front left and above. Fill: cool and soft from the front right. Two rims behind.
    area('key', (look.x - 2.2 * h, look.y - 2.6 * h, look.z + 2.4 * h), 900 * h * h, 2.2 * h, (1.0, 0.93, 0.84), t)
    area('fill', (look.x + 2.6 * h, look.y - 2.2 * h, look.z + 0.4 * h), 260 * h * h, 3.0 * h, (0.82, 0.88, 1.0), t)
    area('rimL', (look.x - 1.8 * h, look.y + 2.0 * h, look.z + 1.4 * h), 1300 * h * h, 1.0 * h, (1.0, 0.86, 0.62), t)
    area('rimR', (look.x + 1.8 * h, look.y + 2.0 * h, look.z + 1.0 * h), 1100 * h * h, 1.0 * h, (0.70, 0.82, 1.0), t)
    scene.render.filepath = os.path.join(src, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', name)


names = [f[:-5] for f in sorted(os.listdir(src)) if f.endswith('.json')]
for n in names:
    if only and n not in only:
        continue
    render(n)
