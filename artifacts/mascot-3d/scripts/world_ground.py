"""Ground for the sets: islands with a soft uneven edge, stones, paths, cobbles, water and logs."""
import math
import numpy as np
import kit
from kit import Mat, prop, srgb
from sdf import *
from world_plants import attribute, bark, finish, leaves, once, part, sized, unit, value


def outline(a, seed, rough=.05):
    """How far the edge of an island lies at angle a, around 1."""
    r = np.random.default_rng(seed).uniform(0, 6.28, 4)
    return 1 + rough * (1.1 * np.sin(2 * a + r[0]) + .8 * np.sin(3 * a + r[1]) + .5 * np.sin(5 * a + r[2]) + .35 * np.sin(8 * a + r[3]))


def earth(name='World earth', turf=('#4a6a2a', '#6f8a36', '#93a548'), dirt=('#94643a', '#bd8a55', '#d6aa76'), soil=('#4d3322', '#74503a')):
    """Turf on top, trodden earth where the vertex value `path` is 1, bare soil down the sides."""
    def make(name):
        m = Mat(name, turf[1], .92, Specular_IOR_Level=.15)
        geo = m.n.new('ShaderNodeNewGeometry')
        up = m.n.new('ShaderNodeSeparateXYZ')
        m.l.new(geo.outputs['Normal'], up.inputs[0])
        big, fine = m.noise(.55, 5, .6, .4), m.noise(7, 4, .65)
        green = m.ramp(m.math('MULTIPLY_ADD', fine, .45, m.math('MULTIPLY', big, .60)), [(.38, turf[0]), (.52, turf[1]), (.68, turf[2])])
        brown = m.ramp(m.math('MULTIPLY_ADD', fine, .55, m.math('MULTIPLY', big, .50)), [(.36, dirt[0]), (.52, dirt[1]), (.70, dirt[2])])
        side = m.ramp(m.noise(2.4, 5, .65, .3, (1, 1, 1.8)), [(.36, soil[0]), (.66, soil[1])])
        edge = m.math('MULTIPLY_ADD', fine, .5, -.25)
        soft = lambda v, lo, hi: m.math('MINIMUM', 1., m.math('MAXIMUM', 0., m.math('MULTIPLY_ADD', v, 1 / (hi - lo), -lo / (hi - lo))))
        ground = m.mix(soft(m.math('ADD', attribute(m, 'path'), edge), .38, .62), green, brown)
        m.set_color(m.mix(soft(m.math('ADD', up.outputs[2], m.math('MULTIPLY', edge, .5)), .50, .68), side, ground))
        m.bump(m.noise(3.2, 5, .7), .55, .16)
        m.bump(m.noise(17, 4, .7), .55, .05)
        m.creases(.28, .5, (.8, .65, .5))
        return finish(m, 0)
    return once(name, make)


def island(name, size, seed, path=None, flat=(), depth=1.3, into=None, mat=None, voxel=.085, turf=.13, rough=.05, square=2.3,
           relief=None, values=None, crag=0., edge=None):
    """A piece of land, `size` = half width and half depth. path(x, y) is 1 on bare earth and 0 on turf.

    flat lists level places (x, y, radius) at z = 0. relief(x, y) presses a pattern into the top, values(v) adds vertex
    values, crag breaks the sides into ledges and edge(x, y) replaces the oval outline. Returns the handle and a function for the height at any point.
    """
    rx, ry = size

    def dirt(x, y):
        p = np.zeros(np.broadcast(x, y).shape) if path is None else np.clip(path(x, y), 0, 1)
        return np.broadcast_to(p, np.broadcast(x, y).shape)

    def height(x, y):
        x, y = np.asarray(x, F), np.asarray(y, F)
        h = (1 - dirt(x, y)) * (turf + .10 * value((x, y, 0 * x), .9, seed) + .05 * value((x, y, 0 * x), 2.3, seed + 1)) + .03 * value((x, y, 0 * x), 1.6, seed + 2)
        for fx, fy, r in flat:
            h = h * step(r, r + 1.2, length(x - fx, y - fy))
        return h if relief is None else h + relief(x, y)

    def fn(P):
        x, y, z = P
        a = np.arctan2(y / ry, x / rx)
        away = superellipse(x, y, rx, ry, square) / outline(a, seed, rough)
        low = np.maximum(-z, 0)
        side = (away - 1) * min(rx, ry) if edge is None else edge(x, y)
        away = 1 + side / min(rx, ry)
        side = side + .22 * low + .42 * low ** 2 / depth
        k = min(1, depth) * (1 if edge is None else .35)
        side = side + k * (.16 * value(P, .95, seed + 3) + .08 * value(P, 2.4, seed + 4))
        if crag:
            # Ledges: the face steps out and in with height, on tilted beds
            bed = z * .85 + .16 * x + .5 * value(P, .35, seed + 6)
            side = side + crag * (np.abs((bed % 1) - .5) * 2 - .5) * step(0, .8, low) + crag * .8 * value((x, y, z * .3), .55, seed + 7) * step(0, .6, low)
        return smax(smax(side, z - height(x, y), min(.42, depth * .3)), -z - depth * (1.25 - .55 * away) + k * .12 * value(P, .8, seed + 5), min(.4, depth * .3))

    root = prop(name, into)
    e = 1 + 2.6 * rough
    v, q = mesh(fn, (-rx * e - .4, -ry * e - .4, -depth * 1.4), (rx * e + .4, ry * e + .4, .7), voxel * kit.QUALITY)
    part(name + ' land', lambda: (v, q, dict(path=dirt(v[:, 0], v[:, 1]), **(values(v) if values else {}))), mat or earth(), root)
    root['rim'] = seed

    def h(x, y):
        return float(height(np.array([x]), np.array([y]))[0])
    h.edge = lambda a, inset=0.: _rim(a, rx, ry, seed, rough, square, inset)
    h.path = lambda x, y: float(dirt(np.array([x]), np.array([y]))[0])
    h.inside = lambda x, y: float(superellipse(x, y, rx, ry, square) / outline(np.arctan2(y / ry, x / rx), seed, rough))
    return root, h


def _rim(a, rx, ry, seed, rough, square, inset):
    """The point on the edge in direction a (0 is +x), moved inwards by `inset`."""
    c, s = math.cos(a), math.sin(a)
    k = float(outline(a, seed, rough)) / (abs(c) ** square + abs(s) ** square) ** (1 / square)
    x, y = rx * k * c, ry * k * s
    d = math.hypot(x, y)
    return x * (1 - inset / d), y * (1 - inset / d)


def trail_curve(points, width):
    """path(x, y) for a trodden line through the points."""
    p = np.asarray(points, float)

    def path(x, y):
        x, y = np.asarray(x, F), np.asarray(y, F)
        d = 99.
        for a, b in zip(p, p[1:]):
            t = np.clip(((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / ((b - a) @ (b - a)), 0, 1)
            d = smin(d, length(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1])), .8)
        d = d + .35 * value((x, y, 0 * x), .7, 5) + .16 * value((x, y, 0 * x), 1.9, 6)
        return step(width + .35, width - .35, d)
    return path


# ------------------------------------------------------------------ stone
def granite(name='World granite', dark='#5b5751', mid='#89837a', light='#b3aa9b', moss='#68802f', mossy=.5, blaze=False):
    """Speckled stone. mossy sets how much green grows on the upward faces."""
    def make(name):
        m = Mat(name, mid, .84, Specular_IOR_Level=.25)
        m.set_color(m.ramp(m.noise(1.5, 6, .68, .5), [(.34, dark), (.52, mid), (.68, light)]))
        speck = m.noise(24, 3, .7)
        m.shade(m.math('MULTIPLY_ADD', m.math('GREATER_THAN', speck, .60), -.28, 1.05))
        if blaze:
            z = m.n.new('ShaderNodeSeparateXYZ')
            m.l.new(m.rest.outputs['Vector'], z.inputs[0])
            # Brushed on by hand, so the edges wander
            hand = m.math('MULTIPLY_ADD', m.noise(5, 4, .7), .34, -.17)
            brushed = [m.math('ADD', z.outputs[i], hand) for i in range(3)]
            on = lambda axis, lo, hi: m.math('MULTIPLY', m.math('GREATER_THAN', brushed[axis], lo), m.math('LESS_THAN', brushed[axis], hi))
            worn = m.math('MULTIPLY', m.math('LESS_THAN', m.noise(9, 4, .7), .66), m.math('LESS_THAN', z.outputs[1], 0.))
            m.set_color(m.mix(m.math('MULTIPLY', worn, m.math('MULTIPLY', on(0, -.55, .55), on(2, -.54, .54))), m.color, srgb('#efe9da')))
            m.set_color(m.mix(m.math('MULTIPLY', worn, m.math('MULTIPLY', on(0, -.55, .55), on(2, -.18, .18))), m.color, srgb('#b5392c')))
        geo, up = m.n.new('ShaderNodeNewGeometry'), m.n.new('ShaderNodeSeparateXYZ')
        m.l.new(geo.outputs['Normal'], up.inputs[0])
        if mossy:
            g = m.math('ADD', m.math('MULTIPLY', up.outputs[2], .55), m.noise(1.7, 6, .72, .3))
            g = m.math('MINIMUM', 1., m.math('MAXIMUM', 0., m.math('MULTIPLY_ADD', g, 9., -9 * (1.32 - .42 * mossy))))
            m.set_color(m.mix(g, m.color, m.ramp(m.noise(14, 3, .6), [(.35, '#4b6324'), (.65, moss)])))
        m.bump(m.noise(4.5, 6, .72), .60, .10)
        m.bump(speck, .35, .025)
        m.creases(.26, .35, (.8, .75, .7))
        return finish(m, .08)
    return once(name, make)


def rock(seed=0, size=1.2, flat=.72, mat=None, into=None):
    """A boulder half sunk in the ground. size is its radius, flat its height against its width."""
    k = seed % 6
    root = prop('Rock', into)

    def make():
        rng = np.random.default_rng(40 + k)
        cuts = [(unit(rng.normal(size=3) + [0, 0, .25]), rng.uniform(.66, .84)) for _ in range(7)]
        r = (1., rng.uniform(.74, .95), rng.uniform(.85, 1.))

        def fn(P):
            d = ellipsoid(P, (0, 0, 0), r, 2.5)
            for n, o in cuts:
                d = smax(d, sum(P[i] * F(n[i]) for i in range(3)) - o, .20)
            return d + .055 * value(P, 1.7, k) + .022 * value(P, 4.5, k + 9)
        v, q = mesh(fn, (-1.15,) * 3, (1.15,) * 3, .042)
        return v, q, {}
    ob = part(f'Rock {k}' + (mat.name if mat else ''), make, mat or granite(), root)
    ob.scale = (1, 1, flat)
    ob.location.z = .16 * flat
    return sized(root, size)


def pebble(seed=0, size=.2, into=None, mat=None):
    root = prop('Pebble', into)

    def make():
        v, q = mesh(lambda P: ellipsoid(P, (0, 0, 0), (1, .78, .52), 2.4) + .07 * value(P, 1.6, seed % 4), (-1.2, -1, -.8), (1.2, 1, .8), .11)
        return v, q, {}
    part(f'Pebble {seed % 4}' + (mat.name if mat else ''), make, mat or granite('World pebble', mossy=0), root)
    return sized(root, size)


def water(name, fn, lo, hi, into, color=('#1f6470', '#3f97a0', '#8cc9c4')):
    """A glossy pool. fn is the outline as a distance in x and y."""
    def make(n):
        m = Mat(n, color[1], .07, Specular_IOR_Level=.6, Coat_Weight=.5, Coat_Roughness=.04)
        m.set_color(m.ramp(m.math('MULTIPLY_ADD', m.noise(1.1, 3, .5, .8), .5, m.math('MULTIPLY', attribute(m, 'shore'), .6)), [(.18, color[0]), (.45, color[1]), (.88, color[2])]))
        m.bump(m.noise(2.6, 2, .5, 1.2, (1, 2.2, 1)), .18, .10)
        return finish(m, 0)
    root = prop(name, into)
    v, q = mesh(lambda P: smax(fn(P[0], P[1]), np.abs(P[2]) - .06, .05), (*lo, -.12), (*hi, .12), .07 * kit.QUALITY)
    part(name + ' water', lambda: (v, q, dict(shore=step(-.8, 0, fn(v[:, 0], v[:, 1])))), once('World water', make), root)
    return root


def cobbles():
    """Paving over earth: `tone` sets each stone apart and `joint` marks the gaps."""
    def make(name):
        m = Mat(name, '#9a9082', .72, Specular_IOR_Level=.32)
        geo, up = m.n.new('ShaderNodeNewGeometry'), m.n.new('ShaderNodeSeparateXYZ')
        m.l.new(geo.outputs['Normal'], up.inputs[0])
        t = m.math('ADD', m.math('MULTIPLY', attribute(m, 'tone'), .66), m.math('MULTIPLY', m.noise(2.2, 5, .7), .36))
        stone = m.ramp(t, [(.16, '#6f6961'), (.40, '#8f867a'), (.62, '#aba08f'), (.86, '#c4b49a')])
        gap = m.ramp(m.noise(.8, 4, .6), [(.42, '#7d6a4e'), (.60, '#66753a')])
        side = m.ramp(m.noise(2.4, 5, .65, .3, (1, 1, 1.8)), [(.36, '#55402f'), (.66, '#7d6048')])
        top = m.mix(attribute(m, 'joint'), stone, gap)
        m.set_color(m.mix(m.math('GREATER_THAN', m.math('MULTIPLY_ADD', m.noise(6, 3), .2, up.outputs[2]), .52), side, top))
        m.bump(m.noise(5, 6, .7), .4, .06)
        m.bump(m.noise(26, 3, .7), .25, .02)
        m.creases(.30, .3, (.8, .7, .55))
        return finish(m, 0)
    return once('World cobbles', make)


# ------------------------------------------------------------------ wood on the ground
def endgrain():
    def make(name):
        m = Mat(name, '#c99a62', .8)
        rings = m.n.new('ShaderNodeTexWave')
        rings.wave_type, rings.rings_direction = 'RINGS', 'X'
        rings.inputs['Scale'].default_value = 2.6
        rings.inputs['Distortion'].default_value = 1.6
        rings.inputs['Detail Scale'].default_value = 1.4
        m.l.new(m.rest.outputs['Vector'], rings.inputs[0])
        m.set_color(m.ramp(rings.outputs[1], [(.1, '#a87443'), (.55, '#cf9f66'), (.9, '#e0b67e')]))
        m.bump(rings.outputs[1], .25, .03)
        return finish(m, .05)
    return once('World end grain', make)


def log(length_=5., radius=.55, seed=0, stub=True, into=None):
    """A sawn log lying along x on z = 0, with bark, pale ends and a broken branch."""
    root = prop('Log', into)
    L, R = length_ / 2, radius
    rng = np.random.default_rng(seed)
    ph = rng.uniform(0, 6.28, 3)
    tag = f'{length_} {radius} {seed} {stub}'

    def body():
        def fn(P):
            x, y, z = P
            bend = .10 * R * np.sin(x * 1.1 + ph[0])
            a = np.arctan2(z, y - bend)
            r = R * (1 + .05 * np.sin(3 * a + ph[1]) + .04 * np.sin(x * 2 + ph[2]))
            d = length(y - bend, z) - r
            if stub:
                d = smin(d, capsule(P, (L * .35, 0, R * .6), (L * .52, -.35 * R, R * 1.75), R * .34, R * .26), .22 * R)
                d = smax(d, z - R * 1.62, .05)
            d = d + .045 * R * np.sin(a * 11 + 1.5 * value((x, 0 * x, 0 * x), 1.3, seed)) * step(L, L - .15, np.abs(x)) + .05 * R * value((x * .5, y * 2, z * 2), 1.6, seed)
            return smax(d, np.abs(x) - L, .07 * R)
        v, q = mesh(fn, (-L - .1, -R * 1.5, -R * 1.35), (L + .1, R * 1.5, R * 2.1), max(.05 * R / .5, .03) * kit.QUALITY)
        return v, q, {}

    def ends():
        t = np.linspace(-1.5, 1.5, 7)[None, :, None]
        p, a, b = [], [], []
        for s in (-1, 1):
            c = np.array([s * L, .10 * R * math.sin(s * L * 1.1 + ph[0]), 0])
            p.append(c + np.array([.05 * R * s, 0, 0]) * np.sin(t[0]))
            a.append(np.cos(t[0]) * [0, .86 * R, 0]); b.append(np.cos(t[0]) * [0, 0, .86 * R])
        v, q, _ = leaves(np.array(p), np.array(a), np.array(b), 28)
        return v, q, {}
    for ob in (part('Log bark ' + tag, body, bark('World log bark', along=(.16, 1, 1)), root), part('Log ends ' + tag, ends, endgrain(), root)):
        ob.location.z = R * .92
    return root


# ------------------------------------------------------------------ paving
def setts(x, y, seed=0, pitch=(.82, .62), fan=5.2):
    """Cobbles laid in arcs. Returns the distance to the joint (0 at the joint) and a random tone for each stone."""
    r = fan * 1.02
    u = (x / fan + 64) % 1 - .5
    w = y + np.sqrt(np.maximum(r * r - (u * fan) ** 2, 0)) - r
    row = np.floor(w / pitch[1])
    s = fan * np.arcsin(np.clip(u * fan / r, -1, 1)) / (2 * math.asin(min(fan / 2 / r, 1)))
    n = round(fan / pitch[0])
    p = fan / n
    s = s + (row % 2) * p / 2 + p * .12 * np.sin(row * 7.1)
    col = np.floor(s / p)
    a, b = s - (col + .5) * p, w - (row + .5) * pitch[1]
    tone = np.sin(col * 12.9898 + row * 78.233 + np.floor(x / fan + 64) * 37.7 + seed) * 43758.5453
    tone = tone - np.floor(tone)
    d = .5 * p * (1 - (np.abs(a / (p / 2)) ** 3.2 + np.abs(b / (pitch[1] / 2)) ** 3.2) ** (1 / 3.2))
    return d, tone
