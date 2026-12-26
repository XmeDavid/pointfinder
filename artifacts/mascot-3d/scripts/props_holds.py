"""How each prop sits in a hand. `hold` shapes the fingers and attaches the prop in one call.

at, up and front are in hand coordinates (u to the fingertips, t to the thumb, n out of the palm), the same for both
hands: at is where the prop's origin goes, up is where its z points and front where its -y looks.
solid is the simple shape that props_grasp.py closes the fingers on, in the prop's own coordinates.
"""
import numpy as np
from sdf import box, capsule, length

HOLDS = {
    # Cradled on the fingers with the thumb over its edge, the upper half free to read or to tap with
    'phone': dict(shape='hold phone', at=(.80, .40, .235), up=(.34, .94, 0), front=(-.10, 0, 1), thumb=(.62, .50, .52),
                  solid=lambda P: box(P, (0, -.0675, 0), (.43, .0675, .88), .05)),
    # The edge of a sheet or a card between thumb and fingers
    'sheet': dict(shape='pinch', at=(.62, .08, .20), up=(0, 1, 0), front=(0, 0, 1), thumb=(.92, .34, .42), most=(26, 20, 20),
                  solid=lambda P: box(P, (1.0, 0, 0), (1.0, .02, 1.2), .012)),
    'pole': dict(shape='hold pole', at=(.62, 0, .345), up=(0, 1, 0), front=(0, 0, 1), thumb=(.92, .16, .62), most=(38, 105, 70),
                 solid=lambda P: length(P[0], P[1]) - .078),
    # A bar across the fingers of a hanging arm: its x runs along the fist
    'handle': dict(shape='hold handle', at=(.66, 0, .33), up=(-1, 0, 0), front=(0, 0, 1), thumb=(.92, .16, .62), most=(38, 105, 70),
                   solid=lambda P: length(P[1], P[2]) - .078),
    'bottle': dict(shape='hold bottle', at=(.62, 0, .52), up=(0, 1, 0), front=(.5, 0, .87), thumb=(.86, .40, .98), most=(30, 60, 60),
                   solid=lambda P: length(P[0], P[1]) - .285),
}


def frame(h, side):
    """The prop's x, y and z axes in hand coordinates. side is 1 for the left hand and -1 for the right, which is mirrored."""
    z = np.array(h['up'], float)
    z /= np.linalg.norm(z)
    y = -np.array(h['front'], float)
    y -= z * (y @ z)
    y /= np.linalg.norm(y)
    return np.cross(y, z) * side, y, z


def matrix(axes, at):
    from mathutils import Matrix, Vector
    m = Matrix([Vector(a) for a in axes]).transposed().to_4x4()
    m.translation = Vector(at)
    return m


def upright(up, front):
    """The axes of a prop whose z points up and whose -y looks to the front."""
    z = np.array(up, float) / np.linalg.norm(up)
    y = -np.array(front, float)
    y -= z * (y @ z)
    y /= np.linalg.norm(y)
    return np.cross(y, z), y, z


def reach(me, side, what, to, up=(0, 0, 1), front=(0, 1, 0), pole=None, shape=None, **change):
    """For pose functions: bring a hand to where it holds a prop at `to`, turned as asked, in the character's own space."""
    import hand
    k = 1 if side == 'L' else -1
    h = {**HOLDS[what], **change}
    turn = sum(np.outer(w, f) for w, f in zip(upright(up, front), frame(h, k)))
    wrist = np.array(to, float) - turn @ np.array(h['at'], float) * float(hand.SIZE)
    me.fingers(side, shape or h['shape'])
    me.reach(side, wrist, pole or (.55 * k, .35, -1), tuple(turn[:, 0]), (0, -1, .2), tuple(turn[:, 1]))
    miss = np.linalg.norm(np.array(me.pb[f'hand.{side}'].matrix.translation) - wrist)
    if miss > .03:
        print(f'REACH {side} {what}: {miss:.2f} short')


def attach(me, thing, bone, to, up=(0, 0, 1), front=(0, 1, 0)):
    """Fix a prop to a bone at a place in the character's own space, for things held in both hands."""
    import bpy
    thing.parent, thing.parent_type, thing.parent_bone = me.rig, 'BONE', bone
    bpy.context.view_layer.update()
    thing.matrix_world = me.rig.matrix_world @ matrix(upright(up, front), to)
    bpy.context.view_layer.update()
    return thing


def hold(me, thing, side, what='phone', grip=None, **change):
    """Put a prop in an actor's hand, once posed: props.hold(me, phone, 'L'). Pass at, up or front to change how it sits.

    grip is the point of the prop that goes into the hand: its own 'grip' if it has one, otherwise its origin.
    """
    import bpy
    from mathutils import Matrix, Vector
    h = {**HOLDS[what], **change}
    m = me.palm(side, h['at'])
    thing.parent, thing.parent_type, thing.parent_bone = me.rig, 'BONE', f'hand.{side}'
    bpy.context.view_layer.update()
    axes = frame(h, 1 if side == 'L' else -1)
    grip = grip if grip is not None else thing.get('grip', (0, 0, 0))
    thing.matrix_world = matrix([m.to_3x3() @ Vector(v) for v in axes], m.translation) @ Matrix.Translation(-Vector(grip))
    bpy.context.view_layer.update()
    return thing


def spot(thing, key):
    """A point that a prop offers, such as 'tap', 'grip', 'grip.L' or 'grip.R', in the prop's own coordinates."""
    return np.array(thing[key], float)


def both(me, thing, to, up, front, what='sheet', lift=28.):
    """For pose functions: both hands on the side grips of a map or a tablet at `to`.

    lift turns the hands so that the fingers point inwards and up (degrees).
    """
    x, y, z = upright(up, front)
    a = np.radians(lift)
    for side in 'LR':
        g, k = spot(thing, 'grip.' + side), 1 if side == 'L' else -1
        reach(me, side, what, np.array(to) + x * g[0] + y * g[1] + z * g[2], z * np.cos(a) - k * x * np.sin(a), front)
