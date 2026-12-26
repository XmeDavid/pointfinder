"""A posable character. Wraps one rig, so that several can share a scene."""
import math, re
import bpy
from mathutils import Matrix, Vector, Euler
import hand, parts


class Actor:
    def __init__(self, rig):
        self.rig, self.pb = rig, rig.pose.bones

    def part(self, name):
        """One of the character's own objects. Blender numbers the names of a second character."""
        return next(o for o in self.rig.children if re.sub(r'\.\d{3}$', '', o.name) == name)

    def reset(self):
        for b in self.pb:
            b.matrix_basis = Matrix()
        self.rig.matrix_world = Matrix()
        bpy.context.view_layer.update()
        self.eyes()

    def place(self, at=(0, 0, 0), yaw=0):
        """Stand somewhere, after posing. Yaw turns the character towards its left (degrees)."""
        self.rig.matrix_world = Matrix.Translation(Vector(at)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
        bpy.context.view_layer.update()

    def palm(self, side, at=(.45, 0, .3)):
        """World matrix of a point in the hand: x to the fingertips, y to the thumb, z out of the palm.

        at is given in hand coordinates (see hand.py); (.45, 0, .3) lies on the middle of the palm.
        """
        k = 1 if side == 'L' else -1
        flip = Vector((k, 1, 1))
        x, y, z = (Vector(v) * flip for v in (parts.ARM, parts.THUMB, parts.PALM))
        rest = Matrix((x, y, z)).transposed().to_4x4()
        rest.translation = Vector(parts.off_hand(at)) * flip
        b = self.pb[f'hand.{side}']
        bpy.context.view_layer.update()
        return self.rig.matrix_world @ b.matrix @ b.bone.matrix_local.inverted() @ rest

    def give(self, thing, side, at=(.45, 0, .3), turn=(0, 0, 0)):
        """Attach an object to a hand. The object's origin goes to `at`; turn is in degrees in the frame of palm()."""
        m = self.palm(side, at)
        if side == 'R':
            m = m @ Matrix.Scale(-1, 4, (0, 1, 0))          # keep the frame right-handed, so nothing is mirrored
        m = m @ Euler([math.radians(v) for v in turn]).to_matrix().to_4x4()
        thing.parent, thing.parent_type, thing.parent_bone = self.rig, 'BONE', f'hand.{side}'
        bpy.context.view_layer.update()
        thing.matrix_world = m
        bpy.context.view_layer.update()

    def turn(self, bone, x=0, y=0, z=0):
        """Rotate a bone about the character's own axes (degrees): x pitches forward/back, y rolls sideways, z turns."""
        b = self.pb[bone]
        bpy.context.view_layer.update()
        R = Euler([math.radians(v) for v in (x, y, z)]).to_matrix().to_4x4()
        m = b.matrix.copy()
        o = m.translation.copy()
        b.matrix = Matrix.Translation(o) @ R @ Matrix.Translation(-o) @ m
        bpy.context.view_layer.update()

    def aim(self, bone, d, face=None, twist=0):
        """Point a bone along d; `face` is where its front (the thumb side for arms, the front for legs) should look."""
        b = self.pb[bone]
        bpy.context.view_layer.update()
        y = Vector(d).normalized()
        f = Vector(face or (0, -1, 0))
        z = (f - y * f.dot(y)).normalized()
        x = y.cross(z)
        m = Matrix((x, y, z)).transposed().to_4x4()
        if twist:
            m = m @ Matrix.Rotation(math.radians(twist), 4, 'Y')
        m.translation = b.matrix.translation
        b.matrix = m
        bpy.context.view_layer.update()

    def fingers(self, side, shape):
        """Shape one hand. Takes a name from hand.SHAPES or the result of hand.blend."""
        flip = Vector((1 if side == 'L' else -1, 1, 1))
        axes = [Vector(v) * flip for v in (parts.ARM, parts.THUMB, parts.PALM)]
        world = lambda v: sum((a * float(k) for a, k in zip(axes, v)), Vector())
        target, rest = {}, {}
        for (name, j), (y, pad) in hand.frames(shape).items():
            b = self.pb[f'{name}.{j}.{side}']
            y, z = world(y), -world(pad)
            target[name, j] = Matrix((y.cross(z), y, z)).transposed()
            rest[name, j] = b.bone.matrix_local.to_3x3()
            above, was = (target[name, j - 1], rest[name, j - 1]) if j > 1 else (Matrix.Identity(3), Matrix.Identity(3))
            b.rotation_quaternion = (rest[name, j].inverted() @ was @ above.inverted() @ target[name, j]).to_quaternion()

    def hands(self, left='relaxed', right='relaxed'):
        self.fingers('L', left)
        self.fingers('R', right)

    def reach(self, side, wrist, pole, hand, face, face_hand):
        """Two-bone reach: put the wrist at a point, with the elbow bending towards `pole`; then aim the hand."""
        bpy.context.view_layer.update()
        a = self.pb[f'upper_arm.{side}'].matrix.translation.copy()
        A, B = self.pb[f'upper_arm.{side}'].length, self.pb[f'forearm.{side}'].length
        d = Vector(wrist) - a
        n = min(d.length, (A + B) * 0.999)
        u = d.normalized()
        k = (A * A - B * B + n * n) / (2 * n)
        p = Vector(pole)
        p = (p - u * p.dot(u)).normalized()
        elbow = a + u * k + p * math.sqrt(max(A * A - k * k, 0))
        self.aim(f'upper_arm.{side}', elbow - a, face)
        self.aim(f'forearm.{side}', a + u * n - elbow, face_hand)
        self.aim(f'hand.{side}', hand, face_hand)

    def stand(self, spread=8, toe=12):
        for s, k in (('L', 1), ('R', -1)):
            a = math.radians(spread) * k
            self.aim(f'thigh.{s}', (math.sin(a), 0, -math.cos(a)), (0.16 * k, -1, 0))
            self.aim(f'shin.{s}', (math.sin(a) * 0.9, 0.02, -math.cos(a)), (0.16 * k, -1, 0))
            t = math.radians(toe) * k
            self.aim(f'foot.{s}', (math.sin(t) * 0.845, -math.cos(t) * 0.845, -0.535), (0, 0, 1))

    def leg(self, side, ankle, pitch, toe=6):
        """Put an ankle at a point with the knee forwards; pitch above zero lifts the toe."""
        k = 1 if side == 'L' else -1
        bpy.context.view_layer.update()
        h = self.pb[f'thigh.{side}'].matrix.translation.copy()
        A, B = self.pb[f'thigh.{side}'].length, self.pb[f'shin.{side}'].length
        d = Vector(ankle) - h
        n = min(d.length, (A + B) * 0.9995)
        u = d.normalized()
        c = (A * A - B * B + n * n) / (2 * n)
        p = Vector((0.08 * k, -1, 0))
        p = (p - u * p.dot(u)).normalized()
        knee = h + u * c + p * math.sqrt(max(A * A - c * c, 0))
        front = (0.10 * k, -1, 0)
        self.aim(f'thigh.{side}', knee - h, front)
        self.aim(f'shin.{side}', h + u * n - knee, front)
        t, a = math.radians(toe) * k, math.radians(pitch) - math.atan2(0.60, 1.0)
        self.aim(f'foot.{side}', (math.sin(t) * math.cos(a), -math.cos(t) * math.cos(a), math.sin(a)),
            (-math.sin(t) * math.sin(a), math.cos(t) * math.sin(a), math.cos(a)))

    def shift_hips(self, x, y, z):
        m = self.pb['hips'].matrix.copy()
        m.translation += Vector((x,y,z))
        self.pb['hips'].matrix = m
        bpy.context.view_layer.update()

    def key(self, obj, shape, amount):
        self.part(obj).data.shape_keys.key_blocks[shape].value = min(max(amount, 0.), 1.)

    def eyes(self, gaze=0., closed=0.):
        for side in ('.L', '.R'):
            self.key('Eye' + side, 'Blink', closed)
            self.key('Eye' + side, 'Left', gaze)
            self.key('Eye' + side, 'Right', -gaze)

    def blink(self, u, at=.7, width=.045):
        v = 1.55 * (1 - abs(u-at) / width)
        for side in ('.L', '.R'):
            self.key('Eye'+side, 'Blink', v)

    def hold_strap(self):
        """Keep the fingers wrapped around the strap in chest space as he leans."""
        chest = self.pb['chest']
        pose = chest.matrix @ chest.bone.matrix_local.inverted()
        direction = pose.to_3x3()
        self.reach('R', pose @ Vector((-1.53,-1.19,5.34)), direction @ Vector((-1,.15,-.57)),
              direction @ Vector((.92,-.239,.31)), direction @ Vector((.3,-1,.1)), direction @ Vector((0,.05,1)))
