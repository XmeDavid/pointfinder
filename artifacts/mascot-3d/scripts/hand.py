"""One sculpted hand with a bone in every finger joint, and the shapes it can take.

Hand coordinates run from the wrist: u towards the fingertips, t towards the thumb, n into the palm.
"""
import numpy as np
from sdf import *

SIZE = F(.93)
WEB = .70                                            # where the fingers part
# Resting joints. Fingers are fanned a little so that they are sculpted apart, and closed by the rig.
def ray(base, aims, lengths):
    p = [np.array(base, float)]
    for a, l in zip(aims, lengths):
        a = np.array(a, float)
        p.append(p[-1] + a / np.linalg.norm(a) * l)
    return np.array(p)


def finger(base, spread, curl, lengths):
    s = np.radians(spread)
    return ray(base, [(np.cos(c) * np.cos(s), np.cos(c) * np.sin(s), np.sin(c)) for c in np.radians(curl)], lengths)


DIGITS = {
    'index': finger((.660, .306, -.012), 10, (4, 11, 18), (.262, .205, .135)),
    'middle': finger((.710, .000, -.030), 0, (4, 11, 18), (.282, .215, .140)),
    'little': finger((.640, -.298, -.012), -11, (4, 11, 18), (.232, .182, .122)),
    'thumb': ray((.205, .215, .070), [(.60, .68, .36), (.76, .56, .32), (.86, .42, .28)], (.320, .225, .130)),
}
RADII = {
    'index': (.176, .174, .171, .168), 'middle': (.180, .178, .175, .171),
    'little': (.166, .164, .161, .158), 'thumb': (.208, .192, .186, .181),
}
FINGERS = ('index', 'middle', 'little')


def digit(q, name):
    p, r = DIGITS[name], RADII[name]
    d = capsule(q, p[0], p[1], r[0], r[1])
    for i in (1, 2):
        d = np.minimum(d, capsule(q, p[i], p[i + 1], r[i], r[i + 1]))
    return d


def palm(q):
    u, t, n = q
    # A soft mitt: rounded heel, broad knuckles, slightly hollow inside.
    d = ellipsoid(q, (.405, .002, -.004), (.445, .428, .246), 2.5)
    ball = ellipsoid(q, (.270, .205, .105), (.285, .215, .185), 2.1)
    heel = ellipsoid(q, (.235, -.215, .070), (.255, .195, .180), 2.1)
    d = smin(smin(d, ball, .12), heel, .12)
    return d + .030 * np.exp(-(((u - .47) / .20) ** 2 + ((t + .02) / .17) ** 2)) * step(0., .12, n)


def between(q, a, b):
    """Signed distance to the plane that parts two neighbouring fingers; positive on the side of a."""
    (p0, p1), (r0, r1) = (DIGITS[a][[0, -1]], DIGITS[b][[0, -1]])
    base, tip = (p0 + r0) / 2, (p1 + r1) / 2
    along = tip - base
    side = np.cross(np.array((0, 0, 1.)), along)
    side = side / np.linalg.norm(side) * np.sign(side @ (p0 - r0))
    return sum((q[k] - F(base[k])) * F(side[k]) for k in range(3))


def solid(q):
    d = palm(q)
    fingers = None
    for name in FINGERS:
        f = digit(q, name)
        fingers = f if fingers is None else np.minimum(fingers, f)
    # Part the fingers down to the knuckles so that each one can bend on its own.
    for a, b in zip(FINGERS, FINGERS[1:]):
        gap = length(between(q, a, b), np.maximum(F(WEB) - q[0], 0)) - .019
        fingers = smax(fingers, -gap, .03)
    d = smin(d, fingers, .060)
    # Low knuckles on the back
    for name in FINGERS:
        b = DIGITS[name][0]
        d = smin(d, sphere(q, (b[0] - .012, b[1], b[2] - .058), .152), .08)
    return smin(d, digit(q, 'thumb'), .085)


def distances(q):
    """Distance to each digit's surface, and to the palm."""
    out = {name: digit(q, name) for name in DIGITS}
    return out, palm(q)


def weights(q):
    """How much every finger bone moves each point, from the joint planes of the nearest finger."""
    d, body = distances(q)
    names = list(DIGITS)
    # Neighbouring fingers split along the plane between them; the thumb fades in more softly.
    ab, bc = (step(-.016, .016, between(q, a, b)) for a, b in zip(FINGERS, FINGERS[1:]))
    near = np.minimum(np.minimum(d['index'], d['middle']), d['little'])
    thumb = 1 / (1 + np.exp(np.clip((np.maximum(d['thumb'], -.05) - np.maximum(near, -.05)) / .034, -30, 30)))
    share = [(1 - thumb) * ab, (1 - thumb) * (1 - ab) * bc, (1 - thumb) * (1 - ab) * (1 - bc), thumb]
    out, rest = {}, 1.
    for i, name in enumerate(names):
        p = DIGITS[name]
        T = np.diff(p, axis=0)
        T /= np.linalg.norm(T, axis=1, keepdims=True)
        along = []
        for j in range(3):
            axis = T[j] if j == 0 else T[j - 1] + T[j]
            axis = axis / np.linalg.norm(axis)
            s = sum((q[k] - p[j][k]) * axis[k] for k in range(3))
            lo, hi = ((-.10, .15) if name != 'thumb' else (-.19, .19)) if j == 0 else (-.085, .085)
            along.append(step(lo, hi, s))
        if name == 'thumb':
            # The thumb's joint plane also passes through the palm, which should stay put.
            along[0] = along[0] * step(-.06, .13, body - np.maximum(d[name], -.03) + .03)
        a = share[i] * along[0]
        b = a * along[1]
        c = b * along[2]
        out[name, 1], out[name, 2], out[name, 3] = a - b, b - c, c
        rest = rest - a
    return out, rest


# ------------------------------------------------------------------ shapes of the hand
# Fingers: spread, then the bend at each joint (degrees). Thumb: where its first bone points, where its pad looks,
# then the bend at the two outer joints.
SHAPES = {
    'relaxed': dict(index=(3, 14, 26, 16), middle=(0, 22, 32, 18), little=(-4, 30, 36, 20),
                    thumb=((.74, .52, .42), (-.1, -.62, .66), 12, 12)),
    'open': dict(index=(11, -4, 5, 5), middle=(-1, -6, 5, 5), little=(-14, -3, 6, 6),
                 thumb=((.50, .82, .20), (.35, -.50, .75), 4, 6)),
    'point': dict(index=(1, -3, 3, 4), middle=(-1, 74, 98, 50), little=(-1, 80, 98, 50),
                  thumb=((.80, .34, .50), (.20, -.75, .60), 30, 30)),
    'fist': dict(index=(0, 72, 98, 52), middle=(0, 76, 98, 52), little=(0, 80, 98, 52),
                 thumb=((.62, .28, .73), (.35, -.90, .10), 40, 34)),
    'grip': dict(index=(3, 26, 92, 60), middle=(0, 30, 94, 60), little=(-4, 36, 94, 60),
                 thumb=((.62, .76, .20), (.45, -.50, .74), 14, 16)),
    'thumbs up': dict(index=(0, 74, 100, 52), middle=(0, 78, 100, 52), little=(0, 82, 100, 52),
                      thumb=((.34, .94, .10), (.12, -.15, .97), -6, -10)),
    # Worked out by props_grasp.py so that the pads touch what they hold
    'hold phone': dict(index=(2, 10, 4, 4), middle=(0, 18, 2, 16), little=(-3, 19, 2, 5), thumb=((-0.29, 0.93, 0.24), (0.65, -0.39, 0.65), 50, 48)),
    'pinch': dict(index=(2, 1, 2, 5), middle=(0, 2, 2, 4), little=(-3, 2, 2, 4), thumb=((0.66, 0.28, 0.7), (0.95, 0.17, 0.26), 15, 40)),
    'hold pole': dict(index=(2, 38, 52, 11), middle=(0, 38, 66, 2), little=(-3, 38, 41, 14), thumb=((0.38, 0.1, 0.92), (0.91, -0.16, 0.39), 10, 42)),
    'hold handle': dict(index=(2, 38, 36, 40), middle=(0, 38, 58, 11), little=(-3, 38, 23, 42), thumb=((0.49, 0.08, 0.87), (0.9, -0.18, 0.41), 4, 39)),
    'hold bottle': dict(index=(2, 31, 14, 29), middle=(0, 31, 34, 8), little=(-3, 31, 8, 24), thumb=((-0.19, 0.23, 0.96), (0.99, 0.0, 0.17), 7, 27)),
}


def blend(a, b, k):
    """The shape part of the way from a to b."""
    mix = lambda x, y: tuple(mix(i, j) if isinstance(i, tuple) else i + (j - i) * k for i, j in zip(x, y))
    a, b = (SHAPES[s] if isinstance(s, str) else s for s in (a, b))
    return {name: mix(a[name], b[name]) for name in DIGITS}


def frames(shape):
    """Direction and pad normal of every bone, in hand coordinates."""
    shape = SHAPES[shape] if isinstance(shape, str) else shape
    unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)
    out = {}
    for name in FINGERS:
        spread, *bends = shape[name]
        s, c = np.radians(spread), 0.
        out_dir = np.array((np.cos(s), np.sin(s), 0.))
        for j, b in enumerate(bends, 1):
            c += np.radians(b)
            y = np.cos(c) * out_dir + np.sin(c) * np.array((0, 0, 1.))
            pad = -np.sin(c) * out_dir + np.cos(c) * np.array((0, 0, 1.))
            out[name, j] = y, pad
    y, pad, *bends = shape['thumb']
    y = unit(y)
    pad = np.asarray(pad, float)
    pad = unit(pad - y * (pad @ y))
    out['thumb', 1] = y, pad
    c = 0.
    for j, b in enumerate(bends, 2):
        c += np.radians(b)
        out['thumb', j] = np.cos(c) * y + np.sin(c) * pad, np.cos(c) * pad - np.sin(c) * y
    return out


def rest_frames():
    out = {}
    for name in FINGERS:
        for j, d in enumerate(np.diff(DIGITS[name], axis=0), 1):
            d = d / np.linalg.norm(d)
            n = np.array((0, 0, 1.))
            pad = n - d * d[2]
            out[name, j] = d, pad / np.linalg.norm(pad)
    for j, d in enumerate(np.diff(DIGITS['thumb'], axis=0), 1):
        d = d / np.linalg.norm(d)
        pad = np.array((-.1, -.62, .66))
        pad = pad - d * (pad @ d)
        out['thumb', j] = d, pad / np.linalg.norm(pad)
    return out
