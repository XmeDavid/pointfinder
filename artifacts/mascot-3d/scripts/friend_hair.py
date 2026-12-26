"""Hair for the two friends: a high ponytail with a swept fringe, and thick sculpted curls.

Every lock is a fluted tube along a smooth line. Lines on the head are given as azimuth, elevation and distance
from the scalp, seen from the middle of the skull; azimuth 0 is the face and + is the character's left.
Besides its shape a lock carries `flow`: coordinates that run along it, so the painted strands follow the hair.
"""
import numpy as np
from parts import head
from sdf import *

MID = np.array((0, .08, 8.45))
unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)


def ray(az, el):
    a, e = np.radians(az), np.radians(el)
    return np.stack([np.sin(a) * np.cos(e), -np.cos(a) * np.cos(e), np.sin(e)], -1)


def scalp(d, off):
    """Points at a distance from the skull along directions from its middle."""
    d = unit(np.atleast_2d(np.asarray(d, float)))
    lo, hi = np.zeros(len(d)), np.full(len(d), 3.)
    for _ in range(26):
        m = (lo + hi) / 2
        inside = head([(MID[i] + d[:, i] * m).astype(F) for i in range(3)]) < 0
        lo, hi = np.where(inside, m, lo), np.where(inside, hi, m)
    return MID + d * (lo + off)[:, None]


def smooth(ctrl, steps=14):
    """Catmull-Rom through rows of numbers."""
    c = np.asarray(ctrl, float)
    v = np.vstack([2 * c[0] - c[1], c, 2 * c[-1] - c[-2]])
    t = np.linspace(0, 1, steps, endpoint=False)[:, None]
    out = [b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))) for a, b, c, d in zip(v, v[1:], v[2:], v[3:])]
    return np.vstack([*out, c[-1:]])


def sweep(p, r, out, phase=0., flat=.8, flute=1., twist=.6, sides=72):
    """A lock along the line p with half-widths r. `out` points away from the head and sets the flat side."""
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    n = max(int(s[-1] / .035), 24)
    t = np.linspace(0, s[-1], n)
    at = lambda v: np.stack([np.interp(t, s, v[:, i]) for i in range(v.shape[1])], 1)
    p, out, r = at(p), at(out), np.maximum(np.interp(t, s, r), .012)
    tangent = unit(np.gradient(p, axis=0))
    out = unit(out - tangent * (out * tangent).sum(1, keepdims=True))
    side = np.cross(tangent, out)
    u = (t / s[-1])[:, None]
    a = np.arange(sides)[None] * (2 * np.pi / sides)
    b = a + twist * u + 1.7 * phase
    # A few broad strands with finer ones on top; they fade where the lock is thin.
    ridge = lambda k, sharp: 1 - 2 * np.abs(np.cos(k * b / 2)) ** sharp
    f = 1 + flute * (.020 * ridge(7, 6) + .010 * ridge(11, 5) + .008 * np.sin(3 * b + 4 * u + phase)) * step(.03, .16, r)[:, None]
    ring = side[:, None] * np.sin(a)[..., None] + flat * out[:, None] * np.cos(a)[..., None]
    v = (p[:, None] + (r[:, None] * f)[..., None] * ring).reshape(-1, 3)
    # Round ends
    ends = np.vstack([p[0] - tangent[0] * r[0] * .5, p[-1] + tangent[-1] * r[-1] * .7])
    flow = np.stack([np.cos(b) * .33, np.sin(b) * .33, np.broadcast_to(t[:, None] * .085, b.shape)], -1).reshape(-1, 3)
    flow = np.vstack([flow, flow[:1], flow[-1:]]) + np.array((3.1, 1.7, 2.3)) * (phase % 97)
    g = np.arange(n * sides).reshape(n, sides)
    w = np.roll(g, -1, 1)
    q = np.stack((g[:-1], w[:-1], w[1:], g[1:]), -1).reshape(-1, 4).tolist()
    q += [[n * sides, int(j), int(i)] for i, j in zip(g[0], w[0])] + [[n * sides + 1, int(i), int(j)] for i, j in zip(g[-1], w[-1])]
    return np.vstack([v, ends]), q, flow


def on_head(ctrl, phase, flat=.8, **k):
    """A lock lying on the head through rows of (azimuth, elevation, distance, half-width)."""
    c = smooth(np.array([np.r_[ray(a, e), off, r] for a, e, off, r in ctrl]))
    p = scalp(c[:, :3], c[:, 3])
    return sweep(p, c[:, 4], p - MID, phase, flat, **k)


# ------------------------------------------------------------------ the ponytail
TIE = ray(180, 41)
KNOT = scalp(TIE, .24)[0]                            # where the ponytail leaves the head
# Middle line of the ponytail with its overall half-width: up from the tie, over, and down with a flick.
TAIL = [(-.02, 1.62, 9.62, .20), (-.20, 2.02, 10.08, .34), (-.68, 2.44, 10.48, .49), (-1.36, 2.70, 10.56, .65), (-2.00, 2.74, 10.16, .78),
        (-2.36, 2.66, 9.44, .80), (-2.46, 2.56, 8.62, .66), (-2.54, 2.50, 7.88, .44), (-2.92, 2.44, 7.38, .13)]


def frame(p):
    """Sideways and outward directions carried along a line without twisting."""
    T = unit(np.gradient(p, axis=0))
    n = np.zeros_like(p)
    n[0] = unit(np.cross(T[0], (1., 0, 0)))
    for i in range(1, len(p)):
        n[i] = unit(n[i - 1] - T[i] * (n[i - 1] @ T[i]))
    return T, n, np.cross(T, n)


def tail_share(p):
    """How far along the ponytail points are, from 0 at the tie to 1 at the tip."""
    line = smooth(TAIL)[:, :3]
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    near = np.concatenate([np.linalg.norm(q[:, None] - line[None], axis=2).argmin(1) for q in np.array_split(p, len(p) // 4000 + 1)])
    return s[near] / s[-1]


def ponytail():
    c = smooth(TAIL, 16)
    p, R = c[:, :3], c[:, 3]
    T, n, b = frame(p)
    t = np.linspace(0, 1, len(p))
    # (angle around, start, end, thickness, flick)
    locks = [(0, 0, .93, .60, 0.), (18, 0, 1., .66, .10), (75, 0, .95, .62, .30), (128, 0, .86, .60, .34), (180, 0, .93, .62, .14),
             (232, 0, .80, .60, .40), (285, 0, .90, .62, .26), (332, 0, .75, .56, .30)]
    for i, (deg, t0, t1, thick, flick) in enumerate(locks):
        u = np.linspace(t0, t1, 90)
        at = lambda v: np.stack([np.interp(u, t, v[:, k]) for k in range(3)], 1)
        a = np.radians(deg) + 1.5 * u
        w = (u - t0) / (t1 - t0)
        r = np.interp(u, t, R)
        out = np.cos(a)[:, None] * at(n) + np.sin(a)[:, None] * at(b)
        reach = 0. if i == 0 else .56 * (1 - .34 * step(.05, .22, u) * step(.66, .46, u))[:, None]
        q = at(p) + out * (reach * r[:, None] + flick * w[:, None] ** 5)
        half = thick * r * (1 - step(.62, 1., w) * .86) * (.62 + .38 * step(0, .18, w))
        yield sweep(q, half, out if i else at(n), 20 + i, .86, twist=1.1)


def nape(az):
    """Height of her hairline behind the parting."""
    a = np.abs(az)
    return 9.10 - .30 * step(40, 62, a) - .40 * step(56, 78, a) - 1.02 * step(92, 132, a) - .10 * step(160, 180, a)


def pulled_back():
    """Locks combed back to the tie: from the parting on top, and from the hairline all the way round."""
    roots = [(ray(az, el), .33) for az, el in ((-44, 56), (-8, 63), (30, 62), (54, 48))]
    for az in (66, 82, 97, 111, 124, 138, 153, 168):
        for k in (-1, 1):
            low = np.array([np.sin(np.radians(az * k)) * 1.4, -np.cos(np.radians(az)) * 1.4, float(nape(az)) + .06]) - MID
            roots.append((unit(low), .315))
    for i, (a, w) in enumerate(roots):
        ang = np.arccos(a @ TIE)
        u = np.linspace(0, 1, 70)
        d = (np.sin((1 - u) * ang)[:, None] * a + np.sin(u * ang)[:, None] * TIE) / np.sin(ang)
        # A little sag makes the lines bow instead of running straight to the tie.
        d = d + np.sin(np.pi * u)[:, None] * np.array((0, 0, -.10 if i > 3 else .03))
        off = -.13 + .25 * step(-.02, .16 if i < 4 else .22, u) + .10 * step(.72, 1., u) + .024 * (i * 2 % 3) * step(.1, .5, u)
        size = w * (.80 + .20 * step(0, .30, u) if i < 4 else .74 + .26 * step(0, .34, u)) * (1 - .62 * step(.50, 1., u))
        p = scalp(d, off)
        yield sweep(p, size, p - MID, 40 + i, .66, twist=.35)


def swept_fringe():
    # From a parting above her left eye, across the forehead to the right temple
    yield on_head([(27, 60, -.10, .13), (8, 50, .22, .36), (-16, 34, .30, .43), (-38, 21, .30, .38), (-55, 11, .30, .25), (-66, 7, .34, .06)], 1)
    yield on_head([(25, 53, -.10, .10), (12, 40, .17, .31), (-5, 29, .24, .34), (-24, 19.5, .25, .27), (-38, 15, .24, .15), (-47, 15, .25, .035)], 2)
    yield on_head([(22, 70, -.12, .15), (-18, 57, .20, .36), (-42, 38, .29, .41), (-58, 21, .30, .33), (-70, 7, .28, .20), (-79, 2, .33, .04)], 3)
    # The shorter side
    yield on_head([(25, 60, -.10, .12), (34, 45, .20, .33), (45, 29, .25, .36), (57, 15, .26, .27), (66, 5, .27, .15), (75, 1, .33, .035)], 4)
    yield on_head([(23, 52, -.10, .08), (28, 38, .15, .27), (36, 26, .19, .27), (46, 18, .19, .17), (54, 16, .20, .035)], 5)


def tendrils():
    """Loose strands in front of the ears that turn out at the jaw."""
    for k, long in ((-1, 0.), (1, 2.)):
        yield on_head([(62 * k, 17, .10, .10), (69 * k, 4, .20, .185), (71 * k, -11, .22, .19), (69 * k, -24 - long, .22, .145), (72 * k, -33 - long, .27, .085), (80 * k, -37 - long, .37, .02)], 60 + k)


# ------------------------------------------------------------------ the curls
def hairline(az):
    """Lowest elevation of the curls at each azimuth."""
    return np.interp(abs(az), (0, 40, 62, 75, 100, 118, 140, 180), (36, 32, 20, 16, 10, -10, -20, -22))


def curl(az, el, size, thick, start, turn, lift, phase, tight=.36):
    """A lock that swirls in on itself: an arc around a middle on the scalp, tightening and rising to its tip."""
    d = ray(az, el)
    side = unit(np.cross((0, 0, 1.), d)) if abs(el) < 88 else np.array((1., 0, 0))
    up = np.cross(d, side)
    u = np.linspace(0, 1, 80)
    a = np.radians(start) + np.radians(turn) * u
    R = size * (1.14 - (1.14 - tight) * u ** 1.1) / 1.7
    where = d + (np.cos(a) * R)[:, None] * side + (np.sin(a) * R)[:, None] * up
    off = lift * (-.10 + 1.05 * step(-.05, .50, u)) + .06 * u
    r = thick * (.40 + .60 * step(0, .30, u)) * (1 - .93 * step(.42, 1., u) ** 1.2)
    p = scalp(where, off)
    return sweep(p, r, p - MID, phase, .86, flute=1.7, twist=1.0, sides=64)


def curls():
    rng = np.random.default_rng(8)
    n, k = 94, 0
    golden = np.pi * (3 - np.sqrt(5))
    for i in range(n):
        z = 1 - (i + .5) / n * 1.42
        az = np.degrees((i * golden + .6) % (2 * np.pi)) - 180
        el = np.degrees(np.arcsin(z))
        if el < hairline(az):
            continue
        top = step(5., 55., el)
        flip = 1 if (k % 2) else -1
        yield curl(az, el, .54 + .16 * top, .255 + .065 * top, rng.uniform(0, 360), flip * rng.uniform(270, 350), .20 + .33 * top, 100 + k)
        k += 1
    # A tidy edge: one row over the forehead and temples, one around the ears and neck.
    for az, el, size, turn, start in ((-50, 23, .46, 300, 60), (-28, 28, .52, 310, 85), (-4, 31, .54, -300, 100), (20, 29, .52, 320, 70), (43, 25, .48, -300, 110)):
        yield curl(az, el, size, .245, start, turn, .24, 200 + az)
    for i, az in enumerate((69, 88, 107, 126, 145, 164, 182)):
        for k in (-1, 1):
            if az * k == -182:
                continue
            el = float(np.interp(az, (69, 88, 107, 126, 145, 182), (15, 9, -4, -20, -30, -32)))
            yield curl(az * k, el, .40, .205, 90 + 40 * (i % 2), k * (300 if i % 2 else -300), .16, 300 + az * k)
