"""What sets the three characters apart: a table of colours and measurements, and the friends' own clothes and gear.

`shape` replaces measurements in parts.py. Joints never change, so every pose fits all three.
"""
import numpy as np
import parts as M
import friend_hair as FH
from sdf import *
from kit import Faces, Mat, fabric, merge, ring_buckle, snap, torus, tube

GUIDE = dict(
    skin='#f0a06a', shirt=('#e3d8ca', '#dacdbd', '#e9e0d4'), mark='#17443a', trousers=('#1f2d58', '#19264a', '#293a68'),
    pack=('#5d5b37', '#504f2e', '#686642'), strap=('#666640', '#5b5b37', '#72724a'), boot=('#bb8147', '#a15c2c', '#ca8d4d'),
    nubuck=('#854225', '#763822', '#9e5430'), lace=('#e6952f', '#bb591a', '#ffcb55'), belt='#2b2727',
    t_shirt='#f2eadd', t_navy='#33467c', t_pack='#6c6f47', shape={})

_arm = M.arm_radius


def loose_drape(P):
    """Cloth that hangs from the chest: soft upright folds, deepest at the hem, and two pulls under the pack straps."""
    x, y, z = P
    a = np.arctan2(x, -y)
    low = step(5.5, 4.0, z)
    d = low * (.040 * (np.sin(5 * a + .8 * np.sin(2 * a + .6) + .25 * z) - 1) + .016 * (np.sin(11 * a + 1.3) - 1))
    for x0, z0, slope, side in ((-.86, 5.35, -.55, -1), (.84, 5.22, .60, 1), (.70, 4.86, .42, 1), (-.62, 4.72, -.36, -1)):
        t, u = (x - x0) / .42, (z - z0 - slope * (x - x0)) / .075
        d = d + .030 * np.exp(-t**4) * (np.exp(-u * u) - .6 * np.exp(-.6 * (u - 1.7) ** 2)) * step(-.1, -.5, y)
    return d


def long_shirt(P):
    """Worn over the belt, open at the bottom."""
    return smax(M.shirt(P), -smax(M.torso(P) + .07, P[2] - 4.35, .03), .03)


RUST = GUIDE | dict(
    skin='#f2a874', shirt=('#a8462b', '#963b23', '#b85637'), mark='#f3ebdc', trousers=('#26386a', '#1f2f5b', '#31467c'),
    pack=('#1f4c40', '#183e34', '#2a5c4e'), strap=('#23513f', '#1c4435', '#2d5f4c'), boot=('#8d5433', '#774126', '#a0633c'),
    nubuck=('#5f3422', '#522b1b', '#70402a'), lace=('#e9dcc2', '#cdb997', '#fff6e2'), belt='#a5663a',
    t_shirt='#cf7a58', t_navy='#5a70a8', t_pack='#4a7a68',
    shape=dict(T_X=(1.09, 1.180, 1.105, 1.165, 1.165, 1.02, .715, .485), T_Y=(.82, .90, .86, .93, .89, .80, .665, .505),
               P_X=(1.24, 1.265, 1.275, 1.215, 1.125, 1.11), P_Y=(.71, .75, .82, .875, .87, .86),
               SLEEVE=.815, HEM=1.95, NECK=(.515, .50), LOOPS=(-38, 23, -100, 88, 180),
               arm_radius=lambda u: _arm(u) * (1 - .06 * step(2.05, 1.6, np.asarray(u, F)))))

SLATE = GUIDE | dict(
    skin='#7e4a30', shirt=('#3d4148', '#34383f', '#494e56'), mark='#f3ebdc', trousers=('#1f2d58', '#19264a', '#293a68'),
    pack=('#a9762f', '#94652a', '#ba873d'), strap=('#a87833', '#96692c', '#b98840'), boot=('#5d6063', '#4d5053', '#6f7274'),
    nubuck=('#363537', '#2d2c2e', '#454346'), lace=('#c4532c', '#9c3d1e', '#e0744a'),
    t_shirt='#6b717b', t_pack='#d9ad66',
    shape=dict(T_Z=(3.80, 4.15, 4.75, 5.2, 5.7, 6.1, 6.4, 6.62, 6.80), T_X=(1.36, 1.345, 1.305, 1.265, 1.27, 1.235, 1.065, .75, .515),
               T_Y=(1.02, 1.01, .985, .95, .98, .93, .835, .69, .53), SLEEVE=1.01, HEM=1.36, LEG_R=(.725, .685, .635, .605, .655, .65), LEG_Y=(.13, .085, .02, 0, 0, 0), LEG_X=(.745, .735, .705, .66, .62, .596), NECK=(.585, .56), cloth_tension=loose_drape,
               arm_radius=lambda u: _arm(u) * (1 + .045 * step(2.05, 1.6, np.asarray(u, F)))))

LOOKS = dict(guide=GUIDE, rust=RUST, slate=SLATE)


def wear(who):
    look = LOOKS[who]
    for name, value in look['shape'].items():
        assert hasattr(M, name), name
        setattr(M, name, value)
    return look


# ------------------------------------------------------------------ hair
def paint_hair(name, base, dark, light, tint):
    """Hair whose fine strands run along each lock."""
    m = Mat(name, base, .56, Specular_IOR_Level=.30)
    m.rest.attribute_name = 'flow'
    m.set_color(m.ramp(m.noise(5., 3, .55), [(.30, dark), (.52, base), (.72, light)]))
    strands = m.noise(34, 3, .58, .25)
    m.shade(m.math('MULTIPLY_ADD', strands, .80, .60))
    m.creases(.55, .17, tint)
    m.bump(strands, .30, .022)
    return m


def scalp_cover(grow, line):
    """Close-cut hair under the locks; line gives its lowest height at each azimuth."""
    def fn(P):
        az = np.degrees(np.arctan2(P[0], -P[1]))
        up = P[2] - line(az)
        return smax(M.head(P) - grow * step(-.05, .40, up), -up, .03)
    return fn


def curl_line(az):
    a = np.abs(az)
    return 9.00 - .22 * step(27, 52, a) - .30 * step(49, 70, a) - 1.08 * step(92, 132, a)


def add_locks(b, name, locks, mat, weights):
    v, q = merge((v, q) for v, q, f in locks)
    b.add_mesh(name, v, Faces(q), mat, weights, flow=np.vstack([f for *_, f in locks]))


# ------------------------------------------------------------------ on the arm
def round_arm(P):
    """Along the left arm, and around it."""
    u, t, n = to_local(P, M.SH, (M.ARM, M.THUMB, M.PALM))
    return u, length(t, n), np.arctan2(t, -n)


def band(u0, half, thick, lift, wave=0.):
    def fn(P):
        u, r, a = round_arm(P)
        r = r - M.arm_radius(u) - lift - wave * np.sin(9 * a + 22 * u)
        return length(np.maximum(np.abs(r) - thick * .3, 0), np.maximum(np.abs(u - u0) - half + thick * .7, 0)) - thick * .7
    return fn


def sleeve_roll(P):
    """The sleeve turned up twice."""
    u, r = M.sleeve_axis([np.abs(P[0]), P[1], P[2]])
    c = M.SLEEVE - .085
    r = r - .560 - .010 * np.sin(4 * P[2] + 3 * P[1])
    d = length(np.maximum(np.abs(r) - .020, 0), np.maximum(np.abs(u - c) - .080, 0)) - .040
    return groove(d, u - c - .045 * np.sin(2.2 * P[1] + .6), .016, .018)


# ------------------------------------------------------------------ legs
def around_leg(P):
    x, y, z = P
    return np.arctan2(x - F(.69), -y) * F(.64), z


PATCH = (.08, 2.83, .39, .45, .20)                    # around the leg, height, half sizes, corner


def patch_edge(P):
    v, z = around_leg(P)
    c, h, a, b, r = PATCH
    return length(np.maximum(np.abs(v - c) - a + r, 0), np.maximum(np.abs(z - h) - b + r, 0)) - r


def knee_patch(P):
    e = np.maximum(patch_edge(P), P[1])
    v, z = around_leg(P)
    v = np.abs(v - PATCH[0])
    # Darts that let the cloth bend
    dart = np.where(v > .17, np.abs(np.abs(z - PATCH[1]) - .34 * (v - .13)), 9)
    return groove(smax(smax(M.trousers(P) - .030, -M.trousers(P) - .05, .01), e, .022), dart, .016, .020)


def patch_line(inset, n=160):
    c, h, a, b, r = PATCH
    a, b, r = a - inset, b - inset, r - inset
    pts = []
    for sx, sz, t0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270), (1, 1, 360)):
        for t in np.radians(np.linspace(t0, t0 + 90, 9) if t0 < 360 else [0]):
            v = (c + sx * (a - r) + r * np.cos(t)) / .64
            pts.append((.69 + .66 * np.sin(v), -.66 * np.cos(v), h + sz * (b - r) + r * np.sin(t)))
    pts = np.array(pts)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    return np.stack([np.interp(np.linspace(0, s[-1], n), s, pts[:, i]) for i in range(3)], 1)


def sock(P):
    """Ribbed wool, folded down over the boot."""
    x, y, z = P
    X, Y = x - F(.752), y - F(.075)
    a = np.arctan2(X, Y)
    r = superellipse(X, Y, .97, 1.03, 2.1)
    rib = .010 * np.cos(a * 34)
    leg = smax(r - .490 - rib, np.maximum(1.30 - z, z - 2.12), .05)
    h = z - 1.735 - .020 * np.sin(a + .8)
    fold = length(np.maximum(np.abs(r - .565) - .020, 0), np.maximum(np.abs(h) - .070, 0)) - .052 - rib
    return smin(leg, fold, .02)


# ------------------------------------------------------------------ packs
def daypack(P):
    """A round-shouldered day pack."""
    x, y, z = P
    d = column(P, (3.78, 4.05, 4.7, 5.4, 6.0, 6.36, 6.62), (1.13, 1.27, 1.36, 1.32, 1.15, .90, .56), (.50, .60, .67, .66, .58, .48, .34), 2.9, .22,
               (1.68, 1.72, 1.77, 1.76, 1.70, 1.64, 1.60))
    d = groove(d, y - 1.56, .026, .030)
    # Two-way zip over the top
    zip_ = np.where(y > 1.62, z - 5.72 + .55 * x * x, 9)
    d = groove(d, zip_, .060, -.020)
    return groove(d, zip_, .024, .026)


def daypack_pocket(P):
    x, y, z = P
    d = ellipsoid(P, (0, 2.26, 4.80), (.98, .46, .66), 3.0)
    d = groove(d, z - 5.10 + .12 * x * x, .052, -.018)
    return groove(d, z - 5.10 + .12 * x * x, .023, .024)


def daypack_base(P):
    x, y, z = P
    return smax(np.minimum(daypack(P), daypack_pocket(P)) - .030, z - 4.28 - .03 * np.cos(2.4 * x), .03)


def daypack_sides(P):
    """Stretch pockets with a gathered edge."""
    x, y, z = P
    q = [np.abs(x), y, z]
    d = ellipsoid(q, (1.30, 1.74, 4.62), (.36, .50, .72), 2.7)
    d = smax(d, z - 5.03 - .16 * (y - 1.74), .05)
    return groove(d, z - 4.93 - .16 * (y - 1.74), .020, .022)


def lash_tab(P):
    x, y, z = P
    d = smax(np.abs(x) * .72 + np.abs(y) * .72 - .20, np.abs(z) - .035, .03)
    for k in (-1, 1):
        d = smax(d, -np.maximum(np.abs(x) - .085, np.abs(y - k * .055) - .017), .012)
    return d


def pouch(P):
    x, y, z = P
    d = box(P, (0, -.04, 0), (.31, .33, .155), .11)
    flap = smax(box(P, (0, .10, .045), (.335, .245, .165), .10), -(y + .10 - .55 * x * x), .03)
    d = np.minimum(d, flap)
    d = groove(d, np.where(z > .06, y + .055 - .55 * x * x, 9), .012, .010)
    return np.minimum(d, box(P, (0, .20, -.10), (.13, .22, .10), .05))


def rolltop(P):
    x, y, z = P
    d = column(P, (3.76, 3.95, 4.8, 5.7, 6.2, 6.62), (1.36, 1.43, 1.45, 1.44, 1.40, 1.30), (.56, .62, .66, .64, .50, .22), 4.2, .26,
               (1.72, 1.74, 1.76, 1.74, 1.68, 1.62))
    d = groove(d, y - 1.50, .028, .032)
    # Cloth creased under the roll
    return d + .020 * np.sin(7 * x + 2 * np.sin(3 * x)) * step(5.7, 6.15, z) * step(6.6, 6.35, z)


ROLL = (1.60, 6.74)


def roll(P):
    x, y, z = P
    ry, rz = y - ROLL[0], z - ROLL[1]
    r = length(ry * .92, rz * 1.04)
    d = smax(r - .315, np.abs(x) - 1.40, .09)
    a = np.arctan2(rz, ry)
    turn = (r / .150 + a / (2 * np.pi)) % 1
    d = d + .060 * np.exp(-((np.minimum(turn, 1 - turn) * .150 / .026) ** 2)) * step(1.24, 1.34, np.abs(x)) * step(.32, .27, r)
    return groove(d, np.where(ry > 0, rz + .10, 9), .020, .025)


def rolltop_pocket(P):
    x, y, z = P
    d = box(P, (0, 2.36, 4.72), (.98, .26, .66), .19)
    d = groove(d, np.where(y > 2.4, np.abs(np.abs(x) - .60), 9), .020, .016)
    return smin(d, box(P, (0, 2.40, 5.30), (1.02, .27, .20), .14), .02)


def rolltop_sides(P):
    x, y, z = P
    d = box([np.abs(x), y, z], (1.56, 1.70, 4.50), (.38, .46, .56), .24)
    return groove(d, z - 4.93, .022, .030)


def ribbon(fn, line, half, thick):
    """A flat strap lying on a surface: line(P) is the distance from the strap's middle."""
    def strap(P):
        return length(np.maximum(np.abs(fn(P) - thick * .8) - thick * .3, 0), np.maximum(np.abs(line(P)) - half + .02, 0)) - .5 * thick
    return strap


def bottle(P):
    x, y, z = P
    r = length(x - F(1.60), y - F(1.70))
    body = smax(r - .315, np.maximum(4.1 - z, z - 5.66), .16)
    body = groove(body, z - 5.40, .018, .014)
    return smin(body, smax(r - .150, np.maximum(5.5 - z, z - 5.80), .03), .06)


def bottle_cap(P):
    x, y, z = P
    X, Y = x - F(1.60), y - F(1.70)
    d = smax(length(X, Y) - .200 - .006 * np.cos(np.arctan2(X, Y) * 24), np.abs(z - 5.86) - .105, .045)
    return smin(d, smax(length(length(Y, z - 5.97) - .115, X) - .034, 5.95 - z, .02), .02)


def rope_coil():
    """A hank of cord on the right side of the pack, wrapped at the top."""
    paths = []
    for i in range(10):
        a = np.linspace(0, 2 * np.pi, 90)
        x = 1.52 + .070 * (i % 4) + .035 * (i // 4) + .018 * np.sin(2 * a + i)
        w, h = .12 + .058 * ((i * 3) % 5), .70 + .05 * ((i * 2) % 5) / 2
        pinch = 1 - .55 * step(.35, 1., np.cos(a))
        paths.append(np.stack([-x * np.ones_like(a) - .03 * np.sin(a), 1.72 + w * pinch * np.sin(a), 5.22 + h * np.cos(a)], 1))
    a = np.linspace(0, 2 * np.pi * 5, 260)
    paths.append(np.stack([-1.635 - .195 * np.cos(a), 1.72 + .225 * np.sin(a), 5.36 + .0178 * a], 1))
    return paths


def carabiner(P):
    x, y, z = P
    # Rounded, a little wider at the top
    w = .125 + .045 * step(-.2, .2, y)
    return length(length(np.maximum(np.abs(x) - w + .10, 0), np.maximum(np.abs(y) - .235 + .10, 0)) - .10, z) - .034


# ------------------------------------------------------------------ dressing
def rust(b):
    mt = b.mt
    hair = paint_hair('Auburn hair', '#8a3719', '#6a2712', '#a84a22', (1, .62, .5))
    b.part('Hair', scalp_cover(.10, lambda az: FH.nape(az) + .16), (-2.1, -2., 7.0), (2.1, 2.1, 10.6), .024, hair, b.head)
    add_locks(b, 'Combed hair', [*FH.pulled_back(), *FH.swept_fringe(), *FH.tendrils()], hair, b.head)

    def w_tail(p):
        s = FH.tail_share(p)
        second, first = step(.30, .62, s), step(.02, .22, s)
        return {'head': 1 - first, 'ponytail.1': first * (1 - second), 'ponytail.2': first * second}
    b.lowered.append(w_tail)
    add_locks(b, 'Ponytail', list(FH.ponytail()), hair, w_tail)
    tie = fabric('Hair tie', '#e2a24a', '#c98533', '#f0bb68', 52, .45)
    axis = np.array((-.10, .62, .52))
    axis /= np.linalg.norm(axis)

    def scrunchie(P):
        a = np.arctan2(P[1], P[0])
        return length(length(P[0], P[1]) - .30, P[2] * .85) - .140 - .018 * np.sin(13 * a + 2 * np.sin(3 * a)) - .008 * np.sin(29 * a)
    b.placed('Hair tie', scrunchie, (.46, .46, .2), .010, FH.TAIL[0][:3], axis, (1, 0, 0), tie, b.head)

    b.part('Sleeve roll', sleeve_roll, (1.0, -.75, 4.9), (2.4, .75, 6.6), .012, mt['shirt'], b.w_torso, b.w_torso)
    ang = np.linspace(0, 2 * np.pi, 120)
    ring = np.array([M.SH + M.ARM * (M.SLEEVE - .150) + .62 * (np.cos(t) * M.THUMB + np.sin(t) * M.PALM) for t in ang])
    b.stitches('Sleeve stitches', sleeve_roll, [ring], mt['t_shirt'], b.w_torso, r=.007, mirror=b.w_torso)

    patch = fabric('Knee patch', '#2f4276', '#273966', '#3a5089', 50, .42, .88, .1, .16)
    b.part('Knee patch', knee_patch, (.05, -1.0, 2.3), (1.5, .1, 3.3), .012, patch, b.w_legs, b.w_legs)
    b.stitches('Patch stitches', M.trousers, [patch_line(.05), patch_line(.10)], mt['t_navy'], b.w_legs, r=.0075, mirror=b.w_legs, lift=.034)
    wool = fabric('Wool', '#e4d8c0', '#d3c4a6', '#f0e7d5', 40, .6, .95, .2, .16)
    wool.creases(.4, .08, (1, .85, .65))
    b.part('Sock', sock, (.1, -.65, 1.25), (1.4, .8, 2.15), .011, wool, b.rigid('shin.L'), b.rigid('shin.R'))

    tan = Mat('Tan leather', '#b3703c', .52, Specular_IOR_Level=.33)
    tan.set_color(tan.ramp(tan.noise(2.2, 4, .6), [(.3, '#9a5a2c'), (.7, '#c07e46')]))
    tan.creases(.45, .10, (1, .7, .5))
    tan.bump(tan.noise(46, 3, .6), .30, .018)
    b.part('Pack', daypack, (-1.6, .9, 3.6), (1.6, 2.7, 6.8), .022, mt['olive'], b.chestw)
    b.part('Pack pocket', daypack_pocket, (-1.15, 1.7, 4.0), (1.15, 2.85, 5.6), .018, mt['olive'], b.chestw)
    b.part('Pack base', daypack_base, (-1.6, .9, 3.6), (1.6, 2.9, 4.4), .018, tan, b.chestw)
    b.part('Pack pockets', daypack_sides, (-1.8, 1.1, 3.8), (1.8, 2.4, 5.3), .018, mt['strap'], b.chestw)
    p, n = snap(daypack, [[0, 2.6, 5.55]], .02)
    b.placed('Lash tab', lash_tab, (.32, .32, .07), .008, p[0], n[0], (0, 0, 1), tan, b.chestw)
    t = np.linspace(0, np.pi, 24)
    v, q = tube(np.stack([-.26 * np.cos(t), np.full_like(t, 1.42), 6.52 + .27 * np.sin(t)], 1), .062, 14)
    b.add_mesh('Pack handle', v, Faces(q), tan, b.chestw)
    for i, (x, z, fn, y) in enumerate(((.62, 5.51, daypack, 2.6), (-.52, 5.07, daypack_pocket, 2.9))):
        p, n = snap(fn, [[x, y, z]], .03)
        v, q = tube(p[0] + np.outer(np.linspace(0, 1, 8), (0, .03, -.24)), .030, 10)
        b.add_mesh(f'Zip pull {i}', v, Faces(q), tie, b.chestw)

    a = np.radians(52)
    p, n = snap(M.trousers_solid, [[1.3 * np.sin(a), -1.1 * np.cos(a), 4.16]], .15)
    nrm = n[0] * (1, 1, 0)
    b.placed('Pouch', pouch, (.40, .48, .26), .010, p[0], nrm, (0, 0, 1), tan, b.rigid('hips'))
    stud = p[0] + nrm / np.linalg.norm(nrm) * .205 + np.array((0, 0, -.005))
    b.placed('Pouch stud', lambda P: ellipsoid(P, (0, 0, 0), (.050, .050, .030)), (.07, .07, .045), .005, stud, nrm, (0, 0, 1), mt['brass'], b.rigid('hips'))

    # Two cords on the left wrist, one with a brass bead
    u0 = M.UPPER + M.FORE
    teal = fabric('Green cord', '#2c6a58', '#1f5143', '#3f8570', 70, .6)
    for name, u, mat, wave in (('Cord', u0 - .20, tie, .010), ('Cord 2', u0 - .315, teal, .010)):
        b.part(name, band(u, .048, .050, .008, wave), (2.2, -.5, 4.4), (3.5, .5, 5.9), .009, mat, b.rigid('forearm.L'))
    c = M.SH + M.ARM * (u0 - .20) - M.PALM * (float(M.arm_radius(u0 - .20)) + .055)
    b.placed('Bead', torus(.058, .034), (.10, .10, .04), .006, c, M.ARM, (0, -1, 0), mt['brass'], b.rigid('forearm.L'))


def slate(b):
    mt = b.mt
    hair = paint_hair('Dark hair', '#2b1710', '#1e0f0a', '#3f2417', (1, .7, .6))
    b.part('Hair', scalp_cover(.27, curl_line), (-2.1, -2., 7.0), (2.1, 2.1, 10.6), .024, hair, b.head)
    add_locks(b, 'Curls', list(FH.curls()), hair, b.head)

    leather = Mat('Dark leather', '#5a3420', .5, Specular_IOR_Level=.35)
    leather.set_color(leather.ramp(leather.noise(2.4, 4, .6), [(.3, '#4a2817'), (.7, '#6b4029')]))
    leather.bump(leather.noise(46, 3, .6), .30, .018)
    leather.creases(.4, .08, (1, .7, .5))
    z = np.full(260, 3.93)
    a = np.linspace(-np.pi, np.pi, 260)
    b.stitches('Shirt hem', b.shirt_fn, [np.stack([1.5 * np.sin(a), -1.15 * np.cos(a), z], 1)], mt['t_shirt'], b.w_drop, r=.007)

    b.part('Pack', rolltop, (-1.7, .9, 3.5), (1.7, 2.7, 6.8), .022, mt['olive'], b.chestw)
    b.part('Roll', roll, (-1.55, 1.1, 6.3), (1.55, 2.1, 7.2), .015, mt['olive'], b.chestw)
    b.part('Pack pocket', rolltop_pocket, (-1.2, 1.9, 3.9), (1.2, 2.8, 5.65), .018, mt['olive'], b.chestw)
    b.part('Pack pockets', rolltop_sides, (-2.1, 1.1, 3.8), (2.1, 2.3, 5.2), .018, mt['olive'], b.chestw)
    whole = lambda P: smin(smin(rolltop(P), roll(P), .25), rolltop_pocket(P), .12)
    b.part('Pack strap', ribbon(whole, lambda P: np.maximum(np.abs(np.abs(P[0]) - .60), np.maximum(1.62 - P[1], 4.62 - P[2]) + .1), .105, .035),
           (-.8, 1.4, 4.4), (.8, 2.9, 7.2), .012, leather, b.chestw)
    for k, s in ((1, ''), (-1, '.R')):
        p, n = snap(whole, [[.60 * k, 2.6, 5.86]], .045)
        b.placed('Pack buckle' + s, ring_buckle(.165, .125, .032), (.24, .2, .08), .009, p[0], n[0], (0, 0, 1), mt['brass'], b.chestw)
    enamel = Mat('Enamel bottle', '#1d5145', .30, Coat_Weight=.35)
    enamel.bump(enamel.noise(6, 2), .05, .02)
    b.part('Bottle', bottle, (1.2, 1.3, 4.0), (2.0, 2.1, 5.95), .013, enamel, b.chestw)
    b.part('Bottle cap', bottle_cap, (1.3, 1.4, 5.6), (1.9, 2.0, 6.2), .009, mt['brass'], b.chestw)
    cord = fabric('Rope', '#c9502b', '#a93d1e', '#e8a06f', 60, .7, .85, .1, .35)
    v, q = merge(tube(p, .056, 12) for p in rope_coil())
    b.add_mesh('Rope', v, Faces(q), cord, b.chestw)

    p, n = snap(M.shoulder_strap, [[.965, -1.10, 5.92]], .035)
    steel = Mat('Carabiner', '#c4532c', .34, Metallic=.45)
    b.placed('Carabiner', carabiner, (.26, .32, .07), .007, p[0], n[0] + np.array((-.2, -.2, 0)), (.18, 0, 1), steel, b.rigid('chest'))

    # Field watch on the right wrist, its face on the back of the hand
    u0 = M.UPPER + M.FORE - .20
    mirror = b.rigid('forearm.R')
    c = M.SH + M.ARM * u0 - M.PALM * (float(M.arm_radius(u0)) + .062)
    face = Mat('Watch face', '#f0e6d0', .4)
    ink = Mat('Watch hands', '#1c1a1a', .4)
    b.part('Watch band', band(u0, .098, .040, .022), (2.2, -.6, 4.4), (3.5, .6, 5.9), .010, leather, None, mirror)
    b.placed('Watch case', lambda P: smax(length(P[0], P[1]) - .200, np.abs(P[2]) - .060, .03), (.25, .25, .1), .008, c, -M.PALM, M.ARM, mt['brass'], None, mirror)
    b.placed('Watch rim', torus(.172, .024), (.22, .22, .04), .006, c - M.PALM * .058, -M.PALM, M.ARM, mt['brass'], None, mirror)
    b.placed('Watch face', lambda P: smax(length(P[0], P[1]) - .160, np.abs(P[2]) - .010, .006), (.18, .18, .02), .006, c - M.PALM * .058, -M.PALM, M.ARM, face, None, mirror)
    lines = [tube([c - M.PALM * .074 + d * t for t in (-.02, .5, 1)], .011, 8) for d in (M.THUMB * .10, M.ARM * .075 - M.THUMB * .02)]
    v, q = merge(lines)
    b.add_mesh('Watch hands', v * [-1, 1, 1], Faces([f[::-1] for f in q]), ink, mirror)


DRESS = dict(rust=rust, slate=slate)
