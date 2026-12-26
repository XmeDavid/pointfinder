"""The PointFinder mascot, sculpted part by part.

Units: 1 = one tenth of a character's height roughly; z up, the character faces -y and its left is +x.
Everything is in the rest pose: arms 25 degrees below horizontal, legs straight.
"""
import numpy as np
import hand
from sdf import *

ARM_DOWN = np.radians(25)
# Joints of the rest pose (character's left side; the right side mirrors x).
J = dict(
    hips=(0, 0, 4.15), spine=(0, 0, 4.7), chest=(0, 0, 5.6), neck=(0, 0, 6.60), head=(0, 0, 6.85), head_top=(0, 0, 9.9),
    clav=(0.35, 0, 6.3), shoulder=(1.02, 0, 6.12),
    hip=(0.62, 0, 3.95), knee=(0.70, -0.04, 2.55), ankle=(0.72, 0.05, 0.95), toe=(0.72, -0.95, 0.35),
)
ARM = np.array((np.cos(ARM_DOWN), 0, -np.sin(ARM_DOWN)))                      # along the arm, shoulder to hand
THUMB = np.array((0, -1.0, 0))                    # thumb side points forwards
PALM = np.array((-np.sin(ARM_DOWN), 0, -np.cos(ARM_DOWN)))                    # palm looks at the body
UPPER, FORE = 1.155, 1.045
SH = np.array(J['shoulder'])
J['elbow'] = tuple(SH + ARM * UPPER)
J['wrist'] = tuple(SH + ARM * (UPPER + FORE))
J['knuckle'] = tuple(SH + ARM * (UPPER + FORE + 0.55))
J['tip'] = tuple(SH + ARM * (UPPER + FORE + 1.1))


# ------------------------------------------------------------------ head
NECK = 0.563, 0.54


def head(P):
    x, y, z = P
    # Wide soft cheeks below, a rounder skull above.
    d = smin(ellipsoid(P, (0, 0.02, 7.98), (1.56, 1.46, 1.10), 2.25), ellipsoid(P, (0, 0.10, 8.65), (1.50, 1.48, 1.42), 2.1), 0.55)
    return d


def ear(P):
    d = ellipsoid(P, (1.56, 0.08, 7.80), (0.29, 0.35, 0.39))
    # Shallow bowl opening outwards and forwards.
    bowl = ellipsoid(P, (1.80, -0.10, 7.81), (0.19, 0.22, 0.25))
    return smax(d, -bowl, 0.10)


def skin_head(P):
    x = np.abs(P[0])
    Q = [x, P[1], P[2]]
    d = smin(head(P), ear(Q), 0.03)
    neck = capsule(P, (0, 0.05, 6.2), (0, 0.05, 7.2), *NECK)
    return smin(d, neck, 0.12)


def surface_point(az, z, off):
    """A point on the skull at an azimuth and height."""
    a = np.radians(az)
    dx, dy = np.sin(a), -np.cos(a)
    lo, hi = 0.0, 3.0
    for _ in range(30):
        m = (lo + hi) / 2
        if float(head([np.array([dx * m], F), np.array([dy * m], F), np.array([z], F)])[0]) < 0:
            lo = m
        else:
            hi = m
    r = lo + off
    return np.array((dx * r, dy * r, z))


def hair_cap(P):
    # Short hair beneath the swept locks, cut out around the ears.
    x, y, z = P
    az = np.abs(np.degrees(np.arctan2(x, -y)))
    low = 8.90 - .25 * step(27, 52, az) - .34 * step(49, 63, az) - 1.01 * step(96, 118, az)
    side = smax(head(P) - .13, low - z, .108)
    return smax(side, crown_level(P) - .04, .07)


# ------------------------------------------------------------------ cap
CAP_C = (0, 0.13, 8.86)
TILT = 0.19                                        # the cap sits higher at the front


def cap_frame(P):
    c, s = np.cos(TILT), np.sin(TILT)
    x, y, z = P[0] - F(CAP_C[0]), P[1] - F(CAP_C[1]), P[2] - F(CAP_C[2])
    return [x, F(c) * y - F(s) * z, F(s) * y + F(c) * z]


def cap_local_to_world(v):
    c, s = np.cos(TILT), np.sin(TILT)
    v = np.asarray(v, float)
    x, y, z = v[..., 0], v[..., 1], v[..., 2]
    return np.stack([x + CAP_C[0], c * y + s * z + CAP_C[1], -s * y + c * z + CAP_C[2]], -1)


def arch(x):
    """The cap's edge rises over the forehead; the brim follows the same curve."""
    return 0.41 - 0.225 * x * x


def rim_line(x, y):
    a = arch(x)
    return smax(a, np.zeros_like(a), 0.12) * step(-0.05, -0.80, y)


def crown_level(P):
    """Height above the cap's edge: positive inside the crown's height range."""
    x, y, z = cap_frame(P)
    return z - rim_line(x, y) - 0.04


CROWN_R = (1.71, 1.80, 1.93)


def crown_solid(q, grow=0.0):
    x, y, z = q
    # Boxier than a ball: a tall front panel and a full top.
    h = np.maximum(z, 0)
    f = (np.abs(x / (CROWN_R[0] + grow)) ** 2.3 + np.abs(y / (CROWN_R[1] + grow)) ** 2.3 + (h / (CROWN_R[2] + grow)) ** 2.45) ** (1 / 2.37)
    return (f - 1) * F(1.70)


SEAMS = (0, -58, 58, -119, 119, 180)                  # degrees from the front


def crown(P):
    q = cap_frame(P)
    x, y, z = q
    d = crown_solid(q)
    az = np.degrees(np.arctan2(x, -y))
    r = length(x, y)
    for s in SEAMS:
        t = np.radians((az - s + 180) % 360 - 180) * r
        near = step(0.10, 0.35, r) * (np.abs(t) < 1)
        # A taped seam: two padded rows with the join between them
        d = d - 0.014 * near * step(0.16, 0.10, np.abs(t))
        d = groove(d, t, 0.020, 0.034 * near)
    inner = crown_solid(q, -0.10)
    d = smax(d, -inner, 0.03)
    up = z - rim_line(x, y)
    d = groove(d, up - 0.20, 0.018, 0.012)
    d = smax(d, -up, 0.05)
    d = smin(d, length(crown_solid(q) + 0.035, up - 0.02) - 0.045, 0.02)
    # Button on top
    return smin(d, ellipsoid(q, (0, 0, CROWN_R[2] + 0.02), (0.25, 0.25, 0.15), 2.4), 0.012)


def brim_height(x, y):
    """The brim's middle surface in the cap frame: arched across, dipping to the front."""
    out = np.maximum(-y - 1.35, 0)
    return arch(x) + 0.015 - 0.096 * out - 0.06 * out * out


def brim_plan(x, y):
    return (superellipse(x, y + 1.02, 1.62, 2.06, 2.3) - 1) * F(1.6)


def brim(P):
    x, y, z = cap_frame(P)
    e = brim_plan(x, y)
    h = np.abs(z - brim_height(x, y)) * F(0.88) - 0.017
    d = length(np.maximum(e + 0.06, 0), np.maximum(h, 0)) + np.minimum(np.maximum(e + 0.06, h), 0) - 0.055
    # Binding around the edge
    d = groove(d, e + 0.115, 0.016, 0.014)
    # Only outside the crown
    return smax(d, -crown_solid([x, y, np.maximum(z, 0)], -0.05), 0.02)


# ------------------------------------------------------------------ shirt
T_Z = (4.15, 4.75, 5.2, 5.7, 6.1, 6.4, 6.62, 6.80)
T_X = (1.145, 1.234, 1.185, 1.22, 1.20, 1.043, 0.735, 0.50)
T_Y = (0.84, .94, .90, .95, .91, .82, .68, .52)


def torso(P):
    return column(P, T_Z, T_X, T_Y, 2.3, 0.12)


def cloth_tension(P):
    """Tapered compressions at the tuck, and diagonal tension under the pack."""
    x, y, z = P
    def fold(x0, z0, slope, length, w, depth, arc=0.):
        t = (x - x0) / length
        u = (z - z0 - slope*(x-x0) + arc*t*t) / w
        return depth * np.exp(-t**4) * (.95*np.exp(-u*u) - .70*np.exp(-.56*(u - 1.71)**2))
    d = (fold(-.62, 4.806, -.32, .51, .051, .047, .035)
         + fold(.696, 4.806, .46, .44, .048, .044, -.015)
         + fold(.31, 4.707, .20, .46, .035, .03, -.014)
         + fold(-.047, 4.70, -.57, .17, .053, .046)
         + fold(-.953, 5.401, -.66, .45, .063, .04, .06)
         + fold(.88, 5.478, .77, .54, .074, .034, -.060)
         + fold(.83, 5.201, .50, .38, .047, .02))
    return .72*d*step(-.12,-.52,y)


def crease(d, P, a, b, w, depth):
    """Press a soft fold with a small raised lip next to it."""
    r = capsule(P, a, b, 0.0)
    return d + depth * np.exp(-((r / w) ** 2)) - 0.45 * depth * np.exp(-(((r - 2.0 * w) / w) ** 2))


SLEEVE = 0.916                                      # along the arm from the shoulder joint


def sleeve_axis(P):
    q = to_local(P, SH, (ARM, THUMB, PALM))
    return q[0], length(q[1], q[2])


def sleeve_radius(u):
    return .553 - .026 * step(.15, .61, u) + .023 * step(.65, SLEEVE, u)


def shirt_solid(P):
    Q = [np.abs(P[0]), P[1], P[2]]
    u, r = sleeve_axis(Q)
    rad = sleeve_radius(u)
    sl = smax(r - rad, np.maximum(u - SLEEVE, -0.75 - u), 0.10)
    return smin(torso(P), sl, 0.22)


def shirt(P):
    Q = [np.abs(P[0]), P[1], P[2]]
    d = shirt_solid(P) + cloth_tension(P)
    u, r = sleeve_axis(Q)
    # Diagonal gathers lead from the armpit to the hem.
    pull = (u - .33 + .53 * (P[2]-6.12))
    d += (.028 * np.exp(-(pull/.055)**2) - .017 * np.exp(-((pull-.12)/.095)**2)) * step(-.21,-.47,P[1])*step(.76,.42,u)*step(.05,.26,u)
    # Hem stitch line, then the open cuff around the arm
    d = groove(d, u - (SLEEVE - 0.133), 0.016, 0.013 * step(0.2, 0.5, r))
    d = smax(d, -smax(r - 0.472, 0.42 - u, 0.05), 0.05)
    # Neck opening: cut along the neckline and hollowed so the cloth has an edge
    h = neckline(P)
    d = smax(d, h, 0.03)
    return smax(d, -smax(torso(P) + 0.07, -0.30 - h, 0.03), 0.03)


def neckline(P):
    """Height above the neckline: a shallow scoop, lower at the front."""
    return (P[2] - (6.775 + 0.439 * P[1])) * F(0.91)


def collar(P):
    d, h = torso(P), neckline(P) + 0.035
    # Fine ribbing that fades out before the seam
    a = np.arctan2(P[0], -P[1])
    rib = 0.002 * np.cos(a * 82) * step(-0.065, -0.02, h)
    return smax(length(np.maximum(np.abs(d + 0.020) - 0.018, 0), np.maximum(np.abs(h) - 0.052, 0)) - 0.030 + rib, d - 0.024, 0.02)


# ------------------------------------------------------------------ arms and hands
def arm_radius(u):
    # Full above the elbow, narrowing into the wrist
    return smooth_interp(np.asarray(u, F), (0, 0.6, UPPER, 1.55, UPPER + FORE - 0.12, 2.6), (0.409, 0.417, 0.384, 0.394, 0.304, 0.296))


def on_hand(P):
    """Hand coordinates of points on the left arm at rest."""
    u, t, n = to_local(P, SH, (ARM, THUMB, PALM))
    return [(u - F(UPPER + FORE)) / hand.SIZE, t / hand.SIZE, n / hand.SIZE]


def off_hand(q):
    """The resting position of a point given in hand coordinates."""
    u, t, n = np.asarray(q, float) * float(hand.SIZE)
    return SH + ARM * (UPPER + FORE + u) + THUMB * t + PALM * n


def arm(P):
    u, t, n = to_local(P, SH, (ARM, THUMB, PALM))
    d = smax(length(t, n) - arm_radius(u), np.maximum(-0.25 - u, u - (UPPER + FORE + 0.14)), 0.30)
    return smin(d, hand.solid(on_hand(P)) * hand.SIZE, .115)


# ------------------------------------------------------------------ trousers, belt
P_Z = (3.58, 3.72, 3.95, 4.25, 4.62, 5.3)
P_X = (1.24, 1.26, 1.27, 1.236, 1.168, 1.158)
P_Y = (0.71, 0.75, 0.82, 0.89, 0.9, 0.89)
LEG_Z = (1.28, 1.6, 2.0, 2.55, 3.2, 3.9)
LEG_R = (0.6, .59, .602, .597, .653, .65)
LEG_X = (0.726, 0.723, 0.70, 0.66, 0.62, 0.596)
LEG_Y = (0, 0, 0, 0, 0, 0)
HEM = 1.42                                         # where the trouser legs end


LEG_CREASES = [
    ((0.16, -0.88, 3.66), (0.52, -0.98, 3.84), 0.055, 0.018), ((0.14, -0.72, 3.40), (0.50, -0.76, 3.36), 0.055, 0.016),
    ((1.36, -0.40, 2.40), (1.05, -0.66, 2.30), 0.060, 0.018), ((0.10, -0.40, 2.50), (0.36, -0.70, 2.38), 0.060, 0.018),
    ((0.50, -0.74, 1.90), (0.92, -0.72, 1.95), 0.055, 0.020), ((1.40, -0.20, 1.98), (1.20, -0.56, 2.08), 0.055, 0.018),
]


def leg_d(Q):
    x, y, z = Q
    cx = smooth_interp(np.asarray(z, F), LEG_Z, LEG_X)
    y = y - smooth_interp(np.asarray(z, F), LEG_Z, LEG_Y)
    return superellipse(x - cx, y, 1, 1, 2.15) - smooth_interp(np.asarray(z, F), LEG_Z, LEG_R), cx


def trousers_solid(P):
    Q = [np.abs(P[0]), P[1], P[2]]
    r, _ = leg_d(Q)
    leg = smax(r, np.maximum(HEM - P[2], P[2] - 4.1), 0.10)
    pelvis = column(P, P_Z, P_X, P_Y, 2.35, 0.40)
    # The centre crease stays readable between the legs
    leg = smax(leg, -P[0] * np.sign(P[0]) + 0.012, 0.05)
    return smin(leg, pelvis, 0.22)


def trousers(P):
    x, y, z = P
    d = trousers_solid(P)
    ax = np.abs(x)
    for a, b, w, h in LEG_CREASES:
        d = crease(d, [ax, y, z], a, b, w, h)
    # Compressions at the knee and above the turned-up hem.
    seam = z - (HEM + .437) + .155 * (x-.47) * np.sign(x)
    knee = z - 2.45 + .37 * (ax-.67)
    d += (.034 * np.exp(-(seam/.056)**2) - .022*np.exp(-((seam-.094)/.081)**2)
          + .038*np.exp(-(knee/.073)**2)*step(.58,1.04,ax)) * step(.08, -.52, y)
    d = smax(d, z - 4.503, 0.05)
    # Side seams, fly, front pocket openings
    d = groove(d, np.where(ax > 0.9, y - 0.03, 9), 0.022, 0.022 * step(1.7, 1.9, z))
    d = groove(d, np.where(y < 0, x, 9), 0.022, 0.030 * step(3.1, 3.4, z))
    fly = np.where((y < 0) & (z > 3.45), np.abs(x - 0.24 * step(3.42, 3.75, z)), 9)
    d = groove(d, fly, 0.018, 0.016)
    pocket = np.where((y < 0.2) & (ax > 0.5), length((ax - 1.45) / 0.72, (z - 4.45) / 0.62) - 1, 9) * F(0.65)
    d = groove(d, pocket, 0.022, 0.030)
    # Open bottom around the boot
    r, _ = leg_d([ax, y, z])
    return smax(d, -smax(r + 0.12, z - (HEM + 0.58), 0.05), 0.04)


def cuff(P):
    x, y, z = P
    r, _ = leg_d([x, y, z])
    d = length(np.maximum(np.abs(r - 0.015) - 0.027, 0), np.maximum(np.abs(z - (HEM + 0.15) + .052*(x-.72)) - 0.105, 0)) - 0.064
    return d


POCKET_AZ, POCKET_R = np.radians(24), 0.80         # the pocket sits a little towards the front


def pocket_v(x, y):
    """Distance around the thigh from the pocket's middle line."""
    a = np.arctan2(-y, x - F(0.69)) - F(POCKET_AZ)
    return ((a + np.pi) % (2 * np.pi) - np.pi) * F(POCKET_R)


def cargo(P):
    """Pocket with bellows and a flap, wrapped around the outside of the thigh."""
    x, y, z = P
    s = trousers_solid(P)
    v, w = pocket_v(x, y), z - 2.98

    def patch(cz, hy, hz, thick, r):
        a = length(np.maximum(np.abs(v) - (hy - r), 0), np.maximum(np.abs(w - cz) - (hz - r), 0)) - r
        return smax(np.maximum(a, 0.45 - x), s - thick, 0.075), a
    bag, a = patch(-0.14, 0.41, 0.50, 0.125, 0.12)
    bag = groove(bag, a + 0.065, 0.018, 0.018)
    bag = groove(bag, np.where(s > 0.03, v, 9), 0.030, 0.022)
    flap, b = patch(0.30, 0.44, 0.20, 0.195, 0.12)
    flap = groove(flap, b + 0.055, 0.016, 0.016)
    return smin(bag, flap, 0.02)


def belt(P):
    d = trousers_solid(P)
    z = P[2]
    band = length(np.maximum(np.abs(d - 0.03) - 0.035, 0), np.maximum(np.abs(z - 4.40) - 0.125, 0)) - 0.03
    return band


LOOPS = (-38, 38, -100, 100, 180)


def loops(P):
    x, y, z = P
    d = trousers_solid(P)
    out = None
    for az in LOOPS:
        a = np.arctan2(x * F(0.8), -y)
        dl = ((a - np.radians(az) + np.pi) % (2 * np.pi) - np.pi) * length(x, y)
        g = length(np.maximum(np.abs(d - 0.085) - 0.02, 0), np.maximum(np.abs(dl) - 0.055, 0), np.maximum(np.abs(z - 4.40) - 0.20, 0)) - 0.035
        out = g if out is None else np.minimum(out, g)
    return out


def buckle(P):
    x, y, z = P
    d = trousers_solid(P)
    e = [x - 0.02, z - 4.40]
    o = length(np.maximum(np.abs(e[0]) - 0.185, 0), np.maximum(np.abs(e[1]) - 0.145, 0)) - 0.065
    i = length(np.maximum(np.abs(e[0]) - 0.13, 0), np.maximum(np.abs(e[1]) - 0.09, 0)) - 0.045
    ring = smax(smax(o, -i, 0.03), np.abs(d - 0.115) - 0.045, 0.04)
    pin = length(np.maximum(np.abs(x + 0.09) - 0.11, 0), z - 4.40, d - 0.13) - 0.032
    return np.where(y < 0, np.minimum(ring, pin), 1)


# ------------------------------------------------------------------ boots
BOOT_C = (0.72, -0.28)


def boot_plan(x, y, grow=0.0):
    """Footprint: a broad rounded toe, a narrower heel. The toe turns out slightly."""
    X, Y = x - F(BOOT_C[0]), y - F(BOOT_C[1])
    hw = 0.60 + 0.085 * step(0.5, -0.6, Y) + grow
    return (((np.abs(X) / hw) ** 2.5 + (np.abs(Y) / (1.02 + grow)) ** 2.6) ** (1 / 2.55) - 1) * F(0.62)


def upper_boot(P):
    x, y, z = P
    X = x - F(BOOT_C[0])
    toe = ellipsoid(P, (0.72, -0.66, 0.495), (0.648, 0.668, 0.509), 2.46)
    heel = ellipsoid(P, (0.72, 0.28, 0.62), (0.56, 0.52, 0.75), 2.2)
    mid = ellipsoid(P, (0.72, -0.20, 0.62), (0.566, 0.75, 0.51), 2.2)
    shaft = smax(length(X, y - 0.10) - 0.517, np.maximum(0.5 - z, z - 1.59), 0.08)
    d = smin(smin(toe, mid, 0.26), smin(heel, shaft, 0.32), 0.27)
    d = groove(d, y - .30 + .46*(z-.65), .016, .012)
    return smax(d, 0.30 - z, 0.05)


def sole(P):
    x, y, z = P
    p = boot_plan(x, y, 0.09)
    top = 0.329
    d = length(np.maximum(p + 0.06, 0), np.maximum(np.abs(z - top / 2) - top / 2 + 0.06, 0)) - 0.06
    d = np.maximum(d, np.maximum(p, np.abs(z - top / 2) - top / 2))
    X, Y = x - F(BOOT_C[0]), y - F(BOOT_C[1])
    for yy in (-0.74, -0.445, -0.15, 0.57, .83):
        cut = np.maximum(np.maximum(np.abs(Y - yy + .07*X) - 0.033, z - 0.137), 0.46 - np.abs(X))
        d = smax(d, -cut, 0.04)
    for xx in (-0.36, -0.12, 0.12, 0.36):
        cut = np.maximum(np.maximum(np.abs(X - xx) - 0.030, z - 0.134), 0.84 - np.abs(Y))
        d = smax(d, -cut, 0.04)
    arch = np.maximum(np.abs(Y - 0.22) - 0.14, z - 0.15)
    return smax(d, -arch, 0.05)


def welt(P):
    x, y, z = P
    d = boot_plan(x, y, .069)
    return smax(d, np.abs(z-.357)-.063, .045)


def toe_cap(P):
    x, y, z = P
    d = upper_boot(P)
    edge = z - .534 - .275 * step(-.45,-1.31,y)
    return smax(smax(d-.026, edge, .026), .37-z, .02)


def tongue(P):
    x, y, z = P
    w = np.abs(x-.72) - (.304 - .044*step(.92,1.38,z))
    bounds = np.maximum(np.maximum(.90-z, z-1.485), np.maximum(y+.08, -.008-y-z))
    return smax(upper_boot(P)-.025, smax(w, bounds, .14), .032)


def facing(P):
    x, y, z = P
    w = np.abs(np.abs(x-.72) - (.302-.044*step(.92,1.38,z))) - .119
    bounds = np.maximum(np.maximum(.838-z, z-1.492), np.maximum(y+.08, -.103-y-z))
    return smax(upper_boot(P)-.049, smax(w, bounds, .14), .052)


def boot_surface(x, along, lift):
    """Cast down and back onto the instep, where constant-Z projection fails."""
    lo, hi = np.full_like(x, -.1), np.full_like(x, 2.)
    for _ in range(20):
        m = (lo+hi)/2
        d = upper_boot([x.astype(F), (along-m).astype(F), m.astype(F)])
        lo, hi = np.where(d<0, m,lo), np.where(d<0, hi,m)
    return np.stack((x, along-lo-.58*lift, lo+.81*lift), 1)


def laces():
    """An underbar and two crossed pairs. Alternate heights where they cross."""
    rows = [(.031, .303), (.367, .290), (.815, .26)]
    t = np.linspace(0,1,38)
    paths, holes = [], []
    for i, (start, w) in enumerate(rows):
        holes.extend(boot_surface(np.asarray([.72-w,.72+w]), start, .060))
        for sign in ((1,-1) if i else (1,)):
            end, w2 = rows[max(0, i-1)]
            lift = .075 + np.sin(np.pi*t)**2 * (.116 if sign==1 and i else .007)
            x = .72 + sign * (w - t*(w+w2))
            paths.append(boot_surface(x, start + t*(end-start), lift))
    return paths, np.asarray(holes)


# ------------------------------------------------------------------ backpack
def pack_body(P):
    x, y, z = P
    d = box(P, (0, 1.74, 5.12), (1.46, 0.64, 1.36), 0.46)
    d = groove(d, y - 1.52, 0.030, 0.035)
    d = groove(d, np.where(y > 1.5, np.abs(z - 5.84), 9), 0.035, 0.04)
    lid = box(P, (0, 1.80, 6.16), (1.44, 0.66, 0.38), 0.32)
    lid = groove(lid, z - 5.98, 0.022, 0.025)
    return smin(d, lid, 0.04)


def pack_pockets(P):
    x, y, z = P
    ax = np.abs(x)
    side = box([ax, y, z], (1.62, 1.66, 4.78), (0.36, 0.50, 0.84), 0.26)
    side = groove(side, z - 5.24, 0.03, 0.05)
    side = groove(side, np.where(z < 5.24, np.abs(y - 1.66) - 0.30, 9), 0.024, 0.024)
    # Compression strap over the side pocket
    band = smax(side - 0.035, np.maximum(np.abs(y - 1.66) - 0.13, np.abs(z - 4.95) - 0.55), 0.03)
    side = np.minimum(side, band)
    front = box(P, (0, 2.34, 5.0), (0.90, 0.28, 0.80), 0.22)
    flap = box(P, (0, 2.38, 5.54), (0.94, 0.30, 0.30), 0.18)
    return np.minimum(side, smin(front, flap, 0.03))


def bedroll(P):
    x, y, z = P
    ry, rz = y - 1.62, z - 6.86
    r = length(ry, rz)
    d = smax(r - 0.43, np.abs(x) - 1.64, 0.14)
    # The rolled spiral on both ends
    a = np.arctan2(rz, ry)
    turn = (r / 0.165 - a / (2 * np.pi)) % 1
    ends = step(1.40, 1.54, np.abs(x)) * step(0.42, 0.36, r)
    d = d + 0.085 * np.exp(-((np.minimum(turn, 1 - turn) * 0.165 / 0.030) ** 2)) * ends
    for c in (-1.0, 1.0):
        d = smin(d, smax(r - 0.475, np.abs(x - c) - 0.12, 0.04), 0.015)
    return d


def strap_line(z):
    """How far from the centre the shoulder strap runs at each height."""
    return smooth_interp(np.asarray(z, F), (4.6, 5.0, 5.5, 6.0, 6.4, 7.0), (1.20, 1.072, .99, .953, .935, .922))


def shoulder_strap(P):
    """Padded strap that hugs the shirt from the back, over the shoulder and down the chest."""
    x, y, z = P
    k = step(5.75, 6.35, z)
    d = torso(P) * (1 - k) + shirt_solid(P) * k
    xc = strap_line(z)
    w = np.abs(x - xc) - 0.236
    shell = np.maximum(np.abs(d - 0.085) - 0.050, 0)
    s = length(shell, np.maximum(w + 0.05, 0), np.maximum(5.12 - z, 0)) - 0.052
    s = np.maximum(s, y - 1.35)
    # Padded middle between two flat edges
    s = s - 0.030 * step(0.17, 0.10, np.abs(x - xc)) * step(0.09, 0.13, d)
    return groove(s, np.abs(x - xc) - 0.165, 0.016, 0.014 * step(0.09, 0.13, d))


def body_shell(P):
    """Shirt and waistband together, so straps ride over the belt."""
    x, y, z = P
    return smin(torso(P), trousers_solid(P) - 0.085, 0.30)


def web_line(z):
    """Angle from the front (degrees) of the adjuster strap at each height: down the side, then round to the pack."""
    return smooth_interp(np.asarray(z, F), (4.06, 4.20, 4.42, 4.70, 5.05, 5.45), (165, 132, 98, 73, 56, 46))


def webbing(P):
    """Flat adjuster strap from the padded end, over the hip, to the foot of the pack."""
    x, y, z = P
    d = body_shell(P)
    zc = np.clip(np.asarray(z, F), 4.06, 5.45)
    R = F(np.radians(1) * 1.15)
    slope = (web_line(zc + 0.02) - web_line(zc - 0.02)) / 0.04 * R
    w = np.abs(np.degrees(np.arctan2(x, -y)) - web_line(zc)) * R / np.sqrt(1 + slope * slope) - 0.150
    w = np.maximum(w, np.maximum(np.abs(z - zc) - 0.05, y - 1.25))
    s = length(np.maximum(np.abs(d - 0.055) - 0.014, 0), np.maximum(w + 0.02, 0)) - 0.030
    # Feed the loose end into the strap keeper and join the pack at the hip.
    return np.where(x > .25, smax(s, z-5.323, .024), 1)
