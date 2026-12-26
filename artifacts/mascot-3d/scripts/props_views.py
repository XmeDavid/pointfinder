"""Preview scenes for the props: ./bench.sh props renders/x.png scripts/stage.py renders/x.png props_views:phone 700 20"""
import props
from kit import *


def phone(stage):
    put(props.phone(stage), (-1.15, 0, 5.4), (0, 0, 24))
    put(props.phone(stage, 'screen_checkin.png', case='#b5482f'), (1.15, 0, 5.4), (0, 0, 205))
    stage.camera(look=(0, 0, 5.4), tall=2.3, aspect=1.6, yaw=0, pitch=5)


def tablet(stage):
    put(props.tablet(stage), (0, 0, 5.4), (-8, 0, 20))
    stage.camera(look=(0, 0, 5.4), tall=2.4, aspect=1.3, pitch=5)


def laptop(stage):
    put(props.laptop(stage), (0, 0, 4), (0, 0, 24))
    stage.camera(look=(0, .4, 4.95), tall=3.3, aspect=1.3, pitch=20)


def post(stage):
    put(props.post(stage, tap=True, root=.03), (0, 0, 0), (0, 0, 24))
    stage.camera(look=(0, 0, 2.92), tall=6.8, aspect=.5, pitch=6)


def tag(stage):
    from props_paint import wood
    beam = prop('Rail', stage.set)
    sculpt('Rail', lambda P: capsule(P, (0, 0, -3), (0, 0, 3), .28) + .02 * np.sin(P[2] * 4 + 3 * P[0]), (-.4, -.4, -2), (.4, .4, 2), .02, wood('Rail wood', heart=(.05, .05)), beam)
    put(beam, (0, 0, 5), (0, 90, 0))
    put(props.hanging_tag(stage, over=.28), (-.85, 0, 5), (0, 0, 0))
    put(props.hanging_tag(stage, tap=True, color='#b5482f'), (.95, -.36, 5), (0, 0, 0))
    stage.camera(look=(0, 0, 4.12), tall=3.3, aspect=1.3, yaw=-24, pitch=6)


def plaque(stage):
    put(props.plaque(stage, tap=True), (0, 0, 0), (0, 0, 24))
    stage.camera(look=(0, 0, 1.2), tall=3.6, aspect=1.2, pitch=14)


def pins(stage):
    for i, s in enumerate(props.STATES):
        put(props.pin(stage, s, glow=s == 'open'), (2.05 * (i - 1.5), 0, 0), (0, 0, 18))
    stage.camera(look=(0, 0, 1.45), tall=3.4, aspect=2.5, pitch=12)


def map_flat(stage):
    put(props.paper_map(stage), (0, 0, 0), (0, 0, 14))
    stage.camera(look=(0, 0, .1), tall=3.0, aspect=1.4, pitch=38)


def map_held(stage):
    put(props.paper_map(stage, 'held'), (0, 0, 5.4), (0, 0, 18))
    stage.camera(look=(0, 0, 5.4), tall=2.8, aspect=1.45, pitch=8)


def cards(stage):
    put(props.join_card(stage), (-.85, 0, 4.5), (-4, 0, 16))
    put(props.challenge_card(stage), (.85, 0, 4.5), (-4, 0, 16))
    stage.camera(look=(0, 0, 5.4), tall=2.2, aspect=1.5, pitch=3)


def flags(stage):
    put(props.flag(stage, 'rust'), (-1.9, 0, 0), (0, 0, 12))
    put(props.flag(stage, 'blue', 'flag'), (.9, 0, 0), (0, 0, 12))
    stage.camera(look=(.35, 0, 3.9), tall=3.4, aspect=1.6, pitch=4)


def bottle(stage):
    put(props.bottle(stage), (0, 0, 0), (0, 0, 20))
    stage.camera(look=(0, 0, .93), tall=2.1, aspect=.7, pitch=10)


def lantern(stage):
    put(props.lantern(stage), (0, 0, 0), (0, 0, 24))
    stage.camera(look=(0, 0, 1.22), tall=2.7, aspect=.7, pitch=10)


def binoculars(stage):
    put(props.binoculars(stage), (0, 0, 5.4), (0, 0, 32))
    stage.camera(look=(0, 0, 5.4), tall=1.75, aspect=1.5, pitch=20)


def notebook(stage):
    put(props.notebook(stage), (0, 0, 0), (0, 0, 24))
    stage.camera(look=(0, 0, .1), tall=1.9, aspect=1.2, pitch=42)


def backpack(stage):
    put(props.backpack(stage), (0, 0, 0), (0, 0, 28))
    stage.camera(look=(0, 0, 1.85), tall=4.4, aspect=1.15, pitch=10)


# ------------------------------------------------------------------ in the guide's hands
def show_pose(me, u):
    me.stand(8, 14)
    me.hands('relaxed', 'grip')
    me.turn('chest', z=-6, y=-2)
    me.turn('head', z=14, y=5, x=2)
    me.hold_strap()
    me.eyes(.2)
    props.reach(me, 'L', 'phone', (2.15, -1.55, 5.75), up=(.10, .10, 1), front=(-.12, -1, .06), pole=(.3, .2, -1))


def guide_show(stage):
    """Showing the screen to us."""
    me = stage.actor('guide', show_pose, yaw=8)
    props.hold(me, props.phone(stage), 'L')
    stage.camera(look=(.4, 0, 5.35), tall=12.1)


def read_pose(me, u):
    me.stand(7, 12)
    me.hands('relaxed', 'relaxed')
    me.turn('chest', x=3)
    me.turn('head', x=15, z=8)
    me.aim('upper_arm.R', (-.42, .05, -1), (0, -1, 0))
    me.aim('forearm.R', (-.10, -.28, -1), (.2, -1, 0))
    me.aim('hand.R', (-.02, -.25, -1), (.2, -1, 0))
    props.reach(me, 'L', 'phone', (.25, -1.92, 5.3), up=(0, -.62, .8), front=(-.05, .8, .62))


def guide_read(stage):
    me = stage.actor('guide', read_pose, yaw=-38)
    props.hold(me, props.phone(stage, 'screen_challenge.png'), 'L')
    stage.camera(look=(0, 0, 5.35), tall=12.1, pitch=10)


POST_AT, POST_YAW = (1.15, -2.55), -122.             # in the guide's own space


def tap_pose(me, u):
    """The upper back of the phone, where its antenna is, meets the plate."""
    me.stand(8, 10)
    me.hands('relaxed', 'grip')
    me.turn('spine', x=8)
    me.turn('chest', x=2, z=-20)
    me.turn('head', x=3, z=16)
    me.hold_strap()
    a, roll, tilt = math.radians(POST_YAW), math.radians(22), .55
    out = np.array((math.sin(a), -math.cos(a), 0))
    side = np.cross((0, 0, 1), out)
    up = np.array((0, 0, 1)) * math.cos(roll) + side * math.sin(roll) - out * tilt
    up /= np.linalg.norm(up)
    plate = np.array((*POST_AT, 4.97)) + out * .585
    props.reach(me, 'L', 'phone', plate - up * .70, up=up, front=out + (0, 0, tilt), pole=(1, .4, -.5))


def guide_tap(stage):
    yaw = 60
    me = stage.actor('guide', tap_pose, at=(-1.5, 0, 0), yaw=yaw)
    props.hold(me, props.phone(stage, 'screen_checkin.png'), 'L')
    post = props.post(stage, tap=True, root=.03)
    post.matrix_world = me.rig.matrix_world @ put(post, (*POST_AT, 0), (0, 0, POST_YAW)).matrix_basis
    stage.camera(look=(0, 0, 5.35), tall=12.1, pitch=5)


MAP_AT, MAP_UP, MAP_FRONT = (0, -1.50, 5.45), (0, -.50, .87), (0, .87, .50)


def map_pose(sheet):
    def pose(me, u):
        me.stand(8, 14)
        me.hands()
        me.turn('spine', x=4)
        me.turn('chest', x=3)
        me.turn('head', x=9, z=-7, y=-3)
        props.both(me, sheet, MAP_AT, MAP_UP, MAP_FRONT)
    return pose


def guide_map(stage):
    sheet = props.paper_map(stage, 'held')
    me = stage.actor('guide', map_pose(sheet), yaw=-24)
    props.attach(me, sheet, 'chest', MAP_AT, MAP_UP, MAP_FRONT)
    stage.camera(look=(0, -.5, 5.35), tall=12.1, pitch=16)


def near(scene, look, tall, **k):
    """The same scene from close by."""
    def view(stage):
        scene(stage)
        stage.camera(look=look, tall=tall, **k)
    return view


show_near = near(guide_show, (2.3, -1.5, 5.6), 3.2)
show_side = near(guide_show, (2.3, -1.5, 5.6), 3.2, yaw=75, pitch=10)
show_back = near(guide_show, (2.3, -1.5, 5.6), 3.2, yaw=160, pitch=10)
tap_near = near(guide_tap, (.75, -.6, 5.0), 3.6, pitch=8)
tap_side = near(guide_tap, (.75, -.6, 5.0), 3.6, yaw=-62, pitch=20)
map_near = near(guide_map, (0, -1.5, 5.3), 4.4, yaw=20, pitch=12)
map_over = near(guide_map, (0, -1.5, 5.3), 5., yaw=115, pitch=38)


def qr(stage):
    """Straight on, for checking that the code can be read."""
    put(props.join_card(stage), (0, 0, 4.5), (0, 0, 12))
    stage.camera(look=(0, 0, 5.38), tall=2., aspect=.8)


def backpack_back(stage):
    put(props.backpack(stage), (0, 0, 0), (0, 0, 205))
    stage.camera(look=(0, 0, 1.85), tall=4.4, aspect=1.15, pitch=10)


def gear_pose(me, u):
    """A flag in one hand and a lantern in the other."""
    me.stand(8, 14)
    me.hands()
    me.turn('head', z=8, y=3)
    props.reach(me, 'L', 'pole', (1.95, -1.15, 4.7), up=(.04, 0, 1), front=(-.45, -1, 0), pole=(.6, .3, -1))
    props.reach(me, 'R', 'handle', (-2.05, -.45, 3.95), up=(0, 0, 1), front=(1, 0, 0), pole=(-.3, 1, -.2))


def guide_gear(stage):
    me = stage.actor('guide', gear_pose, yaw=6)
    pole = props.flag(stage, 'rust', height=8.3)
    props.hold(me, pole, 'L', 'pole', grip=(0, 0, 4.7))
    props.hold(me, props.lantern(stage), 'R', 'handle')
    stage.camera(look=(.9, 0, 5.35), tall=12.1, aspect=.95)


def bottle_pose(me, u):
    me.stand(8, 14)
    me.hands('relaxed', 'relaxed')
    me.turn('head', z=10)
    me.aim('upper_arm.R', (-.42, .05, -1), (0, -1, 0))
    me.aim('forearm.R', (-.10, -.28, -1), (.2, -1, 0))
    me.aim('hand.R', (-.02, -.25, -1), (.2, -1, 0))
    props.reach(me, 'L', 'bottle', (1.55, -1.75, 5.0), up=(0, 0, 1), front=(-.3, -1, 0), pole=(.8, .2, -1))


def guide_bottle(stage):
    me = stage.actor('guide', bottle_pose, yaw=8)
    props.hold(me, props.bottle(stage), 'L', 'bottle', grip=(0, 0, .62))
    stage.camera(look=(.4, 0, 5.35), tall=12.1)


bottle_near = near(guide_bottle, (1.8, -1.5, 5.3), 3.2)
bottle_back = near(guide_bottle, (1.8, -1.5, 5.3), 3.2, yaw=170, pitch=10)
