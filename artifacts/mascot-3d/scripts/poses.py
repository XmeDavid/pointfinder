"""Performances. Each one poses an Actor for a phase u of a loop (0 to 1)."""
import math
import bpy
from mathutils import Vector
import hand


def loop(keys, u):
    """Smooth looping curve through (phase, value...) keys."""
    u %= 1
    n = len(keys)
    i = max(j for j in range(n) if keys[j][0] <= u + 1e-9)
    K = lambda j: [keys[j % n][0] + (j // n)] + list(keys[j % n][1:])
    p0, p1, p2, p3 = (K(j) for j in (i - 1, i, i + 1, i + 2))
    t = (u - p1[0]) / (p2[0] - p1[0])
    out = []
    for a, b, c, d in list(zip(p0, p1, p2, p3))[1:]:
        m1, m2 = (c - a) / (p2[0] - p0[0]) * (p2[0] - p1[0]), (d - b) / (p3[0] - p1[0]) * (p2[0] - p1[0])
        out.append((2 * t**3 - 3 * t**2 + 1) * b + (t**3 - 2 * t**2 + t) * m1 + (3 * t**2 - 2 * t**3) * c + (t**3 - t**2) * m2)
    return out


wavy = lambda u, n=1, shift=0.0: math.sin(2 * math.pi * (n * u + shift))


def rest(me, u):
    me.hands()


def relaxed(me, u):
    me.hands()
    me.stand(5, 8)
    me.turn('chest', x=0.8 * wavy(u))
    me.turn('head', x=-1.0 * wavy(u, 1, -0.1))
    for s, k in (('L', 1), ('R', -1)):
        me.aim(f'upper_arm.{s}', (0.42 * k, 0.05, -1), (0, -1, 0))
        me.aim(f'forearm.{s}', (0.10 * k, -0.28, -1), (-0.2 * k, -1, 0))
        me.aim(f'hand.{s}', (0.02 * k, -0.25, -1), (-0.2 * k, -1, 0))


def wave(me, u):
    me.hands('open', 'grip')
    me.stand(7, 14)
    me.turn('chest', y=-4 + 1.2 * wavy(u), x=0.6 * wavy(u, 2))
    me.turn('head', z=-6, y=7 + 2.5 * wavy(u, 1, -0.08))
    s, lag = wavy(u, 2), wavy(u, 2, -0.09)
    me.aim('upper_arm.L', (1, -0.25, 0.10 + 0.04 * s), (0.1, -1, 0))
    a = math.radians(31 + 11 * s)
    me.aim('forearm.L', (math.sin(a), -0.28, math.cos(a)), (-0.9, 0.0, 0.3))
    a = math.radians(22 + 17 * lag)
    me.aim('hand.L', (math.sin(a), -0.24, math.cos(a)), (-0.95, 0.0, 0.2))
    # Loose fingers trail the palm
    me.fingers('L', hand.blend('open', 'relaxed', .12 + .14 * wavy(u, 2, -.2)))
    me.hold_strap()
    me.blink(u, .62, .032)


def walk(me, u):
    me.hands()
    # Ankle path: phase, forwards, height, foot pitch
    path = [(0.0, -0.86, 1.08, 17), (0.10, -0.58, 0.95, 0), (0.34, 0.10, 0.95, 0), (0.50, 0.56, 1.03, -10), (0.60, 0.80, 1.36, -36), (0.72, 0.42, 1.72, -42), (0.88, -0.62, 1.42, 6)]
    side = math.cos(2 * math.pi * u)
    me.pb['root'].location = Vector((0, 0, 0))
    bpy.context.view_layer.update()
    m = me.pb['hips'].matrix.copy()
    m.translation += Vector((0.07 * wavy(u, 1, -0.02), 0, -0.20 + 0.065 * math.cos(4 * math.pi * (u - 0.31))))
    me.pb['hips'].matrix = m
    me.turn('hips', x=4, y=2.2 * wavy(u), z=-6 * side)
    me.turn('spine', z=5 * side)
    me.turn('chest', z=8 * side, y=-2.4 * wavy(u), x=1.2 * math.cos(4 * math.pi * (u - 0.1)))
    me.turn('neck', z=-3 * side)
    me.turn('head', x=-4 + 1.6 * math.cos(4 * math.pi * (u - 0.18)), z=-4 * side, y=1.8 * wavy(u, 1, -0.05))
    me.turn('pack', x=1.6 * math.cos(4 * math.pi * (u - 0.22)), y=1.5 * wavy(u, 1, -0.1))
    for s, k, o in (('L', 1, 0.0), ('R', -1, 0.5)):
        y, z, pitch = loop(path, u + o)
        me.leg(s, (0.90 * k, y, z), pitch)
        # Arms swing against the legs, the forearm a beat behind
        a = math.radians(4 + 31 * math.cos(2 * math.pi * (u + o)))
        b = math.radians(-30 + 24 * math.cos(2 * math.pi * (u + o - 0.06)))
        me.aim(f'upper_arm.{s}', (0.40 * k, math.sin(a), -math.cos(a)), (0, -1, 0))
        me.aim(f'forearm.{s}', (0.10 * k, math.sin(b), -math.cos(b)), (-0.25 * k, -1, 0.3))
        me.aim(f'hand.{s}', (0.02 * k, math.sin(b - 0.1), -math.cos(b - 0.1)), (-0.25 * k, -1, 0.3))
    me.blink(u, 0.4)


def guide(me, u):
    me.hands('point', 'grip')
    me.stand(11, 16)
    me.turn('head', z=13, x=3.0 + wavy(u), y=-4)
    me.eyes(.24)
    me.turn('pack', z=9)
    lift = 0.03 * wavy(u)
    me.aim('upper_arm.L', (1, -0.15, -0.06 + lift), (0, -1, 0.3))
    me.aim('forearm.L', (1, -0.18, 0.28 + lift), (0, -1, 0.3))
    me.aim('hand.L', (1, -0.14, 0.32 + lift), (0, -1, 0.7))
    me.hold_strap()
    me.blink(u)


def discovery(me, u):
    """Follow the butterfly, look back and give one small nod. Both feet stay planted."""
    # He lets the hand soften while his visitor is away, and straightens it for the landing.
    soft, = loop([(0,.02),(.10,.0),(.19,.42),(.28,-.05),(.37,.0),(.47,.12),(.58,.26),(.72,.08),(.87,.0)],u)
    shape = hand.blend('point', 'relaxed', soft)
    shape['index'] = hand.blend('point', 'relaxed', .35 * soft)['index']
    me.hands(shape, 'grip')
    # The sight line leads the head turn and the shoulder leads the fingertip.
    look, nod, tilt = loop([(0,-22,4,-9),(.12,-23,6,-7),(.235,16,-6,-3),(.33,21,-8,1),
                           (.49,18,-2,1),(.59,-24,6,-11),(.68,-22,1,-5),(.76,-22,7,-6),(.84,-23,3,-8)],u)
    bend, lift, push = loop([(0,4,25,31),(.11,4,25,30),(.21,6,9,13),(.285,3,41,44),
                              (.355,4,31,37),(.5,5,32,36),(.63,3,23,28),(.745,4,26,32)],u)
    gaze, = loop([(0,-.3),(.075,-.3),(.135,.93),(.27,.67),(.43,.7),
                  (.492,-.91),(.597,-.38),(.76,-.29),(.87,-.31)],u)
    me.eyes(gaze)
    me.blink(u, .54, .033)
    me.shift_hips(-.175, -.025, -.245+.027*wavy(u,2,-.08))
    me.turn('hips', y=-3, z=-8)
    me.leg('R',(-1.28,.60,.953),0,13)
    me.leg('L',(1.18,-1.60,1.87),0,24)
    me.turn('spine', x=bend, y=6, z=6)
    me.turn('chest', z=3, y=3 + wavy(u,1,.76), x=2)
    me.turn('head', z=look, x=nod-bend, y=tilt)
    me.turn('pack', z=5, x=1.5*wavy(u,2,-.18))
    a,b,c = map(math.radians,(lift*.62-6, lift, push))
    me.aim('upper_arm.L',(math.cos(a),-.24,math.sin(a)),(0,-1,.1))
    me.aim('forearm.L',(math.cos(b),-.2,math.sin(b)),(0,-1,.12))
    me.aim('hand.L',(math.cos(c),-.087,math.sin(c)),(0,-1,.7))
    me.hold_strap()


def bound(me, u):
    """A long airborne stride with a counter-swing through the shoulders."""
    me.hands('point','grip')
    me.shift_hips(0,0,-.4)
    me.turn('hips', y=-4,z=-17)
    me.leg('L',(.99,-2.08,1.39),21,19)
    me.leg('R',(-1.01,1.84,1.84),-66,8)
    me.turn('spine', x=9,y=8,z=4)
    me.turn('chest', z=12,y=3,x=3)
    me.turn('head', z=-18,x=-8,y=-14)
    me.turn('pack', z=5,x=2)
    me.aim('upper_arm.L',(1,-.09,.36),(0,-1,.3))
    me.aim('forearm.L',(1,-.11,.87),(0,-1,.22))
    me.aim('hand.L',(1,-.15,.79),(0,-1,.8))
    me.hold_strap()
    me.eyes(-.4)


def thumbs_up(me, u):
    me.hands('thumbs up', 'grip')
    me.stand(9, 14)
    me.turn('chest', y=-3, z=-7)
    me.turn('head', z=5, y=7 + 1.5 * wavy(u), x=2)
    lift = .03 * wavy(u)
    me.aim('upper_arm.L', (.80, -.52, -.62 + lift), (0, -1, .3))
    me.aim('forearm.L', (.30, -.86, .62 + lift), (-.2, 0, 1))
    me.aim('hand.L', (-.12, -1, .22 + lift), (.10, 0, 1))
    me.hold_strap()
    me.blink(u)


POSES = dict(rest=rest, relaxed=relaxed, wave=wave, walk=walk, guide=guide, discovery=discovery, bound=bound, thumbs_up=thumbs_up)
