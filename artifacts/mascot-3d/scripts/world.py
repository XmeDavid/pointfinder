"""The places. Each set is a function of the stage that builds it and returns named spots.

    spots = world.trail(stage)
    stage.actor('guide', 'wave', **spots['left'])       # 'left', 'middle' and 'right' are level at z = 0
    put(post, spots['base']['at'], (0, 0, spots['base']['yaw']))
    stage.camera(**world.FRAMES['trail'])

The building blocks live in world_plants, world_ground and world_built, and can all be used from here.
"""
import math
import numpy as np
import bpy
from kit import prop, put
from sdf import *
from world_plants import *
from world_ground import *
from world_built import *

# Camera settings that show a whole set
FRAMES = dict(
    trail=dict(look=(0, 0, 6.9), tall=20.6, pitch=13, aspect=1.25, distance=44),
    camp=dict(look=(0, 0, 6.6), tall=21.6, pitch=13, aspect=1.5, distance=46),
    town=dict(look=(.2, 0, 7.4), tall=22.6, pitch=12, aspect=1.25, distance=48),
    summit=dict(look=(0, 0, 5.4), tall=20.6, pitch=11, aspect=1.4, distance=46),
    forest_wide=dict(look=(0, 0, 6.9), tall=18, pitch=5, aspect=21 / 9, distance=80),
    tiles=dict(look=(0, 0, .4), tall=11.5, pitch=38, aspect=1.6, distance=40),
)


def spot(x, y, yaw=0.):
    return dict(at=(x, y, 0), yaw=yaw)


def clear(spots, r=1.7):
    return [(*s['at'][:2], r) for s in spots.values()]


def sow(make, n, h, seed, size, keep=(), where=lambda x, y: True, gap=.8, box=(12, 8), sink=.04, kinds=3, taken=None):
    """Scatter a plant over an island. `where` chooses the ground and `keep` lists circles to leave free."""
    rng = np.random.default_rng(seed)
    taken = [] if taken is None else taken
    places = []
    for _ in range(n * 40):
        if len(places) == n:
            break
        x, y = rng.uniform(-box[0], box[0]), rng.uniform(-box[1], box[1])
        if h.inside(x, y) > .93 or not where(x, y) or any(math.hypot(x - a, y - b) < r for a, b, r in keep):
            continue
        if any(math.hypot(x - a, y - b) < gap for a, b in taken):
            continue
        taken.append((x, y))
        places.append(((x, y, h(x, y) - sink), (0, 0, rng.uniform(0, 360)), rng.uniform(*size)))
    for k in range(kinds):
        if places[k::kinds]:
            spread(make(k), places[k::kinds])
    return places


def hem(h, c, seed, look=MOSS, size=(.8, 1.35), step_=.075, skip=lambda x, y: False, inset=.62):
    """Cushions of moss and half-buried stones along the edge of an island."""
    rng = np.random.default_rng(seed)
    soft, deep, blades, ferns, hard = [], [], [], [], []
    for a in np.arange(0, 2 * math.pi, step_):
        a += rng.uniform(-.03, .03)
        x, y = h.edge(a, inset + rng.uniform(-.15, .5))
        if skip(x, y):
            continue
        at = (x, y, h(x, y) - .06), (0, 0, rng.uniform(0, 360))
        pick = rng.random()
        if pick < .60:
            (soft if pick < .40 else deep).append((*at, rng.uniform(*size)))
        elif pick < .74:
            blades.append((*at, rng.uniform(.8, 1.3)))
        elif pick < .82:
            ferns.append((*at, rng.uniform(.8, 1.1)))
        if rng.random() < .30:
            x, y = h.edge(a, rng.uniform(.38, .62))
            hard.append(((x, y, rng.uniform(-.62, -.22)), (rng.uniform(-30, 30), rng.uniform(-30, 30), rng.uniform(0, 360)), rng.uniform(.30, .62)))
    for k in range(4):
        spread(cover(k, 1., look, into=c), soft[k::4])
        spread(cover(k, .95, DEEP, into=c), deep[k::4])
        spread(grass(k, .9, into=c), blades[k::4])
        spread(rock(k, 1., into=c), hard[k::4])
    for k in range(3):
        spread(fern(k, 1.3, into=c), ferns[k::3])


def stones(places, c, h):
    for i, (x, y, r, *turn) in enumerate(places):
        k = turn[0] if turn else i
        put(rock(k, r, into=c), (x, y, h(x, y) - .08 * r), (0, 0, 67 * i))
        # Moss on its shoulder and round its foot
        put(cover(i, .52 * r, into=c), (x - .20 * r, y + .10 * r, h(x, y) + .66 * r), (-6, -16, 40 * i))
        put(cover(i + 1, .60 * r, into=c), (x + .72 * r, y - .62 * r, h(x, y) - .05), (0, 0, 90 * i))


# ------------------------------------------------------------------ sets
def trail(stage, seed=0):
    """A clearing in a fir wood with a path running through it."""
    c = stage.set
    spots = dict(left=spot(-4.5, -.5, 12), middle=spot(0, -.1), right=spot(4.5, -.5, -12), base=spot(7.9, -1.6, -14))
    line = trail_curve([(-3.4, 9), (-1.8, 5.5), (-.4, 2), (.2, -1), (1.8, -4), (4.2, -9)], 1.55)

    def path(x, y):
        open_ = 1 - length((x - .2) / 6.9, (y + .7) / 2.25) + .10 * value((x, y, 0 * x), .9, 12)
        return np.maximum(line(x, y), step(-.10, .10, open_))
    land, h = island('Trail', (11.2, 7.4), 11 + seed, path, clear(spots), into=c)
    trees = [(-8.0, 4.6, 15.5), (-4.6, 6.6, 12.2), (3.0, 7.0, 13.8), (7.6, 5.2, 16.4), (-10.0, 1.6, 7.2), (10.2, 2.2, 6.4)]
    for i, (x, y, t) in enumerate(trees):
        put(conifer(seed + i, t, .27, into=c), (x, y, h(x, y) - .1))
    rocks = [(-8.7, -2.5, 1.65, 0), (-7.4, -4.2, 1.0, 1), (9.4, -3.4, 1.0, 2), (5.8, -5.0, 1.45, 3), (6.2, 2.7, 1.2, 4), (-6.4, 2.6, 1.05, 5), (-1.6, -6.2, .7, 2)]
    stones(rocks, c, h)
    put(log(4.6, .60, 3, into=c), (-4.7, -4.75, h(-4.7, -4.75) - .1), (0, 0, -13))
    keep = [(x, y, r + .5) for x, y, r, _ in rocks] + clear(spots, 2.5) + [(-4.7, -4.75, 1.3), (-3.3, -5, 1.2), (-6.2, -4.4, 1.2)]
    turf = lambda x, y: h.path(x, y) < .25
    bare = lambda x, y: h.path(x, y) > .8
    hem(h, c, seed, skip=lambda x, y: h.path(x, y) > .35)
    used = []
    tall_ = lambda x, y: turf(x, y) and (y > 1.2 or abs(x) > 6.5)
    sow(lambda k: bush(k, 1., into=c), 9, h, seed + 1, (1.1, 1.7), keep, lambda x, y: turf(x, y) and y > 2.4, 1.9, taken=used)
    sow(lambda k: fern(k, 1.75, into=c), 11, h, seed + 2, (.8, 1.2), keep, tall_, 1.4, taken=used)
    sow(lambda k: cover(k, 1., into=c), 46, h, seed + 3, (.6, 1.1), keep, turf, .85, kinds=4, taken=used)
    sow(lambda k: sprig(k, 1.15, into=c), 7, h, seed + 4, (.75, 1.1), keep, turf, .9, taken=used)
    sow(lambda k: grass(k, .85, into=c), 40, h, seed + 5, (.7, 1.2), keep, turf, .45, kinds=4, taken=used)
    sow(lambda k: flower(k, .95, into=c), 7, h, seed + 6, (.8, 1.1), keep, turf, .55, taken=used)
    put(mushroom(0, .95, into=c), (-6.7, -5.35 + .55, h(-6.7, -4.8)), (0, 0, 20))
    put(mushroom(1, .7, into=c), (8.0, 1.2, h(8., 1.2)))
    sow(lambda k: pebble(k, .15, into=c), 46, h, seed + 7, (.45, 1.5), [(x, y, 1.45) for x, y, _ in clear(spots)], bare, .4, sink=-.02, kinds=4)
    return spots


def camp(stage, dusk=False, seed=0):
    """A tent, a fire with logs to sit on and bunting between the trees. dusk lights the fire and the lanterns."""
    c = stage.set
    spots = dict(left=spot(-4.5, -1.7, 14), middle=spot(0, -1.2, 2), right=spot(4.4, -1.0, -8), base=spot(-11.2, -2.2, 18))

    def path(x, y):
        a = 1 - length((x + 2.6) / 10.4, (y + 1.6) / 2.5)
        b = 1 - length((x - 9.0) / 3.7, (y + 2.6) / 3.0)
        d = 1 - length((x + 7.8) / 2.8, (y - 1.6) / 2.2)
        return step(-.10, .10, np.maximum(np.maximum(a, b), d) + .10 * value((x, y, 0 * x), .9, 12))
    land, h = island('Camp', (14.8, 7.8), 24 + seed, path, clear(spots) + [(9.0, -2.9, 2.3)], into=c)
    put(tent(.92, into=c), (-8.6, 4.6, .02), (0, 0, 16))
    put(campfire(.98, True, 2600 if dusk else 0, into=c), (9.0, -2.9, -.02))
    put(log(4.6, .68, 5, into=c), (9.7, 1.0, -.03), (0, 0, -8))
    put(log(3.6, .66, 6, False, into=c), (12.8, -2.4, .02), (0, 0, 82))
    trees = [(-13.6, 5.4, 15.2), (12.8, 5.2, 16.2), (7.6, 7.2, 12.0), (-1.6, 8.0, 13.6)]
    for i, (x, y, t) in enumerate(trees):
        put(conifer(20 + seed + i, t, .25, bare=.13, into=c), (x, y, h(x, y) - .1))
    bunting((-13.6, 5.4, 12.6), (12.8, 5.2, 13.2), 1.35, 15, 1.2, into=c, bare=.08)
    bulb = 420 if dusk else 0
    for x, y, turn, tall in [(-3.2, 2.7, 200, 6.4), (6.7, 2.4, -20, 6.8)]:
        put(shepherd_hook(tall, into=c), (x, y, 0), (0, 0, turn))
        a = math.radians(turn)
        put(lantern(.92, bulb, into=c, hang=True), (x + .95 * math.cos(a), y + .95 * math.sin(a), tall - .80))
    put(lantern(.85, bulb, into=c), (10.9, .85, 1.30), (0, 0, 30))
    stones([(-13.2, -3.0, 1.1, 0), (4.6, -5.9, 1.0, 1), (13.5, 1.6, .95, 2), (-7.6, -5.6, .85, 3)], c, h)
    keep = clear(spots, 2.5) + [(9.0, -2.9, 2.9), (9.7, 1.0, 2.7), (12.8, -2.4, 2.1), (-8.6, 4.6, 5.2), (-13.2, -3.0, 1.5), (4.6, -5.9, 1.4), (13.5, 1.6, 1.4), (-7.6, -5.6, 1.2), (-3.2, 2.7, .5), (6.7, 2.4, .5)]
    turf = lambda x, y: h.path(x, y) < .25
    hem(h, c, seed + 40, skip=lambda x, y: h.path(x, y) > .35)
    used, area = [], (15.2, 8.2)
    sow(lambda k: bush(k, 1., into=c), 7, h, seed + 1, (1.0, 1.6), keep, lambda x, y: turf(x, y) and y > 2.6, 1.9, area, taken=used)
    sow(lambda k: fern(k, 1.6, into=c), 8, h, seed + 2, (.8, 1.1), keep, lambda x, y: turf(x, y) and (y > 1.5 or abs(x) > 12.5), 1.4, area, taken=used)
    sow(lambda k: cover(k, 1., into=c), 26, h, seed + 3, (.55, .95), keep, turf, .95, area, kinds=4, taken=used)
    sow(lambda k: grass(k, .85, into=c), 60, h, seed + 5, (.7, 1.2), keep, turf, .55, area, kinds=4, taken=used)
    sow(lambda k: flower(k, .9, into=c), 7, h, seed + 6, (.8, 1.1), keep, turf, .6, area, taken=used)
    sow(lambda k: pebble(k, .15, into=c), 40, h, seed + 7, (.45, 1.4), [(x, y, 1.45) for x, y, _ in clear(spots)] + [(9.0, -2.9, 2.5)], lambda x, y: h.path(x, y) > .8, .4, area, -.02, 4)
    return spots


def town(stage, dusk=False, seed=0):
    """A corner of an old town: cobbles, a gate, a lamp post, a bench and flowers."""
    c = stage.set
    spots = dict(left=spot(-6.0, -1.7, 12), middle=spot(-1.5, -1.4, 2), right=spot(3.0, -1.7, -8), base=spot(9.3, -2.9, -18))
    off = lambda x, y: setts(x, y, 3)

    def values(v):
        d, tone = off(v[:, 0], v[:, 1])
        return dict(tone=tone, joint=1 - step(.05, .14, d))
    land, h = island('Town', (11.6, 7.2), 31 + seed, None, clear(spots, 20), 1.35, c, cobbles(), .062, 0, .03, 3.6,
                     lambda x, y: -.15 * (1 - step(0, .20, off(x, y)[0])), values)
    put(gate(12.2, 16.6, 6.2, 8.4, low=(9.0, 6.2), into=c), (-3.8, 4.4, 0))
    t = np.linspace(0, 1, 40)
    vine(np.stack([2.0 - 1.1 * np.sin(t * 5) - 1.0 * t, 0 * t + 2.72, 16.4 - 8.6 * t], 1), 1, .62, c)
    vine(np.stack([1.9 - 5.4 * t, 0 * t + 2.70, 16.2 - 1.3 * np.sin(t * 7) ** 2 - .3 * t], 1), 2, .62, c)
    vine(np.stack([-9.4 + .8 * np.sin(t * 6), 0 * t + 2.72, .1 + 5.6 * t], 1), 3, .55, c)
    vine(np.stack([4.2 + 6.4 * t, 0 * t + 2.66, 6.3 - 1.5 * np.abs(np.sin(t * 8)) - .1], 1), 4, .5, c)
    put(house(1, 7.6, 2, 6., into=c, lit=dusk), (7.6, 9.6, 1.6))
    put(broadleaf(1, 13.5, into=c), (2.9, 9.4, 0))
    put(lamp_post(14.6, 3600 if dusk else 0, into=c), (4.9, 1.7, 0))
    put(bench(5.6, into=c), (8.5, 1.5, 0), (0, 0, -7))
    put(planter(1.0, 0, into=c), (-8.9, 1.7, 0), (0, 0, 6))
    put(planter(.80, 1, into=c), (1.4, 2.0, 0), (0, 0, -3))
    # Weeds where nobody walks
    rng = np.random.default_rng(seed + 9)
    edge = [h.edge(a, rng.uniform(.35, .7)) for a in np.arange(0, 6.28, .42)]
    foot = [(x, 2.9) for x in (-10, -7.6, .1, 3.4, 5.9, 10.6)]
    for k in range(3):
        spread(grass(k, .6, into=c), [((x, y, -.06), (0, 0, rng.uniform(0, 360)), rng.uniform(.7, 1.3)) for x, y in (edge + foot)[k::3]])
        spread(cover(k, .62, into=c), [((x + .3, y, -.08), (0, 0, rng.uniform(0, 360)), rng.uniform(.6, 1.2)) for x, y in (foot + edge[::2])[k::3]])
    return spots


def summit(stage, seed=0):
    """A rocky ledge with a cairn and a secured edge, and a range behind it."""
    c = stage.set
    spots = dict(left=spot(-5.2, -1.2, 14), middle=spot(-.7, -.8, 2), right=spot(3.8, -1.2, -10), base=spot(-9.0, -.6, 18))
    pale = granite('World alpine rock', '#6b665f', '#9b948a', '#c3bbae', '#75863c', .16)
    crack = lambda x, y: -.16 * np.exp(-(value((x, y, 0 * x), .42, seed + 3) / .035) ** 2) - .10 * np.exp(-(value((x, y, 0 * x), .8, seed + 8) / .04) ** 2)
    land, h = island('Summit', (11.6, 6.8), 45 + seed, None, clear(spots), 3.4, c, pale, .085, .04, .075, 2.7, crack, None, .55)
    # Steps of rock towards the back
    for i, (x, y, r, z, flat) in enumerate([(-8.0, 4.4, 2.6, .1, .8), (-5.0, 5.4, 2.2, -.1, .62), (-10.2, 2.6, 1.5, -.2, .7), (9.6, 3.2, 1.9, -.1, .6), (10.4, .6, 1.1, -.1, .7), (-7.4, -4.4, .9, 0, .6), (5.6, -4.6, .75, 0, .6)]):
        put(rock(i, r, flat, pale, into=c), (x, y, z), (0, 0, 77 * i))
    put(cairn(5.4, seed, into=c), (8.0, -.5, -.05), (0, 0, -10))
    rail = [(-3.0, 4.3), (.9, 5.0), (4.8, 4.8), (8.3, 3.9)]
    handrail([(x, y, h(x, y) + (0.9 if x > 8 else 0)) for x, y in rail], 4.7, into=c)
    for i, (x, y, z, w, t, fade) in enumerate([(-6.6, 13.5, -3.2, 14.5, 13.5, .26), (6.4, 14.5, -3.2, 17, 16.0, .30), (-.8, 11.5, -3.4, 13, 8.6, .16)]):
        haze(put(mountain((2, 1, 2)[i], w, t, into=c), (x, y, z), (0, 0, (180, 0, 0)[i])), '#93a9b8', fade)
    for i, (x, y, z, w) in enumerate([(-9.2, 10.2, -2.6, 13), (9.4, 10.4, -2.5, 14), (-3.4, 9.4, -2.9, 11), (4.6, 9.2, -2.9, 11)]):
        put(cloud(i, w, into=c), (x, y, z))
    for i, (x, y, t) in enumerate([(-10.6, .9, 3.4), (10.9, 2.0, 3.0), (-6.4, 3.0, 2.6)]):
        put(conifer(60 + i, t, .40, tiers=6, bare=.04, into=c), (x, y, h(x, y) - .05))
    used, area = [], (12, 7)
    keep = clear(spots, 2.5) + [(8.0, -.5, 2.1), (-8, 4.4, 2.2), (-5, 5.4, 2), (9.6, 3.2, 1.8)]
    away = lambda x, y: abs(x) > 6 or y < -3 or y > 2
    sow(lambda k: cover(k, 1., into=c), 17, h, seed + 3, (.45, .85), keep, away, 1.2, area, kinds=4, taken=used)
    sow(lambda k: grass(k, .7, into=c), 24, h, seed + 5, (.7, 1.2), keep, away, .5, area, kinds=4, taken=used)
    sow(lambda k: flower(k, .75, into=c), 5, h, seed + 6, (.8, 1.1), keep, away, .5, area, taken=used)
    sow(lambda k: flower(k, .8, '#7f9cf0', '#f0d27a', 6, into=c), 5, h, seed + 8, (.8, 1.1), keep, away, .5, area, taken=used)
    sow(lambda k: pebble(k, .20, into=c, mat=pale), 34, h, seed + 7, (.5, 1.6), clear(spots, 1.5), gap=.5, box=area, sink=-.02, kinds=4)
    return spots


LAYERS = 'far', 'middle', 'near'


def forest_wide(stage, layer=None, seed=0):
    """A panorama of about 21:9 in three depths, low in the middle so that text can lie over it.

    Pass a layer name to show only that one, for a parallax. All three line up at the same camera.
    """
    rng = np.random.default_rng(seed + 5)
    col = {}
    for name in LAYERS:
        col[name] = bpy.data.collections.new('Forest ' + name)
        stage.set.children.link(col[name])
        col[name].hide_render = layer not in (None, name)
    dip = lambda x: min(1., (abs(x) / 19) ** 1.5)

    # Green down the sides too: seen alone, a layer ends in a slope and fills the bottom of the picture
    meadow = earth('World meadow', soil=('#4a6a2a', '#6f8a36'))

    def strip(name, y, z, deep, s, fall=0.):
        # Rolling ground that dips towards the camera, so the layer in front hides where it ends
        roll = lambda x, u: .9 * value((x, 0 * x, 0 * x), .16, s) - fall * step(.1 * deep, -deep, u)
        land, h = island('Forest ' + name, (36, deep), s, into=col[name], mat=meadow, voxel=.17, turf=.4, depth=20, rough=.03, square=5, relief=roll)
        land.location = (0, y, z)
        return land, h

    # Far: a hazy crest of firs
    c = col['far']
    land, h = strip('far', 15, 1.3, 6.5, 71, 3.2)
    haze(land, '#b9d0c4', .62)
    kinds = [conifer(100 + i, 10, .27, tiers=8, into=c) for i in range(4)]
    places = [[] for _ in kinds]
    for i, x in enumerate(np.arange(-31, 31.1, 1.75)):
        s = (.62 + .55 * dip(x * .8)) * rng.uniform(.82, 1.15)
        x, y = x + rng.uniform(-.5, .5), 17 + rng.uniform(-2, 2)
        places[i * 7 % 4].append(((x, y, h(x, y - 15) + 1.1), (0, 0, rng.uniform(0, 360)), s))
    for k, p in zip(kinds, places):
        for t in spread(k, p):
            haze(t, '#b9d0c4', .62)

    # Middle: the wood itself
    c = col['middle']
    land, h = strip('middle', 3, .3, 6.4, 72, 2.6)
    haze(land, '#b5c89a', .18)
    kinds = [conifer(110 + i, 13, .28, into=c) for i in range(3)]
    places = [[] for _ in kinds]
    for i, x in enumerate([-27, -23.6, -19.8, -16.6, -12.4, -8.6, 8.8, 12.6, 16.2, 20.4, 23.8, 27.4]):
        s = (.50 + .72 * dip(x)) * rng.uniform(.88, 1.12)
        y = 5 + rng.uniform(-1, 2.5)
        places[i % 3].append(((x, y, h(x, y - 3) + .1), (0, 0, rng.uniform(0, 360)), s))
    for k, p in zip(kinds, places):
        for t in spread(k, p):
            haze(t, '#b5cdb0', .20)
    for i, (x, y, t) in enumerate([(-14.4, 3.2, 9.5), (14.4, 3.4, 10.5), (5.6, 6.2, 6.4), (-4.9, 6.4, 5.8), (22.4, 2.4, 9.)]):
        haze(put(broadleaf(i, t, into=c), (x, y, h(x, y - 3) + .2)), '#c3d3a4', .16)
    for i, x in enumerate(np.arange(-26, 26.1, 1.7)):
        x, y = x + rng.uniform(-.8, .8), rng.uniform(-.8, 5.)
        haze(put(bush(i, rng.uniform(.6, 1.7), (BUSH, CROWN)[i % 3 == 0], into=c), (x, y, h(x, y - 3) + .2), (0, 0, 40 * i)), '#c3d3a4', .14)
    for k in range(4):
        low = [(x + rng.uniform(-.6, .6), rng.uniform(-2.6, 4.), rng.uniform(.8, 1.5)) for x in np.arange(-26 + k * .3, 26, 1.2)]
        for t in spread(cover(k, 1.1, into=c), [((x, y, h(x, y - 3) + .22), (0, 0, 70 * x), s) for x, y, s in low]):
            haze(t, '#c3d3a4', .12)

    # Near: undergrowth along the bottom, rising to the sides
    c = col['near']
    land, h = strip('near', -6, -.6, 3.2, 73, .8)
    at = lambda x, y: (x, y - 6, h(x, y) - .65)
    turn = lambda: (0, 0, rng.uniform(0, 360))
    for i, (x, t) in enumerate([(-22.4, 15.), (22.8, 14.), (-18.6, 7.5), (19.2, 6.2)]):
        put(conifer(120 + i, t, .28, into=c), at(x, .8 - .8 * (i > 1)))
    row = lambda gap, lo, hi: [at(x + rng.uniform(-.5, .5) * gap, rng.uniform(lo, hi)) for x in np.arange(-24, 24.1, gap)]
    boulders = row(6.1, -1.6, -.4)
    for k in range(3):
        spread(rock(k, 1.2, into=c), [(p, turn(), rng.uniform(.5, 1.1)) for p in boulders[k::3]])
    put(log(6, .7, 9, into=c), at(-9.6, -1.4), (0, 0, 9))
    # Nothing grows through the log or the stones
    free = lambda ps, r: [p for p in ps if all(math.hypot(p[0] - b[0], p[1] - b[1]) > .9 + r for b in boulders)
                          and not (abs(p[0] + 9.6) < 3.2 + r and abs(p[1] + 7.4 - .158 * (p[0] + 9.6)) < .75 + r)]
    for k in range(3):
        spread(bush(k, 1.5, into=c), [(p, turn(), .55 + .55 * dip(p[0]) * rng.uniform(.8, 1.2)) for p in free(row(2.6, 0, 1.4), 0.8)[k::3]])
        spread(fern(k, 2.2, into=c), [(p, turn(), .70 + .45 * dip(p[0])) for p in free(row(2.1, -1.2, .4), 0.9)[k::3]])
        spread(sprig(k, 1.4, into=c), [(p, turn(), rng.uniform(.7, 1.1)) for p in free(row(3.1, -2.2, -.8), 0.5)[k::3]])
        spread(flower(k, 1.25, into=c), [(p, turn(), rng.uniform(.8, 1.1)) for p in free(row(4.3, -1.8, -.4), 0.4)[k::3]])
    for k in range(4):
        spread(cover(k, 1.2, into=c), [(p, turn(), rng.uniform(.7, 1.2)) for p in free(row(.85, -2.6, .8), 0.75)[k::4]])
        spread(grass(k, 1.3, into=c), [(p, turn(), rng.uniform(.7, 1.3)) for p in free(row(.62, -2.4, 1.), 0.3)[k::4]])
    put(mushroom(0, 1.2, into=c), at(7.4, -2.1))
    return {}


# ------------------------------------------------------------------ map tiles
def cell(q, r=0):
    """Where the tile in column q and row r of a map goes. Rows share one path from left to right."""
    return 6 * (q + r / 2), 6 * math.sqrt(3) / 2 * r, 0


def tile(stage, kind='forest', seed=0):
    """A six-sided piece of map, 6 across, for 'forest', 'camp', 'town' or 'summit'.

    Place it with put(tile, cell(q, r)). The path runs through the middle, where the handle is: a pin stands there at z = 0.
    """
    c = stage.set
    k = 1000 * ('forest', 'camp', 'town', 'summit').index(kind) + seed
    rng = np.random.default_rng(k)

    def edge(x, y):
        s = math.sqrt(3) / 2
        d = smax(np.abs(x), smax(np.abs(.5 * x + s * y), np.abs(.5 * x - s * y), .22), .22)
        return d - 2.985

    def path(x, y):
        d = np.abs(y - .20 * np.sin(x * math.pi / 3) * np.clip(9 - x * x, 0, 9) / 9) - .30 - .16 * np.exp(-(x * x + y * y) / .5)
        return step(.09, -.09, d + .05 * value((x, y, 0 * x), 3, 5))
    look = dict(town=dict(turf=('#6b7a3a', '#8d9a4c', '#aab263')), summit=dict(turf=('#5d6a3c', '#818c58', '#a3a77a'))).get(kind, {})
    paint = earth('World earth' + (' ' + kind if look else ''), **look)
    land, h = island(f'Tile {kind} {seed}', (3.2, 3.6), k, path, [(0, 0, .45)], .55, c, paint, .034, .035, edge=edge)
    stuff = [land]

    def add(ob, x, y, turn=0., size=1., lift=0.):
        stuff.append(put(ob, (x, y, h(x, y) + lift), (0, 0, turn), size))

    def trees(places, **kw):
        for i, (x, y, t) in enumerate(places):
            add(conifer(k + i, t, .30, tiers=7, into=c, **kw), x, y, lift=-.03)
    if kind == 'forest':
        trees([(-1.7, 1.35, 2.5), (-.75, 1.9, 2.9), (.55, 1.75, 2.3), (1.65, 1.35, 2.7), (2.25, .72, 1.6), (-2.35, .75, 1.7), (-1.55, -1.75, 1.7)])
        add(broadleaf(k, 2.1, into=c), 1.35, -1.75)
        pool = water(f'Pool {seed}', lambda x, y: length(x / 1.35, y) - .52 + .05 * np.sin(4 * np.arctan2(y, x)), (-1, -1), (1, 1), c)
        add(pool, -.15, -1.85, lift=.0)
        for i in range(9):
            a = i * .698
            add(rock(i, .13, into=c), -.15 + .78 * math.cos(a), -1.85 + .58 * math.sin(a), 50 * i, rng.uniform(.8, 1.3))
    elif kind == 'camp':
        add(tent(.235, into=c), -.95, 1.35, 12)
        add(campfire(.23, into=c), 1.05, .95)
        add(log(1.0, .13, 2, False, into=c), 1.15, 1.68, 6)
        add(log(.8, .13, 3, False, into=c), 1.85, .95, 80)
        trees([(-2.3, 1.05, 2.0), (.35, 2.35, 2.5), (2.15, 1.75, 2.1), (1.8, -1.35, 1.8), (-1.9, -1.45, 1.5)])
        add(bunting((-1.05, 0, 1.55), (.95, 0, 1.55), .25, 7, .27, into=c), 1.25, 1.95)
    elif kind == 'town':
        homes = [(-1.75, 1.25, 0, 14, 1), (-.62, 1.72, 1, 3, 2), (.55, 1.62, 2, -6, 1), (1.72, 1.18, 3, -16, 2), (-1.65, -1.72, 2, 8, 1), (1.45, -1.8, 0, -10, 1)]
        for x, y, look_, turn, floors in homes:
            add(house(look_, 6.4, floors, 5.4, into=c), x, y, turn, .165)
        add(lamp_post(1.15, into=c), .62, .62)
        add(broadleaf(1, 1.5, into=c), -.15, -1.55)
        add(broadleaf(2, 1.3, into=c), 2.35, .42 - 1.2)
        add(planter(.13, into=c), -.75, .72)
    else:
        pale = granite('World alpine rock', '#6b665f', '#9b948a', '#c3bbae', '#75863c', .16)
        add(mountain(1, 4.5, 3.0, into=c), .15, 1.45, lift=-.12)
        add(mountain(2, 2.8, 1.7, into=c), -1.25, 1.10, lift=-.10)
        add(cairn(.75, into=c), .95, -.95, -10)
        for i, (x, y, r) in enumerate([(1.9, -1.2, .42), (-1.7, -1.35, .5), (-.4, -2.1, .36), (2.35, -.75, .22), (1.0, -2.2, .3)]):
            add(rock(i, r, .8, pale, into=c), x, y, 60 * i)
        trees([(-2.2, -.95, 1.0), (-1.0, -1.8, .85), (2.2, .72, 1.0), (.25, -1.75, .7)])
    # Low cover everywhere that is left
    taken = [(s.location.x, s.location.y) for s in stuff[1:]]
    low = [[] for _ in range(4)]
    for i in range(170):
        x, y = rng.uniform(-3, 3), rng.uniform(-3.4, 3.4)
        if edge(x, y) > -.18 or h.path(x, y) > .1 or any(math.hypot(x - a, y - b) < .42 for a, b in taken):
            continue
        taken.append((x, y))
        low[len(taken) % 4].append(((x, y, h(x, y) - .015), (0, 0, rng.uniform(0, 360)), rng.uniform(.7, 1.3)))
    for i, p in enumerate(low):
        half = len(p) // 2
        stuff += spread(cover(i, .24, into=c), p[:half + 1]) if p else []
        stuff += spread(grass(i, .27, into=c), p[half + 1:]) if p[half + 1:] else []
    root = prop(f'Tile {kind}', c)
    for s in stuff:
        if s.parent is None:
            s.parent = root
    return root


def weight(stage):
    """Unique and drawn vertices in the set, to keep an eye on its size."""
    seen, drawn = {}, 0
    for o in stage.set.all_objects:
        if o.type == 'MESH':
            seen[o.data.name] = len(o.data.vertices)
            drawn += len(o.data.vertices)
    return sum(seen.values()), drawn, len(stage.set.all_objects)
