"""Builds a character: meshes, materials, skeleton, skinning.

blender -b --factory-startup -P build.py -- OUT.blend [quality] [guide|rust|slate]
"""
import sys, pathlib, time
from types import SimpleNamespace
import numpy as np
import bpy
from mathutils import Vector

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import parts as M
import expression as X
import hand as H
import hair as locks
import friends, friend_hair
from sdf import *
from kit import Faces, Mat, fabric, grad, merge, ring_buckle, snap, torus, tube

args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]
Q = float(args[1]) if len(args) > 1 else 1.0      # voxel multiplier: above 1 is a faster draft
WHO = args[2] if len(args) > 2 else 'guide'
LOOK = friends.wear(WHO)
GUIDE = WHO == 'guide'
bpy.ops.wm.read_factory_settings(use_empty=True)
COL = bpy.data.collections.new('Mascot')
bpy.context.scene.collection.children.link(COL)
RIG = None


# ------------------------------------------------------------------ materials
def make_materials():
    G = (0.9, 1.0, 0.95)
    skin = Mat('Skin', LOOK['skin'], 0.52, Subsurface_Weight=0.22, Subsurface_Radius=(1.0, 0.30, 0.12), Subsurface_Scale=0.30, Specular_IOR_Level=0.28)
    skin.creases(0.36, 0.20, (1.0, 0.50, 0.30))
    skin.bump(skin.noise(30, 2), 0.04, 0.02)
    hair = Mat('Hair', '#6b331b', 0.58, Specular_IOR_Level=0.28)
    hair.set_color(hair.ramp(hair.noise(2.2, 3), [(0.3, '#562314'), (0.7, '#924423')]))
    strands = hair.noise(36, 3, 0.59, .36, (1, 1, .48))
    hair.shade(hair.math('MULTIPLY_ADD', strands, .86, .57))
    hair.creases(0.5, 0.16, (1, 0.7, 0.6))
    hair.bump(strands, 0.34, 0.024)
    cap = fabric('Cap', '#194b40', '#11382e', '#295e50', 36, 0.54, sheen=0.12, fleck=0.31)
    # Diagonal twill under a high-density, slightly raised print.
    yarn = cap.n.new('ShaderNodeVectorMath')
    yarn.operation = 'DOT_PRODUCT'
    cap.l.new(cap.rest.outputs['Vector'], yarn.inputs[0])
    yarn.inputs[1].default_value = (169., 71., -158.)
    rib = cap.math('SINE', cap.math('ADD', yarn.outputs['Value'], cap.math('MULTIPLY', cap.noise(4.), 4.)))
    cap.shade(cap.math('MULTIPLY_ADD', rib, .085, 1.))
    cap.bump(rib, .26, .0024)
    ink = cap.printed((0, 0, 0), 1.013, (), '#eee3d2', 0.0, 'logo')
    cap.bump(ink, .42, .007)
    cap.creases(0.45, 0.12, G)
    shirt = fabric('Shirt', *LOOK['shirt'], 58, 0.40, 0.92, 0.10, 0.07)
    shirt.printed((.412, 0, 5.927), .542, ((1, 0, 0), (0, 0, 1)), LOOK['mark'], 0.0)
    shirt.creases(0.35, 0.14, (1.0, 0.8, 0.62))
    navy = fabric('Trousers', *LOOK['trousers'], 42, 0.50, 0.90, 0.12, 0.20)
    navy.creases(0.5, 0.14, (0.8, 0.85, 1.0))
    olive = fabric('Pack', *LOOK['pack'], 44, 0.32, 0.82, 0.08, 0.12)
    olive.creases(0.5, 0.14, (1, 0.95, 0.7))
    strap = fabric('Strap', *LOOK['strap'], 48, 0.30, 0.85, 0.08, 0.12)
    strap.creases(0.5, 0.12, (1, 0.95, 0.7))
    leather = Mat('Boot', LOOK['boot'][0], 0.50, Specular_IOR_Level=0.35)
    leather.set_color(leather.ramp(leather.noise(1.3, 4, 0.6), [(0.3, LOOK['boot'][1]), (0.7, LOOK['boot'][2])]))
    leather.creases(0.45, 0.14, (1, 0.7, 0.5))
    leather.bump(leather.noise(43, 3, 0.6), 0.34, 0.022)
    sole = Mat('Sole', '#393436', 0.60, Specular_IOR_Level=0.4)
    sole.creases(0.5, 0.10, (1, 1, 1))
    sole.bump(sole.noise(18, 3), 0.12, 0.02)
    dark = Mat('Tongue', '#2f2827', 0.7)
    nubuck = Mat('Nubuck', LOOK['nubuck'][0], .75, Specular_IOR_Level=.26, Sheen_Weight=.10)
    nubuck.set_color(nubuck.ramp(nubuck.noise(4, 5), [(.26, LOOK['nubuck'][1]), (.72, LOOK['nubuck'][2])]))
    nubuck.bump(nubuck.noise(56, 3), .41, .025)
    nubuck.creases(.45, .08)
    welt = Mat('Welt', '#af7143', .55)
    welt.bump(welt.noise(42, 2), .27, .018)
    lace = fabric('Laces', *LOOK['lace'], 66, .58, .72, .14, .34)
    welt_thread = Mat('Flax', '#e5b577', .69)
    belt = Mat('Belt', LOOK['belt'], 0.5, Specular_IOR_Level=0.35)
    belt.creases(0.4, 0.08, (1, 1, 1))
    belt.bump(belt.noise(24, 3), 0.12, 0.02)
    brass = Mat('Buckle', '#9c7248', 0.40, Metallic=0.35)
    pbuckle = Mat('PackBuckle', '#77683f', 0.45, Metallic=0.15)
    # Satin black, with only the reflection of the actual light.
    eye = Mat('Eye', '#0e0d0d', .42, Specular_IOR_Level=.22)
    thread = lambda n, c: Mat(n, c, 0.8)
    return dict(nubuck=nubuck, welt=welt, lace=lace, flax=welt_thread, skin=skin, hair=hair, cap=cap, shirt=shirt, navy=navy, olive=olive, strap=strap, leather=leather, sole=sole, dark=dark, belt=belt,
                brass=brass, pbuckle=pbuckle, eye=eye, t_cap=thread('ThreadCap', '#437567'), t_shirt=thread('ThreadShirt', LOOK['t_shirt']),
                t_navy=thread('ThreadNavy', LOOK['t_navy']), t_pack=thread('ThreadPack', LOOK['t_pack']))


# ------------------------------------------------------------------ skinning
def w_torso(p):
    P = [p[:, 0].astype(F), p[:, 1].astype(F), p[:, 2].astype(F)]
    A = [np.abs(P[0]), P[1], P[2]]
    u, r = M.sleeve_axis(A)
    ds, dt = r - M.sleeve_radius(u), M.torso(P)
    a = step(-0.22, 0.34, dt - ds) * step(-0.25, 0.40, u)
    chest = step(4.75, 5.55, P[2])
    low = step(4.75, 4.40, P[2])
    L = P[0] > 0
    return {'upper_arm.L': a * L, 'upper_arm.R': a * ~L, 'chest': (1 - a) * chest, 'hips': (1 - a) * (1 - chest) * low, 'spine': (1 - a) * (1 - chest) * (1 - low)}


def w_arm(side):
    def f(p):
        q = (np.abs(p[:, :1]) * [1, 0, 0] + p * [0, 1, 1]) - M.SH
        u = q @ M.ARM
        e = step(M.UPPER - 0.34, M.UPPER + 0.34, u)
        h = step(M.UPPER + M.FORE - 0.20, M.UPPER + M.FORE + 0.16, u)
        q = np.column_stack([np.abs(p[:, 0]), p[:, 1:]]).T
        digits, palm = H.weights(M.on_hand(q))
        out = {f'upper_arm.{side}': 1 - e, f'forearm.{side}': e * (1 - h), f'hand.{side}': e * h * palm}
        return out | {f'{name}.{j}.{side}': e * h * w for (name, j), w in digits.items()}
    return f


def w_legs(p):
    x, y, z = p.T
    ax = np.abs(x)
    t = step(4.14, 3.036, z) * step(-0.02, 0.32, ax + np.maximum(3.3 - z, 0))
    k = step(M.J['knee'][2] + 0.54, M.J['knee'][2] - 0.54, z)
    L = x > 0
    return {'hips': 1 - t, 'thigh.L': t * (1 - k) * L, 'thigh.R': t * (1 - k) * ~L, 'shin.L': t * k * L, 'shin.R': t * k * ~L}


def w_leg(side):
    """As w_legs, but the whole part belongs to one leg even where it crosses the middle."""
    k = 1 if side == 'L' else -1
    return lambda p: w_legs(np.column_stack([k * np.maximum(k * p[:, 0], .01), p[:, 1:]]))


def w_drop(p):
    """A shirt worn over the trousers: its hem follows the legs."""
    out = w_torso(p)
    hips = out.pop('hips')
    return out | {bone: hips * w for bone, w in w_legs(p).items()}


def w_boot(side):
    """The shaft bends with the shin above the ankle."""
    def f(p):
        k = step(.82, 1.50, p[:, 2])
        return {f'foot.{side}': 1 - k, f'shin.{side}': k}
    return f


def w_head(p):
    h = step(6.55, 6.90, p[:, 2])
    return {'head': h, 'neck': 1 - h}


def w_web(p):
    """The adjuster hangs between the chest and the hips."""
    k = step(4.2, 5.2, p[:, 2])
    return {'hips': 1 - k, 'chest': k}


def w_strap(p):
    b = 0.30 * step(5.95, 6.5, p[:, 2]) * step(0.75, 1.15, np.abs(p[:, 0]))
    L = p[:, 0] > 0
    low = step(5.0, 4.3, p[:, 2])
    return {'chest': (1 - b) * (1 - low), 'spine': low * (1 - b), 'upper_arm.L': b * L, 'upper_arm.R': b * ~L}


def rigid(bone):
    return lambda p: {bone: np.ones(len(p))}


HEAD_DROP = 0.12                                   # the head is sculpted a little high and set down on the neck


lowered = [w_head]                                 # weights of everything that sits on the head


def add_mesh(name, v, q, mat, weights, smooth=True, flow=None):
    me = bpy.data.meshes.new(name)
    down = (0, 0, HEAD_DROP) if weights in lowered else (0, 0, 0)
    me.from_pydata((v - down).tolist(), [], q.tolist())
    if smooth:
        me.shade_smooth()
    at = me.attributes.new('rest', 'FLOAT_VECTOR', 'POINT')
    at.data.foreach_set('vector', v.astype(F).ravel())
    if mat.rest.attribute_name == 'flow':
        flow = v * .33 if flow is None else flow
        me.attributes.new('flow', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', flow.astype(F).ravel())
    mat.m.diffuse_color = mat.base
    me.materials.append(mat.m)
    ob = bpy.data.objects.new(name, me)
    COL.objects.link(ob)
    for bone, w in weights(v).items():
        lv = np.round(np.asarray(w, float) * 50).astype(int)
        if lv.max() <= 0:
            continue
        vg = ob.vertex_groups.new(name=bone)
        for i in range(1, 51):
            idx = np.nonzero(lv == i)[0]
            if len(idx):
                vg.add(idx.tolist(), i / 50, 'REPLACE')
    ob.parent = RIG
    md = ob.modifiers.new('Rig', 'ARMATURE')
    md.object = RIG
    md.use_deform_preserve_volume = True
    return ob


BOOT_SCALE, BOOT_O = np.array((1.106, 1.225, 1.04)), np.array((0.76, 0.05, 0.0))


def boot(v):
    return (v - (0.72, 0.05, 0)) * BOOT_SCALE + BOOT_O


def part(name, fn, lo, hi, vox, mat, weights, mirror=None, fit=None):
    """Sculpt one part. mirror gives the right-hand copy its own weights; without weights there is only that copy."""
    t = time.time()
    v, q = mesh(fn, lo, hi, vox * Q)
    v = fit(v) if fit else v
    obs = [add_mesh(name, v, q, mat, weights)] if weights else []
    if mirror:
        obs.append(add_mesh(name + '.R', v * [-1, 1, 1], q[:, ::-1], mat, mirror))
    print(f'part {name} {len(v)} verts {time.time() - t:.1f}s', flush=True)
    return obs


# ------------------------------------------------------------------ stitches and small hardware
def stitches(name, fn, curves, mat, weights, dash=0.062, gap=0.042, r=0.0095, mirror=None, lift=None):
    """Threads sunk into the cloth. Lying on top of it, a seam that runs along the outline turns that into a dashed line."""
    out, lift = [], -.45 * r if lift is None else lift
    for c in curves:
        p, _ = snap(fn, c, lift)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        n = max(int(s[-1] / (dash + gap)), 1)
        pitch = s[-1] / n
        at = lambda t: np.stack([np.interp(t, s, p[:, i]) for i in range(3)], 1)
        for i in range(n):
            t = i * pitch + gap / 2 + np.linspace(0, pitch - gap, 4)
            out.append(tube(at(t), r, 6))
    v, q = merge(out)
    add_mesh(name, v, Faces(q), mat, weights)
    if mirror:
        add_mesh(name + '.R', v * [-1, 1, 1], Faces([f[::-1] for f in q]), mat, mirror)


def placed(name, fn_local, half, vox, at, normal, up, mat, weights, mirror=None):
    """Sculpt a small piece in its own frame (x across, y up, z outwards) and set it on a surface."""
    v, q = mesh(fn_local, [-h for h in half], half, vox * Q)
    n = np.asarray(normal, float) / np.linalg.norm(normal)
    y = np.asarray(up, float) - n * (np.asarray(up, float) @ n)
    y /= np.linalg.norm(y)
    x = np.cross(y, n)
    w = v @ np.stack([x, y, n]) + np.asarray(at)
    if weights:
        add_mesh(name, w, q, mat, weights)
    if mirror:
        add_mesh(name + '.R', w * [-1, 1, 1], q[:, ::-1], mat, mirror)


# ------------------------------------------------------------------ skeleton
def make_rig():
    arm = bpy.data.armatures.new('Mascot')
    ob = bpy.data.objects.new('Mascot Rig', arm)
    COL.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    J = M.J
    m = lambda n, s: Vector(J[n]) * 1 if s == 'L' else Vector((-J[n][0], J[n][1], J[n][2]))
    E = arm.edit_bones

    def bone(name, a, b, parent=None, connect=False, z=None, deform=True):
        e = E.new(name)
        e.head, e.tail = a, b
        if z is not None:
            e.align_roll(Vector(z))
        e.use_deform = deform
        if parent:
            e.parent = E[parent]
            e.use_connect = connect
    bone('root', (0, 0, 0), (0, 1, 0), deform=False)
    bone('hips', J['hips'], J['spine'], 'root', z=(0, -1, 0))
    bone('spine', J['spine'], J['chest'], 'hips', True, (0, -1, 0))
    bone('chest', J['chest'], J['neck'], 'spine', True, (0, -1, 0))
    bone('neck', J['neck'], J['head'], 'chest', True, (0, -1, 0))
    bone('head', J['head'], J['head_top'], 'neck', True, (0, -1, 0))
    bone('pack', (0, 1.0, 4.2), (0, 1.0, 6.6), 'chest', z=(0, -1, 0))
    if WHO == 'rust':
        a, b, c = (Vector(friend_hair.TAIL[i][:3]) - Vector((0, 0, HEAD_DROP)) for i in (0, 3, -1))
        bone('ponytail.1', a, b, 'head', z=(0, -1, 0))
        bone('ponytail.2', b, c, 'ponytail.1', True, (0, -1, 0))
    for s in 'LR':
        bone(f'upper_arm.{s}', m('shoulder', s), m('elbow', s), 'chest', z=(0, -1, 0))
        bone(f'forearm.{s}', m('elbow', s), m('wrist', s), f'upper_arm.{s}', True, (0, -1, 0))
        bone(f'hand.{s}', m('wrist', s), m('tip', s), f'forearm.{s}', True, (0, -1, 0))
        flip = np.array((1. if s == 'L' else -1., 1., 1.))
        for (name, j), (_, pad) in H.rest_frames().items():
            a, b = (M.off_hand(H.DIGITS[name][i]) * flip for i in (j - 1, j))
            back = -(M.ARM * pad[0] + M.THUMB * pad[1] + M.PALM * pad[2]) * flip
            bone(f'{name}.{j}.{s}', a, b, f'hand.{s}' if j == 1 else f'{name}.{j - 1}.{s}', j > 1, back)
        bone(f'thigh.{s}', m('hip', s), m('knee', s), 'hips', z=(0, -1, 0))
        bone(f'shin.{s}', m('knee', s), m('ankle', s), f'thigh.{s}', True, (0, -1, 0))
        bone(f'foot.{s}', m('ankle', s), m('toe', s), f'shin.{s}', True, (0, 0, 1))
    bpy.ops.object.mode_set(mode='OBJECT')
    ob.show_in_front = True
    return ob


# ------------------------------------------------------------------ the guide's own things
def guide_head():
    """Swept curls under the printed cap."""
    part('Hair', M.hair_cap, (-2.5, -2.2, 6.6), (2.5, 2.5, 9.7), 0.022, mt['hair'], head)
    locks_v, locks_f = merge(locks.lock(c, i) for i, c in enumerate(locks.fringe()))
    add_mesh('Swept curls', locks.tuck(locks_v), Faces(locks_f), mt['hair'], head)
    part('Cap crown', M.crown, (-2.15, -2.1, 8.4), (2.15, 2.5, 11.2), 0.0165, mt['cap'], head)
    cap = bpy.data.objects['Cap crown']
    v = np.empty(len(cap.data.vertices) * 3, F)
    cap.data.vertices.foreach_get('co', v)
    v = v.reshape(-1, 3).astype(float) + (0, 0, HEAD_DROP)
    LOGO, n = snap(M.crown, M.cap_local_to_world([[0, -1.66, 1.00]]))
    LOGO, n = LOGO[0], n[0]
    right = np.array((1.0, 0, 0))
    up = np.cross(right, -n)
    up /= np.linalg.norm(up)
    d = v - LOGO
    far = np.linalg.norm(d, axis=1)
    uv = np.stack([d @ right, d @ up], 1)

    at = cap.data.attributes.new('logo', 'FLOAT_VECTOR', 'POINT')
    at.data.foreach_set('vector', np.column_stack([np.where(far[:, None] < 1.4, uv + 10, 0), 0 * far]).astype(F).ravel())
    part('Cap brim', M.brim, (-2.0, -3.4, 8.0), (2.0, -0.2, 9.6), 0.018, mt['cap'], head)
    RX, RY, RZ = M.CROWN_R
    rows = []

    def on_crown(x, y):
        return np.stack([x, y, RZ * np.maximum(1 - np.abs(x / RX) ** 2.3 - np.abs(y / RY) ** 2.3, 0) ** (1 / 2.45)], 1)

    for s in M.SEAMS:
        for o in (-0.085, 0.085):
            a, r = np.radians(s), np.linspace(0.36, 1.85, 90)
            c = on_crown(np.sin(a) * r + np.cos(a) * o, -np.cos(a) * r + np.sin(a) * o)
            c = M.cap_local_to_world(c[c[:, 2] > M.rim_line(c[:, 0], c[:, 1]) + 0.22])
            free = np.linalg.norm(c - LOGO, axis=1) > 0.50
            rows.append(c[free] if s else c[free & (c[:, 2] > LOGO[2])])
    a = np.linspace(-np.pi, np.pi, 300)
    x, y = RX * np.sin(a) * 1.10, -RY * np.cos(a) * 1.10
    rows.append(M.cap_local_to_world(np.stack([x, y, M.rim_line(x, y) + 0.15], 1)))
    stitches('Cap stitches', M.crown, rows, mt['t_cap'], head, r=.0074)
    rows = []
    for k in (0.91, 0.84, 0.77):
        t = np.linspace(-np.pi * 0.46, np.pi * 0.46, 140)
        x = 1.62 * k * np.sign(np.sin(t)) * np.abs(np.sin(t)) ** (2 / 2.3)
        y = -1.02 - 2.06 * k * np.abs(np.cos(t)) ** (2 / 2.3)
        keep = M.crown_solid([x.astype(F), y.astype(F), np.full_like(x, 0.4, F)]) > 0.08
        x, y = x[keep], y[keep]
        rows.append(M.cap_local_to_world(np.stack([x, y, M.brim_height(x, y) + 0.10], 1)))
    stitches('Brim stitches', M.brim, rows, mt['t_cap'], head, r=.0074)
    eyelets = []
    for azd in (-29, 29, -88, 88, -149, 149):
        a = np.radians(azd)
        r = 1.08
        p, n = snap(M.crown, M.cap_local_to_world(on_crown(np.array([np.sin(a) * r]), np.array([-np.cos(a) * r]))), 0.0)
        eyelets.append((p[0], n[0]))
    for i, (p, n) in enumerate(eyelets):
        placed(f'Eyelet {i}', torus(0.062, 0.024), (0.1, 0.1, 0.04), 0.006, p, n, (0, 0, 1), mt['cap'], head)
        placed(f'Eyelet hole {i}', lambda P: ellipsoid(P, (0, 0, 0), (0.045, 0.045, 0.014)), (0.06, 0.06, 0.03), 0.005, p, n, (0, 0, 1), mt['dark'], head)


def guide_pack():
    part('Pack', M.pack_body, (-1.65, 0.95, 3.6), (1.65, 2.6, 6.75), 0.024, mt['olive'], chestw)
    part('Pack pockets', M.pack_pockets, (-2.15, 1.0, 3.8), (2.15, 2.85, 6.0), 0.022, mt['olive'], chestw)
    part('Bedroll', M.bedroll, (-1.85, 1.0, 6.3), (1.85, 2.25, 7.55), 0.018, mt['olive'], chestw)


def compass():
    """His little brass trail compass, attached to the padded shoulder strap."""
    dial = Mat('Enamel', '#123a39', .28, Coat_Weight=.3)
    gold = Mat('Spun brass', '#db9443', .31, Metallic=.58)
    red = Mat('North', '#ec5022', .35, Coat_Weight=.20)
    cream = Mat('Ivory', '#fff5d8', .36)
    p, n = snap(M.shoulder_strap, [[.965,-1.10,5.98]], .011)
    normal = n[0] + np.array((-.35,-.28,0))
    normal /= np.linalg.norm(normal)
    center = p[0]+.051*normal
    up = np.asarray((.21,0,1.))
    up = up - normal * np.dot(normal, up)
    up /= np.linalg.norm(up)
    across = np.cross(up, normal)

    def pin(name, shape, z, mat, vox=.005):
        placed('Compass '+name, shape, (.275,.275,.082), vox, center+normal*z, normal, up, mat, rigid('chest'))

    pin('case', lambda P:smax(length(P[0],P[1])-.220,np.abs(P[2])-.045,.022),0,gold,.007)
    pin('rim', torus(.193,.026),.041,gold)
    pin('dial',lambda P:smax(length(P[0],P[1])-.180,np.abs(P[2])-.014,.01),.04,dial)
    for label, k, color in [('north',1,red),('south',-1,cream)]:
        def needle(P):
            x,y,z = P
            return smax(smax(np.abs(x) - .056 + .36*k*y, -k*y, .01), np.abs(z)-.011,.008)
        pin(label,needle,.066,color)
    pin('pivot', lambda P:sphere(P, (0,0,0), .024),.076,gold)
    ticks = []
    for t in np.arange(1,12)*np.pi/6:
        if abs(np.sin(t)) < .05:
            continue
        along = across*np.sin(t) + up*np.cos(t)
        ticks.append(tube([center+along*r+normal*.055 for r in (.133,.155)], .006))
    v, q = merge(ticks)
    add_mesh('Compass ticks',v,Faces(q),cream,rigid('chest'))


# ------------------------------------------------------------------ assemble
RIG = make_rig()
mt = make_materials()
head = rigid('head')
lowered.append(head)
HEM_TOP = M.HEM + .43
footL, footR, chestw = w_boot('L'), w_boot('R'), rigid('pack')

part('Head', M.skin_head, (-2.15, -1.7, 6.0), (2.15, 1.9, 10.2), 0.026, mt['skin'], w_head)
X.face(add_mesh, mt, head, Faces, HEAD_DROP)

shirt_fn = friends.long_shirt if WHO == 'slate' else M.shirt
part('Shirt', shirt_fn, (-2.6, -1.25, 3.7 if WHO == 'slate' else 4.1), (2.6, 1.25, 7.1), 0.019, mt['shirt'], w_drop if WHO == 'slate' else w_torso)
part('Collar', M.collar, (-1.0, -1.0, 6.2), (1.0, 1.0, 7.15), 0.012, mt['shirt'], w_torso)
part('Arm', M.arm, (0.6, -1.15, 3.6), (4.8, 0.75, 6.75), 0.015, mt['skin'], w_arm('L'), w_arm('R'))
part('Trousers', M.trousers, (-1.65, -1.3, 1.3), (1.65, 1.3, 4.75), 0.020, mt['navy'], w_legs)
if GUIDE:
    part('Cuff', M.cuff, (-0.25, -0.95, 1.2), (1.7, 0.95, 1.95), 0.018, mt['navy'], rigid('shin.L'), rigid('shin.R'))
elif WHO == 'rust':
    part('Cuff', M.cuff, (-0.25, -0.95, 1.7), (1.7, 0.95, 2.5), 0.018, mt['navy'], w_leg('L'), w_leg('R'))
if WHO != 'rust':
    part('Cargo pocket', M.cargo, (0.4, -1.15, 2.2), (1.8, 0.6, 3.65), 0.013, mt['navy'], w_legs, w_legs)
if WHO != 'slate':
    part('Belt', M.belt, (-1.6, -1.3, 4.15), (1.6, 1.3, 4.65), 0.014, mt['belt'], w_legs)
    part('Belt loops', M.loops, (-1.7, -1.4, 4.1), (1.7, 1.4, 4.7), 0.013, mt['navy'], w_legs)
    part('Belt buckle', M.buckle, (-0.35, -1.4, 4.1), (0.4, -0.8, 4.7), 0.009, mt['brass'], w_legs)
part('Boot', M.upper_boot, (-0.05, -1.5, 0.2), (1.5, 0.95, 1.69), 0.018, mt['leather'], footL, footR, boot)
part('Boot tongue', M.tongue, (0.4, -1.3, 0.80), (1.05, 0.1, 1.55), 0.012, mt['dark'], footL, footR, boot)
part('Boot sole', M.sole, (-0.1, -1.6, -0.06), (1.55, 1.0, 0.5), 0.015, mt['sole'], footL, footR, boot)
part('Welt', M.welt, (-.1,-1.6,.24), (1.57,1.,.5), .010, mt['welt'], footL, footR, boot)
part('Mudguard', M.toe_cap, (-.1,-1.6,.29), (1.55,1.,.95), .012, mt['nubuck'], footL, footR, boot)
part('Facings', M.facing, (.21,-1.3,.77), (1.24,0.,1.56), .012, mt['nubuck'], footL, footR, boot)
paths, holes = M.laces()
lv, lf = merge(tube(boot(path), .045, 14) for path in paths)
add_mesh('Laces', lv, Faces(lf), mt['lace'], footL)
add_mesh('Laces.R', lv * [-1,1,1], Faces([f[::-1] for f in lf]), mt['lace'], footR)
for i, (pt, normal) in enumerate(zip(boot(holes), grad(M.upper_boot, holes) / BOOT_SCALE)):
    placed(f'Boot eyelet {i}', torus(.070, .022), (.114,.114,.035), .006, pt, normal, (1,0,0),
           mt['brass'], footL, footR)
def on_boot(fn):
    def distance(P):
        return fn([(P[i]-BOOT_O[i])/BOOT_SCALE[i] + (.72,.05,0)[i] for i in range(3)])
    return distance
a = np.linspace(0., 2*np.pi, 240)
for name, fn, h, rx, ry in [('Welt',M.welt, np.full_like(a,.355),.903,1.294),
                           ('Toe',M.toe_cap,.483+.272*step(-.45,-1.31,-.28-1.18*np.cos(a)),.853,1.18)]:
    seam = boot(np.stack([.72+rx*np.sin(a), -.28-ry*np.cos(a), h], 1))
    stitches(name+' thread',on_boot(fn),[seam],mt['flax'],footL,dash=.044,gap=.030,r=.0075,mirror=footR)
part('Shoulder strap', M.shoulder_strap, (0.45, -1.35, 4.9), (1.75, 1.4, 7.2), 0.016, mt['strap'], w_strap, w_strap)
part('Adjuster', M.webbing, (0.25, -1.4, 3.7), (1.8, 1.5, 5.6), 0.012, mt['strap'], w_web, w_web)

# Stitches ----------------------------------------------------------
ang = np.linspace(0, 2 * np.pi, 120)
circ = np.array([M.SH + M.ARM * (M.SLEEVE - 0.157) + .55 * (np.cos(t) * M.THUMB + np.sin(t) * M.PALM) for t in ang])
if WHO != 'rust':
    stitches('Hem stitches', M.shirt_solid, [circ], mt['t_shirt'], w_torso, r=0.007, mirror=w_torso)


def rect(cz, hy, hz, r, n=36):
    """A rounded rectangle on the thigh pocket."""
    c = []
    for sy, sz, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for t in np.radians(np.linspace(a0, a0 + 90, 8)):
            a = M.POCKET_AZ + (sy * (hy - r) + r * np.cos(t)) / M.POCKET_R
            c.append((0.69 + 0.95 * np.cos(a), -0.95 * np.sin(a), cz + sz * (hz - r) + r * np.sin(t)))
    c.append(c[0])
    c = np.array(c)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
    t = np.linspace(0, s[-1], n * 4)
    c = np.stack([np.interp(t, s, c[:, i]) for i in range(3)], 1)
    # Find the surface radially. A nearest-point search starting outside the bag
    # can land on the overhanging flap, leaving stitches hanging between layers.
    center = np.column_stack((np.full(len(c), .69), np.zeros(len(c)), c[:, 2]))
    ray = c - center
    ray /= np.linalg.norm(ray, axis=1, keepdims=True)
    lo, hi = np.full(len(c), .48), np.full(len(c), 1.08)
    for _ in range(16):
        mid = (lo + hi) / 2
        surface = center + mid[:, None] * ray
        outside = M.cargo(surface.T) > .004
        hi, lo = np.where(outside, mid, hi), np.where(outside, lo, mid)
    return surface


if WHO != 'rust':
    low = rect(2.84, 0.317, 0.401, 0.07)
    stitches('Pocket stitches', M.cargo, [rect(3.28, 0.356, 0.118, 0.07), low[low[:, 2] < 2.98]], mt['t_navy'], w_legs, r=.0065, mirror=w_legs)
z = np.linspace(HEM_TOP, 4.1, 80)
stitches('Seam stitches', M.trousers, [np.stack([np.full_like(z, 1.45), np.full_like(z, 0.11), z], 1)], mt['t_navy'], w_legs, r=.0065, mirror=w_legs)
t = np.linspace(0.12, 1.2, 40)
stitches('Pocket edge stitches', M.trousers, [np.stack([1.45 - 0.79 * np.sin(t), np.full_like(t, -0.9), 4.45 - 0.69 * np.cos(t)], 1)], mt['t_navy'], w_legs, r=.0065, mirror=w_legs)
z = np.linspace(4.2, 3.70, 50)
fly = np.stack([.012 + .285 * step(3.42, 3.75, z), np.full_like(z, -1.0), z], 1)
stitches('Fly stitches', M.trousers, [fly], mt['t_navy'], w_legs, r=.0065)
for i, z0 in enumerate((0.22, -0.22)):
    z = np.linspace(5.25, 6.75, 90)
    c = np.stack([M.strap_line(z) + z0 * 0.86, -1.1 + 0.45 * (z - 6.1 + np.sqrt((z - 6.1) ** 2 + 0.03)), z], 1)
    stitches(f'Strap stitches {i}', M.shoulder_strap, [c], mt['t_pack'], w_strap, mirror=w_strap)

# Hardware ----------------------------------------------------------
p, n = snap(M.shoulder_strap, [[float(M.strap_line(np.array([5.2]))[0]), -1.2, 5.16]], 0.02)
placed('Strap buckle', ring_buckle(0.248, 0.134, 0.042), (0.36, 0.24, 0.1), 0.010, p[0], n[0], (-0.35, 0, 1), mt['pbuckle'], w_strap, w_strap)

at = lambda z: (lambda a: np.array([1.4 * np.sin(a), -1.2 * np.cos(a), z]))(np.radians(float(M.web_line(np.array([z]))[0])))
p, n = snap(M.webbing, [at(4.80)], 0.02)
placed('Hip buckle', ring_buckle(0.215, 0.15, 0.045), (0.32, 0.24, 0.1), 0.010, p[0], n[0], at(4.90) - at(4.70), mt['pbuckle'], w_web, w_web)

if GUIDE:
    guide_head()
    guide_pack()
    compass()
else:
    friends.DRESS[WHO](SimpleNamespace(**globals()))

bpy.context.scene['total_verts'] = sum(len(o.data.vertices) for o in COL.objects if o.type == 'MESH')
print('TOTAL', bpy.context.scene['total_verts'])
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
