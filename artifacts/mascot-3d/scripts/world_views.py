"""Preview scenes for the sets: `world_views:trail` and so on, with the guide standing in each."""
import kit
import light
import world
from world import *


def botany(stage):
    """Every plant beside the guide, for checking scale and finish."""
    stage.actor('guide', 'relaxed', at=(0, 0, 0), yaw=8)
    c = stage.set
    put(conifer(1, 13, into=c), (-6.5, 3, 0))
    put(conifer(2, 8, into=c), (-10.5, 0, 0))
    put(broadleaf(0, 13, into=c), (7, 4, 0))
    put(bush(0, 1.8, into=c), (4.2, -1, 0))
    put(bush(1, 1.3, CROWN, into=c), (8, -1.5, 0))
    put(fern(0, 2.2, into=c), (-4.2, -2, 0))
    put(cover(0, 1.2, into=c), (-2.6, -4, 0))
    put(cover(1, .8, into=c), (-.9, -4.3, 0))
    put(grass(0, 1.2, into=c), (.6, -4.2, 0))
    put(sprig(0, 1.4, into=c), (2.2, -4.2, 0))
    put(flower(0, 1.3, into=c), (3.9, -4.2, 0))
    put(flower(1, 1.1, '#d9793a', '#7a3b20', 6, into=c), (5.1, -4.2, 0))
    put(mushroom(0, 1.1, into=c), (6.6, -4.2, 0))
    put(grass(1, .8, into=c), (7.9, -4.2, 0))
    put(fern(1, 1.6, into=c), (-6.8, -3.4, 0))
    stage.camera(look=(-.5, 0, 6), tall=17, pitch=9, aspect=1.5)


def ground(stage):
    """Island, path, stones, log and water."""
    from world_ground import island, trail_curve, rock, pebble, log, water
    c = stage.set
    stage.actor('guide', 'relaxed', at=(0, 0, 0), yaw=8)
    land, h = island('Test', (9, 6), 3, trail_curve([(-3, 8), (-2, 3), (0, 0), (3, -8)], 1.7), [(0, 0, 1.6)], into=c)
    for i in range(6):
        put(rock(i, .8 + .15 * i, into=c), (-7 + 2.6 * i, 3.4 - .5 * (i % 2), 0), (0, 0, 50 * i))
        put(cover(i, .9, into=c), (-7 + 2.6 * i, 2.2, .1))
    for i in range(4):
        put(pebble(i, .25, into=c), (-1.5 + i, -2.5, .04), (0, 0, 60 * i))
    put(log(5, .6, 1, into=c), (-4.6, -2.4, .1), (0, 0, 20))
    water('Pool', lambda x, y: length(x - 5.6, (y + 1.5) * 1.5) - 1.6, (3.5, -3.5), (7.5, .5), c).location.z = .16
    put(conifer(4, 13, into=c), (-6, 4.4, 0))
    stage.camera(look=(0, 0, 5), tall=15, pitch=12, aspect=1.4)


def crowns(stage):
    """Round trees close up."""
    for i, t in enumerate((13, 11, 9)):
        put(broadleaf(i, t, into=stage.set), (-8 + 8 * i, 0, 0))
    stage.camera(look=(0, 0, 7), tall=14, pitch=9, aspect=1.7)


def firs(stage):
    c = stage.set
    put(conifer(1, 13, into=c), (0, 0, 0))
    put(conifer(2, 8, into=c), (-6.5, -1, 0))
    put(conifer(3, 5, into=c), (5, -2, 0))
    for i in range(4):
        put(cover(i, 1.1, into=c), (-2 + 2.4 * i, -6, 0))
    stage.camera(look=(-1, 0, 6.2), tall=15, pitch=9, aspect=1.1)


def built(stage):
    """The made things, in a row."""
    from world_built import tent, campfire, bunting, lantern, shepherd_hook, gate, lamp_post, bench, planter, cairn, handrail, mountain
    c = stage.set
    stage.actor('guide', 'relaxed', at=(0, -4, 0), yaw=8)
    put(tent(into=c), (-15, 3, 0), (0, 0, 20))
    put(campfire(into=c), (-7, -5, 0))
    bunting((-10, 0, 13), (-1, 1, 13), into=c)
    put(shepherd_hook(into=c), (-4, -5, 0))
    put(lantern(1., into=c, hang=True), (-3.05, -5, 5.7))
    put(gate(low=(9, 6.5), into=c), (9, 6, 0))
    put(lamp_post(into=c), (19, 0, 0))
    put(bench(into=c), (14, 0, 0), (0, 0, -8))
    put(planter(into=c), (7, -4, 0))
    put(cairn(into=c), (12, -6, 0))
    handrail([(16, -7, 0), (20, -6, 0), (24, -6, 0)], into=c)
    put(mountain(0, into=c), (25, 8, 0))
    stage.camera(look=(4, 0, 8), tall=22, pitch=10, aspect=2.1, distance=60)


def _view(stage, name, who='middle', pose='relaxed', mood='day', **kw):
    import time
    t = time.time()
    spots = getattr(world, name)(stage, **kw)
    if who:
        stage.actor('guide', pose, **spots[who])
    stage.camera(**world.FRAMES[name])
    light.mood(stage.scene, mood)
    print('WEIGHT', name, *world.weight(stage), f'{time.time() - t:.1f}s')


def trail(stage):
    _view(stage, 'trail', pose='wave')


def camp(stage):
    _view(stage, 'camp', pose='thumbs_up')


def camp_dusk(stage):
    _view(stage, 'camp', 'right', mood='dusk', dusk=True)


def town(stage):
    _view(stage, 'town', pose='guide')


def town_dusk(stage):
    _view(stage, 'town', mood='dusk', dusk=True)


def summit(stage):
    _view(stage, 'summit', pose='guide')


def forest_wide(stage):
    _view(stage, 'forest_wide', None)


def forest_far(stage):
    _view(stage, 'forest_wide', None, layer='far')


def forest_middle(stage):
    _view(stage, 'forest_wide', None, layer='middle')


def forest_near(stage):
    _view(stage, 'forest_wide', None, layer='near')


def tiles(stage):
    """The four tiles as a piece of map."""
    for i, kind in enumerate(('forest', 'camp', 'town', 'summit')):
        put(world.tile(stage, kind), world.cell(*[(-1, 0), (0, 0), (-1, 1), (0, 1)][i]))
    f = dict(world.FRAMES['tiles'])
    stage.camera(**{**f, 'look': (-1.5, 2.6, .6)})
    print('WEIGHT tiles', *world.weight(stage))


def _full(name):
    """All four spots in use: three characters and a stand-in post for the base."""
    def view(stage):
        spots = getattr(world, name)(stage)
        for who, pose in (('left', 'guide'), ('middle', 'wave'), ('right', 'walk')):
            stage.actor('guide', pose, **spots[who])
        post = prop('Post', stage.props)
        kit.sculpt('Post', lambda P: box(P, (0, 0, 2.6), (.55, .55, 2.6), .12), (-.7, -.7, -.1), (.7, .7, 5.4), .08, timber(), post)
        put(post, spots['base']['at'], (0, 0, spots['base']['yaw']))
        stage.camera(**world.FRAMES[name])
    return view


full_trail, full_camp, full_town, full_summit = map(_full, ('trail', 'camp', 'town', 'summit'))
