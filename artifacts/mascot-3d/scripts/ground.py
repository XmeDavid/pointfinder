"""A soft contact shadow for cut-outs that stand on a page instead of in a set.

    from ground import ground
    ground(stage)                 # anywhere in the scene function

Stage.render then takes a second, small picture: everything lit from straight above by one big lamp, visible only through the
shadow it throws, and lays that under the cut-out. The studio lights throw long hard shadows, which look wrong on a flat page.
"""
import pathlib
import bpy
import numpy as np
from mathutils import Vector

INK = (.035, .09, .06)


def ground(stage, z=0., reach=60., strength=.55, spread=16., height=40.):
    """Raise the lamp for a tall group: the shadow then spreads less. Size and power follow, so softness stays the same."""
    k = height / 40
    stage.ground = dict(z=z, reach=reach, strength=strength, spread=spread * k, height=height, power=40000 * k * k)


def pixels(path, size=None):
    im = bpy.data.images.load(str(path))
    im.colorspace_settings.name = 'Non-Color'
    if size:
        im.scale(*size)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)


def lay(stage, out):
    """Render the shadow and put it under the picture at `out`."""
    g, sc = stage.ground, stage.scene
    s = g['reach'] / 2
    me = bpy.data.meshes.new('Ground')
    me.from_pydata([(-s, -s, g['z']), (s, -s, g['z']), (s, s, g['z']), (-s, s, g['z'])], [], [(0, 1, 2, 3)])
    floor = bpy.data.objects.new('Ground', me)
    sc.collection.objects.link(floor)
    floor.is_shadow_catcher = True
    for o in sc.objects:
        if o.type == 'LIGHT':
            o.hide_render = True
        elif o is not floor:
            o.visible_camera = False
    lamp = bpy.data.lights.new('Overhead', 'AREA')
    lamp.shape, lamp.size, lamp.energy = 'DISK', g['spread'], g['power']
    top = bpy.data.objects.new('Overhead', lamp)
    sc.collection.objects.link(top)
    top.location = Vector((0, 0, g['z'] + g['height']))
    sc.world.node_tree.nodes['Background'].inputs[1].default_value = 0
    r, small = sc.render, pathlib.Path(out).with_suffix('.shadow.png')
    size = (r.resolution_x, r.resolution_y)
    r.resolution_percentage, sc.cycles.samples, r.filepath = 50, 64, str(small)
    bpy.ops.render.render(write_still=True)
    top_picture = pixels(out)
    h, w = top_picture.shape[:2]
    a = pixels(small, (w, h))[..., 3]
    a = np.clip((a - .06) / .94, 0, 1) * g['strength']
    # Nothing may end at the edge of the picture
    x, y = np.linspace(0, 1, w), np.linspace(0, 1, h)
    a *= np.clip(np.minimum(x, 1 - x) / .07, 0, 1)[None] * np.clip(np.minimum(y, 1 - y) / .05, 0, 1)[:, None]
    c, m = top_picture[..., :3], top_picture[..., 3:]
    under = a[..., None] * (1 - m)
    alpha = m + under
    rgb = (c * m + np.array(INK) * under) / np.maximum(alpha, 1e-5)
    im = bpy.data.images.new('Out', w, h, alpha=True)
    im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.concatenate([rgb, alpha], -1).astype(np.float32).ravel())
    im.filepath_raw, im.file_format = str(out), 'PNG'
    im.save()
    small.unlink()
    r.resolution_percentage = 100
