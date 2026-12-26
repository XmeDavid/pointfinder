"""The trail map and the two cards."""
from props_paint import *

SHEET = (3.45, 2.30)                                 # the map, folded into 4 x 2 panels


def soft(v, n, r=.045):
    """Zigzag through n panels between -1 and 1, creases slightly rounded. v runs from 0 to 1."""
    k = np.arange(n + 1)
    z = lambda t: np.interp(np.clip(t, 0, 1) * n, k, (-1.) ** k)
    return sum(z(v + o * r / n) for o in (-1, -.5, 0, .5, 1)) / 5


def fold(u, v, pose, amount):
    """Where the point (u, v) of the sheet is, each 0 to 1 from the lower left corner."""
    w, h = SHEET
    a, b = soft(u, 4), soft(v, 2)
    x, z = (u - .5) * w, (v - .5) * h
    if pose == 'flat':
        lift = amount * (.105 * (a + 1) * (.75 + .25 * np.cos(3 * v)) + .05 * (b + 1))
        # Corners that never quite lie down
        for cu, cv, k in ((0, 1, .16), (1, 0, .20), (1, 1, .06), (0, 0, .05)):
            lift = lift + amount * k * np.clip(1 - np.hypot((u - cu) * 1.5, v - cv) / .5, 0, 1) ** 2
        return np.stack([x * (1 - .010 * amount), z * (1 - .004 * amount), lift + .006], -1)
    y = amount * (.100 * a + .035 * b * np.cos(2 * (u - .5)))
    y = y + amount * (.42 * (u - .5) ** 2 * 2 - .10 * (v - .5) ** 2 - .12 * np.clip(v - .72, 0, 1) ** 1.5 * 4 * (.4 + np.cos(5 * u) ** 2))
    return np.stack([x * (1 - .020 * amount), y, z], -1)


def paper_map(stage, pose='flat', amount=1., size=None):
    """An unfolded trail map with folds, contours, water, a route and bases.

    pose 'flat' lies on the ground, printed side up and north towards +y; origin on the ground under its middle.
    pose 'held' stands upright with the print facing -y; origin in its middle, grips at both sides, named after
    the hands of whoever reads it.
    """
    me = prop('Trail map', stage.props)
    size = size or (1. if pose == 'flat' else .87)       # one that his arms can span
    print_, back = picture('Map print', 'trail_map.png', .82, 0, (-SHEET[0] / 2, -SHEET[1] / 2), SHEET), picture('Map back', 'map_back.png', .86, 0, (-SHEET[0] / 2, -SHEET[1] / 2), SHEET)
    for m in (print_, back):
        m.set_color(next(n for n in m.n if n.type == 'TEX_IMAGE').outputs[0])
        m.shade(m.math('MULTIPLY_ADD', m.noise(3, 4), .10, .79 if pose == 'flat' else .90))
        m.b.inputs['Specular IOR Level'].default_value = .18
        m.b.inputs['Subsurface Weight'].default_value = .0
        m.bump(m.noise(9, 4, .6, .5), .16, .02)
        m.bump(m.noise(130, 2), .10, .004)
    # Finer around the creases than between them
    nu, nv = 193, 97
    u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
    p = fold(u, v, pose, amount) * size
    du, dv = np.gradient(p, axis=1), np.gradient(p, axis=0)
    n = np.cross(du, dv)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    under = p - n * .014
    flat = np.stack([(u - .5) * SHEET[0], np.zeros_like(u), (v - .5) * SHEET[1]], -1)
    i = np.arange(nu * nv).reshape(nv, nu)
    q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    border = np.concatenate([i[0], i[1:, -1], i[-1, -2::-1], i[-2:0:-1, 0]])
    after = np.roll(border, -1)
    N = nu * nv
    rim = np.stack([border + N, after + N, after, border], -1)

    def lay(ob):
        rest = np.tile(flat.reshape(-1, 3), (len(ob.data.vertices) // N, 1))
        ob.data.attributes['rest'].data.foreach_set('vector', rest.astype(F).ravel())
    lay(surface('Map front', p.reshape(-1, 3), q, print_, me))
    lay(surface('Map back', np.vstack([p.reshape(-1, 3), under.reshape(-1, 3)]), np.vstack([q[:, ::-1] + N, rim]), back, me))
    if pose == 'held':
        for side, k in (('L', .015), ('R', .985)):
            me['grip.' + side] = tuple(float(c) for c in fold(np.array(k), np.array(.40), pose, amount) * size)
    return me


def card(name, file, stage, back_color, size=(1.28, 1.76), thick=.045):
    """A thick printed card. Origin: middle of the lower edge, the print facing -y."""
    me = prop(name, stage.props)
    w, h = size
    front = picture(name + ' print', file, .55, 0, (-w / 2, 0), size)
    board = Mat(name + ' board', back_color, .75)
    for m in (front, board):
        m.bump(m.noise(110, 2), .10, .004)
    board.creases(.3, .05, (.9, .9, .85))
    sculpt(name + ' board', lambda P: slab(rounded(P[0], P[2] - h / 2, w, h, .10), P[1], -thick / 2, thick / 2, .006), (-w / 2 - .02, -thick, -.02), (w / 2 + .02, thick, h + .02), .010, board, me)
    t = np.linspace(0, np.pi / 2, 9)
    r = .10
    c = np.stack([np.cos(t), np.sin(t)], 1) * r
    e = .004                                         # the print stops just short of the rounded edge
    ring = [(sx * (w / 2 - r - e + a), h / 2 + sz * (h / 2 - r - e + b)) for sx, sz, cs in ((1, 1, c), (-1, 1, c[::-1]), (-1, -1, c), (1, -1, c[::-1])) for a, b in cs]
    surface(name + ' print', [(x, -thick / 2 - .0012, z) for x, z in ring], Faces([list(range(len(ring)))]), front, me, False)
    return me


def join_card(stage):
    """The QR card that a team scans to join: https://pointfinder.pt."""
    me = card('Join card', 'join_card.png', stage, '#f2e9d3')
    inlay('Join mark', lambda x, z: mark(-x, z, (0, 0), 24), (0, .9), .8, .021, .028, Mat('Join ink', GREEN, .6), me, .009, .002)
    return me


def challenge_card(stage):
    """A challenge: puzzle emblem, a few lines and a photo answer."""
    me = card('Challenge card', 'challenge_card.png', stage, GREEN)
    inlay('Challenge mark', lambda x, z: mark(-x, z, (0, 0), 24), (0, .9), .8, .021, .028, Mat('Challenge ink', CREAM, .6), me, .009, .002)
    return me
