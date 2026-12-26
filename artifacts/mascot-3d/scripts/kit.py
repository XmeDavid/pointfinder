"""Shared clay and paint: materials, meshes and small hardware for characters, props and sets.

Sculpt with the distance functions in sdf.py. `sculpt` turns one into a smooth object in one call.
A prop is an Empty with its parts as children, so a scene can place it or put it in a hand as one piece.
"""
import math, pathlib
import numpy as np
import bpy
from mathutils import Euler
from sdf import *

QUALITY = 1.0                                       # voxel multiplier: above 1 is a faster draft
TEXTURES = pathlib.Path(__file__).resolve().parent.parent / 'textures'


def srgb(h):
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return (*c, 1)


class Mat:
    def __init__(self, name, color, rough=0.6, **principled):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.n, self.l = self.m.node_tree.nodes, self.m.node_tree.links
        self.b = self.n['Principled BSDF']
        self.b.inputs['Base Color'].default_value = srgb(color)
        self.b.inputs['Roughness'].default_value = rough
        for k, v in principled.items():
            self.b.inputs[k.replace('_', ' ')].default_value = v
        self.color, self.height = None, None
        self.base = srgb(color)
        self.rest = self.n.new('ShaderNodeAttribute')
        self.rest.attribute_name = 'rest'

    def noise(self, scale, detail=2.0, rough=0.5, distortion=0.0, stretch=None, turn=(0, 0, 0)):
        t = self.n.new('ShaderNodeTexNoise')
        t.inputs['Scale'].default_value = scale
        t.inputs['Detail'].default_value = detail
        t.inputs['Roughness'].default_value = rough
        t.inputs['Distortion'].default_value = distortion
        v = self.rest.outputs['Vector']
        if stretch:
            mp = self.n.new('ShaderNodeMapping')
            mp.vector_type = 'TEXTURE'
            mp.inputs['Scale'].default_value = [1 / v for v in stretch]
            mp.inputs['Rotation'].default_value = [math.radians(v) for v in turn]
            self.l.new(v, mp.inputs[0])
            v = mp.outputs[0]
        self.l.new(v, t.inputs['Vector'])
        return t.outputs[0]

    def math(self, op, a, b=0.0, c=0.0):
        t = self.n.new('ShaderNodeMath')
        t.operation = op
        for i, v in enumerate((a, b, c)):
            if isinstance(v, (int, float)):
                t.inputs[i].default_value = v
            else:
                self.l.new(v, t.inputs[i])
        return t.outputs[0]

    def ramp(self, f, stops):
        r = self.n.new('ShaderNodeValToRGB')
        e = r.color_ramp.elements
        while len(e) < len(stops):
            e.new(0.5)
        for el, (p, c) in zip(e, stops):
            el.position, el.color = p, srgb(c)
        self.l.new(f, r.inputs[0])
        return r.outputs[0]

    def mix(self, f, a, b):
        t = self.n.new('ShaderNodeMix')
        t.data_type = 'RGBA'
        fi, ai, bi = t.inputs[0], t.inputs[6], t.inputs[7]
        for i, v in ((fi, f), (ai, a), (bi, b)):
            if isinstance(v, (int, float, tuple)):
                i.default_value = v
            else:
                self.l.new(v, i)
        return t.outputs[2]

    def set_color(self, c):
        self.color = c
        self.l.new(c, self.b.inputs['Base Color'])

    def shade(self, f):
        """Multiply the colour by a factor."""
        t = self.n.new('ShaderNodeVectorMath')
        t.operation = 'SCALE'
        if self.color:
            self.l.new(self.color, t.inputs[0])
        else:
            t.inputs[0].default_value = self.base[:3]
        self.l.new(f, t.inputs['Scale'])
        self.set_color(t.outputs[0])

    def creases(self, amount=0.35, dist=0.16, tint=(1.0, 0.55, 0.45)):
        """Deepen the colour where parts touch, and lift worn edges a little."""
        ao = self.n.new('ShaderNodeAmbientOcclusion')
        ao.samples = 6
        ao.inputs['Distance'].default_value = dist
        f = self.math('POWER', ao.outputs['AO'], 1.2)
        t = self.n.new('ShaderNodeVectorMath')
        t.operation = 'MULTIPLY'
        c = self.color or None
        if c:
            self.l.new(c, t.inputs[0])
        else:
            t.inputs[0].default_value = self.base[:3]
        lo = tuple((1 - amount) * v ** 0.5 for v in tint)
        m = self.mix(f, (*lo, 1), (1, 1, 1, 1))
        self.l.new(m, t.inputs[1])
        self.set_color(t.outputs[0])

    def bump(self, h, strength, dist):
        t = self.n.new('ShaderNodeBump')
        t.inputs['Strength'].default_value = strength
        t.inputs['Distance'].default_value = dist
        self.l.new(h, t.inputs['Height'])
        if self.height:
            self.l.new(self.height, t.inputs['Normal'])
        self.height = t.outputs[0]
        self.l.new(self.height, self.b.inputs['Normal'])

    def printed(self, centre, size, axes, color, front, attr=None):
        """Prints the brand mark on the cloth: planar projection in rest space, on the side facing `front`."""
        img = bpy.data.images.load(str(TEXTURES / 'mark.png'), check_existing=True)
        img.colorspace_settings.name = 'Non-Color'
        img.pack()
        comb = self.n.new('ShaderNodeCombineXYZ')
        if attr:
            at = self.n.new('ShaderNodeAttribute')
            at.attribute_name = attr
            comb = self.n.new('ShaderNodeVectorMath')
            comb.operation = 'MULTIPLY_ADD'
            self.l.new(at.outputs['Vector'], comb.inputs[0])
            comb.inputs[1].default_value, comb.inputs[2].default_value = (1 / size,) * 3, (0.5 - 10 / size, 0.5 - 10 / size, 0)
            axes = ()
        for i, ax in enumerate(axes):
            d = self.n.new('ShaderNodeVectorMath')
            d.operation = 'DOT_PRODUCT'
            self.l.new(self.rest.outputs['Vector'], d.inputs[0])
            d.inputs[1].default_value = ax
            off = 0.5 - float(np.dot(centre, ax)) / size
            self.l.new(self.math('MULTIPLY_ADD', d.outputs['Value'], 1 / size, off), comb.inputs[i])
        t = self.n.new('ShaderNodeTexImage')
        t.image, t.extension, t.interpolation = img, 'CLIP', 'Cubic'
        self.l.new(comb.outputs[0], t.inputs[0])
        sep = self.n.new('ShaderNodeSeparateXYZ')
        self.l.new(self.rest.outputs['Vector'], sep.inputs[0])
        mask = self.math('MULTIPLY', t.outputs[0], self.math('LESS_THAN', sep.outputs[1], front))
        self.set_color(self.mix(mask, self.color if self.color else self.base, srgb(color)))
        return mask


def fabric(name, color, dark, light, weave=48, bump=0.35, rough=0.88, sheen=0.12, fleck=0.10):
    m = Mat(name, color, rough, Sheen_Weight=sheen, Sheen_Roughness=0.4, Specular_IOR_Level=0.2)
    wash = m.noise(1.1, 5, 0.65, 0.3)
    m.set_color(m.ramp(wash, [(0.34, dark), (0.52, color), (0.70, light)]))
    # Short threads running two ways, broken into patches like a brushed twill
    a, b = m.noise(weave, 2, 0.55, 0.3, (1.0, 1.0, 0.2), (0, 38, 20)), m.noise(weave, 2, 0.55, 0.3, (1.0, 1.0, 0.2), (0, -48, -20))
    which = m.math('GREATER_THAN', m.noise(weave * 0.10, 2, 0.6), 0.5)
    threads = m.math('ADD', m.math('MULTIPLY', a, which), m.math('MULTIPLY', b, m.math('SUBTRACT', 1.0, which)))
    m.shade(m.math('MULTIPLY_ADD', threads, 2 * fleck, 1 - fleck))
    m.bump(threads, bump, 0.03)
    m.bump(m.noise(120, 1, 0.5), 0.12, 0.008)
    return m


def grad(fn, p, e=0.01):
    P = lambda o: [(p[:, i] + o[i]).astype(F) for i in range(3)]
    g = np.stack([(fn(P(d)) - fn(P(-d))) for d in np.eye(3) * e], 1)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-6)


def snap(fn, p, lift=0.0):
    p = np.asarray(p, float).copy()
    for _ in range(8):
        d = fn([p[:, i].astype(F) for i in range(3)])
        p -= grad(fn, p) * np.asarray(d - lift)[:, None] * 0.8
    return p, grad(fn, p)


def tube(path, r, sides=8, caps=True):
    """A rounded tube along a polyline."""
    p = np.asarray(path, float)
    T = np.gradient(p, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    ref = np.array([0, 0, 1.0]) if abs(T[0, 2]) < 0.9 else np.array([1.0, 0, 0])
    V, U = [], np.cross(T[0], ref)
    rr = np.full(len(p), float(r))
    if caps:
        a, b = p[0] - T[0] * r * 0.8, p[-1] + T[-1] * r * 0.8
        p, T, rr = np.vstack([a, p, b]), np.vstack([T[:1], T, T[-1:]]), np.concatenate([[r * 0.45], rr, [r * 0.45]])
    for i in range(len(p)):
        U = U - T[i] * (U @ T[i])
        U /= np.linalg.norm(U)
        W = np.cross(T[i], U)
        a = np.arange(sides) * 2 * np.pi / sides
        V.append(p[i] + rr[i] * (np.cos(a)[:, None] * U + np.sin(a)[:, None] * W))
    n = len(p)
    q = [[i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j] for i in range(n - 1) for j in range(sides)]
    V = np.vstack(V + [p[:1], p[-1:]])
    c0, c1 = n * sides, n * sides + 1
    q += [[c0, (j + 1) % sides, j, j] for j in range(sides)] + [[c1, (n - 1) * sides + j, (n - 1) * sides + (j + 1) % sides, (n - 1) * sides + (j + 1) % sides] for j in range(sides)]
    return V, q


def merge(items):
    V, Qd, o = [], [], 0
    for v, q in items:
        V.append(v)
        Qd += [[i + o for i in dict.fromkeys(f)] for f in q]
        o += len(v)
    return np.vstack(V), Qd


class Faces(list):
    def tolist(self):
        return list(self)


def ring_buckle(w, h, t, bar=True):
    def fn(P):
        x, y, z = P
        o = length(np.maximum(np.abs(x) - w + 0.05, 0), np.maximum(np.abs(y) - h + 0.05, 0)) - 0.05
        i = length(np.maximum(np.abs(x) - w + 0.10, 0), np.maximum(np.abs(y) - h + 0.10, 0)) - 0.03
        d = smax(smax(o, -i, 0.025), np.abs(z) - t, 0.035)
        if bar:
            d = np.minimum(d, smax(length(y, z * 0.8) - 0.038, np.abs(x) - w + 0.03, 0.02))
        return d
    return fn


def torus(R, r):
    return lambda P: length(length(P[0], P[1]) - R, P[2]) - r


# ------------------------------------------------------------------ props and sets
def prop(name, collection=None):
    """An empty handle. Everything made with `into=handle` moves with it."""
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_size = .3
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


def surface(name, v, q, mat, into, smooth=True):
    """Vertices and faces as an object, with the resting position that the materials are painted from."""
    me = bpy.data.meshes.new(name)
    v = np.asarray(v, float)
    me.from_pydata(v.tolist(), [], q.tolist())
    if smooth:
        me.shade_smooth()
    me.attributes.new('rest', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', v.astype(F).ravel())
    m = mat.m if isinstance(mat, Mat) else mat
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    for c in into.users_collection:
        c.objects.link(ob)
    ob.parent = into
    return ob


def sculpt(name, fn, lo, hi, voxel, mat, into, mirror=False):
    """Mesh a distance function between two corners. mirror adds a copy across x = 0."""
    v, q = mesh(fn, lo, hi, voxel * QUALITY)
    obs = [surface(name, v, q, mat, into)]
    if mirror:
        obs.append(surface(name + '.R', v * [-1, 1, 1], q[:, ::-1], mat, into))
    return obs[0]


def tubes(name, paths, r, mat, into, sides=12):
    v, q = merge([tube(p, r, sides) for p in paths])
    return surface(name, v, Faces(q), mat, into)


def stitch(name, fn, curves, mat, into, dash=.062, gap=.042, r=.0095):
    """Dashed thread laid on the surface of fn along each curve."""
    out = []
    for c in curves:
        p, _ = snap(fn, c, .004)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        n = max(int(s[-1] / (dash + gap)), 1)
        pitch = s[-1] / n
        for i in range(n):
            t = i * pitch + gap / 2 + np.linspace(0, pitch - gap, 4)
            out.append(tube(np.stack([np.interp(t, s, p[:, k]) for k in range(3)], 1), r, 6))
    v, q = merge(out)
    return surface(name, v, Faces(q), mat, into)


def picture(name, file, rough=.35, glow=0., corner=(0, 0), size=(1, 1)):
    """A material showing an image from textures/ on the x-z plane: corner and size are where it lies on the part."""
    m = Mat(name, '#ffffff', rough)
    image = bpy.data.images.load(str(TEXTURES / file), check_existing=True)
    image.pack()
    tex = m.n.new('ShaderNodeTexImage')
    tex.image, tex.extension = image, 'EXTEND'
    mp = m.n.new('ShaderNodeMapping')
    mp.inputs['Rotation'].default_value = (-math.pi / 2, 0, 0)
    mp.inputs['Location'].default_value = (-corner[0] / size[0], -corner[1] / size[1], 0)
    mp.inputs['Scale'].default_value = (1 / size[0], 1, 1 / size[1])
    m.l.new(m.rest.outputs['Vector'], mp.inputs[0])
    m.l.new(mp.outputs[0], tex.inputs[0])
    m.l.new(tex.outputs[0], m.b.inputs['Base Color'])
    if glow:
        m.l.new(tex.outputs[0], m.b.inputs['Emission Color'])
        m.b.inputs['Emission Strength'].default_value = glow
    return m


def put(ob, at=(0, 0, 0), turn=(0, 0, 0), size=1.):
    ob.location, ob.rotation_euler, ob.scale = at, Euler([math.radians(a) for a in turn]), (size,) * 3
    return ob


def scatter(ob, places):
    """Light copies that share one mesh. places holds (at, turn, size). Returns the new handles."""
    out = []
    for at, turn, size in places:
        root = prop(ob.name, ob.users_collection[0])
        for c in ob.children:
            d = c.copy()
            d.parent = root
            root.users_collection[0].objects.link(d)
        out.append(put(root, at, turn, size))
    return out
