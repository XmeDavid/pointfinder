"""What the props share: wood, stone, enamel, brass and light, the brand mark as a shape, and small icon inlays."""
import math
import numpy as np
import bpy
from kit import *

GREEN, CREAM, BRASS, RUST, INK = '#194b40', '#eee3d2', '#db9443', '#b5482f', '#14261b'
MINT = '#63d98a'


# ------------------------------------------------------------------ materials
def coords(m):
    s = m.n.new('ShaderNodeSeparateXYZ')
    m.l.new(m.rest.outputs['Vector'], s.inputs[0])
    return s.outputs


def wood(name, dark='#7d5231', mid='#ab7a4a', light='#cfa36d', heart=(.21, .33), fine=1.):
    """Long grain along z around an off-centre heart, so that every face shows its own figure."""
    m = Mat(name, mid, .66, Specular_IOR_Level=.28)
    x, y, z = coords(m)
    r = m.math('SQRT', m.math('ADD', m.math('POWER', m.math('SUBTRACT', x, heart[0]), 2.), m.math('POWER', m.math('SUBTRACT', y, heart[1]), 2.)))
    drift = m.noise(1.7 * fine, 3, .55, .4, (1, 1, .22))
    rings = m.math('MULTIPLY_ADD', m.math('SINE', m.math('ADD', m.math('MULTIPLY', r, 58 * fine), m.math('MULTIPLY', drift, 26))), .5, .5)
    coarse, thin = m.noise(26 * fine, 4, .62, .2, (1, 1, .045)), m.noise(88 * fine, 3, .6, .1, (1, 1, .03))
    fibre = m.math('ADD', m.math('MULTIPLY', coarse, .62), m.math('MULTIPLY', thin, .38))
    tone = m.math('ADD', m.math('MULTIPLY', rings, .20), m.math('MULTIPLY_ADD', fibre, .74, .03))
    m.set_color(m.ramp(tone, [(.24, dark), (.48, mid), (.74, light)]))
    m.shade(m.math('MULTIPLY_ADD', m.noise(.8, 2), .5, .75))
    m.creases(.5, .12, (1, .75, .55))
    m.bump(fibre, .42, .022)
    m.bump(rings, .10, .012)
    return m


def stone(name, dark='#8d897c', mid='#b3ad9c', light='#cfc8b4', grain=1.):
    m = Mat(name, mid, .86, Specular_IOR_Level=.2)
    m.set_color(m.ramp(m.noise(2.1 * grain, 6, .66, .3), [(.30, dark), (.52, mid), (.72, light)]))
    fleck = m.noise(46 * grain, 2, .7)
    m.shade(m.ramp(fleck, [(.30, '#8a8a8a'), (.42, '#ffffff'), (.63, '#ffffff'), (.74, '#d0d0d0')]))
    m.creases(.45, .16, (.9, .85, .75))
    m.bump(m.noise(30 * grain, 5, .68), .42, .028)
    m.bump(m.math('GREATER_THAN', fleck, .33), .22, .008)
    return m


def enamel(name, color, rough=.34, coat=.35, wear=.10):
    """Hard glossy paint with a very slight unevenness."""
    m = Mat(name, color, rough, Coat_Weight=coat, Coat_Roughness=.16, Specular_IOR_Level=.4)
    m.shade(m.math('MULTIPLY_ADD', m.noise(3.2, 4), 2 * wear, 1 - wear))
    m.creases(.35, .07, (.85, .85, .8))
    m.bump(m.noise(22, 2), .05, .012)
    return m


def metal(name, color=BRASS, rough=.31, metallic=.58, brushed=0.):
    m = Mat(name, color, rough, Metallic=metallic)
    m.creases(.45, .06, (1, .8, .55))
    if brushed:
        m.bump(m.noise(60, 2, .5, 0, (.05, 1, 1)), brushed, .006)
    return m


def rubber(name, color, rough=.62):
    m = Mat(name, color, rough, Specular_IOR_Level=.32, Sheen_Weight=.05)
    m.shade(m.math('MULTIPLY_ADD', m.noise(2.4, 3), .24, .88))
    m.creases(.4, .07, (.9, .9, .9))
    m.bump(m.noise(95, 2), .10, .008)
    return m


def light(name, color, strength):
    """A plain glowing surface."""
    m = Mat(name, color, .5)
    m.b.inputs['Emission Color'].default_value = srgb(color)
    m.b.inputs['Emission Strength'].default_value = strength
    return m


# ------------------------------------------------------------------ flat shapes, as distances on the x-z plane
_mark = None


def edt(inside):
    """Distance of every pixel to the nearest one outside, in pixels."""
    n = len(inside)
    g = np.where(inside, F(1e6), F(0))
    k = (np.arange(n)[:, None] - np.arange(n)[None]).astype(F) ** 2
    for _ in range(2):
        g = np.stack([(row[None] + k).min(1) for row in g]).T
    return np.sqrt(g)


def mark(x, z, c, size):
    """Signed distance to the canonical PointFinder mark. size is the side of its square picture."""
    global _mark
    if _mark is None:
        im = bpy.data.images.load(str(TEXTURES / 'mark.png'), check_existing=True)
        a = np.empty(im.size[0] * im.size[1] * 4, F)
        im.pixels.foreach_get(a)
        a = a.reshape(im.size[1], im.size[0], 4)[1::3, 1::3, 0] > .5
        _mark = (edt(~a) - edt(a)) / F(len(a))
    n = len(_mark)
    u, v = (np.clip(((p - q) / size + .5) * n - .5, 0, n - 1.001) for p, q in ((x, c[0]), (z, c[1])))
    i, j = u.astype(int), v.astype(int)
    a, b = (u - i).astype(F), (v - j).astype(F)
    m = _mark
    d = (1 - b) * ((1 - a) * m[j, i] + a * m[j, i + 1]) + b * ((1 - a) * m[j + 1, i] + a * m[j + 1, i + 1])
    # Beyond the picture, the distance to its border is enough.
    out = length(np.maximum(np.abs(x - c[0]) - size / 2, 0), np.maximum(np.abs(z - c[1]) - size / 2, 0))
    return d * F(size) + out


def rounded(x, z, w, h, r):
    """Rounded rectangle, w and h being the full sides."""
    a, b = np.abs(x) - w / 2 + r, np.abs(z) - h / 2 + r
    return length(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - r


def strokes(x, z, lines, width):
    d = None
    for p in lines:
        for (ax, az), (bx, bz) in zip(p, p[1:]):
            dx, dz = bx - ax, bz - az
            t = np.clip(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
            s = length(x - ax - t * dx, z - az - t * dz)
            d = s if d is None else np.minimum(d, s)
    return d - F(width / 2)


def waves(arcs=4):
    """The app's scan icon, in a 24 unit box with z up, centred."""
    out = []
    for x0, a, b, r in ((6, 8.32, 15.68, 7.43), (9.46, 6.21, 17.79, 11.76), (12.91, 4.1, 19.9, 15.91), (16.37, 2, 22, 20.16))[:arcs]:
        h = (b - a) / 2
        t = np.linspace(-math.asin(h / r), math.asin(h / r), 13)
        out.append(np.stack([x0 - math.sqrt(r * r - h * h) + r * np.cos(t) - 12, r * np.sin(t)], 1))
    return out


def icon(name):
    """Distance function of an app icon: takes x, z in the 24 unit box."""
    if name == 'scan':
        lines = waves()
        return lambda x, z: strokes(x, z, lines, 2.5)
    if name == 'done':
        return lambda x, z: strokes(x, z, [[(8, 6), (-3, -5), (-8, 0)]], 4.0)
    if name == 'locked':
        t = np.linspace(0, np.pi, 11)
        shackle = [np.vstack([[(5, -1)], np.stack([5 * np.cos(t), 5 + 5 * np.sin(t)], 1), [(-5, -1)]])]
        hole = [[(0, -3.6), (0, -6.4)]]
        return lambda x, z: np.minimum(np.maximum(rounded(x, z + 5, 18, 12.4, 2.8), -strokes(x, z, hole, 2.8)), strokes(x, z, shackle, 3.1))
    raise KeyError(name)


def slab(d2, y, front, back, r):
    """A flat shape given thickness between two depths, with rounded edges."""
    t, m = (back - front) / 2, (back + front) / 2
    a, b = d2 + r, np.abs(y - m) - t + r
    return length(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - r


def inlay(name, shape, at, size, front, back, mat, into, voxel=.007, r=.008):
    """An icon or the mark as a thin raised piece. shape takes x, z in units of `size` / 24 for icons, or is 'mark'."""
    cx, cz = at
    if shape == 'mark':
        d2 = lambda x, z: mark(x, z, at, size)
    else:
        k = size / 24
        f = icon(shape) if isinstance(shape, str) else shape
        d2 = lambda x, z: f((x - cx) / k, (z - cz) / k) * F(k)
    h = size * .56 + .02
    return sculpt(name, lambda P: slab(d2(P[0], P[2]), P[1], front, back, r), (cx - h, front - .02, cz - h), (cx + h, back + .02, cz + h), voxel, mat, into)


# ------------------------------------------------------------------ the light of a tap
def tap_rings(into, at, w, h, r, front, grow=.42, color=MINT):
    """Two soft rings of light around a tag. `pulse` moves them; until then they rest at a pleasant phase."""
    for k in range(2):
        m = Mat('Tap light', color, 1.)
        x, y, z = coords(m)
        a = m.math('SUBTRACT', m.math('ABSOLUTE', x), w / 2 - r)
        b = m.math('SUBTRACT', m.math('ABSOLUTE', z), h / 2 - r)
        out = m.math('SQRT', m.math('ADD', m.math('POWER', m.math('MAXIMUM', a, 0.), 2.), m.math('POWER', m.math('MAXIMUM', b, 0.), 2.)))
        d = m.math('ABSOLUTE', m.math('SUBTRACT', m.math('ADD', out, m.math('MINIMUM', m.math('MAXIMUM', a, b), 0.)), r))
        fall = lambda s: m.math('EXPONENT', m.math('MULTIPLY', m.math('POWER', m.math('DIVIDE', d, s), 2.), -1.))
        glow = m.math('ADD', m.math('MULTIPLY', fall(.017), .62), m.math('MULTIPLY', fall(.075), .20))
        level = m.n.new('ShaderNodeValue')
        level.name = 'Level'
        e, t, mix = (m.n.new('ShaderNode' + n) for n in ('Emission', 'BsdfTransparent', 'MixShader'))
        e.inputs[0].default_value, e.inputs[1].default_value = srgb(color), 1.35
        m.l.new(m.math('MINIMUM', m.math('MULTIPLY', glow, level.outputs[0]), 1.), mix.inputs[0])
        m.l.new(t.outputs[0], mix.inputs[1])
        m.l.new(e.outputs[0], mix.inputs[2])
        m.l.new(mix.outputs[0], m.n['Material Output'].inputs['Surface'])
        a, b = w / 2 + .3, h / 2 + .3
        ob = surface('Tap ring', [(-a, 0, -b), (a, 0, -b), (a, 0, b), (-a, 0, b)], Faces([[0, 1, 2, 3]]), m, into, False)
        ob.location, ob['grow'], ob['lag'] = (at[0], front - .012 * (k + 1), at[1]), grow, k * .5
        ob.visible_shadow = False
    pulse(into, .12)


def pulse(thing, u):
    """Move the light of a tapped base: phase u runs from 0 to 1 and loops."""
    for ob in thing.children_recursive:
        if ob.name.startswith('Tap ring'):
            v = (u + ob['lag']) % 1
            ob.scale = (1 + ob['grow'] * v,) * 3
            ob.data.materials[0].node_tree.nodes['Level'].outputs[0].default_value = min(v / .08, 1) * (1 - v) ** 1.4


# ------------------------------------------------------------------ small hardware
def screws(name, places, front, r, mat, into, seed=3):
    """Domed slotted screw heads on a surface facing -y."""
    out = []
    for i, (cx, cz) in enumerate(places):
        a = math.radians(37 * seed * (i + 1) % 180)

        def fn(P, cx=cx, cz=cz, a=a):
            x, y, z = P[0] - F(cx), P[1] - F(front), P[2] - F(cz)
            d = smax(ellipsoid([x, y, z], (0, 0, 0), (r, r * .55, r)), y - r * .1, .01)
            return smax(d, -np.maximum(np.abs(x * F(math.cos(a)) + z * F(math.sin(a))) - r * .13, y + r * .30), .004)
        out.append(mesh(fn, (cx - r * 1.2, front - r * .8, cz - r * 1.2), (cx + r * 1.2, front + r * .4, cz + r * 1.2), max(r / 11, .004) * QUALITY))
    v, q = merge(out)
    return surface(name, v, Faces(q), mat, into)


def tag_plate(into, at, front, tap=False, size=1., grow=.42):
    """The enamelled NFC plate that a phone is held to: waves reaching a phone. Returns its half sides."""
    w, h, r = .66 * size, .80 * size, .10 * size
    cx, cz = at
    sub = prop('NFC plate', into.users_collection[0])
    sub.parent, sub.location = into, (cx, front, cz)
    cream, dark, gold = enamel('Plate enamel', '#efe6d3'), enamel('Plate ink', GREEN, .4), metal('Plate brass')

    def plate(P):
        d2 = rounded(P[0], P[2], w, h, r)
        d = slab(d2, P[1], -.055 * size, .02, .018 * size)
        return groove(d, np.where(P[1] < 0, d2 + .055 * size, 9), .010 * size, .010 * size)
    sculpt('Plate', plate, (-w / 2 - .03, -.09, -h / 2 - .03), (w / 2 + .03, .04, h / 2 + .03), .007 * size, cream, sub)
    k, f = .62 * size, -.055 * size
    inlay('Waves', lambda x, z: strokes(x, z, waves(3), 2.6), (-.125 * size, 0), k * .72, f - .010, f + .01, dark, sub, .006 * size)

    def phone(x, z):
        return np.minimum(np.abs(rounded(x, z, 9.4, 17, 2.2)) - 1.05, strokes(x, z, [[(-1., -5.6), (1., -5.6)]], 1.5))
    inlay('Plate phone', phone, (.135 * size, 0), k * .84, f - .010, f + .01, dark, sub, .006 * size)
    screws('Plate screws', [(a * (w / 2 - .085 * size), b * (h / 2 - .085 * size)) for a in (-1, 1) for b in (-1, 1)], f - .002, .034 * size, gold, sub)
    if tap:
        tap_rings(sub, (0, 0), w + .10 * size, h + .10 * size, r + .05 * size, f, grow)
    return sub
