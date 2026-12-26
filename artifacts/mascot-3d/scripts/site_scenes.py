"""The pictures on the public front page. Render them with site_batch.py; every scene sets its own camera."""
import math
import bpy
import numpy as np
from mathutils import Vector
import light, props, world
from ground import ground
from kit import prop, put, sculpt
from sdf import capsule
from poses import guide, walk, wave, wavy
from world import FRAMES, spot


def beside(me, thing, at, yaw=0.):
    """Put a prop where an actor expects it, given in the actor's own space."""
    bpy.context.view_layer.update()
    put(thing, at, (0, 0, yaw))
    bpy.context.view_layer.update()
    thing.matrix_world = me.rig.matrix_world @ thing.matrix_basis


# ------------------------------------------------------------------ poses
def plant_pose(pin):
    """Holding a big pin in both hands over the place where it goes."""
    def pose(me, u):
        me.hands()
        me.shift_hips(0, .22, -.10)
        me.leg('L', (1.10, -.45, .953), 0, 16)
        me.leg('R', (-1.10, .55, .953), 0, 18)
        me.turn('spine', x=9)
        me.turn('chest', x=4)
        me.turn('head', x=-6, z=5, y=5)
        for s, k in (('L', 1), ('R', -1)):           # one palm on each side of its head
            props.reach(me, s, 'sheet', (PIN_AT[0] + .80 * k, PIN_AT[1] - .19, PIN_AT[2] + 1.9), (-.22 * k, 0, 1), (-k, .12, -.12), shape='relaxed')
    return pose


PIN_AT, PIN_UP, PIN_FRONT = (0, -2.0, 2.55), (0, -.10, 1), (0, 1, .10)


def stride(lead, gaze=0., look=0., up=2):
    """Walking at one moment of the cycle, with the hands free and the head turned a little."""
    def pose(me, u):
        walk(me, lead)
        me.turn('head', z=look, x=up)
        me.eyes(gaze)
    return pose


def ahead(me, u):
    """Walking on while showing the others the way."""
    walk(me, .06)
    me.hands('point', 'relaxed')
    me.turn('head', z=10, x=2, y=-3)
    me.eyes(.2)
    me.aim('upper_arm.L', (1, -.30, -.05), (0, -1, .3))
    me.aim('forearm.L', (1, -.42, .26), (0, -1, .3))
    me.aim('hand.L', (1, -.40, .30), (0, -1, .7))


def map_walk(sheet):
    def pose(me, u):
        walk(me, .56)
        me.turn('head', x=9, z=-10, y=-3)
        me.hands()
        props.both(me, sheet, (0, -1.72, 5.05), (0, -.50, .87), (0, .87, .50))
    return pose


def sit(seat, lean=4, head=(0, 0, 0), knees=.5):
    """On a log: hips on the seat, both feet flat in front."""
    def pose(me, u):
        me.hands()
        me.shift_hips(0, 0, seat + .72 - 4.15)
        me.turn('spine', x=lean)
        me.leg('L', (1.05 + knees * .2, -2.15, .953), 0, 14)
        me.leg('R', (-1.05 - knees * .2, -2.35, .953), 0, 14)
        me.turn('head', x=head[0], y=head[1], z=head[2])
        for s, k in (('L', 1), ('R', -1)):
            me.reach(s, (.95 * k, -1.75, seat + 1.05), (.9 * k, .3, -.4), (-.25 * k, -.9, -.35), (0, -1, .3), (-.8 * k, -.2, .6))
    return pose


def warm(me, u):
    """Hands held out to the fire."""
    me.hands('open', 'open')
    me.stand(9, 12)
    me.turn('spine', x=7)
    me.turn('head', x=8, z=6)
    for s, k in (('L', 1), ('R', -1)):
        me.reach(s, (.95 * k, -2.55, 4.55), (.8 * k, .3, -1), (.10 * k, -1, .25), (0, -1, .3), (-.3 * k, .1, 1))


def tablet_pose(thing):
    def pose(me, u):
        me.stand(8, 14)
        me.hands()
        me.turn('spine', x=3)
        me.turn('chest', z=-6)
        me.turn('head', x=8, z=-12, y=-4)
        me.eyes(-.25)
        props.both(me, thing, (0, -1.60, 5.15), (0, -.50, .87), (0, .87, .50))
    return pose


# ------------------------------------------------------------------ scenes
def place(stage):
    """1. A trail map as big as a floor, two pins on it and a third going down."""
    put(props.paper_map(stage, size=3.7, amount=.42), (0, 0, 0), (0, 0, 0))
    ground(stage, strength=.38, spread=34.)
    for x, y, state in ((-4.5, 1.3, 'completed'), (4.3, 2.0, 'completed')):
        put(props.pin(stage, state), (x, y, .12), (0, 0, 14), 1.25)
    pin = props.pin(stage, 'open')
    me = stage.actor('guide', plant_pose(pin), at=(-.2, 1.2, .12), yaw=10)
    props.attach(me, pin, 'chest', PIN_AT, PIN_UP, PIN_FRONT)
    stage.camera(look=(0, 0, 4.6), tall=13.6, pitch=17, aspect=1.25, distance=44)


def leave(stage):
    """2. The tag on a post at the old town gate, checked with a phone."""
    from props_views import POST_AT, POST_YAW, tap_pose
    world.town(stage)
    me = stage.actor('guide', tap_pose, at=(-2.6, -2.0, 0), yaw=58)
    props.hold(me, props.phone(stage, 'screen_checkin.png'), 'L')
    beside(me, props.post(stage, tap=True), (*POST_AT, 0), POST_YAW)
    stage.camera(**{**FRAMES['town'], 'look': (.2, 0, 7.3), 'tall': 22.6})


def send(stage):
    """3. Three friends on the way to the next base."""
    spots = world.trail(stage)
    stage.actor('rust', ahead, at=(3.4, -1.5, 0), yaw=34)
    stage.actor('guide', stride(.10, .2, 2), at=(-1.5, -.8, 0), yaw=30)
    sheet = props.paper_map(stage, 'held')
    me = stage.actor('slate', map_walk(sheet), at=(-5.8, -1.2, 0), yaw=30)
    props.attach(me, sheet, 'chest', (0, -1.72, 5.05), (0, -.50, .87), (0, .87, .50))
    put(props.pin(stage, 'open', glow=True), (8.6, -1.9, .02), (0, 0, -14), 1.35)
    stage.camera(**{**FRAMES['trail'], 'look': (.1, 0, 6.8), 'tall': 21.4})


def team(stage):
    """The three as one game piece, seen from the camera of the board."""
    ground(stage)
    stage.actor('guide', stride(.10, up=-12), at=(0, -.6, 0), yaw=16)
    stage.actor('rust', wave, at=(3.5, .5, 0), yaw=6)
    stage.actor('slate', stride(.58, up=-10), at=(-3.5, .5, 0), yaw=20)
    stage.camera(look=(.55, 0, 5.5), tall=16.4, pitch=36, aspect=1, distance=60)


def campfire(stage):
    """The day is over: all three around the fire."""
    world.camp(stage, dusk=True)
    stage.actor('guide', wave, at=(-.7, -2.0, 0), yaw=6)
    stage.actor('rust', sit(1.3, 5, (2, 4, 10)), at=(11.0, .35, 0), yaw=-24)
    stage.actor('slate', warm, at=(4.4, -.9, 0), yaw=34)
    stage.camera(**{**FRAMES['camp'], 'aspect': 1.7, 'tall': 21.4, 'look': (.6, 0, 6.8)})
    light.mood(stage.scene, 'dusk')


def organizer(stage):
    """Following the game on a tablet."""
    ground(stage)
    tab = props.tablet(stage)
    me = stage.actor('rust', tablet_pose(tab), yaw=-22)
    props.attach(me, tab, 'chest', (0, -1.60, 5.15), (0, -.50, .87), (0, .87, .50))
    stage.camera(look=(.1, 0, 5.5), tall=13.4, pitch=8, aspect=.8)


def kit_phone(stage):
    put(props.phone(stage), (-.62, 0, 5.4), (0, 0, 24))
    put(props.phone(stage, 'screen_checkin.png', case='#b5482f'), (.72, .35, 5.4), (0, 0, 205))
    stage.camera(look=(0, 0, 5.4), tall=2.35, aspect=1., pitch=5)


def kit_tags(stage):
    """Two tags on a branch, one just touched."""
    from props_paint import wood
    beam = prop('Branch', stage.set)
    sculpt('Branch', lambda P: capsule(P, (0, 0, -1.62), (0, 0, 1.62), .24) + .02 * np.sin(P[2] * 4 + 3 * P[0]), (-.4, -.4, -2), (.4, .4, 2), .02, wood('Branch wood', heart=(.05, .05)), beam)
    put(beam, (0, 0, 5), (0, 86, 0))
    put(props.hanging_tag(stage, over=.24), (-.82, 0, 5.04), (0, 0, 0))
    put(props.hanging_tag(stage, tap=True, color='#b5482f'), (.86, -.32, 4.95), (0, 0, 0))
    stage.camera(look=(0, 0, 4.12), tall=4.0, aspect=1., yaw=-20, pitch=6)


def kit_map(stage):
    put(props.paper_map(stage), (0, 0, 0), (0, 0, 14))
    stage.camera(look=(0, 0, .1), tall=4.15, aspect=1., pitch=42)
