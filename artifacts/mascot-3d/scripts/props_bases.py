"""Bases, the places teams walk to and tap, and the marker that shows a base's state."""
from props_paint import *

HIT = .06                                            # engraving depth


def post(stage, tap=False, height=5.85, plate=4.97, root=.5):
    """A wooden trail post with the engraved mark and an NFC plate. Origin: on the ground. It continues below it.

    plate is the height of the plate's middle; handle['tap'] is the point a phone should reach.
    """
    me = prop('Trail post', stage.props)
    w = 1.02
    oak = wood('Oak')
    c, size, f = (0, plate - 1.22), .92, -w / 2
    # Paint sits only inside the carving, so its mask is the same picture.
    oak.printed((c[0], 0, c[1]), size, ((1, 0, 0), (0, 0, 1)), GREEN, f + HIT + .02)

    def fn(P):
        x, y, z = P
        d = slab(rounded(x, y, w, w, .10), z, -root, height, .07)
        # Four bevels meet in a shallow roof
        d = smax(d, (np.maximum(np.abs(x), np.abs(y)) * .62 + (z - height)) * F(.85), .05)
        d = d + .010 * np.sin(z * 1.9 + 3 * x) * np.cos(z * 1.1 + 2 * y)
        # A routed line under the roof
        d = groove(d, z - height + .62, .030, .040)
        # Drying cracks that open and close along the grain
        for face, off, a, b, k in ((0, .30, .2, 2.9, 1.), (0, -.36, 1.6, 3.3, .8), (1, .12, .8, 4.6, 1.2), (1, -.27, 3.2, 5.1, .8), (0, -.22, .0, 1.3, .9)):
            v, side = (x, np.abs(y)) if face == 0 else (y, np.abs(x))
            line = v - off - .035 * np.sin(z * 2.1 + off * 9) - .012 * np.sin(z * 7)
            run = step(a, a + .5, z) * step(b, b - .6, z)
            d = groove(d, np.where(side > w * .36, line, 9), .013 * k, .060 * k * run)
        cut = np.maximum(mark(x, z, c, size), y - (f + HIT))
        return smax(d, -cut, .012)
    sculpt('Post', fn, (-w / 2 - .05, -w / 2 - .05, -.55), (w / 2 + .05, w / 2 + .05, height + .05), .0145, oak, me)
    tag_plate(me, (0, plate), f + .005, tap, .98)
    me['tap'] = (0, f - .09, plate)
    return me


def hanging_tag(stage, tap=False, over=.0, color=GREEN):
    """A small enamel tag on a cord, for a tree, a fence or a railing. Origin: where the cord hangs, the tag facing -y.

    over is the radius of a rail along x that the cord loops around; at 0 it hangs from a brass nail.
    """
    me = prop('Hanging tag', stage.props)
    green, cream, gold = enamel('Tag enamel', color), enamel('Tag ink', CREAM, .4), metal('Tag brass')
    cord = fabric('Tag cord', '#e6952f', '#bb591a', '#ffcb55', 66, .58, .72, .14, .34)
    top = -over - .62                                # the eyelet
    w, h, y0 = .98, 1.36, -over * 1.0
    cz = top - h / 2 + .17
    body = prop('Tag', stage.props)
    body.parent, body.location = me, (0, y0, cz)

    def fn(P):
        x, y, z = P
        # Shoulders slope up to the eyelet
        d2 = smax(rounded(x, z, w, h, .15), (np.abs(x) * .60 + z - h / 2 - .02) * F(.857), .12)
        d = slab(d2, y, -.055, .055, .030)
        d = groove(d, d2 + .065, .011, .012)
        return smax(d, -(length(x, z - h / 2 + .17) - .075), .012)
    sculpt('Tag body', fn, (-w / 2 - .03, -.09, -h / 2 - .03), (w / 2 + .03, .09, h / 2 + .05), .009, green, body)
    eye = lambda P: length(length(P[0], P[2] - h / 2 + .17) - .088, P[1] * .72) - .026
    sculpt('Tag eyelet', eye, (-.14, -.09, h / 2 - .31), (.14, .09, h / 2 - .03), .007, gold, body)
    inlay('Tag mark', 'mark', (0, .045), .74, -.068, -.04, cream, body, .007, .005)
    inlay('Tag waves', lambda x, z: strokes(z, x, waves(3), 2.4), (0, -.46), .27, -.068, -.04, cream, body, .0055, .005)
    if tap:
        tap_rings(body, (0, -.02), w + .05, h - .02, .17, -.08, .34)
    # The cord: up through the eyelet, a knot, then round whatever holds it.
    paths = []
    knot = np.array((0, y0 - .005, top + .30))
    for s in (-1, 1):
        low = [(0, y0 + .10 * s, top - .02), (.02 * s, y0 + .085 * s, top + .07), (.012 * s, y0 + .035 * s, top + .2), tuple(knot)]
        paths.append(bend(low))
        if over:
            r = over + .03
            a = np.linspace(0, np.pi, 15)
            ring = np.stack([np.full(15, .035 * s), -r * np.cos(a), r * np.sin(a)], 1)
            if s < 0:
                paths.append(bend([tuple(knot), (-.03, -r * 1.02, -over * .55), *ring]))
            else:
                paths.append(bend([(-.035, r, 0), (0., r * .96, -over * .5), (.03, r * .3, -r * 1.12), tuple(knot + (.03, .02, .03))]))
        else:
            paths.append(bend([tuple(knot), (.075 * s, y0 - .02, top * .42), (.055 * s, y0 - .02, -.03), (0, y0 - .02, .045)]))
    tubes('Tag cord', paths, .027, cord, me, 10)
    tubes('Tag knot', [bend([(.045 * math.cos(t), y0 + .045 * math.sin(t), knot[2] - .035 + .011 * t) for t in np.linspace(0, 12, 26)], 2)], .025, cord, me, 10)
    if not over:
        sculpt('Tag nail', lambda P: np.minimum(ellipsoid(P, (0, -.075, .012), (.085, .035, .085)), capsule(P, (0, -.06, .012), (0, .30, .012), .028)), (-.1, -.13, -.09), (.1, .32, .11), .007, gold, me)
    me['tap'] = (0, y0 - .12, cz)
    return me


def bend(points, n=6):
    """A smooth curve through the points."""
    p = np.asarray(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = [.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t ** 2 + (3 * b - a - 3 * d + e) * t ** 3) for a, b, d, e in zip(p, p[1:], p[2:], p[3:])]
    return np.vstack(out + [p[-2:-1]])


SLOPE = 34.                                          # how far the plaque leans back from upright, degrees


def plaque(stage, tap=False, color=GREEN):
    """A low stone with a slanted enamel plaque, for a square or a street. Origin: on the ground, facing -y."""
    me = prop('Plaque', stage.props)
    rock, green, cream, gold = stone('Limestone'), enamel('Plaque enamel', color), enamel('Plaque ink', CREAM, .4), metal('Plaque brass')
    a = math.radians(SLOPE)
    n, up = np.array((0, -math.cos(a), math.sin(a))), np.array((0, math.sin(a), math.cos(a)))
    mid = np.array((0, -.30, 1.46))                  # middle of the slanted face

    def fn(P):
        x, y, z = P
        d = box(P, (0, .12, 1.2), (1.22, .80, 1.42), .10)
        d = smax(d, (y - mid[1]) * F(n[1]) + (z - mid[2]) * F(n[2]), .11)
        d = d + .010 * np.sin(x * 5 + z * 2) * np.sin(y * 6 + z * 4)
        # A tooled margin and a plinth
        d = groove(d, z - .46, .035, .035)
        plinth = box(P, (0, .12, .10), (1.40, .98, .24), .09) + .008 * np.sin(x * 4) * np.cos(y * 5)
        return smax(smin(d, plinth, .04), -.12 - z, .02)
    sculpt('Plaque stone', fn, (-1.5, -.95, -.15), (1.5, 1.2, 2.7), .023, rock, me)
    face = prop('Plaque face', stage.props)
    face.parent, face.location, face.rotation_euler = me, mid, (-a, 0, 0)
    w, h = 2.02, 1.42

    def sheet(P):
        d2 = rounded(P[0], P[2], w, h, .13)
        return groove(slab(d2, P[1], -.07, .03, .022), d2 + .075, .012, .013)
    sculpt('Plaque sheet', sheet, (-w / 2 - .03, -.1, -h / 2 - .03), (w / 2 + .03, .05, h / 2 + .03), .0115, green, face)
    inlay('Plaque mark', 'mark', (-.46, .02), .98, -.083, -.05, cream, face, .009, .006)
    tag_plate(face, (.52, 0), -.065, tap, 1.06, .36)
    screws('Plaque screws', [(x * (w / 2 - .13), z * (h / 2 - .13)) for x in (-1, 1) for z in (-1, 1)], -.072, .042, gold, face)
    me['tap'] = tuple(mid + .52 * np.array((1, 0, 0)) + n * .15)
    return me


# Product status colours (design-system/tokens.json) with the icon that each state uses in the app.
STATES = {
    'locked': dict(color='#9ca3af', icon='locked'),      # dataColor.statusNotVisited
    'open': dict(color='#e9eae5', icon='scan'),          # an outlined badge in the app: surface.canvas with status.unknown
    'checked in': dict(color='#2563c5', icon='scan'),    # status.checkedIn
    'completed': dict(color='#16733a', icon='done'),     # status.completed
}


def pin(stage, state='open', glow=False):
    """A map pin on a small stand for a base that is locked, open, checked in or completed. Origin: on the ground.

    The child named 'Pin head' can bob and spin on its own.
    """
    s = STATES[state]
    me = prop('Pin', stage.props)
    paint = lambda n, c: enamel(n, c, .30, .45, .05)
    body, white = paint('Pin ' + state, s['color']), enamel('Pin dial', '#f7f8f5', .42, .2, .03)
    ink = paint('Pin icon ' + state, '#4f5e53' if state == 'open' else s['color'])
    if state == 'open':
        white, ink = ink, white                      # a pale pin needs a dark dial
    head = prop('Pin head', stage.props)
    head.parent, head.location = me, (0, 0, .34)
    top, R = 1.72, .80

    def teardrop(x, z):
        # Two circles and their common tangents
        b = (.085 - R) / top
        a = math.sqrt(1 - b * b)
        q = np.abs(x)
        k = -b * q + a * z
        return np.where(k < 0, length(q, z) - .085, np.where(k > a * top, length(q, z - top) - R, a * q + b * z - .085))

    def fn(P):
        d2 = teardrop(P[0], P[2])
        d = slab(d2 * F(.93), P[1], -.27, .27, .20)
        dish = slab(length(P[0], P[2] - top) - .555, np.abs(P[1]), .215, .5, .02)
        return smax(d, -dish, .03)
    sculpt('Pin body', fn, (-.86, -.32, -.12), (.86, .32, 2.58), .0135, body, head)
    sculpt('Pin dial', lambda P: slab(length(P[0], P[2] - top) - .535, P[1], -.232, .232, .02), (-.57, -.26, 1.1), (.57, .26, 2.32), .0125, white, head)
    for side in (0, 180):
        face = prop('Pin face', stage.props)
        face.parent, face.location, face.rotation_euler = head, (0, 0, top), (0, 0, math.radians(side))
        inlay('Pin icon', s['icon'], (0, 0), .74, -.262, -.20, ink, face, .0085, .012)

    def stand(P):
        r = length(P[0], P[1])
        d = slab(r - .62, P[2], 0, .15, .055)
        d = smin(d, slab(r - .30, P[2], .1, .27, .05), .06)
        return groove(d, np.where(P[2] > .1, r - .47, 9), .018, .018)
    sculpt('Pin stand', stand, (-.66, -.66, -.02), (.66, .66, .31), .0125, body, me)
    if glow:
        ground = prop('Pin light', stage.props)
        ground.parent, ground.rotation_euler, ground.location = me, (math.radians(-90), 0, 0), (0, 0, .02)
        tap_rings(ground, (0, 0), 1.5, 1.5, .749, -.0, .6, MINT if state in ('open', 'completed') else '#72a7ff')
    return me
