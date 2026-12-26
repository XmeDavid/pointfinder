"""Swept locks on a short undercut, with a long off-centre fringe.

Each control gives azimuth, height, distance from the scalp and half-width.
The cross sections follow the head, with slightly twisted, fluted surfaces.
"""
import numpy as np
from parts import surface_point


def fringe():
    # Forelock sweeps towards his right temple and turns up at its tip.
    yield [(12,9.46,-.06,.11),(4,9.22,.12,.36),(-14,9.025,.24,.37),
           (-31,8.90,.25,.304),(-43,8.91,.16,.16),(-47,9.04,.08,.025)]
    yield [(-9,9.34,.03,.114),(-26,9.04,.105,.33),(-42,8.72,.15,.33),
           (-54,8.54,.21,.18),(-63,8.69,.146,.032)]
    yield [(12,9.39,.015,.09),(18,9.11,.116,.31),(29,8.87,.16,.29),
           (41,8.75,.17,.19),(50,8.84,.10,.024)]
    yield [(32,9.26,-.03,.07),(43,8.91,.061,.29),(50,8.55,.16,.31),
           (61,8.39,.21,.17),(66,8.54,.11,.028)]
    for k in (-1, 1):
        yield [(74*k,9.,-.082,.08),(65*k,8.69,.073,.31),(61*k,8.32,.13,.30),
               (67*k,8.063,.153,.19),(75*k,8.03,.20,.043)]
        yield [(79*k,8.98,-.056,.06),(81*k,8.59,.075,.313),(91*k,8.31,.12,.28),
               (102*k,8.28,.18,.147),(108*k,8.4,.19,.02)]
        for az in (103, 125, 147, 169):
            yield [(az*k,8.79,-.05,.085),(az*k,8.46,.05,.31),((az+6)*k,8.2,.15,.331),
                   ((az+16)*k,8.11,.18,.18),((az+22)*k,8.22,.165,.023)]
        for az in (111, 135, 159):
            yield [(az*k,8.38,-.10,.063),(az*k,8.00,.066,.34),((az+6)*k,7.67,.13,.32),
                   ((az+15)*k,7.61,.18,.172),((az+21)*k,7.73,.14,.022)]
        for az in (120, 143, 165):
            yield [(az*k,7.89,-.09,.065),(az*k,7.54,.03,.324),((az+6)*k,7.26,.121,.31),
                   ((az+14)*k,7.16,.16,.16),((az+21)*k,7.25,.15,.025)]


def lock(ctrl, phase):
    pts = [np.r_[surface_point(a, z, off), r] for a, z, off, r in ctrl]
    v = np.array([pts[0]] + pts + [pts[-1]])
    t = np.linspace(0., 1., 14, endpoint=False)[:,None]
    spans = []
    for a, b, c, d in zip(v, v[1:], v[2:], v[3:]):
        spans.append(b + .5*t*(c-a + t*(2*a-5*b+4*c-d + t*(3*(b-c)+d-a))))
    line = np.vstack([*spans, pts[-1]])
    p, r = line[:,:3], line[:,3,None,None]
    unit = lambda v: v / np.linalg.norm(v, axis=1, keepdims=True)
    tangent = unit(np.gradient(p, axis=0))
    lateral = unit(np.cross(tangent, p - [0, 0, 8.14]))
    out = np.cross(lateral, tangent)
    sides = 80
    u = np.linspace(0, 1, len(p))[:,None,None]
    angle = np.arange(sides)[None,:,None] * (2*np.pi/sides)
    a = angle + .63*u + .45*phase
    flutes = 1 + .024*np.cos(10*a) + .008*np.cos(18*a + u) + .011*np.sin(5*a)
    ring = lateral[:,None,:] * np.sin(angle) + .88 * out[:,None,:] * np.cos(angle)
    coords = p[:,None,:] + r*flutes*ring
    # Cap ends buried in neighbouring locks, tips tapered.
    grid = np.arange(len(p)*sides).reshape(-1, sides)
    right = np.roll(grid, -1, 1)
    faces = np.stack((grid[:-1], right[:-1], right[1:], grid[1:]), -1).reshape(-1,4).tolist()
    faces.extend([grid[0, ::-1].tolist(), grid[-1].tolist()])
    return coords.reshape(-1,3), faces


def tuck(points):
    """Compress the roots under the crown without trimming the tips."""
    from parts import cap_frame, cap_local_to_world, crown_solid, rim_line
    from sdf import step
    x, y, z = cap_frame(points.T)
    clearance = np.maximum(crown_solid((x, y, z)) + .048, 0.)
    push = step(-.16, .01, z-rim_line(x,y)) * clearance
    k = 1. - push / np.maximum(np.hypot(x,y), .1)
    return cap_local_to_world(np.column_stack((x*k, y*k, z)))
