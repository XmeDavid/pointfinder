"""Works out hand shapes that really touch what they hold, for hand.SHAPES. Runs without Blender:

uv run --with numpy python3 scripts/props_grasp.py [name ...]

Each finger closes joint by joint until it meets the object; the thumb searches for a pose with its pad on it.
Everything is in hand coordinates (u to the fingertips, t to the thumb, n out of the palm).
"""
import sys, types
from multiprocessing import Pool
import numpy as np
sys.modules['openvdb'] = types.ModuleType('openvdb')
import hand
from props_holds import HOLDS, frame
from sdf import box, capsule, length

S = float(hand.SIZE)
W = np.linspace(.12, 1, 7)
press = -.012                                        # skin gives a little


def chain(name, dirs):
    """Points along the finger's bones and their radii."""
    p, r = hand.DIGITS[name][0], hand.RADII[name]
    L = np.linalg.norm(np.diff(hand.DIGITS[name], axis=0), axis=1)
    pts, rad = [], []
    for j in range(3):
        q = p + dirs[j] * L[j]
        pts.append(p + (q - p) * W[:, None])
        rad.append(r[j] + (r[j + 1] - r[j]) * W)
        p = q
    return np.vstack(pts), np.concatenate(rad)


def gap(name, dirs, solid):
    p, r = chain(name, dirs)
    return solid(p) - r


def finger(name, spread, start, most, solid):
    bends = list(start)
    dirs = lambda: [hand.frames({**hand.SHAPES['relaxed'], name: (spread, *bends)})[name, j][0] for j in (1, 2, 3)]
    for j in range(3):
        while bends[j] < most[j]:
            bends[j] += 1.5
            if gap(name, dirs(), solid)[7 * j if j else 0:].min() < press:
                bends[j] -= 1.5
                break
    return (spread, *[round(b) for b in bends]), gap(name, dirs(), solid)


def thumb(solid, target, rng):
    """Search the thumb's direction, roll and bends for a pad resting at the target."""
    def cost(v):
        y, pad = v[:3] / np.linalg.norm(v[:3]), v[3:6]
        shape = {**hand.SHAPES['relaxed'], 'thumb': (tuple(y), tuple(pad), v[6], v[7])}
        fr = hand.frames(shape)
        dirs = [fr['thumb', j][0] for j in (1, 2, 3)]
        p, r = chain('thumb', dirs)
        g = solid(p) - r
        q = np.minimum(g[3:] - press, 0)
        # Keep out of the palm and the index finger's root
        rest = np.array((.62, .62, .36))
        out = 60 * (q ** 2).sum() + 6 * (g[-4:].min() - press) ** 2 + .30 * ((p[-1] - target) ** 2).sum()
        out += .03 * ((y - rest / np.linalg.norm(rest)) ** 2).sum() + 1.5e-5 * (np.minimum(v[6:] - 4, 0) ** 2 + np.maximum(v[6:] - 48, 0) ** 2).sum() * 10
        # The pad should face the object
        e = .02
        n = np.array([solid((p[-1] + d)[None])[0] - solid((p[-1] - d)[None])[0] for d in np.eye(3) * e]) / (2 * e)
        return out + .02 * (1 + fr['thumb', 3][1] @ n), g
    best = np.array((.62, .62, .36, -.1, -.62, .66, 20, 20.))
    c, g = cost(best)
    for k in range(2500):
        s = .45 * (1 - k / 2500) ** 2 + .01
        v = best + rng.normal(size=8) * s * np.array((.5, .5, .5, .5, .5, .5, 25, 25))
        d, h = cost(v)
        if d < c:
            best, c, g = v, d, h
    y, pad = best[:3] / np.linalg.norm(best[:3]), best[3:6] / np.linalg.norm(best[3:6])
    rounded = lambda v: tuple(round(float(k), 2) for k in v)
    return (rounded(y), rounded(pad), round(best[6]), round(best[7])), g, c


def solve(name):
    h = HOLDS[name]
    X, Y, Z = frame(h, 1)
    at = np.array(h['at'], float)

    def solid(p):
        q = (p - at) * S
        P = [(q @ a).astype(np.float32) for a in (X, Y, Z)]
        return np.asarray(h['solid'](P), float) / S
    out, note = {}, []
    for f, spread in zip(hand.FINGERS, h.get('spread', (2, 0, -3))):
        out[f], g = finger(f, spread, h.get('start', (-8, 2, 2)), h.get('most', (95, 105, 70)), solid)
        note.append(f'{f} {g.min():+.3f}, tip {g[-3:].min():+.3f}')
    out['thumb'], g, c = thumb(solid, np.array(h['thumb'], float), np.random.default_rng(4))
    note.append(f'thumb {g[3:].min():+.3f}, tip {g[-4:].min():+.3f}, cost {c:.4f}')
    # How far the object sinks into the palm
    rng = np.random.default_rng(1)
    p = rng.uniform((-.1, -.6, -.1), (.8, .6, .8), (60000, 3))
    P = [p[:, k].astype(np.float32) for k in range(3)]
    deep = np.maximum(hand.palm(P), solid(p)).min()
    body = ', '.join(f'{k}={v}' for k, v in out.items())
    return (f"    '{h['shape']}': dict({body}),\n        # {'; '.join(note)}; palm {deep:+.3f}")


if __name__ == '__main__':
    with Pool(4) as pool:
        print(*pool.map(solve, sys.argv[1:] or list(HOLDS)), sep='\n')
