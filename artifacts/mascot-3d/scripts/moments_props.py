"""Things made for the moments: an envelope, a paper plane, a signpost, a piece of meadow and a rock to stand on."""
import math
import numpy as np
from props_paint import *
from props_bases import bend
from world_ground import granite, island
from world_plants import cover, flower, grass, value


def paper(name, color='#efe2c4', rough=.82):
    m = Mat(name, color, rough, Specular_IOR_Level=.18)
    m.shade(m.math('MULTIPLY_ADD', m.noise(2.2, 4, .6), .14, .93))
    m.bump(m.noise(9, 4, .6, .5), .14, .02)
    m.bump(m.noise(120, 2), .12, .004)
    return m


def envelope(stage, size=(3.0, 2.06)):
    """A thick cream letter with a wax seal. Origin: its middle, the flap and seal facing -y. Grips at both sides."""
    me = prop('Envelope', stage.props)
    w, h = size
    body, lid = paper('Envelope paper'), paper('Envelope flap', '#f7edd6')
    for m in (body, lid):
        m.creases(.42, .10, (1, .8, .6))
    tip = -.20                                       # how far the flap reaches down

    def fn(P):
        x, y, z = P
        d2 = rounded(x, z, w, h, .10)
        fat = .085 + .05 * np.clip(1 - (x / w * 2) ** 2, 0, 1) * np.clip(1 - (z / h * 2) ** 2, 0, 1)
        d = slab(d2, y, -.085, .085, .06) - (fat - .085)
        # Two folds run in from the lower corners
        fold = (np.abs(x) * h * .52 - (z + h / 2) * w / 2) / math.hypot(h * .52, w / 2)
        return groove(d, np.where((y < 0) & (z < .1), fold, 9), .020, .026)
    sculpt('Envelope body', fn, (-w / 2 - .05, -.2, -h / 2 - .05), (w / 2 + .05, .2, h / 2 + .05), .014, body, me)

    def flap(P):
        x, y, z = P
        top, drop = h / 2 - .02, h / 2 - tip
        d2 = smax((np.abs(x) * drop - (z - tip) * w / 2) / math.hypot(drop, w / 2), z - top, .10)
        d2 = smax(d2, np.abs(x) - w / 2 + .03, .08)
        bow = .05 * np.clip(1 - (x / w * 2) ** 2, 0, 1) * np.clip(1 - (z / h * 2) ** 2, 0, 1)
        return slab(d2, y + bow, -.135, -.05, .026)
    sculpt('Envelope flap', flap, (-w / 2 - .03, -.24, tip - .1), (w / 2 + .03, .02, h / 2 + .03), .012, lid, me)
    wax = Mat('Wax', RUST, .34, Specular_IOR_Level=.5, Coat_Weight=.25, Coat_Roughness=.25)
    wax.creases(.45, .08, (1, .6, .5))
    c = tip + .10

    def seal(P):
        x, y, z = P[0], P[1], P[2] - c
        a = np.arctan2(z, x)
        r = length(x, z) - .43 - .022 * np.sin(3 * a + 1) - .016 * np.sin(5 * a)
        return smax(slab(r, y, -.29, -.12, .07), -slab(length(x, z) - .335, y, -.5, -.262, .02), .03)
    sculpt('Envelope seal', seal, (-.52, -.33, c - .52), (.52, -.08, c + .52), .010, wax, me)
    inlay('Seal mark', 'mark', (0, c), .60, -.288, -.24, paper('Seal ink', CREAM, .5), me, .007, .010)
    me['grip.L'], me['grip.R'] = (-w / 2, 0, -.30), (w / 2, 0, -.30)
    return me


def paper_plane(stage, length_=3.7, span=1.36, keel=.78, stripe=GREEN):
    """A big folded dart. Origin: under its middle at the top fold; the nose points to -y. handle['grip'] is on the keel."""
    me = prop('Paper plane', stage.props)
    L = length_

    def sheet(name, mark_on=False, lines=True):
        m = paper(name, '#ecdcb8')
        if lines:                                    # a band that narrows to the nose, along the outer edge
            x, y, z = coords(m)
            along = m.math('ADD', z, L / 2 + .02)
            ratio = m.math('DIVIDE', m.math('MULTIPLY', m.math('ABSOLUTE', x), L / span), m.math('SUBTRACT', L + .02, along))
            band = m.math('MULTIPLY', m.math('GREATER_THAN', ratio, .60), m.math('LESS_THAN', ratio, .88))
            m.set_color(m.mix(band, m.color, srgb(stripe)))
        if mark_on:
            for k in (-1, 1):
                m.printed((.335 * k, 0, -L / 2 + .60), .54, ((-1, 0, 0), (0, 0, 1)), stripe, 99.)
        m.creases(.35, .12, (1, .85, .7))
        return m
    top, under, side = sheet('Plane top', True), sheet('Plane under'), sheet('Plane keel', lines=False)
    nu, nv = 49, 25
    u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
    i = np.arange(nu * nv).reshape(nv, nu)
    q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)

    def leaf(name, x, y, z, mats, thick, flip, rest):
        faces = q if flip else q[:, ::-1]
        ob = surface(name, np.stack([x, y, z], -1).reshape(-1, 3), faces, mats[0], me)
        ob.data.attributes['rest'].data.foreach_set('vector', np.stack(rest, -1).reshape(-1, 3).astype(F).ravel())
        s = ob.modifiers.new('Thickness', 'SOLIDIFY')
        s.thickness, s.offset = thick, -1
        if len(mats) > 1:
            ob.data.materials.append(mats[1].m)
            s.material_offset, s.material_offset_rim = 1, 0
        return ob
    y = (u - .5) * L
    for k in (-1, 1):
        out = .05 + (span - .05) * u * v + .035 * (1 - v) * 0
        lift = .16 * out + .10 * u ** 3 * v ** 2 - .05 * np.sin(np.pi * v) * u
        leaf('Plane wing', k * out, y, lift, (top, under), .034, k > 0, (k * out, 0 * y, -y))
        # The folded-over layer that makes a dart stiff
        inner = .05 + (span - .05) * u * v * .52
        leaf('Plane fold', k * inner, y + .012 * (1 - 2 * u), .16 * inner + .10 * u ** 3 * (v * .52) ** 2 - .05 * np.sin(np.pi * v * .52) * u + .026, (top,), .024, k > 0, (k * inner, 0 * y, -y))
        depth = -keel * u ** .9 * v
        leaf('Plane keel', k * (.058 * (1 - v) + .012), y, depth, (side,), .028, k < 0, (0 * y + 3, depth, -y))
    me['grip'] = (0, .30, -.36)
    me['nose'] = (0, -L / 2, 0)
    return me


def signpost(stage, height=9.4, turn=(10, -14)):
    """Two arrow boards pointing opposite ways on a post. Blank but for the mark. Origin: on the ground, facing -y."""
    me = prop('Signpost', stage.props)
    w = .82
    oak = wood('Sign oak', '#6d4529', '#96683f', '#bd8f5b')

    def fn(P):
        x, y, z = P
        d = slab(rounded(x, y, w, w, .12), z, 0, height, .07)
        d = smax(d, (np.maximum(np.abs(x), np.abs(y)) * .7 + z - height) * F(.82), .05)
        d = d + .010 * np.sin(z * 1.9 + 3 * x) * np.cos(z * 1.1 + 2 * y)
        for off, a, b in ((.18, .3, 3.2), (-.22, 2.2, 5.4)):
            line = x - off - .035 * np.sin(z * 2.1 + off * 9)
            d = groove(d, np.where(y < -.2, line, 9), .014, .055 * step(a, a + .5, z) * step(b, b - .6, z))
        return d
    sculpt('Sign post', fn, (-w / 2 - .05, -w / 2 - .05, -.03), (w / 2 + .05, w / 2 + .05, height + .05), .017, oak, me)
    gold = metal('Sign brass')
    for n, (z0, k) in enumerate(((height - 1.05, 1), (height - 2.75, -1))):
        pale = wood(f'Sign board {n}', '#b98a52', '#d9b27a', '#edd2a0', (.3, .5), .9)
        a, b, half = -1.75, 1.55, .66
        # The board is carved standing up, so that its grain runs along it, and then laid on its side.
        axes = ((0, 0, 1), (-1, 0, 0)) if k > 0 else ((0, 0, -1), (1, 0, 0))
        pale.printed((0, 0, .10), 1.02, axes, GREEN, -.09)

        def board(P):
            x, y, z = P
            tip = (np.abs(x) * .95 + (z - b) * half) / math.hypot(.95, half) - .42
            d2 = smax(smax(np.abs(x) - half, a - z, .10), tip, .10)
            d = slab(d2, y, -.13, .13, .055) + .012 * value(P, 1.6, n + 3)
            return groove(d, np.where(y < 0, d2 + .13, 9), .016, .016)
        sub = prop('Sign arm', stage.props)
        sub.parent = me
        sub.location = (.12 * k, -w / 2 - .10, z0)
        sub.rotation_euler = (Euler((0, 0, math.radians(turn[n]))).to_matrix() @ Euler((0, math.radians(90 * k + (-4, 5)[n]), 0)).to_matrix()).to_euler()
        sculpt('Sign board', board, (-half - .06, -.18, a - .06), (half + .06, .18, b + 1.1), .014, pale, sub)
        screws('Sign screws', [(-.34, -1.15), (.34, -1.15)], -.135, .065, gold, sub)
    return me


def meadow(stage, r=3.0, ring=1.62):
    """A six-sided piece of meadow with a dashed ring in the grass. The ring's middle is level, at z = 0."""
    c = stage.set

    def edge(x, y):
        s = math.sqrt(3) / 2
        d = smax(np.abs(x), smax(np.abs(.5 * x + s * y), np.abs(.5 * x - s * y), .5), .5)
        return d - r * .995
    land, h = island('Meadow', (r * 1.07, r * 1.2), 11, None, [(0, 0, ring - .5)], .95, c, None, .036, .035, edge=edge)
    chalk = Mat('Chalk', '#fbf3dd', .7, Emission_Color=srgb('#fbf3dd'), Emission_Strength=.12)
    n, dashes = 14, []
    for i in range(n):
        t = np.linspace((i + .20) / n, (i + .80) / n, 12) * 2 * math.pi
        dashes.append([(ring * math.cos(a), ring * math.sin(a), h(ring * math.cos(a), ring * math.sin(a)) + .035) for a in t])
    tubes('Meadow ring', dashes, .075, chalk, land, 12)
    rng = np.random.default_rng(5)
    taken = []

    def place(make, count, gap, inside=False):
        k = 0
        for _ in range(4000):
            if k == count:
                return
            x, y = rng.uniform(-r, r), rng.uniform(-r * 1.15, r * 1.15)
            d = math.hypot(x, y)
            if edge(x, y) > -.24 or abs(d - ring) < .34 or (d < ring) != inside or any(math.hypot(x - a, y - b) < gap for a, b in taken):
                continue
            taken.append((x, y))
            put(make(k), (x, y, h(x, y) - .02), (0, 0, rng.uniform(0, 360)), rng.uniform(.85, 1.2)).parent = land
            k += 1
    place(lambda k: flower(k, .62, ('#fff6df', '#f6e3b0', '#f0b13a')[k % 3], ('#eaa52a', '#eaa52a', '#8a4a20')[k % 3], into=c), 7, .75)
    place(lambda k: cover(k, .34, into=c), 16, .46)
    place(lambda k: grass(k, .46, into=c), 26, .30)
    place(lambda k: grass(k, .22, into=c), 7, .45, True)
    return land


def boulder(stage, size=(2.2, 1.8), top=1.3, seed=2, mossy=.35, step_at=None):
    """A low rock with a level top at height `top`, to stand or sit on."""
    me = prop('Boulder', stage.set)
    rx, ry = size
    rng = np.random.default_rng(seed)
    cuts = [(rng.uniform(0, 6.28), rng.uniform(.80, .95)) for _ in range(7)]

    def fn(P):
        x, y, z = P
        k = 1 + .20 * np.clip(1 - z / top, 0, 1) ** 1.3       # wider at the foot
        X, Y = x / (rx * k), y / (ry * k)
        d = (superellipse(X, Y, 1, 1, 2.5) - 1) * min(rx, ry)
        for a, o in cuts:
            d = smax(d, (X * math.cos(a) + Y * math.sin(a) - o) * min(rx, ry), .30)
        d = d + .10 * value(P, 1.0, seed) + .05 * value(P, 2.6, seed + 1)
        lid = z - top + .035 * value((x, y, 0 * z), 1.3, seed + 2) * step(.3, 1., length(X, Y))
        return smax(smax(d, lid, .32), -z, .05)
    e = 1.32
    sculpt('Boulder', fn, (-rx * e, -ry * e, -.02), (rx * e, ry * e, top + .15), .036, granite('Moment rock', '#6b665f', '#9b948a', '#c3bbae', '#75863c', mossy), me)
    return me
