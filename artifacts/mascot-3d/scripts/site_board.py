"""The playing board on the front page: a stretch of map with four places to visit, by day and at dusk.

The page draws its own pins on it, so `board` also prints where every place ends up in the picture (percent).
"""
import json, math
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
import light
import world
from world import *

VIEW = dict(look=(0, 2.0, .75), tall=9.15, pitch=36, aspect=2.07, distance=60)
# The places in the order the team walks them
STOPS = dict(town=(-1, 0), forest=(0, 0), camp=(1, 0), summit=(0, 1))


def bend(x):
    """The path of a tile, see world.tile."""
    return .20 * math.sin(x * math.pi / 3) * max(0, 9 - x * x) / 9


def on(tile, ob, x, y, turn=0., size=1., lift=0.):
    put(ob, (x, y, lift), (0, 0, turn), size)
    ob.parent = tile
    return ob


def glow(at, power, color=(1., .62, .26), size=.12):
    l = bpy.data.lights.new('Glow', 'POINT')
    l.energy, l.color, l.shadow_soft_size = power, color, size
    o = bpy.data.objects.new('Glow', l)
    bpy.context.scene.collection.objects.link(o)
    o.location = at


def spots(stage):
    sc, r = stage.scene, stage.scene.render
    bpy.context.view_layer.update()

    def at(x, y, z=0.):
        p = world_to_camera_view(sc, sc.camera, Vector((x, y, z)))
        return [round(100 * p.x, 2), round(100 * (1 - p.y), 2)]
    out = {}
    for name, c in STOPS.items():
        x, y, _ = cell(*c)
        out[name] = dict(pin=at(x, y, .05), team=at(x - .95, y + bend(-.95) - .05, .05), size=round(at(x, y, 0)[1] - at(x, y, 1)[1], 2))
    print('SPOTS', json.dumps(out))


def board(stage, dusk=False):
    c = stage.set
    world.house = (lambda *a, **k: house(*a, **{**k, 'lit': True})) if dusk else house
    tiles = {n: put(world.tile(stage, n), cell(*q)) for n, q in STOPS.items()}
    on(tiles['camp'], tent(.155, into=c), .82, -1.62, 10)
    on(tiles['summit'], cairn(1.25, 3, into=c), 1.15, -1.25, -10)
    stage.camera(**VIEW)
    if dusk:
        light.mood(stage.scene, 'dusk')
        for x, y, z, p in [(1.05, .85, .35, 26), (-.95, 1.0, .35, 9), (.95, -1.9, .25, 6)]:
            a = cell(*STOPS['camp'])
            glow((a[0] + x, a[1] + y, z), p)
        a = cell(*STOPS['town'])
        glow((a[0] + .62, a[1] + .45, 1.0), 14)
    spots(stage)


def board_dusk(stage):
    board(stage, True)
