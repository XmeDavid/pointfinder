"""Plants for the sets. Each function returns a prop handle standing on z = 0; `seed` changes the shape.

Meshes and materials are made once per file and shared, so a second tree or fern costs next to nothing.
"""
import math
import numpy as np
import bpy
import kit
from kit import Mat, prop, put, scatter, srgb
from sdf import *


# ------------------------------------------------------------------ shared parts
def once(name, make):
    """The material called `name`, made on first use."""
    return bpy.data.materials.get(name) or make(name)


def finish(m, vary=.10):
    """Vary each copy a little, and let `haze` fade it into the distance."""
    info = m.n.new('ShaderNodeObjectInfo')
    m.shade(m.math('MULTIPLY_ADD', info.outputs['Random'], 2 * vary, 1 - vary))
    m.set_color(m.mix(m.math('SUBTRACT', 1., info.outputs['Alpha']), m.color, info.outputs['Color']))
    return m.m


def haze(ob, color, amount):
    for o in (ob, *ob.children_recursive):
        o.color = (*srgb(color)[:3], 1 - amount)
    return ob


def attribute(m, name):
    a = m.n.new('ShaderNodeAttribute')
    a.attribute_name = name
    return a.outputs['Fac']


def value(P, scale, seed=0):
    """Smooth random bumps from -1 to 1."""
    t = np.random.default_rng(seed).uniform(-1, 1, (16, 16, 16)).astype(F)
    q = [np.asarray(p, F) * scale + 64 for p in P]
    i = [np.floor(v).astype(int) for v in q]
    f = [v - j for v, j in zip(q, i)]
    f = [v * v * (3 - 2 * v) for v in f]
    out = 0
    for c in np.ndindex(2, 2, 2):
        w = 1
        for k in range(3):
            w = w * (f[k] if c[k] else 1 - f[k])
        out = out + w * t[tuple((i[k] + c[k]) % 16 for k in range(3))]
    return out


def part(name, make, mat, into):
    """An object using the mesh called `name`. make() returns vertices, faces and a dict of values per vertex."""
    key = 'World ' + name
    me = bpy.data.meshes.get(key)
    if me is None:
        v, q, extra = make()
        ob = kit.surface(name, v, np.asarray(q), mat, into)
        ob.data.name = key
        for k, a in extra.items():
            ob.data.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(a, F).ravel())
        return ob
    ob = bpy.data.objects.new(name, me)
    for c in into.users_collection:
        c.objects.link(ob)
    ob.parent = into
    return ob


def spread(ob, places):
    """Put a prop and light copies of it in all the places."""
    places = list(places)
    if not places:
        return []
    put(ob, *places[0])
    return [ob] + scatter(ob, places[1:])


def leaves(p, a, b, sides=8):
    """Closed rounded leaves. p, a, b are (leaf, step, xyz): the midrib, half the width and half the thickness."""
    n, k, _ = p.shape
    t = np.arange(sides) * 2 * np.pi / sides
    v = p[:, :, None] + a[:, :, None] * np.cos(t)[None, None, :, None] + b[:, :, None] * np.sin(t)[None, None, :, None]
    i = np.arange(n * k * sides).reshape(n, k, sides)
    j = np.roll(i, -1, 2)
    q = np.stack((i[:, :-1], j[:, :-1], j[:, 1:], i[:, 1:]), -1).reshape(-1, 4)
    along = np.broadcast_to(np.linspace(0, 1, k)[None, :, None], (n, k, sides))
    return v.reshape(-1, 3), q, along.ravel()


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def sprays(at, out, up, size, width, thick, bend=.35, steps=8, peak=.55, sides=8):
    """Leaves that start at `at`, run along `out` and curl over away from `up`."""
    t = np.linspace(0, 1, steps)[None, :, None]
    size = np.asarray(size, float).reshape(-1, 1, 1)
    out, up = unit(out)[:, None], np.asarray(up, float)[:, None]
    p = at[:, None] + size * (out * t - up * bend * t * t)
    across = unit(np.cross(np.gradient(p, axis=1), up + 1e-4))
    n = unit(np.cross(across, np.gradient(p, axis=1)))
    e = math.log(.5) / math.log(peak)
    w = np.sin(np.clip(t, .015, .985) ** e * np.pi) ** .8 * size
    return leaves(p, across * w * width, n * w * thick, sides)


# ------------------------------------------------------------------ materials
def leafy(name, dark, mid, tip, gloss=.55):
    """Foliage: deep at the base, fresh at the tip."""
    def make(name):
        m = Mat(name, mid, gloss, Specular_IOR_Level=.28, Sheen_Weight=.12, Subsurface_Weight=.08, Subsurface_Scale=.05)
        t = m.math('ADD', attribute(m, 'along'), m.math('MULTIPLY_ADD', m.noise(5, 3), .5, -.25))
        t = m.math('ADD', t, m.math('MULTIPLY', attribute(m, 'tone'), .30))
        m.set_color(m.ramp(t, [(.05, dark), (.52, mid), (1., tip)]))
        m.bump(m.noise(26, 2), .22, .03)
        return finish(m, .13)
    return once(name, make)


FIR = 'World fir', '#183f25', '#2c6530', '#6f9a3c'
MOSS = 'World moss', '#41611f', '#789a30', '#bccb55'
DEEP = 'World deep moss', '#28502a', '#4a8033', '#8ab04a'
BUSH = 'World bush', '#2c5426', '#54843a', '#9ab850'
CROWN = 'World crown', '#2f5a24', '#5f8f34', '#a9ba48'
FERN = 'World fern', '#28562a', '#4f8f3a', '#93bb4c'
BLADE = 'World blade', '#35602a', '#699c43', '#b4c257'


def bark(name='World bark', dark='#3b271c', mid='#6b4932', light='#936a49', along=(1, 1, .16)):
    def make(name):
        m = Mat(name, mid, .86, Specular_IOR_Level=.2)
        g = m.noise(5.5, 5, .62, .7, along)
        m.set_color(m.ramp(g, [(.30, dark), (.50, mid), (.70, light)]))
        m.bump(g, .7, .10)
        m.bump(m.noise(34, 2, .5), .25, .02)
        m.creases(.30, .3, (.9, .75, .6))
        return finish(m)
    return once(name, make)


def plain(name, color, rough=.6, bump=.15, vary=.06, **principled):
    def make(name):
        m = Mat(name, color, rough, **principled)
        m.shade(m.math('MULTIPLY_ADD', m.noise(3.2, 4, .6), .36, .82))
        m.bump(m.noise(30, 2), bump, .02)
        return finish(m, vary)
    return once(name, make)


# ------------------------------------------------------------------ trees
def _bough(seed):
    """One flat fir branch of length 1 along +x, moulded from drooping fingers."""
    rng = np.random.default_rng(70 + seed)
    spine = lambda x: np.array([x, .03 * math.sin(4 * x + seed), .10 * x - .30 * x * x])
    bones = [([spine(x) for x in np.linspace(0, .97, 6)], (.040, .044, .042, .038, .032, .020))]
    for i, x in enumerate(np.linspace(.12, .90, 8)):
        for s in (-1, 1):
            size = (.13 + .30 * math.sin(math.pi * (.16 + .70 * x))) * rng.uniform(.86, 1.12)
            a = math.radians(rng.uniform(44, 58) - 17 * x) * s
            o = spine(min(x + .02 * s, .95))
            d = np.array([math.cos(a), math.sin(a), 0])
            tip = o + d * size + [0, 0, -.20 * size - .01]
            mid = o + d * size * .52 + [0, 0, .035 - .05 * size]
            bones.append(([o, mid, tip], (.028, .043, .021)))
        # A second row on top fills the middle
        s = 1 if i % 2 else -1
        o = spine(x)
        d = np.array([.86, .42 * s, 0])
        size = .20 * rng.uniform(.8, 1.15)
        bones.append(([o, o + d * size * .5 + [0, 0, .062], o + d * size + [0, 0, .018]], (.026, .038, .017)))

    def fn(P):
        d = chain(P, *bones[0], .02)
        for b in bones[1:]:
            d = smin(d, chain(P, *b, .012), .012)
        return d

    v, q = mesh(fn, (-.07, -.56, -.50), (1.06, .56, .16), .0135 * max(kit.QUALITY, .8))
    near, along = np.full(len(v), 9.), np.zeros(len(v))
    for j, (pts, _) in enumerate(bones):
        a, b = np.array(pts[0]), np.array(pts[-1])
        t = np.clip((v - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
        d = np.linalg.norm(v - a - t[:, None] * (b - a), axis=1)
        w = d < near
        near[w], along[w] = d[w], (.62 * t[w] + .45 * v[w, 0]) if j else .5 * t[w]
    return v, q, dict(along=along)


def conifer(seed=0, tall=14., wide=.31, tiers=None, bare=.10, into=None):
    """A fir with real boughs in overlapping skirts. `wide` is the skirt radius over the height, `bare` the clear trunk."""
    rng = np.random.default_rng(seed)
    root = prop('Conifer', into)
    fir = leafy(*FIR)

    def trunk():
        def fn(P):
            x, y, z = P
            a = np.arctan2(y, x)
            rad = .032 * (1 - .93 * np.clip(z, 0, 1)) + .020 * np.exp(-np.maximum(z, 0) / .028) * (1 + .35 * np.cos(5 * a))
            return smax(length(x, y) - rad, np.maximum(-.02 - z, z - .985), .006)
        v, q = mesh(fn, (-.085, -.085, -.03), (.085, .085, 1.), .0052)
        return v, q, {}

    t = part('Fir trunk', trunk, bark(), root)
    t.scale = (tall,) * 3
    tiers = tiers or max(6, round(tall * .50 + 4))
    # Skirts sit closer together towards the top
    drop = np.geomspace(1.23 - bare, .30, tiers) - .25
    span = drop[0]
    for i, h in enumerate(drop):
        f = 1 - h / span
        reach = tall * wide * (.96 * (h / span) ** .80 + .05) * rng.uniform(.94, 1.06)
        n = max(6, round(10 - 4 * f))
        turn = rng.uniform(0, 360)
        for j in range(n):
            k = reach * rng.uniform(.86, 1.10)
            kind = int(rng.integers(4))
            b = part(f'Fir bough {kind}', lambda: _bough(kind), fir, root)
            put(b, (0, 0, tall * (1 - h + rng.uniform(-.010, .010)) + .05 * k),
                (rng.uniform(-10, 10), 13 + 14 * f + rng.uniform(-4, 4), turn + 360 * j / n + rng.uniform(-8, 8)))
            b.scale = (k, k * (1.0 + .25 * f), k * (1.15 + .25 * f))
    for j in range(5):
        kind = j % 4
        b = part(f'Fir bough {kind}', lambda: _bough(kind), fir, root)
        put(b, (0, 0, tall * 1.012), (0, 66, 72 * j), tall * .075)
    return root


def _puff(count, size, width, seed, flat=1., bend=.45, thick=.16, inner=.80, steps=7, sides=6, lift=0.):
    """A ball of overlapping leaves round a dark core."""
    def make():
        rng = np.random.default_rng(seed)
        i = np.arange(count) + .5
        z = 1 - 1.62 * i / count
        a = i * math.pi * (1 + 5 ** .5) + rng.normal(0, .2, count)
        r = np.sqrt(1 - z * z)
        n = np.stack([r * np.cos(a), r * np.sin(a), z], 1)
        side = unit(rng.normal(size=(count, 3)) + [0, 0, .5])
        side = unit(side - n * (side * n).sum(1, keepdims=True))
        out = unit(n * (lift + rng.uniform(.45, 1.1, (count, 1))) + side)
        s = size * rng.uniform(.75, 1.25, count)
        v, q, along = sprays(n * (inner - .04 + rng.uniform(-.05, .05, (count, 1))), out, n, s, width, thick * width, bend, steps, .5, sides)
        tone = np.repeat(rng.uniform(-1, 1, count) + .5 * z, steps * sides)
        cv, cq = mesh(lambda P: sphere(P, (0, 0, 0), inner) - .03 * value(P, 3, seed), (-1,) * 3, (1,) * 3, .09)
        v = np.vstack([v, cv]) * [1, 1, flat]
        return v, np.vstack([q, cq + len(along)]), dict(along=np.r_[along * .9 + .05, np.zeros(len(cv))], tone=np.r_[tone, np.full(len(cv), -1.2)])
    return make


def broadleaf(seed=0, tall=13., into=None):
    """A round-crowned tree with a forked trunk."""
    rng = np.random.default_rng(300 + seed)
    root = prop('Broadleaf', into)
    s = tall / 13
    look = seed % 3

    def wood():
        r = np.random.default_rng(look)
        tips = [(math.cos(a) * d, math.sin(a) * d, h) for a, d, h in
                zip(np.arange(5) * 1.257 + r.uniform(-.3, .3, 5), r.uniform(1.6, 2.4, 5), r.uniform(8.0, 9.6, 5))]

        def fn(P):
            x, y, z = P
            a = np.arctan2(y, x)
            d = chain(P, [(0, 0, -.2), (.12, .05, 2.2), (-.05, 0, 4.6)], (.80, .60, .50), .3)
            d = d - .42 * np.exp(-np.maximum(z, 0) / .55) * (.6 + .4 * np.cos(5 * a + 1))
            for t in tips:
                m = (t[0] * .45, t[1] * .45, 6.0)
                d = smin(d, chain(P, [(-.05, 0, 4.2), m, t], (.40, .30, .14), .2), .35)
            return smax(d + .035 * np.sin(a * 9 + 1.2 * np.sin(z * 1.3)), -.15 - z, .1)
        v, q = mesh(fn, (-2.9, -2.9, -.3), (2.9, 2.9, 10.), .085)
        return v, q, {}

    t = part(f'Tree wood {look}', wood, bark(), root)
    t.scale = (s,) * 3
    leaf = leafy(*CROWN)
    puffs = [(0, 0, 10.6, 2.5)]
    for ring, (n, d, h, r) in enumerate([(7, 2.65, 8.0, 1.85), (6, 2.1, 9.7, 1.85), (4, 1.15, 11.2, 1.65)]):
        a0 = rng.uniform(0, 6.28)
        for j in range(n):
            a = a0 + 2 * math.pi * j / n + rng.uniform(-.2, .2)
            puffs.append((d * math.cos(a), d * math.sin(a), h + rng.uniform(-.55, .55), r * rng.uniform(.74, 1.18)))
    for j, (x, y, z, r) in enumerate(puffs):
        b = part(f'Crown puff {j % 2}', _puff(430, .46, .22, 40 + j % 2, bend=.55, inner=.70, lift=.9), leaf, root)
        put(b, (x * s, y * s, z * s), (rng.uniform(-25, 25), rng.uniform(-25, 25), rng.uniform(0, 360)), r * s)
    return root


# ------------------------------------------------------------------ undergrowth
def bush(seed=0, size=1.5, look=BUSH, into=None):
    """A rounded shrub. size is its radius."""
    rng = np.random.default_rng(500 + seed)
    root = prop('Bush', into)
    n = 4 + seed % 3
    a0 = rng.uniform(0, 6.28)
    lumps = [(0, 0, .62, .72)] + [(.52 * math.cos(a0 + 6.28 * j / n), .52 * math.sin(a0 + 6.28 * j / n), rng.uniform(.26, .42), rng.uniform(.42, .56)) for j in range(n)]
    for j, (x, y, z, r) in enumerate(lumps):
        b = part(f'Bush puff {j % 2} {look[0]}', _puff(330, .44, .21, 60 + j % 2, bend=.25, inner=.66), leafy(*look), root)
        put(b, (x * size, y * size, z * size), (rng.uniform(-20, 20), rng.uniform(-20, 20), rng.uniform(0, 360)), r * size)
    return root


def cover(seed=0, size=1., look=MOSS, into=None):
    """A low cushion of moss sprigs, for edges, stones and gaps. size is its radius."""
    k = seed % 4
    root = prop('Cover', into)

    def make():
        rng = np.random.default_rng(90 + k)
        n = 52
        r, a = np.sqrt((np.arange(n) + .5) / n), np.arange(n) * 2.39996 + rng.normal(0, .15, n)
        edge = 1 + .16 * np.sin(3 * a + k) + .1 * np.sin(5 * a + 2 * k)
        base = np.stack([.86 * r * edge * np.cos(a), .86 * r * edge * np.sin(a), .30 * (1 - r ** 2.4)], 1)
        # Each sprig is five little lobes: one up, four around it
        P, D, U, S, T = [], [], [], [], []
        for i in range(n):
            up = unit(np.array([math.cos(a[i]) * r[i] * .9, math.sin(a[i]) * r[i] * .9, 1.]))
            turn, tone, s = rng.uniform(0, 6.28), rng.uniform(-1, 1), rng.uniform(.25, .38)
            for j in range(5):
                f = turn + j * 1.571
                side = np.array([math.cos(f), math.sin(f), .0])
                P.append(base[i] + [0, 0, -.03])
                D.append(up if j == 4 else up * .62 + side * .8)
                U.append(side if j < 4 else np.array([.7, .7, 0]))
                S.append(s * (1.12 if j == 4 else 1))
                T.append(tone)
        v, q, along = sprays(np.array(P), np.array(D), np.array(U), S, .19, .14, .12, 6, .62, 6)
        cv, cq = mesh(lambda P: ellipsoid(P, (0, 0, -.05), (.74, .74, .30)) + .03 * value(P, 5, k), (-1, -1, -.12), (1, 1, .36), .06)
        return (np.vstack([v, cv]), np.vstack([q, cq + len(v)]),
                dict(along=np.r_[along * .95 + .02, np.zeros(len(cv))], tone=np.r_[np.repeat(T, 36), np.full(len(cv), -.5)]))
    part(f'Cover {k} {look[0]}', make, leafy(*look), root)
    return sized(root, size)


def sized(root, size):
    """Bake a size into the parts, so that the handle itself stays at 1."""
    for c in root.children:
        c.location *= size
        c.scale *= size
    return root


def fern(seed=0, size=1.6, into=None):
    """Arching fronds with paired leaflets. size is the length of a frond."""
    k = seed % 3
    root = prop('Fern', into)

    def make():
        rng = np.random.default_rng(700 + k)
        V, Q, A, T, o = [], [], [], [], 0
        n = 9
        for i in range(n):
            yaw = 2 * math.pi * (i + rng.uniform(-.25, .25)) / n
            inner = i % 3 == 0
            L, rise = rng.uniform(.80, 1.05), 1.25 if inner else rng.uniform(.62, .9)
            f, up = np.array([math.cos(yaw), math.sin(yaw), 0]), np.array([0, 0, 1.])
            rib = lambda t: L * (f * (t * .84) + up * (rise * t - (.86 if inner else .74) * t * t))
            t = np.linspace(.16, .97, 13)
            at = np.array([rib(x) for x in t])
            d = unit(np.gradient(at, axis=0))
            side = np.array([-f[1], f[0], 0])
            nrm = unit(np.cross(d, side))
            nrm *= np.sign(nrm[:, 2:3] + 1e-6)
            s = L * .30 * np.sin(np.pi * (.12 + .84 * t)) ** .8 + .025
            for sign in (-1, 1):
                v, q, a = sprays(at, d * .55 + side * sign, nrm, s, .17, .075, .22, 6, .42, 6)
                V.append(v); Q.append(q + o); A.append(a * .75 + .25 * np.repeat(t, 36)); T.append(np.full(len(v), rng.uniform(-.8, .8))); o += len(v)
            v, q = kit.tube(np.array([rib(x) for x in np.linspace(0, 1, 12)]), .016, 6)
            v = np.asarray(v)
            V.append(v); Q.append(np.asarray(q)[:-12] + o); A.append(np.full(len(v), .55)); T.append(np.zeros(len(v))); o += len(v)
        return np.vstack(V), np.vstack(Q), dict(along=np.concatenate(A), tone=np.concatenate(T))
    part(f'Fern {k}', make, leafy(*FERN), root)
    return sized(root, size)


def _tuft(k, n, lean, width, low, thick, peak):
    def make():
        rng = np.random.default_rng(800 + k)
        a = np.arange(n) * 2.39996 + rng.uniform(-.3, .3, n)
        r = np.sqrt((np.arange(n) + .3) / n)
        f = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
        out = f * (lean * r)[:, None] + [0, 0, 1]
        s = rng.uniform(low, 1, n) * (1.05 - .3 * r)
        up = unit(np.stack([-f[:, 0], -f[:, 1], .35 + 0 * a], 1))
        v, q, along = sprays(f * (.13 * r)[:, None] - [0, 0, .03], out, up, s, width, thick, .30, 9, peak, 8)
        return v, q, dict(along=along, tone=np.repeat(rng.uniform(-1, 1, n), 72))
    return make


def grass(seed=0, size=.9, into=None):
    """A tuft of rounded blades. size is its height."""
    root = prop('Grass', into)
    part(f'Grass {seed % 4}', _tuft(seed % 4, 15, .75, .062, .55, .030, .34), leafy(*BLADE), root)
    return sized(root, size)


def sprig(seed=0, size=1.2, into=None):
    """A broad-leaved rosette."""
    root = prop('Sprig', into)
    part(f'Sprig {seed % 3}', _tuft(20 + seed % 3, 11, 1.15, .155, .62, .035, .52), leafy(*FERN), root)
    return sized(root, size)


def _flower(k, stems, petals, reach):
    """Stems, petals and hearts, as three meshes with one shape."""
    rng = np.random.default_rng(900 + k)
    S, Pt, H = [], [], []
    for i in range(stems):
        a, d, h = i * 2.4 + k, .34 * math.sqrt(i / stems) , rng.uniform(.6, 1.)
        top = np.array([d * 1.7 * math.cos(a), d * 1.7 * math.sin(a), h])
        foot = np.array([d * .5 * math.cos(a), d * .5 * math.sin(a), -.03])
        t = np.linspace(0, 1, 7)[:, None]
        S.append(kit.tube(foot + (top - foot) * t + [0, 0, .0] + np.array([math.cos(a), math.sin(a), 0]) * .06 * np.sin(t * np.pi), .016, 6))
        n = unit(np.array([.25 * math.cos(a), -.55 + .2 * math.sin(a), .8]))
        u = unit(np.cross(n, [0, 0, 1.]))
        w = np.cross(n, u)
        r = reach * rng.uniform(.85, 1.1)
        f = np.arange(petals) * 2 * np.pi / petals + rng.uniform(0, 1)
        out = np.cos(f)[:, None] * u + np.sin(f)[:, None] * w
        Pt.append((np.repeat(top[None], petals, 0) + out * r * .12, out, np.repeat(n[None], petals, 0), np.full(petals, r)))
        b = np.linspace(-1.45, 1.45, 8)[None, :, None]
        H.append((top[None, None] + n * (r * .10 + np.sin(b) * r * .16), np.broadcast_to(np.cos(b) * u * r * .30, (1, 8, 3)), np.broadcast_to(np.cos(b) * w * r * .30, (1, 8, 3))))
    return S, Pt, H


def flower(seed=0, size=1., petal='#fff6df', heart='#eaa52a', petals=8, stems=5, into=None):
    """A small bunch of open flowers. size is their height."""
    k = seed % 3
    root = prop('Flower', into)
    tag = f'{k} {petals} {stems}'

    def stalks():
        v, q = kit.merge(_flower(k, stems, petals, .2)[0])
        q = np.array([(f + [f[-1]])[:4] for f in q])
        return v, q, dict(along=np.full(len(v), .4))

    def heads():
        P = [np.concatenate(x) for x in zip(*_flower(k, stems, petals, .2)[1])]
        v, q, a = sprays(*P, .30, .10, -.10, 8, .66, 10)
        return v, q, dict(along=a)

    def hearts():
        v, q, a = leaves(*[np.concatenate(x) for x in zip(*_flower(k, stems, petals, .2)[2])], 12)
        return v, q, {}
    part('Flower stalks ' + tag, stalks, leafy(*FERN), root)
    part(f'Flower heads {petal} {tag}', heads, plain('World petal ' + petal, petal, .6, .1, .03, Subsurface_Weight=.15, Subsurface_Scale=.05), root)
    part('Flower hearts ' + tag, hearts, plain('World pollen ' + heart, heart, .75, .5), root)
    return sized(root, size)


def mushroom(seed=0, size=.7, cap='#a8452c', into=None):
    """Two or three together. size is the height of the tallest."""
    k = seed % 2
    rng = np.random.default_rng(950 + k)
    root = prop('Mushroom', into)
    heads = [(0, 0, 1.), (.46, -.16, .66), (-.30, -.34, .48)][:3 - k]

    def stems():
        def fn(P):
            d = 9.
            for x, y, h in heads:
                d = np.minimum(d, chain(P, [(x, y, -.06), (x + .03 * h, y, .38 * h), (x, y, .72 * h)], (.17 * h, .115 * h, .12 * h), .05))
            return d
        v, q = mesh(fn, (-.6, -.6, -.2), (.8, .4, .9), .022)
        return v, q, {}

    def caps():
        def fn(P):
            d = 9.
            for x, y, h in heads:
                c = ellipsoid(P, (x, y, .66 * h), (.40 * h, .40 * h, .36 * h), 2.2)
                d = np.minimum(d, smax(c, .015 + .66 * h - P[2] - .10 * h * np.exp(-length(P[0] - x, P[1] - y) ** 2 / (.05 * h * h)), .06 * h))
            return d
        v, q = mesh(fn, (-.8, -.8, .2), (1, .4, 1.1), .02)
        return v, q, {}

    def dots():
        p, n, r = [], [], []
        for x, y, h in heads:
            for i in range(9):
                z = 1 - .85 * (i + .4) / 9
                a = i * 2.4 + h
                d = np.array([math.sqrt(1 - z * z) * math.cos(a), math.sqrt(1 - z * z) * math.sin(a), z])
                p.append(np.array([x, y, .66 * h]) + d * [.395 * h, .395 * h, .355 * h])
                n.append(unit(d)); r.append(h * rng.uniform(.034, .062))
        p, n, r = np.array(p)[:, None], np.array(n)[:, None], np.array(r)[:, None, None]
        u = unit(np.cross(n, [.3, .2, 1.]))
        b = np.linspace(-1.5, 1.5, 6)[None, :, None]
        v, q, _ = leaves(p + n * np.sin(b) * r * .4, np.cos(b) * u * r, np.cos(b) * np.cross(n, u) * r, 10)
        return v, q, {}
    part(f'Mushroom stems {k}', stems, plain('World mushroom stem', '#e9dcc0', .8, .3), root)
    part(f'Mushroom caps {k}', caps, plain('World mushroom cap ' + cap, cap, .42, .12), root)
    part(f'Mushroom dots {k}', dots, plain('World mushroom dot', '#f6ecd6', .8), root)
    return sized(root, size)


def vine(path, seed=0, size=.55, into=None, every=.16):
    """Ivy along a line of points, for walls and arches. Leaves face -y."""
    rng = np.random.default_rng(seed)
    root = prop('Vine', into)
    path = np.asarray(path, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    t = np.arange(0, s[-1], every / 2.2)
    at = np.stack([np.interp(t, s, path[:, k]) for k in range(3)], 1) + rng.normal(0, [.30, .05, .30], (len(t), 3)) * size
    down = np.stack([rng.uniform(-.9, .9, len(t)), -.35 + 0 * t, -1 + rng.uniform(-.3, .5, len(t))], 1)
    v, q, a = sprays(at, down, np.tile([0., -1, .25], (len(t), 1)), size * rng.uniform(.6, 1.1, len(t)), .36, .05, .18, 8, .36, 8)
    part(f'Vine {root.name}', lambda: (v, q, dict(along=a, tone=np.repeat(rng.uniform(-1, 1, len(t)), 64))), leafy(*BUSH), root)
    kit.tubes('Vine stem', [path], .055 * size / .55, bark(), root, 8)
    return root
