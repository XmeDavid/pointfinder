"""Two black ovals conformed to the head, with a small gaze shift and a blink."""
import numpy as np
from parts import head
from sdf import F


def cheek(x, z):
    """Locate the skin at the supplied screen coordinates from the front."""
    a, b = -2., 0.
    for _ in range(17):
        y = (a + b) / 2
        inside = head([x, y, z]) < 0
        a, b = np.where(inside, a, y), np.where(inside, y, b)
    return (a + b) * .5


def oval(fn, rings=40, sides=56):
    """A soft closed volume. fn maps the unit ball to X, Z, relief on the face."""
    phi, theta = np.meshgrid(np.linspace(-np.pi / 2, np.pi / 2, rings + 1)[1:-1],
                             np.arange(sides) * (2 * np.pi / sides), indexing='ij')
    x, h, z = (np.cos(phi) * np.cos(theta)).ravel(), (np.cos(phi) * np.sin(theta)).ravel(), np.sin(phi).ravel()
    a, b, c = fn(np.r_[x, 0, 0], np.r_[z, -1, 1], np.r_[h, 0, 0])
    v = np.column_stack((a, cheek(a, b) - c, b))
    u = np.arange(len(x)).reshape(-1, sides)
    w = np.roll(u, -1, 1)
    # Positive relief is -Y, so increasing theta winds clockwise viewed from above.
    q = np.stack((u[:-1], u[1:], w[1:], w[:-1]), axis=-1).reshape(-1, 4).tolist()
    q.extend([[len(x), int(i), int(j)] for i, j in zip(u[0], w[0])])
    q.extend([[len(x) + 1, int(j), int(i)] for i, j in zip(u[-1], w[-1])])
    return v, q


CX, CZ = .406, 8.052
HALF_WIDTH, HALF_HEIGHT = .092, .210


def eye(side, close=0., gaze=0.):
    def form(x, z, h):
        # A softly squared oval keeps the sides straight and the tips round.
        profile = np.sqrt(1. + .48 * z*z)
        u = x * profile * (HALF_WIDTH + .025 * close)
        v = z * (HALF_HEIGHT * (1. - close) + .023 * close)
        return (side * CX + u + gaze, CZ + v - close * (.019 + .009 * x*x),
                .004 + (.064 - .047 * close) * h * profile)
    return oval(form)


def face(add, materials, head_bone, faces, drop):
    for side, suffix in ((1, '.L'), (-1, '.R')):
        v, q = eye(side)
        obj = add('Eye' + suffix, v, faces(q), materials['eye'], head_bone)
        obj.shape_key_add(name='Basis')
        for name, (points, _) in [('Blink', eye(side, 1.)),
                                  ('Right', eye(side, gaze=-.055)),
                                  ('Left', eye(side, gaze=.055))]:
            target = obj.shape_key_add(name=name)
            target.data.foreach_set('co', (points - [0, 0, drop]).astype(F).ravel())
            target.value = 0
