"""The 17 small pictures used across the app and the website, one function each.

./bench.sh moments "renders/" scripts/site_batch.py renders 16 .6 moments:welcome:500 moments:join:500

Poses are in the character's own space: faces -y, its left is +x. A positive yaw turns a character to the right of the picture.
"""
import math
import bpy
import numpy as np
from mathutils import Matrix, Vector
import hand, props
import moments_props as extra
from ground import ground
from kit import prop, put
from poses import thumbs_up, walk, wave
from site_scenes import beside
from world_ground import log


# ------------------------------------------------------------------ camera
def points(stage):
    """Where everything visible is, in the world."""
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    out = []
    for o in stage.scene.objects:
        if o.type != 'MESH' or o.hide_render or o.name.startswith('Tap ring'):
            continue
        ev = o.evaluated_get(deps)
        n = len(ev.data.vertices)
        co = np.empty(n * 3, np.float32)
        ev.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)[::max(1, n // 4000)]
        m = np.array(ev.matrix_world)
        out.append(co @ m[:3, :3].T + m[:3, 3])
    return np.vstack(out)


def fit(stage, pitch=9., yaw=0., fill=.88, distance=44., shift=(0, 0)):
    """Fill the square: the larger side of what is on stage takes up `fill` of the picture."""
    p = points(stage)
    a, b = math.radians(yaw), math.radians(pitch)
    back = np.array((math.sin(a) * math.cos(b), -math.cos(a) * math.cos(b), math.sin(b)))
    right = np.array((math.cos(a), math.sin(a), 0))
    up = np.cross(back, right)
    look = (p.min(0) + p.max(0)) / 2
    for _ in range(4):
        q = p - look
        k = distance / (distance - q @ back)
        x, z = q @ right * k, q @ up * k
        look = look + right * (x.min() + x.max()) / 2 + up * (z.min() + z.max()) / 2
    tall = max(np.ptp(x), np.ptp(z)) / fill
    look = look + right * shift[0] * tall + up * shift[1] * tall
    print(f'FIT {np.ptp(x):.1f} x {np.ptp(z):.1f}, tall {tall:.1f}')
    stage.camera(look=tuple(look), tall=tall, yaw=yaw, pitch=pitch, aspect=1., distance=distance)


# ------------------------------------------------------------------ posing
def arm(me, side, upper, fore, palm, thumb, face=(0, -1, .2)):
    """Aim an arm bone by bone. Directions are given for the left arm and mirrored for the right."""
    k = 1 if side == 'L' else -1
    f = lambda v: (v[0] * k, v[1], v[2])
    me.aim(f'upper_arm.{side}', f(upper), f(face))
    me.aim(f'forearm.{side}', f(fore), f(thumb))
    me.aim(f'hand.{side}', f(palm), f(thumb))


def hang(me, side, out=.42, front=-.28):
    arm(me, side, (out, .05, -1), (.10, front, -1), (.02, front, -1), (-.2, -1, 0))


def pinch(me, side, at, into, front, pole=None):
    """Take a sheet by its edge: fingers behind it pointing `into` the sheet, the thumb on the side that faces `front`."""
    t = np.cross(front, into) * (1 if side == 'L' else -1)
    props.reach(me, side, 'sheet', at, tuple(t), front, pole)


def where(me, bone, tail=False):
    b = me.pb[bone]
    return np.array(b.tail if tail else b.head)


def wear(me, thing, bone, at, up, front=(1, 0, 0)):
    """Fix a prop to a bone at a place on the resting body, so that it follows the pose."""
    b, size = me.pb[bone], thing.scale.copy()
    props.attach(me, thing, bone, at, up, front)
    thing.matrix_world = me.rig.matrix_world @ b.matrix @ b.bone.matrix_local.inverted() @ me.rig.matrix_world.inverted() @ thing.matrix_world
    thing.scale = size
    bpy.context.view_layer.update()


def own(me, point):
    """A place in the world, seen from the character."""
    at, yaw = me.mark
    return tuple(Matrix.Rotation(math.radians(-yaw), 3, 'Z') @ (Vector(point) - Vector(at)))


def seat(me, height, lean, legs, head=(0, 0, 0)):
    """Hips on a seat. legs holds (ankle, pitch, toe) for the left and the right foot."""
    me.shift_hips(0, 0, height + .72 - 4.15)
    me.turn('hips', x=lean * .25)
    me.turn('spine', x=lean * .75)
    for s, (at, pitch, toe) in zip('LR', legs):
        me.leg(s, at, pitch, toe)
    me.turn('head', x=head[0], y=head[1], z=head[2])


# ------------------------------------------------------------------ the moments
def welcome(stage):
    """First visit: he comes towards you, waving, next to an open base."""
    def pose(me, u):
        walk(me, .50)
        me.hands('open', 'relaxed')
        me.turn('chest', y=-5)
        me.turn('head', z=-4, y=9, x=2)
        arm(me, 'L', (1, -.25, .16), (.62, -.28, 1), (.45, -.24, 1), (-.95, 0, .35))
    ground(stage)
    stage.actor('guide', pose, at=(1.3, 0, 0), yaw=-16)
    put(props.pin(stage, 'open', glow=True), (-3.1, .3, 0), (0, 0, 16), 2.15)
    fit(stage, 9)


def signin(stage):
    """Back again: walking in with a short hello, thumb in the pack strap."""
    def pose(me, u):
        walk(me, .98)
        me.hands('open', 'grip')
        me.turn('chest', y=-3)
        me.turn('head', z=-26, y=9, x=3)
        me.eyes(-.3)
        arm(me, 'L', (.75, -.75, -.45), (.45, -.45, 1), (.25, -.15, 1), (-.95, -.35, .2))
        me.hold_strap()
    ground(stage)
    stage.actor('rust', pose, yaw=40)
    fit(stage, 8)


def join(stage):
    """Come and join: the team flag goes into the ground and the free hand calls you over."""
    def pose(me, u):
        me.hands('relaxed', 'relaxed')
        me.shift_hips(.18, .05, -.22)
        me.turn('hips', y=3, z=6)
        me.leg('L', (1.05, .30, .953), 0, 10)
        me.leg('R', (-1.15, -.55, .953), 0, 24)
        me.turn('spine', y=-7, x=3)
        me.turn('chest', z=-10)
        me.turn('head', y=11, z=-6, x=2)
        props.reach(me, 'L', 'pole', (2.35, -1.50, 5.5), up=(.03, .0, 1), front=(-.45, -1, 0), pole=(.8, .3, -.6))
        arm(me, 'R', (.95, -.35, -.35), (.95, -.62, .42), (.55, -.55, .62), (.75, -.75, -.25))
    ground(stage)
    me = stage.actor('slate', pose, yaw=-8)
    props.hold(me, props.flag(stage, 'rust', height=9.2), 'L', 'pole', grip=(0, 0, 5.5))
    fit(stage, 8)


def inbox(stage):
    """Something for you: he holds out a big sealed letter."""
    at, up, front = (.05, -2.12, 5.15), (0, .22, 1), (0, -1, .22)

    def pose(me, u):
        me.shift_hips(0, -.10, -.16)
        me.leg('L', (1.05, -.85, .953), 0, 12)
        me.leg('R', (-1.0, .75, 1.10), -16, 14)
        me.turn('spine', x=12)
        me.turn('chest', x=4)
        me.turn('head', x=-12, y=9, z=5)
        for s, k in (('L', 1), ('R', -1)):
            pinch(me, s, (at[0] + 1.50 * k, at[1] - .02, at[2] - .35), (-k, 0, .35), front, (.9 * k, .4, -.6))
    ground(stage)
    me = stage.actor('guide', pose, yaw=-28)
    props.attach(me, extra.envelope(stage), 'chest', at, up, front)
    fit(stage, 7)


def empty_games(stage):
    """Nothing here yet, but a plan about to start: slate thinks over an unrolled map."""
    def pose(me, u):
        me.hands('relaxed', 'relaxed')
        me.shift_hips(.14, .05, -.06)
        me.turn('hips', y=3)
        me.leg('L', (.95, .0, .953), 0, 14)
        me.leg('R', (-.10, .95, 1.42), -40, 0)
        me.turn('spine', x=5, y=-3)
        me.turn('head', x=9, y=-12, z=4)
        props.reach(me, 'L', 'phone', (1.0, -1.45, 4.85), up=(-.10, -.25, 1), front=(.15, 1, .25), pole=(.9, .3, -.7), at=BOOK)
        me.reach('R', tuple(where(me, 'head') + (-1.02, -1.30, -.62)), (-1, .2, -.8), (.45, .30, .62), (0, -1, .2), (-.75, -.25, .66))
    ground(stage)
    me = stage.actor('slate', pose, at=(1.5, 1.0, 0), yaw=-30)
    book = props.notebook(stage)
    pen = next(c for c in book.children if c.name.startswith('Pencil'))
    pen.parent, pen.scale = None, (1.5,) * 3
    # It lies on its back, so stand it up before it goes into the hand like a phone
    stand = prop('Book stand', stage.props)
    book.scale = (1.2,) * 3
    book.parent, book.rotation_euler, book.location = stand, (math.radians(-90), math.pi, 0), (0, .0, 0)
    props.hold(me, stand, 'L', 'phone', at=BOOK)
    wear(me, pen, 'head', (1.98, .75, 7.98), (-.10, -1, .16))
    put(props.paper_map(stage, size=1.75, amount=1.1), (-1.7, -2.6, 0), (0, 0, 10))
    fit(stage, 20)


BOOK = (.62, .20, .24)


def empty_play(stage):
    """Nothing to play yet: rust waits on a rock, chin on hand."""
    top = 1.35

    def pose(me, u):
        me.hands('fist', 'relaxed')
        seat(me, top, 30, (((1.05, -1.70, .953), 0, 14), ((-1.15, -2.05, .953), 0, 16)), (-22, 10, -6))
        elbow = where(me, 'shin.L') + (.10, -.10, .78)
        a = where(me, 'upper_arm.L')
        me.aim('upper_arm.L', elbow - a, (0, -1, .2))
        chin = where(me, 'head') + (.75, -1.02, -.12)
        me.aim('forearm.L', chin - where(me, 'forearm.L'), (-.6, .8, 0))
        me.aim('hand.L', (-.35, .1, 1), (-.6, .8, 0))
        knee = where(me, 'shin.R')
        props.reach(me, 'R', 'phone', tuple(knee + (.25, -1.35, .25)), up=(.55, -.5, .30), front=(-.1, .3, 1), pole=(-1, .3, -.3))
    ground(stage)
    extra.boulder(stage, (1.75, 1.35), top, 3)
    me = stage.actor('rust', pose, at=(0, -.35, 0), yaw=24)
    props.hold(me, props.phone(stage), 'R')
    fit(stage, 9)


def no_results(stage):
    """Nothing found: he looks far ahead over his binoculars."""
    at = (-.05, -1.75, 6.62)

    def pose(me, u):
        me.hands('relaxed', 'relaxed')
        me.shift_hips(0, -.35, -.30)
        me.leg('L', (1.0, -1.45, .953), 0, 10)
        me.leg('R', (-1.0, 1.15, 1.30), -32, 8)
        me.turn('spine', x=15)
        me.turn('chest', x=4)
        me.turn('head', x=-14, z=-16, y=-4)
        props.reach(me, 'R', 'bottle', (at[0] - .42, at[1] - .55, at[2] - .02), up=(.1, -1, .06), front=(.55, 0, .85), pole=(-.5, .2, -1))
        me.fingers('L', 'pinch')
        me.reach('L', (2.22, -1.62, 7.50), (1, .1, -.5), (-.42, -.42, .80), (0, -1, .2), (-.70, .60, .0))
    ground(stage)
    me = stage.actor('guide', pose, yaw=34)
    glasses = props.binoculars(stage)
    glasses.scale = (1.15,) * 3
    props.attach(me, glasses, 'chest', at, (0, .06, 1), (0, -1, .06))
    fit(stage, 5)


def first_base(stage):
    """The first base goes down onto its place."""
    ground(stage, z=-.9)
    extra.meadow(stage)
    pin = put(props.pin(stage, 'open', glow=True), (0, 0, .03), (0, 0, 12), 1.45)
    for c in pin.children:
        if c.name.startswith('Pin head'):
            c.location.z = .13
            c.rotation_euler = (0, math.radians(8), 0)
        elif c.name.startswith('Pin stand'):
            c.hide_render = True
    fit(stage, 24, fill=.86)


def arrived(stage):
    """You are here: the phone touches the tag and he looks up at you."""
    at, turned = (1.95, -2.05), -92.

    def pose(me, u):
        me.shift_hips(.10, -.05, -.05)
        me.leg('L', (1.0, -.50, .953), 0, 12)
        me.leg('R', (-.95, .45, 1.06), -12, 14)
        me.hands('relaxed', 'grip')
        me.turn('spine', x=7)
        me.turn('chest', x=2, z=-14)
        me.hold_strap()
        me.turn('head', z=-38, x=-4, y=10)
        me.eyes(-.35)
        a, roll, tilt = math.radians(turned), math.radians(14), .42
        out = np.array((math.sin(a), -math.cos(a), 0))
        up = np.array((0, 0, 1)) * math.cos(roll) + np.cross((0, 0, 1), out) * math.sin(roll) - out * tilt
        up /= np.linalg.norm(up)
        plate = np.array((*at, 4.97)) + out * .585
        props.reach(me, 'L', 'phone', plate - up * .70, up=up, front=out + (0, 0, tilt), pole=(1, .5, -.25))
    ground(stage)
    me = stage.actor('guide', pose, at=(-1.5, 0, 0), yaw=62)
    props.hold(me, props.phone(stage, 'screen_checkin.png'), 'L')
    beside(me, props.post(stage, tap=True, root=.0), (*at, 0), turned)
    fit(stage, 8)


def sent(stage):
    """Off it goes: slate has just let go of a paper plane."""
    def pose(me, u):
        me.hands('open', 'relaxed')
        me.shift_hips(0, -.55, -.42)
        me.turn('hips', z=-12)
        me.leg('R', (-.75, -1.75, .953), 0, 6)
        me.leg('L', (.85, 1.55, 1.50), -46, 6)
        me.turn('spine', x=13)
        me.turn('chest', x=5, z=-16)
        me.turn('head', x=-20, z=14, y=-6)
        arm(me, 'L', (.10, -1, .50), (-.05, -1, .55), (0, -1, .25), (-1, 0, .1))
        arm(me, 'R', (.55, .75, -.55), (.35, .75, -.35), (.2, .8, -.2), (0, -.5, -1))
    ground(stage)
    stage.actor('slate', pose, at=(-2.3, 0, 0), yaw=60)
    put(extra.paper_plane(stage), (3.7, -1.6, 9.9), (0, 0, 0), 1.25)
    aim_plane(stage, (1, -.25, .30), -42)
    fit(stage, 8)


def guide(stage):
    """The help bubbles: that one! A thumb in the pack strap, the other arm shows the way."""
    def pose(me, u):
        me.hands('point', 'grip')
        me.shift_hips(-.14, 0, -.10)
        me.turn('hips', y=-5)
        me.leg('R', (-.85, .15, .953), 0, 14)
        me.leg('L', (1.25, -.60, .953), 0, 26)
        me.turn('spine', y=5)
        me.turn('chest', y=4, z=8)
        me.turn('head', y=7, z=20, x=-5)
        me.eyes(.3)
        arm(me, 'L', (1, -.35, .18), (1, -.40, .62), (1, -.36, .58), (-.45, -.55, .8))
        me.hold_strap()
    ground(stage)
    stage.actor('guide', pose, yaw=-4)
    fit(stage, 8)


def aim_plane(stage, nose, bank=0.):
    """Point the plane's nose along a direction and bank it (degrees)."""
    ob = next(o for o in stage.props.objects if o.name.startswith('Paper plane'))
    y = -Vector(nose).normalized()
    z = (Vector((0, 0, 1)) - y * y.z).normalized()
    m = Matrix((y.cross(z), y, z)).transposed()
    ob.rotation_euler = (m @ Matrix.Rotation(math.radians(bank), 3, 'Y')).to_euler()
    return ob


def approved(stage):
    """Well done: thumbs up, leaning on a completed base."""
    def pose(me, u):
        me.hands('thumbs up', 'relaxed')
        me.shift_hips(-.10, 0, -.10)
        me.turn('hips', y=-5)
        me.leg('R', (-.55, .0, .953), 0, 12)
        me.leg('L', (-.62, -1.15, 1.42), -44, -4)
        me.turn('spine', y=-7)
        me.turn('chest', y=-3, z=-6)
        me.turn('head', y=14, z=6, x=2)
        arm(me, 'L', (.85, -.52, -.45), (.38, -.80, .75), (-.10, -1, .22), (.10, 0, 1))
        arm(me, 'R', (1, -.10, -.02), (.75, -.65, .0), (.7, -.7, -.35), (-.5, -1, .3))
    ground(stage)
    stage.actor('guide', pose, at=(1.0, 0, 0), yaw=-6)
    put(props.pin(stage, 'completed'), (-2.35, .15, 0), (0, 0, 10), 2.05)
    fit(stage, 8)


def try_again(stage):
    """Not quite: the plane came down nose first. Slate takes it lightly."""
    def pose(me, u):
        me.hands('relaxed', 'relaxed')
        me.shift_hips(-.22, 0, -.06)
        me.turn('hips', y=-5)
        me.leg('R', (-.95, .1, .953), 0, 14)
        me.leg('L', (1.25, -.55, .953), 0, 30)
        me.turn('spine', y=5, x=5)
        me.turn('head', x=15, z=16, y=14)
        me.eyes(.25)
        me.reach('L', (1.62, .05, 4.55), (1, .55, -.1), (-.65, -.45, -.55), (0, -1, .2), (-.2, -.7, .5))
        me.reach('R', (-1.55, .55, 7.15), (-1, .1, .6), (.75, .45, .25), (0, -1, .2), (.0, -.3, 1))
    ground(stage)
    stage.actor('slate', pose, at=(-1.2, .5, 0), yaw=6)
    put(extra.paper_plane(stage), (3.2, -1.0, 1.95), size=1.25)
    aim_plane(stage, (-.50, .10, -1), 62)
    fit(stage, 9)


def finished(stage):
    """All three on the summit."""
    top, peak = 1.5, 3.1

    def leader(me, u):
        me.hands('relaxed', 'grip')
        me.shift_hips(0, 0, -.08)
        me.leg('L', (1.05, -.35, .953), 0, 16)
        me.leg('R', (-1.0, .25, .953), 0, 20)
        me.turn('spine', x=-4)
        me.turn('chest', y=-7)
        me.turn('head', y=9, x=-3)
        props.reach(me, 'L', 'pole', (2.15, -.75, 7.5), up=(.06, 0, 1), front=(-.45, -1, 0), pole=(1, .2, -.3))
        me.hold_strap()

    def jump(me, u):
        me.hands('fist', 'fist')
        me.shift_hips(0, 0, .95)
        me.turn('spine', x=-5, y=-5)
        me.leg('L', (1.05, .75, 2.55), -52, 14)
        me.leg('R', (-1.05, -.60, 2.25), -24, 14)
        me.turn('head', x=-6, y=-6, z=4)
        arm(me, 'L', (.80, -.45, .75), (.10, -.35, 1), (.02, -.2, 1), (-.95, 0, .2))
        arm(me, 'R', (1, -.15, .55), (.60, -.15, 1), (.45, -.15, 1), (-.95, 0, .3))
    ground(stage, height=120.)
    extra.boulder(stage, (6.0, 3.1), top, 5)
    put(extra.boulder(stage, (2.3, 1.7), peak, 1), (0, 1.5, 0))
    me = stage.actor('guide', leader, at=(-.1, 1.3, peak))
    props.hold(me, props.flag(stage, 'rust', height=6.4), 'L', 'pole', grip=(0, 0, 2.0))
    stage.actor('rust', jump, at=(-4.5, -1.0, top), yaw=10)
    stage.actor('slate', thumbs_up, at=(4.15, -1.1, top), yaw=-14)
    fit(stage, 9)


def all_reviewed(stage):
    """Everything is done: rust leans back with a drink."""
    def pose(me, u):
        me.hands('relaxed', 'relaxed')
        seat(me, 1.22, -12, (((1.0, -2.85, 1.05), 24, 16), ((-1.1, -1.75, .953), 0, 16)), (6, 9, -10))
        props.reach(me, 'L', 'bottle', (1.75, -1.75, 4.35), up=(.12, -.1, 1), front=(-.3, -1, 0), pole=(.8, .3, -1))
        me.reach('R', (-1.75, .55, 1.75), (-.8, .6, .1), (-.5, .15, -.75), (0, -1, .2), (.3, -1, .1))
    ground(stage)
    put(log(5.4, .60, 1, True, stage.set), (-.6, .2, 0), (0, 0, 4))
    me = stage.actor('rust', pose, at=(.7, .1, 0), yaw=22)
    props.hold(me, props.bottle(stage), 'L', 'bottle', grip=(0, 0, .62))
    lap = props.laptop(stage, opening=1.)
    # On its hinge against the log, lid to the front
    lap.rotation_euler = (Matrix.Rotation(math.radians(78), 3, 'X') @ Matrix.Rotation(math.pi, 3, 'Z')).to_euler()
    lap.location = (-2.2, -1.05, 1.05)
    fit(stage, 10)


def offline(stage):
    """No signal: up on a rock, on tiptoe, phone as high as it goes."""
    top = 1.25

    def pose(me, u):
        me.hands('hold phone', 'open')
        me.shift_hips(.10, 0, .44)
        me.turn('hips', y=-4)
        me.leg('L', (.42, .10, 1.50), -48, 6)
        me.leg('R', (-1.35, .85, 2.05), -55, 10)
        me.turn('spine', y=-6, x=-4)
        me.turn('chest', y=-8)
        me.turn('head', y=-6, x=-17, z=22)
        me.eyes(.3)
        arm(me, 'L', (.52, -.12, 1), (.20, -.10, 1), (.02, -.05, 1), (-.95, -.25, 0))
        arm(me, 'R', (1, .10, -.10), (1, -.15, .10), (1, -.1, .35), (0, -1, .1))
    ground(stage, height=120.)
    extra.boulder(stage, (1.75, 1.5), top, 2)
    me = stage.actor('guide', pose, at=(-.4, -.1, top), yaw=10)
    phone = props.phone(stage)
    phone.scale = (1.15,) * 3
    props.hold(me, phone, 'L', at=(1.0, .10, .235), up=(1, .12, 0))
    fit(stage, 7)


def lost(stage):
    """Page not found: map upside down, two signs, no idea."""
    at, up, front = (.55, -2.20, 5.15), (-.38, .22, -.90), (-.72, .18, .66)
    x = np.array(props.upright(up, front)[0])
    side = min((1, -1), key=lambda k: np.linalg.norm(np.array(at) + x * k * 1.4 - (1.02, 0, 6.12)))
    edge = np.array(at) + x * side * 1.42

    def pose(me, u):
        me.hands('relaxed', 'relaxed')
        me.shift_hips(0, 0, -.06)
        me.leg('L', (1.0, -.30, .953), 0, 18)
        me.leg('R', (-.90, .35, .953), 0, -6)
        me.turn('spine', x=4, y=-4)
        me.turn('head', x=7, y=9, z=-26)
        me.reach('R', (-2.08, .30, 7.72), (-1, -.2, -.2), (.16, .22, 1), (0, -1, .2), (.1, 1, -.1))
        pinch(me, 'L', tuple(edge), tuple(-x * side), front, (1, .3, -.5))
    ground(stage)
    put(extra.signpost(stage), (-3.7, 1.6, 0), (0, 0, 6), 1.05)
    sheet = props.paper_map(stage, 'held')
    me = stage.actor('guide', pose, at=(1.6, -.4, 0), yaw=50)
    props.attach(me, sheet, 'chest', at, up, front)
    fit(stage, 9)


def squat(me, down, lean, feet=((1.15, -.55), (-1.15, .25)), toes=(20, 20), heel=0.):
    """Crouch: hips lowered between the feet, the body over the knees."""
    me.shift_hips(0, .35, -down)
    me.turn('hips', x=lean * .4)
    me.turn('spine', x=lean * .6)
    me.leg('L', (*feet[0], .953), 0, toes[0])
    me.leg('R', (*feet[1], .953 + .41 * heel), -36 * heel, toes[1])


def club(stage):
    """Three heads over one map."""
    def looks(me, u):                                # guide, behind the map, hands on his knees
        me.hands('relaxed', 'relaxed')
        me.shift_hips(0, .45, -.45)
        me.turn('hips', x=11)
        me.turn('spine', x=12)
        me.leg('L', (1.15, -.1, .953), 0, 20)
        me.leg('R', (-1.15, -.1, .953), 0, 20)
        me.turn('head', x=-24, z=-12, y=-7)
        for s, k in (('L', 1), ('R', -1)):
            knee = where(me, 'shin.' + s)
            me.reach(s, tuple(knee + (.22 * k, -.42, .75)), (k, .5, .3), (-.25 * k, -.55, -.75), (0, -1, .2), (-k, -.2, .2))

    def points_at(me, u):
        me.hands('point', 'relaxed')
        squat(me, 1.95, 44, heel=1.)
        me.turn('head', x=-30, z=-22, y=6)
        tip = Vector(own(me, (-1.1, -3.4, .30)))
        d = (tip - me.pb['upper_arm.L'].head).normalized()
        me.reach('L', tuple(tip - d * 1.18), (1, .1, .4), tuple(d), (0, -1, .2), (-1, 0, .1))
        knee = where(me, 'shin.R')
        me.reach('R', tuple(knee + (-.05, .35, .72)), (-1, .5, .2), (.35, -.85, -.35), (0, -1, .2), (.6, -.2, .7))

    def listens(me, u):
        me.hands('relaxed', 'relaxed')
        squat(me, 1.9, 16, ((1.15, .25), (-1.15, -.55)))
        me.turn('head', x=-14, z=26, y=8)
        for s, k in (('L', 1), ('R', -1)):
            knee = where(me, 'shin.' + s)
            me.reach(s, tuple(knee + (-.05 * k, .30, .72)), (k, .5, .2), (-.35 * k, -.85, -.35), (0, -1, .2), (-.6 * k, -.2, .7))
    ground(stage)
    put(props.paper_map(stage, size=1.75, amount=.8), (0, -3.4, 0))
    stage.actor('guide', looks, at=(0, 1.2, 0))
    stage.actor('rust', points_at, at=(-4.75, -2.6, 0), yaw=76)
    stage.actor('slate', listens, at=(4.75, -2.1, 0), yaw=-66)
    fit(stage, 27)
