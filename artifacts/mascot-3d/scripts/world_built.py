"""Things people made: camp, old town and mountain hardware. Each function returns a prop handle on z = 0."""
import math
import numpy as np
import bpy
import kit
from kit import Mat, fabric, prop, put, srgb, tubes
from sdf import *
from world_ground import granite
from world_plants import attribute, bark, bush, finish, flower, leaves, once, part, plain, sized, unit, value

BUNTING = '#194b40', '#efe3c6', '#b5482f', '#d99a35', '#2b4a78'


def cloth(name, color, dark, light, weave=30):
    def make(n):
        m = fabric(n, color, dark, light, weave, .3, .9, .1, .08)
        m.b.inputs['Subsurface Weight'].default_value = .06
        m.creases(.30, .4, (.9, .7, .5))
        return finish(m, .03)
    return once(name, make)


def canvas():
    return cloth('World canvas', '#e6d5ae', '#cfb888', '#f3e7c9')


def iron():
    return plain('World iron', '#26332f', .42, .25, 0, Metallic=.55)


def steel():
    return plain('World steel', '#a9aeae', .32, .1, 0, Metallic=1.)


def rope():
    return plain('World rope', '#c9ab78', .9, .5, 0)


def timber(name='World timber', dark='#5e3a20', mid='#925f35', light='#b98350'):
    """Planed wood with the grain along x."""
    return bark(name, dark, mid, light, (.10, 1, 1))


def glowing(name, color, power):
    def make(n):
        # A strong lamp stands right behind its own glass, which must not catch that light too
        m = Mat(n, color if power < 1 else '#1c120a', .5)
        m.b.inputs['Emission Color'].default_value = srgb(color)
        m.b.inputs['Emission Strength'].default_value = power
        return m.m
    return once(name, make)


def glow(into, at, power, color=(1., .56, .22), size=.25):
    """A small lamp that lights what stands near it."""
    l = bpy.data.lights.new('Glow', 'POINT')
    l.energy, l.color, l.shadow_soft_size = power, color, size
    o = bpy.data.objects.new('Glow', l)
    into.users_collection[0].objects.link(o)
    o.parent, o.location = into, at
    return o


# ------------------------------------------------------------------ camp
def tent(size=1., into=None, open_=.62):
    """An A-frame canvas tent, 9 wide, 7.6 tall and 9 deep, with its door towards -y."""
    root = prop('Tent', into)
    W, H, D = 4.5, 7.4, 4.5

    def skin(P, grow=0.):
        x, y, z = P
        t = np.clip(z / H, 0, 1)
        sag = .34 * np.sin(np.pi * t) + .22 * np.cos(np.pi * y / (2 * D)) * np.sin(np.pi * np.clip(t, 0, 1)) - .20 * np.exp(-((z - .1) / .5) ** 2)
        ridge = H - .32 * np.cos(np.pi * y / (2 * D))
        wall = (np.abs(x) + sag - W * (1 - z / ridge)) * .855
        folds = .035 * np.sin(y * 2.1 + z * .8) * np.sin(np.pi * t)
        return wall + folds - grow

    def body():
        def fn(P):
            x, y, z = P
            out = smax(skin(P, .07), np.abs(y) - D, .10)
            inner = np.maximum(skin(P, -.07), np.abs(y) - D + .13)
            # The door: a slit from the ridge that widens to the ground
            zz = np.clip(z / (H * .80), 0, 1)
            door = np.abs(x) - W * open_ * (1 - zz) ** .72 * .82
            door = np.maximum(door, np.maximum(y, z - H * .80))
            d = smax(smax(out, -inner, .05), -door, .06)
            seam = np.minimum(np.abs(y - 1.5), np.abs(y + 1.5))
            d = d - .03 * np.exp(-(seam / .09) ** 2)
            return np.maximum(d, -.02 - z)
        v, q = mesh(fn, (-W - .5, -D - .2, -.1), (W + .5, D + .2, H + .4), .07 * kit.QUALITY)
        return v, q, {}

    part('Tent canvas', body, canvas(), root)
    # Door flaps tied back as rolls
    green = cloth('World canvas green', '#2c5a48', '#1d4336', '#3f7560')
    for s in (-1, 1):
        t = np.linspace(.05, .80, 22)
        zz = t / .80
        x = s * (W * open_ * (1 - zz) ** .72 * .82 + .10)
        roll = np.stack([x, -D - .10 + 0 * t, t * H], 1)

        def flap(roll=roll):
            r = .30 * np.sin(np.linspace(.35, 2.75, len(roll))) ** .6 + .05
            r = r * (1 - .32 * np.exp(-((roll[:, 2] - 2.7) / .22) ** 2))
            v, q = kit.tube(roll, 1., 18, False)
            v = np.asarray(v)
            c = np.repeat(roll, 18, 0)
            a = np.tile(np.arange(18) * 2 * np.pi / 18, len(roll))
            v[:len(c)] = c + (v[:len(c)] - c) * (np.repeat(r, 18) * (1 + .07 * np.sin(a * 6 + c[:, 2] * 2)))[:, None]
            return v, np.asarray(q), {}
        part(f'Tent flap {s}', flap, green, root)
        i = int(np.argmin(np.abs(roll[:, 2] - 2.7)))
        ring = [roll[i] + [.27 * math.cos(a), .27 * math.sin(a), .05 * math.cos(a) * s] for a in np.linspace(0, 6.283, 20)]
        tubes('Tent tie', [ring], .05, plain('World leather', '#9a6435', .6), root, 8)
    # Poles, guy ropes and pegs
    for y in (-D, D):
        tubes('Tent pole', [[(0, y + .02 * np.sign(y), z) for z in np.linspace(0, H + .55, 6)]], .11, timber(), root, 12)
    lines, pegs = [], []
    for y0, x1, y1 in [(-D, -3.9, -D - 2.2), (-D, 3.9, -D - 2.2)]:
        a, b = np.array((0, y0, H + .25)), np.array((x1 * 1.55, y1 + 1.5, .22))
        t = np.linspace(0, 1, 14)[:, None]
        lines.append(a + (b - a) * t - [0, 0, .35] * np.sin(np.pi * t))
        pegs.append([b + np.array([-.10 * np.sign(x1), .05, -.4]), b + np.array([.14 * np.sign(x1), -.06, .28])])
    for s in (-1, 1):
        for y in (-1.5, 1.5):
            a, b = np.array((s * W * .60, y, H * .36)), np.array((s * (W + 1.5), y, .2))
            t = np.linspace(0, 1, 8)[:, None]
            lines.append(a + (b - a) * t)
            pegs.append([b + np.array([-.1 * s, 0, -.4]), b + np.array([.14 * s, 0, .28])])
    tubes('Tent guys', lines, .035, rope(), root, 6)
    tubes('Tent pegs', pegs, .075, timber(), root, 8)
    # A groundsheet and a rolled sleeping mat inside
    v, q = mesh(lambda P: box(P, (0, 0, .03), (W - .5, D - .3, .07), .05), (-W, -D, -.1), (W, D, .2), .10)
    kit.surface('Tent floor', v, q, cloth('World groundsheet', '#5d6140', '#4b4f33', '#707450'), root)

    def bed():
        def fn(P):
            x, y, z = P
            r = length(y + 1.4, z - .72)
            a = np.arctan2(z - .72, y + 1.4)
            d = np.maximum(r - .66, np.abs(x - 1.25) - 1.35)
            face = np.abs(np.abs(x - 1.25) - 1.35)
            return smax(d, -np.maximum(np.abs(((r / .16 - a / 6.283) % 1) - .5) * .16 - .02, face - .07), .02)
        v, q = mesh(fn, (-.3, -2.3, -.1), (2.8, -.5, 1.6), .045)
        return v, q, {}
    part('Tent bed', bed, cloth('World blanket', '#b5482f', '#93361f', '#c9614a'), root)
    sized(root, size)
    return root


def _flame(seed):
    rng = np.random.default_rng(seed)
    tongues = [(0, 0, 1.0, .40)] + [(.33 * math.cos(a), .33 * math.sin(a), h, .20) for a, h in zip(np.arange(4) * 1.57 + rng.uniform(0, 1), rng.uniform(.42, .74, 4))]

    def make():
        def fn(P):
            d = 9.
            for i, (x, y, h, r) in enumerate(tongues):
                t = np.clip(P[2] / h, 0, 1)
                w = r * (np.maximum(np.sin(np.pi * np.clip(.20 + .80 * t, 0, 1) ** .80), 0) ** .9 * (1 - .45 * t) + .01)
                sway = .10 * np.sin(t * 4.2 + i * 1.9)
                e = smax(length(P[0] - x - sway * t, P[1] - y - .05 * np.sin(t * 5 + i)) - w, np.maximum(-P[2], P[2] - h), .05)
                d = smin(d, e * .8, .06)
            return d
        v, q = mesh(fn, (-.75, -.75, -.05), (.75, .75, 1.05), .024)
        return v, q, dict(along=np.clip(v[:, 2], 0, 1))
    return make


def flame_paint(hot):
    def make(n):
        m = Mat(n, '#ff9a2e', .5)
        side = m.n.new('ShaderNodeLayerWeight')
        t = m.math('ADD', m.math('MULTIPLY', attribute(m, 'along'), .72), m.math('MULTIPLY', side.outputs['Facing'], .38))
        c = m.ramp(t, [(.06, '#ffd866'), (.34, '#ff9f2b'), (.66, '#ea5f1a'), (1., '#c23a16')])
        m.set_color(c)
        m.l.new(c, m.b.inputs['Emission Color'])
        m.b.inputs['Emission Strength'].default_value = hot
        return m.m
    return once(f'World flame {hot}', make)


def campfire(size=1., lit=True, power=0., into=None):
    """A ring of stones with a small stacked fire, 4.4 across. power lights the surroundings (try 900 at dusk)."""
    root = prop('Campfire', into)
    dark = granite('World hearth', '#3f3b38', '#6d6760', '#958c80', mossy=0)
    rng = np.random.default_rng(7)
    for i in range(10):
        a = 2 * math.pi * i / 10
        k = i % 6
        s = part(f'Rock {k}World hearth', _hearthstone(k), dark, root)
        put(s, (1.86 * math.cos(a), 1.86 * math.sin(a), .16), (rng.uniform(-12, 12), rng.uniform(-12, 12), rng.uniform(0, 360)), rng.uniform(.52, .64))
        s.scale.z *= .82

    def ash():
        v, q = mesh(lambda P: ellipsoid(P, (0, 0, 0), (1.75, 1.75, .20)) + .05 * value(P, 3, 2), (-1.9, -1.9, -.2), (1.9, 1.9, .4), .06)
        return v, q, {}
    part('Fire ash', ash, plain('World ash', '#3a3430', .95, .6), root)

    def wood():
        def fn(P):
            d = 9.
            for i in range(6):
                a = i * 1.047 + .3
                c, s = math.cos(a), math.sin(a)
                d = np.minimum(d, capsule(P, (1.22 * c, 1.22 * s, .20), (-.14 * c, -.14 * s, 1.55), .20, .165))
            return d + .02 * value(P, 6, 3)
        v, q = mesh(fn, (-1.6, -1.6, -.1), (1.6, 1.6, 1.95), .04)
        return v, q, {}
    part('Fire wood', wood, bark('World fire wood', '#2a1b14', '#5f3f29', '#8a5f3e', (1, 1, .3)), root)
    if lit:
        hot = 1.5 if power else .62
        put(part('Fire flame', _flame(4), flame_paint(hot), root), (0, 0, .55), size=2.0).scale.z = 2.7
        if power:
            glow(root, (0, -.1, 2.3), power, size=.7)
    sized(root, size)
    return root


def _hearthstone(k):
    def make():
        rng = np.random.default_rng(140 + k)
        r = (1, rng.uniform(.75, .95), rng.uniform(.8, 1))
        v, q = mesh(lambda P: ellipsoid(P, (0, 0, 0), r, 2.7) + .07 * value(P, 1.6, k), (-1.15,) * 3, (1.15,) * 3, .07)
        return v, q, {}
    return make


def bunting(a, b, sag=1.3, flags=9, size=1., into=None, bare=.03):
    """A rope of cloth flags hung between two points. bare is the share of rope left empty at each end."""
    root = prop('Bunting', into)
    a, b = np.asarray(a, float), np.asarray(b, float)
    line = lambda t: a + (b - a) * t - np.array([0, 0, 4 * sag]) * t * (1 - t)
    tubes('Bunting rope', [[line(t) for t in np.linspace(0, 1, 40)]], .045 * size, rope(), root, 8)
    yaw = math.atan2(b[1] - a[1], b[0] - a[0])

    def flag(k):
        def make():
            def fn(P):
                x, y, z = P
                wave = .09 * np.sin(x * 3.2 + k * 2 + z * 2) * np.clip(-z, 0, 1.4)
                edge = np.maximum(np.abs(x) * .90 + (z + 1.42) * -.435 + 0., z - .02)
                hem = .012 * np.exp(-((edge + .10) / .022) ** 2)
                d = smax(edge, np.abs(y - wave) - .035 + hem, .03)
                return np.minimum(d, np.maximum(length(y, z + .02) - .075, np.abs(x) - .64))
            v, q = mesh(fn, (-.75, -.3, -1.5), (.75, .3, .12), .025)
            return v, q, {}
        return make
    for i in range(flags):
        t = bare + (1 - 2 * bare) * (i + .5) / flags
        d = line(t + .01) - line(t - .01)
        c = BUNTING[i % 5]
        ob = part(f'Flag {i % 5}', flag(i % 5), cloth('World flag ' + c, c, *_shades(c)), root)
        ob.location = line(t)
        ob.rotation_euler = (math.radians(5 * math.sin(i * 2.3)), -math.atan2(d[2], math.hypot(d[0], d[1])), yaw)
        ob.scale = (size,) * 3
    return root


def _shades(c):
    v = [int(c[i:i + 2], 16) for i in (1, 3, 5)]
    f = lambda k: '#' + ''.join(f'{min(255, max(0, round(x * k + (12 if k > 1 else 0)))):02x}' for x in v)
    return f(.80), f(1.10)


def lantern(size=1., power=0., into=None, hang=False):
    """A brass storm lantern, 1.9 tall. Its origin is the foot, or the top of the handle when hang is set."""
    root = prop('Lantern', into)
    brass = plain('World brass', '#b07f36', .34, .15, 0, Metallic=.9)

    def metal():
        def fn(P):
            x, y, z = P
            r = length(x, y)
            d = smax(r - np.where(z < .22, .50 - .25 * z, .4), np.maximum(-z, z - .34), .07)
            d = np.minimum(d, smax(r - (.46 - .72 * np.maximum(z - 1.28, 0)), np.maximum(1.18 - z, z - 1.58), .07))
            d = np.minimum(d, sphere(P, (0, 0, 1.60), .11))
            for i in range(4):
                a = math.pi / 4 + i * math.pi / 2
                d = np.minimum(d, capsule(P, (.41 * math.cos(a), .41 * math.sin(a), .25), (.41 * math.cos(a), .41 * math.sin(a), 1.25), .036))
            return np.minimum(d, length(length(r - .41, z - .72) - 0, 0 * z) - .032)
        v, q = mesh(fn, (-.6, -.6, -.05), (.6, .6, 1.8), .025)
        return v, q, {}
    part('Lantern metal', metal, brass, root)
    t = np.linspace(-1.5, 1.5, 14)[None, :, None]
    globe = lambda: (*leaves(np.array([0, 0, .74]) + np.sin(t) * [0, 0, .47], np.cos(t) * [.33, 0, 0], np.cos(t) * [0, .33, 0], 20)[:2], {})
    hot = 1.7 if power else .55
    part('Lantern globe', globe, glowing(f'World lamplight {hot}', '#ffcf7a', hot), root)
    tubes('Lantern handle', [[(.46 * math.cos(a), 0, 1.40 + .62 * math.sin(a)) for a in np.linspace(-.15, math.pi + .15, 20)]], .032, brass, root, 8)
    if power:
        glow(root, (0, 0, .74), power, size=.36)
        root.children[1].visible_shadow = False
    if hang:
        for c in root.children:
            c.location.z -= 2.02
    sized(root, size)
    return root


def shepherd_hook(tall=6.2, into=None):
    """An iron hook to hang a lantern from. The hanging point is at (.95, 0, tall - .5)."""
    root = prop('Hook', into)
    path = [(0, 0, -.2), (0, 0, tall * .5), (0, 0, tall - .9)] + [(.475 - .475 * math.cos(a), 0, tall - .9 + .62 * math.sin(a)) for a in np.linspace(.2, math.pi - .3, 12)] + [(.95, 0, tall - .72), (1.03, 0, tall - .86), (1.16, 0, tall - .74)]
    tubes('Hook iron', [path], .075, iron(), root, 12)
    return root


# ------------------------------------------------------------------ old town
def masonry(name, blocks='#b9a27e'):
    """Warm dressed stone. The vertex value `tone` sets each block apart and `joint` marks the mortar."""
    def make(n):
        m = Mat(n, blocks, .88, Specular_IOR_Level=.18)
        t = m.math('ADD', m.math('MULTIPLY', attribute(m, 'tone'), .62), m.math('MULTIPLY', m.noise(1.8, 6, .7, .4), .42))
        c = m.ramp(t, [(.18, '#8f7a5e'), (.42, '#b39b77'), (.66, '#cbb48e'), (.88, '#d9c6a2')])
        m.set_color(m.mix(attribute(m, 'joint'), c, srgb('#8a7760')))
        m.shade(m.math('MULTIPLY_ADD', m.math('GREATER_THAN', m.noise(17, 3, .7), .62), -.18, 1.03))
        m.bump(m.noise(4.2, 6, .72), .55, .10)
        m.bump(m.noise(22, 3, .7), .3, .025)
        m.creases(.32, .4, (.8, .68, .55))
        return finish(m, 0)
    return once(name, make)


def _courses(x, z, high=1.18, wide=2.1, seed=0):
    """Uneven courses of blocks: distance to the joint and a tone for each block."""
    row = np.floor(z / high)
    s = x / wide + .5 * (row % 2) + .17 * np.sin(row * 5.3 + seed)
    s = s + .12 * np.sin(s * 2.1 + row * 2.7)
    col = np.floor(s)
    a, b = (s - col - .5) * wide, z - (row + .5) * high
    tone = np.sin(col * 12.9898 + row * 78.233 + seed) * 43758.5453
    return np.minimum(wide * .47 - np.abs(a), high / 2 - np.abs(b)), tone - np.floor(tone)


def gate(width=12.5, tall=17.5, opening=6.2, spring=8.6, thick=2.6, low=None, into=None):
    """A wall with a round arch to walk through. low = (length, height) adds a lower wall running on towards +x.

    The arch stands over x = 0, its front is at y = -thick / 2.
    """
    root = prop('Gate', into)
    R, ring = opening / 2, 1.35
    L, H2 = low or (0, 0)
    x1 = width / 2 + L

    def pattern(x, z):
        r, a = length(x, np.maximum(z - spring, 0)), np.arctan2(np.maximum(z - spring, 0), x)
        arch = r < R + ring
        joint, tone = _courses(x, z)
        # Voussoirs round the arch, long and short blocks down the sides
        n = 13
        s = a / math.pi * n
        va = np.minimum(.5 - np.abs(s % 1 - .5), 1) * math.pi * (R + .6) / n
        above = z > spring
        zz = z / 1.18
        jamb = np.minimum(zz % 1, 1 - zz % 1) * 1.18
        edge = np.minimum(np.abs(R + ring - r), np.where(above, va, jamb))
        k = np.where(above, np.floor(s) * 3.1, np.floor(zz) * 1.7 + np.sign(x) * 9)
        t2 = np.sin(k * 91.7) * 4375.85
        return np.where(arch, edge, np.minimum(joint, np.abs(r - R - ring))), np.where(arch, .45 + .55 * (t2 - np.floor(t2)), tone * .8), arch

    def make():
        def fn(P):
            x, y, z = P
            joint, _, arch = pattern(x, z)
            relief = .16 * step(0, .20, joint) + np.where(arch, .16, 0.)
            rough = .07 * value(P, 1.3, 4) + .05 * value(P, 3.1, 5)
            face = np.abs(y) - (thick / 2 - .30 + relief)
            ends = np.maximum(-width / 2 - x + .12 * np.sin(np.floor(z / 1.18) * 2.4), x - (x1 if L else width / 2))
            solid = np.maximum(ends, z - tall) if not L else np.minimum(np.maximum(np.maximum(-width / 2 - x, x - width / 2), z - tall), np.maximum(np.maximum(-x, x - x1), z - H2))
            r = length(x, np.maximum(z - spring, 0))
            d = smax(solid, face, .16)
            d = smax(d, R - r, .14)
            return np.maximum(d + rough, -.4 - z)
        v, q = mesh(fn, (-width / 2 - .5, -thick / 2 - .4, -.45), (x1 + .5, thick / 2 + .4, tall + .3), .085 * kit.QUALITY)
        joint, tone, _ = pattern(v[:, 0], v[:, 2])
        return v, q, dict(tone=tone, joint=1 - step(.03, .13, joint))
    part('Gate stone', make, masonry('World masonry'), root)

    def coping():
        def fn(P):
            x, y, z = P
            cut = lambda s: .05 * np.exp(-((((s / 1.9) % 1) - .5) * 1.9 / .06) ** 2)
            d = box(P, (0, 0, tall + .22), (width / 2 + .32, thick / 2 + .30, .30), .12) + cut(x)
            if L:
                m = (width / 2 + x1) / 2
                d = np.minimum(d, box(P, (m + .1, 0, H2 + .20), (L / 2 + .2, thick / 2 + .28, .28), .12) + cut(x + .4))
            return d + .04 * value(P, 1.9, 8)
        v, q = mesh(fn, (-width / 2 - .6, -thick / 2 - .6, (H2 if L else tall) - .3), (x1 + .6, thick / 2 + .6, tall + .8), .075 * kit.QUALITY)
        return v, q, dict(tone=np.full(len(v), .75), joint=np.zeros(len(v)))
    part('Gate coping', coping, masonry('World masonry'), root)
    return root


def roof_tiles(width, depth, into=None, name='Roof', rise=.55):
    """A pitched terracotta roof of half-round tiles, its eaves on z = 0 and its ridge along x."""
    root = prop(name, into)
    pitch = .62

    def tile():
        def fn(P):
            x, y, z = P
            r = .31 - .035 * y
            return smax(smax(length(x, z) - r, -(length(x, z) - r + .085), .02), np.maximum(-z - .02, np.abs(y) - .62), .03)
        v, q = mesh(fn, (-.4, -.7, -.1), (.4, .7, .4), .035)
        return v, q, {}
    clay = plain('World terracotta', '#b9603a', .85, .5, .16)
    run = depth / 2 / math.cos(math.atan(rise))
    slope = math.degrees(math.atan(rise))
    for s in (-1, 1):
        for i in range(round(width / pitch)):
            for j in range(max(1, math.ceil(run / 1.0))):
                y = depth / 2 + .25 - j * 1.0 * math.cos(math.atan(rise))
                ob = part('Roof tile', tile, clay, root)
                put(ob, (-width / 2 + (i + .5) * pitch, s * y, (depth / 2 - y) * rise + .12), (-s * slope, 0, 0 if s < 0 else 180))
                if s > 0:
                    ob.rotation_euler = (math.radians(slope), 0, math.pi)
    for i in range(math.ceil(width / 1.15)):
        put(part('Roof tile', tile, clay, root), (-width / 2 + .55 + i * 1.15 * width / (math.ceil(width / 1.15) * 1.15), 0, depth / 2 * rise + .20), (0, 0, 90), 1.12)
    return root


def lamp_post(tall=14.5, power=0., into=None):
    """A cast-iron street lamp with a four-sided glass head."""
    root = prop('Lamp', into)

    def post():
        zs = [-.1, .25, .45, .9, 1.5, 2.6, 2.9, 3.2, 6, 9.6, 10.0, 10.3, 10.6, 10.9]
        rs = [.95, .95, .74, .66, .44, .36, .50, .30, .25, .20, .36, .22, .34, .10]

        def fn(P):
            x, y, z = P
            r = length(x, y)
            a = np.arctan2(y, x)
            d = r - np.interp(z, zs, rs).astype(F) + .022 * (1 + np.cos(a * 10)) * step(2.4, 3.6, z) * step(9.8, 9., z)
            d = smax(d * .8, np.maximum(-.1 - z, z - 10.8), .05)
            return smin(d, capsule(P, (-.95, 0, 9.35), (.95, 0, 9.35), .085), .1)
        v, q = mesh(fn, (-1.1, -1.1, -.15), (1.1, 1.1, 11), .06)
        return v, q, {}
    part('Lamp post', post, iron(), root)

    def head():
        def fn(P):
            x, y, z = P
            z = z - 10.7
            m = np.maximum(np.abs(x), np.abs(y))
            w = .60 + .165 * z
            shell = smax(m - w, np.maximum(-z, z - 2.35), .04)
            pane = np.minimum(np.abs(x), np.abs(y))
            hollow = np.maximum(np.maximum(pane - w + .15, .18 - z), z - 2.20)
            hollow = np.maximum(hollow, -(np.abs(z - 1.45) - .045))
            d = np.maximum(shell, -hollow)
            roof = smax(m - (1.18 - .80 * np.maximum(z - 2.35, 0)), np.maximum(2.30 - z, z - 3.40), .08)
            d = np.minimum(d, roof)
            return np.minimum(d, np.minimum(sphere([x, y, z], (0, 0, 3.52), .20), capsule([x, y, z], (0, 0, 3.5), (0, 0, 3.98), .07, .03)))
        v, q = mesh(fn, (-1.35, -1.35, 10.6), (1.35, 1.35, 14.8), .042)
        return v, q, {}
    part('Lamp head', head, iron(), root)
    hot = 1.5 if power else .75

    def glass():
        def fn(P):
            z = P[2] - 10.7
            return smax(np.maximum(np.abs(P[0]), np.abs(P[1])) - (.60 + .165 * z) + .09, np.maximum(.1 - z, z - 2.28), .03)
        v, q = mesh(fn, (-1.1, -1.1, 10.7), (1.1, 1.1, 13.1), .06)
        return v, q, {}
    part('Lamp glass', glass, glowing(f'World lamplight {hot}', '#ffd68c', hot), root)
    if power:
        glow(root, (0, -1.5, 12), power, size=.8)
    sized(root, tall / 14.7)
    return root


def bench(width=6.2, into=None):
    """A slatted park bench facing -y. The seat is 2.7 high, right for the characters."""
    root = prop('Bench', into)

    def slat():
        v, q = mesh(lambda P: box(P, (0, 0, 0), (width / 2, .215, .095), .06), (-width / 2 - .05, -.3, -.2), (width / 2 + .05, .3, .2), .045)
        return v, q, {}
    seat = [((0, -1.10 + .50 * i, 2.66 - .03 * (i % 3 == 1)), (0, 0, 0)) for i in range(4)]
    back = [((0, .78 + .13 * i, 3.45 + .56 * i), (77, 0, 0)) for i in range(4)]
    for at, turn in seat + back:
        put(part(f'Bench slat {width}', slat, timber(), root), at, turn)

    def side():
        def fn(P):
            x, y, z = P
            f = lambda pts, r: chain([x * .55, y, z], [(0, a, b) for a, b in pts], (r,) * len(pts), .05)
            d = f([(-1.52, 0), (-1.42, 1.3), (-1.46, 2.5), (-1.46, 3.40), (-1.18, 3.84), (.1, 3.92), (1.02, 3.75)], .125)
            d = np.minimum(d, f([(-1.42, 2.46), (.55, 2.46), (.95, 3.4), (1.38, 5.35)], .115))
            d = smin(d, f([(1.20, 0), (.82, 1.2), (.55, 2.46)], .125), .1)
            d = smin(d, f([(-1.40, 1.45), (0, 1.75), (.78, 1.3)], .085), .08)
            feet = np.minimum(ellipsoid(P, (0, -1.54, .06), (.30, .28, .13)), ellipsoid(P, (0, 1.22, .06), (.30, .28, .13)))
            return smin(d, feet, .1)
        v, q = mesh(fn, (-.45, -1.95, -.1), (.45, 1.7, 5.6), .045)
        return v, q, {}
    for s in (-1, 1):
        put(part('Bench side', side, iron(), root), (s * (width / 2 - .55), 0, 0))
    return root


def planter(size=1., seed=0, into=None):
    """A stone trough of flowers, 3.4 wide."""
    root = prop('Planter', into)

    def make():
        def fn(P):
            x, y, z = P
            taper = .10 * (z - 1.0)
            d = box([x, y, z], (0, 0, .95), (1.62, .92, .95), .14) - taper * .4
            d = np.minimum(d, box(P, (0, 0, 1.78), (1.80, 1.10, .20), .10))
            d = smax(d, -box(P, (0, 0, 2.0), (1.42, .74, .55), .15), .05)
            panel = box(P, (0, -.98, .92), (1.22, .10, .42), .08)
            return smax(d, -panel, .05) + .03 * value(P, 2.4, 3)
        v, q = mesh(fn, (-2, -1.3, -.05), (2, 1.3, 2.1), .05)
        return v, q, dict(tone=np.full(len(v), .55), joint=np.zeros(len(v)))
    part('Planter stone', make, masonry('World masonry'), root)
    rng = np.random.default_rng(seed)
    colors = ('#c8513a', '#7a3b20'), ('#fff3df', '#eaa52a'), ('#e3a13a', '#7a3b20')
    for i, x in enumerate((-.95, 0., .95)):
        b = bush(seed + i, .86, into=into)
        b.parent = root
        put(b, (x, 0, 1.55), (0, 0, 70 * i))
        for j in range(2):
            f = flower(i + j, 1.0, *colors[(i + j) % 3], into=into)
            f.parent = root
            put(f, (x + rng.uniform(-.35, .35), -.45 + .5 * j, 2.02), (18 - 24 * j, 0, rng.uniform(0, 360)), 1.05)
    sized(root, size)
    return root


# ------------------------------------------------------------------ mountain
def cairn(tall=4.6, seed=0, into=None):
    """Flat stones stacked to mark the way, with a painted trail blaze on one of them."""
    root = prop('Cairn', into)
    rng = np.random.default_rng(seed)
    grey = granite('World cairn', '#66625d', '#97918a', '#c0b9ae', mossy=.12)
    z, n = 0., 8
    for i in range(n):
        w = 1.75 * (1 - i / n) ** .72 + .10
        h = max(.24, w * rng.uniform(.27, .36))
        k = i % 5
        seen = i == 1

        def slab(k=k, seen=seen, w=w, h=h):
            r = np.random.default_rng(210 + k)
            cuts = [(unit(np.r_[r.normal(size=2), 0.]), r.uniform(.78, .92)) for _ in range(5)]

            def fn(P):
                d = ellipsoid(P, (0, 0, 0), (1, .86, 1), 3.2)
                if seen:
                    d = smax(d, -P[1] - .74, .08)
                else:
                    for c, o in cuts:
                        d = smax(d, P[0] * F(c[0]) + P[1] * F(c[1]) - o, .14)
                return d + .06 * value(P, 1.5, k) * (0.4 if seen else 1)
            v, q = mesh(fn, (-1.15,) * 3, (1.15,) * 3, .06)
            return v, q, {}
        mat = granite('World blaze', '#66625d', '#97918a', '#c0b9ae', mossy=0, blaze=True) if seen else grey
        ob = part(f'Cairn stone {k}{" blaze" if seen else ""}', slab, mat, root)
        ob.scale = (w, w, h * 1.12)
        ob.location = (rng.uniform(-.10, .10) * w, rng.uniform(-.06, .06) * w, z + h)
        ob.rotation_euler = (math.radians(rng.uniform(-4, 4)), math.radians(rng.uniform(-4, 4)), 0 if seen else rng.uniform(0, 6.28))
        z += 1.86 * h
    sized(root, tall / z)
    return root


def handrail(points, tall=4.4, into=None, sag=.38):
    """A steel cable through the eyes of iron posts, as on a secured mountain path."""
    root = prop('Handrail', into)
    p = np.asarray(points, float)

    def post():
        def fn(P):
            x, y, z = P
            d = capsule(P, (0, 0, -.5), (0, 0, tall - .30), .115)
            eye = length(length(x, z - tall) - .24, y) - .085
            return smin(smin(d, eye, .08), smax(length(x, y) - .34, np.abs(z - .05) - .09, .05), .05)
        v, q = mesh(fn, (-.45, -.45, -.55), (.45, .45, tall + .4), .045)
        return v, q, {}
    for i, at in enumerate(p):
        d = p[min(i + 1, len(p) - 1)] - p[max(i - 1, 0)]
        put(part(f'Rail post {tall}', post, iron(), root), at, (0, 0, math.degrees(math.atan2(d[1], d[0])) + 90))
    line = []
    for a, b in zip(p, p[1:]):
        t = np.linspace(0, 1, 16)[:-1, None]
        line.append(a + (b - a) * t + [0, 0, tall] - np.array([0, 0, 4 * sag]) * t * (1 - t))
    line = np.vstack(line + [p[-1:] + [0, 0, tall]])
    # Three strands twisted together
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    t = np.arange(0, s[-1], .09)
    fine = np.stack([np.interp(t, s, line[:, k]) for k in range(3)], 1)
    g = unit(np.gradient(fine, axis=0))
    u = unit(np.cross(g, [0, 0, 1.]))
    w = np.cross(g, u)
    strands = [fine + .052 * (np.cos(t * 5 + j)[:, None] * u + np.sin(t * 5 + j)[:, None] * w) for j in (0, 2.094, 4.189)]
    tubes('Rail cable', strands, .058, steel(), root, 8)
    ends = [line[0], line[-1]]
    for e, d in zip(ends, (g[0], -g[-1])):
        tubes('Rail clamp', [[e + d * .35, e + d * .75]], .13, steel(), root, 12)
    return root


def mountain(seed=0, wide=14., tall=9., into=None, snow=.62):
    """A distant peak. Fade it with haze()."""
    k = seed % 4
    root = prop('Mountain', into)

    def paint(n):
        m = Mat(n, '#7f8a92', 1., Specular_IOR_Level=0.)
        geo, up = m.n.new('ShaderNodeNewGeometry'), m.n.new('ShaderNodeSeparateXYZ')
        m.l.new(geo.outputs['Normal'], up.inputs[0])
        z = m.n.new('ShaderNodeSeparateXYZ')
        m.l.new(m.rest.outputs['Vector'], z.inputs[0])
        rockc = m.ramp(m.noise(5, 6, .7, .4, (1, 1, .5)), [(.35, '#46525b'), (.65, '#75828a')])
        green = m.ramp(m.noise(4, 5, .6), [(.35, '#4f6b48'), (.65, '#7b9160')])
        ragged = m.math('MULTIPLY_ADD', m.noise(6, 6, .7), .36, -.18)
        sharp = lambda v: m.math('MINIMUM', 1., m.math('MAXIMUM', 0., m.math('MULTIPLY_ADD', v, 14., .5)))
        low = sharp(m.math('SUBTRACT', .30, m.math('ADD', z.outputs[2], ragged)))
        white = sharp(m.math('SUBTRACT', m.math('ADD', z.outputs[2], m.math('MULTIPLY_ADD', up.outputs[2], .35, ragged)), snow + .16))
        m.set_color(m.mix(white, m.mix(low, rockc, green), srgb('#bcc6cc')))
        m.bump(m.noise(4, 6, .75), .7, .12)
        m.bump(m.noise(14, 5, .7), .5, .04)
        return finish(m, 0)

    def make():
        rng = np.random.default_rng(60 + k)
        peaks = [(0, 0, 1.)] + [(s * rng.uniform(.30, .44), rng.uniform(-.05, .15), rng.uniform(.52, .74)) for s in (-1, 1)] + [(s * .74, 0, rng.uniform(.26, .36)) for s in (-1, 1)]

        def fn(P):
            x, y, z = P
            d = 9.
            for i, (px, py, h) in enumerate(peaks):
                a = np.arctan2(y - py, x - px)
                r = length(x - px, (y - py) * 1.1)
                ridges = 1 + .17 * np.cos(3 * a + i * 1.7 + 2 * z) + .10 * np.cos(7 * a + i + 3 * z)
                d = smin(d, (z - h + 1.32 * r * ridges - .10 * np.sqrt(r + .001)) * .55, .05)
            # Sharp crests between soft gullies
            crest = lambda s, n: 1 - 2.4 * np.abs(value((x, y, z * .55), s, n))
            d = d - .040 * crest(3.6, k) - .020 * crest(8.5, k + 1) - .008 * crest(17, k + 2)
            return smax(d, np.maximum(-z, length(x, y * 2) - 1.08), .03)
        v, q = mesh(fn, (-1.15, -.62, -.02), (1.15, .62, 1.25), .0125 * max(1, kit.QUALITY))
        return v, q, {}
    ob = part(f'Mountain {k}', make, once(f'World mountain {snow}', paint), root)
    ob.scale = (wide / 2, wide / 2.6, tall)
    return root


def cloud(seed=0, wide=8., into=None):
    """A soft flat-bottomed cloud."""
    k = seed % 3
    root = prop('Cloud', into)

    def make():
        rng = np.random.default_rng(30 + k)
        lumps = [(x + rng.uniform(-.05, .05), rng.uniform(-.08, .08), .08 + .10 * (1 - x * x), .13 + .17 * (1 - abs(x)) * rng.uniform(.55, 1.35)) for x in np.linspace(-.74, .74, 7)]

        def fn(P):
            d = 9.
            for x, y, z, r in lumps:
                d = smin(d, sphere(P, (x, y, z), r), .09)
            return d * .9 + .018 * value(P, 5, k)
        v, q = mesh(fn, (-1.05, -.45, -.4), (1.05, .45, .7), .022)
        return v, q, {}
    part(f'Cloud {k}', make, plain('World cloud', '#d3d6d6', .95, .1, 0, Subsurface_Weight=.2, Subsurface_Scale=.3), root).scale = (wide / 2,) * 3
    return root


WALLS = '#e8d3a8', '#d9a06a', '#e9dfca', '#c98468'


def house(seed=0, wide=7., floors=2, deep=6., into=None, lit=False):
    """A plastered old-town house with shutters, front towards -y. A floor is 5 high."""
    root = prop('House', into)
    wall = WALLS[seed % 4]
    H = 5. * floors + .6

    def box_part(name, half, r, mat, at, turn=(0, 0, 0), voxel=.05):
        def make():
            v, q = mesh(lambda P: box(P, (0, 0, 0), half, r), [-h - .1 for h in half], [h + .1 for h in half], voxel)
            return v, q, {}
        return put(part(name, make, mat, root), at, turn)
    plaster = plain('World plaster ' + wall, wall, .92, .5, 0)
    stone = plain('World sill', '#cdbb97', .85, .4, 0)
    shutter = plain(f'World shutter {seed % 2}', ('#2d5a4c', '#7d3b28')[seed % 2], .6, .2, 0)

    def body():
        def fn(P):
            x, y, z = P
            d = np.maximum(np.abs(y) - deep / 2, np.maximum(-z, z - H - np.maximum(deep / 2 - np.abs(y), 0) * .55))
            return smax(d, np.abs(x) - wide / 2, .12) + .03 * value(P, .8, seed)
        v, q = mesh(fn, (-wide / 2 - .2, -deep / 2 - .2, -.1), (wide / 2 + .2, deep / 2 + .2, H + deep * .3), .11)
        return v, q, {}
    part(f'House body {seed} {wide} {floors} {deep}', body, plaster, root)
    front = -deep / 2
    glass = glowing('World lit window', '#f2b45a', .9) if lit else plain('World window', '#3c5560', .18, .02, 0, Specular_IOR_Level=.6)
    n = max(1, round(wide / 3.4))
    for f in range(floors):
        for i in range(n):
            x, z = (i - (n - 1) / 2) * wide / n, 5. * f + 3.1
            if f == 0 and i == n // 2:
                box_part('House door', (.85, .10, 1.75), .08, shutter, (x, front - .06, 1.75))
                box_part('House door frame', (1.10, .09, 1.95), .08, stone, (x, front - .01, 1.90))
                continue
            box_part('House glass', (.62, .05, .98), .03, glass, (x, front - .02, z))
            box_part('House bars', (.05, .05, .98), .02, stone, (x, front - .07, z))
            box_part('House bar', (.62, .05, .05), .02, stone, (x, front - .07, z + .2))
            box_part('House sill', (.95, .22, .10), .05, stone, (x, front - .12, z - 1.08))
            box_part('House lintel', (.80, .10, .13), .05, stone, (x, front - .06, z + 1.10))
            for s in (-1, 1):
                box_part('House shutter', (.36, .07, 1.02), .04, shutter, (x + s * 1.05, front - .10, z), (0, 0, 7 * s))
    roof = roof_tiles(wide + .5, deep + .6, into, f'Roof {seed}')
    for c in list(roof.children):
        c.parent = root
        c.location.z += H - .12
    bpy.data.objects.remove(roof)
    box_part('House chimney', (.45, .45, 1.1), .08, plaster, (wide * .28, deep * .12, H + deep * .28))
    return root
