"""Small signed-distance sculpting kit: shapes are functions of a point grid, blended like clay and meshed with OpenVDB."""
import numpy as np
import openvdb as vdb

F = np.float32


def length(*a):
    s = 0
    for v in a:
        s = s + v * v
    return np.sqrt(s)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * F(0.25)


def smax(a, b, k):
    return -smin(-a, -b, k)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ellipsoid(P, c, r, n=2.0):
    q = [np.abs(P[i] - c[i]) / r[i] for i in range(3)]
    if n == 2.0:
        f = length(*q)
    else:
        f = (q[0] ** n + q[1] ** n + q[2] ** n) ** (1 / n)
    return (f - 1) * min(r)


def sphere(P, c, r):
    return length(P[0] - c[0], P[1] - c[1], P[2] - c[2]) - r


def capsule(P, a, b, ra, rb=None):
    """Round cone between two points; the radius runs from ra to rb."""
    rb = ra if rb is None else rb
    a, b = np.asarray(a, F), np.asarray(b, F)
    d = b - a
    t = np.clip(sum((P[i] - a[i]) * d[i] for i in range(3)) / float(d @ d), 0, 1)
    return length(*[P[i] - a[i] - t * d[i] for i in range(3)]) - (ra + (rb - ra) * t)


def chain(P, pts, rs, k=0.06):
    d = capsule(P, pts[0], pts[1], rs[0], rs[1])
    for i in range(1, len(pts) - 1):
        d = smin(d, capsule(P, pts[i], pts[i + 1], rs[i], rs[i + 1]), k)
    return d


def box(P, c, h, r):
    """Rounded box: centre, half sizes, corner radius."""
    q = [np.abs(P[i] - c[i]) - (h[i] - r) for i in range(3)]
    out = length(*[np.maximum(v, 0) for v in q])
    return out + np.minimum(np.maximum(q[0], np.maximum(q[1], q[2])), 0) - r


def superellipse(x, y, rx, ry, n):
    return ((np.abs(x) / rx) ** n + (np.abs(y) / ry) ** n) ** (1 / n)


def column(P, zs, rxs, rys, n=2.4, k=0.25, cy=None):
    """A soft vertical body whose cross-section is interpolated over height."""
    x, y, z = P
    zz = np.asarray(z, F)
    rx, ry = smooth_interp(zz, zs, rxs), smooth_interp(zz, zs, rys)
    yy = y - (smooth_interp(zz, zs, cy) if cy is not None else 0)
    d = (superellipse(x, yy, rx, ry, n) - 1) * np.minimum(rx, ry)
    return smax(d, np.maximum(zs[0] - z, z - zs[-1]), k)


def smooth_interp(z, zs, vs):
    """Catmull-Rom through the given profile, so silhouettes have no corners."""
    zs, vs = np.asarray(zs, np.float64), np.asarray(vs, np.float64)
    m = np.gradient(vs, zs)
    zc = np.clip(z, zs[0], zs[-1])
    i = np.clip(np.searchsorted(zs, zc) - 1, 0, len(zs) - 2)
    h = zs[i + 1] - zs[i]
    t = (zc - zs[i]) / h
    return ((2 * t**3 - 3 * t**2 + 1) * vs[i] + (t**3 - 2 * t**2 + t) * h * m[i] + (-2 * t**3 + 3 * t**2) * vs[i + 1] + (t**3 - t**2) * h * m[i + 1]).astype(F)


def to_local(P, o, axes):
    """Point grid in the frame with origin o and the given unit axes."""
    q = [P[i] - F(o[i]) for i in range(3)]
    return [sum(q[i] * F(ax[i]) for i in range(3)) for ax in axes]


def groove(d, dist, width, depth):
    """Press a soft line into a surface where dist is close to zero."""
    return d + depth * np.exp(-((dist / width) ** 2))


def mesh(fn, lo, hi, voxel):
    """Sample fn on a grid and return (vertices, quads) of its zero surface, facing outwards."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.ceil((hi - lo) / voxel).astype(int) + 1
    P = np.meshgrid(*[(lo[i] + voxel * np.arange(n[i])).astype(F) for i in range(3)], indexing="ij", sparse=True)
    d = np.ascontiguousarray(np.broadcast_to(fn(P), tuple(n)).astype(F))
    # A closed border keeps every part watertight.
    for ax in range(3):
        for e in (0, -1):
            s = [slice(None)] * 3
            s[ax] = e
            d[tuple(s)] = np.maximum(d[tuple(s)], voxel)
    g = vdb.FloatGrid(1.0)
    g.copyFromArray(np.clip(d, -4 * voxel, 4 * voxel))
    v, q = g.convertToQuads(0.0)
    v = np.asarray(v, float) * voxel + lo
    q = np.asarray(q, int)
    a, b, c, e = (v[q[:, i]] for i in range(4))
    # Orient by signed volume about the centre.
    m = v.mean(0)
    vol = np.einsum("ij,ij->i", (a + b + c + e) / 4 - m, np.cross(c - a, e - b)).sum()
    return v, (q if vol > 0 else q[:, ::-1])
