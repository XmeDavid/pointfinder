"""Phone, tablet and laptop. Every screen shows a picture from textures/, fitted to fill it."""
from props_paint import *


def display(name, file, w, h, r, front, into, glow, at=(0, 0)):
    """A lit screen facing -y: the picture fills it from the middle, cropped rather than stretched."""
    m = picture(name, file, .10, glow)
    size = next(n for n in m.n if n.type == 'TEX_IMAGE').image.size
    k = max(w / size[0], h / size[1])
    iw, ih = size[0] * k, size[1] * k
    mp = next(n for n in m.n if n.type == 'MAPPING')
    mp.inputs['Location'].default_value = (.5, .5, 0)
    mp.inputs['Scale'].default_value = (1 / iw, 1, 1 / ih)
    # A lit panel: the picture is its light, under black glass that still catches the studio.
    for l in list(m.b.inputs['Base Color'].links):
        m.l.remove(l)
    m.b.inputs['Base Color'].default_value = (.012, .012, .012, 1)
    m.b.inputs['Specular IOR Level'].default_value = .35
    t = np.linspace(0, np.pi / 2, 9)
    corner = np.stack([np.cos(t), np.sin(t)], 1) * r
    ring = [(sx * (w / 2 - r) + (c[0] * sx), sz * (h / 2 - r) + c[1] * sz) for sx, sz, cs in ((1, 1, corner), (-1, 1, corner[::-1]), (-1, -1, corner), (1, -1, corner[::-1])) for c in cs]
    ob = surface(name, [(x, 0, z) for x, z in ring], Faces([list(range(len(ring)))]), m, into, False)
    ob.location = (at[0], front, at[1])
    return ob


def slate(P, w, h, r, front, back, edge):
    return slab(rounded(P[0], P[2], w, h, r), P[1], front, back, edge)


PHONE = (.86, 1.76, .135)                            # width, height, thickness as sculpted
PHONE_SCALE = 1.


def phone(stage, screen='screen_map.png', case=GREEN, glow=.95):
    """A rounded phone in a soft case. Origin: middle of the back. Up is z, the screen faces -y.

    screen is a portrait picture of about 390 x 844. Use props.hold to put it in a hand.
    """
    hold = prop('Phone', stage.props)
    me = prop('Phone body', stage.props)
    me.parent, me.scale = hold, (PHONE_SCALE,) * 3
    w, h, d = PHONE
    soft, glass = rubber('Phone case', case), Mat('Phone glass', '#08090a', .08, Coat_Weight=.6, Coat_Roughness=.04)
    steel = metal('Phone steel', '#30383a', .30, .75)

    def shell(P):
        s = slate(P, w, h, .150, -d, 0, .045)
        s = smax(s, -slate(P, w - .056, h - .056, .124, -d - .1, -d + .026, .008), .010)
        # Raised lip around the cameras, and a seam where the case meets the frame
        lip = np.abs(rounded(P[0] - .185, P[2] - .60, .39, .43, .125)) - .018
        return smin(s, slab(lip, P[1], -.03, .036, .014), .012)
    sculpt('Phone case', shell, (-w / 2 - .03, -d - .03, -h / 2 - .03), (w / 2 + .03, .06, h / 2 + .03), .0085, soft, me)
    sculpt('Phone front', lambda P: slate(P, w - .058, h - .058, .123, -d + .003, -d + .05, .012), (-w / 2, -d - .02, -h / 2), (w / 2, -d + .07, h / 2), .0085, glass, me)
    sw = w - .108
    display('Phone screen', screen, sw, sw * 844 / 390, .100, -d + .0015, me, glow)
    sculpt('Phone island', lambda P: slate([P[0], P[1], P[2] - (sw * 844 / 780 - .058)], .205, .054, .0265, -d + .0002, -d + .004, .001), (-.12, -d - .01, .6), (.12, -d + .015, h / 2), .004, Mat('Island', '#020202', .2), me)
    # Camera island on the back: two lenses and a lamp. x is mirrored when seen from behind.
    sculpt('Phone cameras', lambda P: slate([P[0] - .185, P[1], P[2] - .60], .35, .39, .11, -.02, .022, .012), (-.03, -.03, .37), (.4, .05, .83), .0085, glass, me)
    lens = lambda r, a, b: lambda P: np.minimum(*[slab(length(P[0] - .255, P[2] - z) - r, P[1], a, b, .008) for z in (.690, .510)])
    lo, hi = (.13, -.02, .38), (.38, .09, .82)
    sculpt('Phone lens rings', lambda P: smax(lens(.077, 0, .056)(P), -lens(.058, .03, .09)(P), .006), lo, hi, .006, steel, me)
    sculpt('Phone lenses', lens(.060, .01, .036), lo, hi, .006, Mat('Lens', '#0b1526', .04, Coat_Weight=1.), me)
    sculpt('Phone lamp', lambda P: slab(length(P[0] - .105, P[2] - .69) - .030, P[1], 0, .030, .008), (.05, -.02, .64), (.16, .05, .74), .006, Mat('Lamp', '#f4e8c8', .3), me)
    sculpt('Phone buttons', lambda P: np.minimum(np.minimum(box(P, (w / 2, -d / 2, .30), (.018, .026, .13), .015), box(P, (-w / 2, -d / 2, .42), (.018, .026, .08), .015)), box(P, (-w / 2, -d / 2, .20), (.018, .026, .08), .015)),
           (-w / 2 - .04, -d, .05), (w / 2 + .04, 0, .55), .007, soft, me)
    # The mark, pressed into the case
    inlay('Phone mark', lambda x, z: mark(-x, z, (0, 0), 24), (0, -.20), .40, -.01, .006, rubber('Phone mark', CREAM), me, .007, .004)
    return hold


def tablet(stage, screen='workspace.png', case='#59603a', glow=.9):
    """The organizer's tablet, landscape. Origin: middle of the back. Up is z, the screen faces -y. Grips at both sides."""
    me = prop('Tablet', stage.props)
    w, h, d = 2.62, 1.76, .15
    soft, glass = rubber('Tablet case', case), Mat('Tablet glass', '#08090a', .08, Coat_Weight=.6, Coat_Roughness=.04)

    def shell(P):
        s = slate(P, w, h, .17, -d, 0, .05)
        s = smax(s, -slate(P, w - .075, h - .075, .135, -d - .1, -d + .026, .008), .012)
        # Thick soft corners for the field
        a = np.maximum(np.abs(P[0]) - w / 2 + .20, 0) + np.maximum(np.abs(P[2]) - h / 2 + .20, 0)
        s = s - .016 * step(.0, .10, a - .16)
        return groove(s, np.where(P[1] > -.02, rounded(P[0], P[2], w - .34, h - .34, .10), 9), .014, .014)
    sculpt('Tablet case', shell, (-w / 2 - .05, -d - .05, -h / 2 - .05), (w / 2 + .05, .05, h / 2 + .05), .0125, soft, me)
    sculpt('Tablet front', lambda P: slate(P, w - .078, h - .078, .133, -d + .003, -d + .05, .012), (-w / 2, -d - .02, -h / 2), (w / 2, -d + .07, h / 2), .0125, glass, me)
    sw = w - .24
    display('Tablet screen', screen, sw, sw * 900 / 1440, .05, -d + .0015, me, glow)
    sculpt('Tablet camera', lambda P: slab(length(P[0], P[2] - h / 2 + .078) - .015, P[1], -d + .0005, -d + .004, .001), (-.03, -d - .01, h / 2 - .12), (.03, -d + .012, h / 2 - .04), .003, Mat('Lens', '#16243a', .05), me)
    inlay('Tablet mark', lambda x, z: mark(-x, z, (0, 0), 24), (0, 0), .72, -.01, .008, rubber('Tablet mark', CREAM), me, .009, .005)
    me['grip.L'], me['grip.R'] = (-w / 2, 0, -.15), (w / 2, 0, -.15)
    return me


def laptop(stage, screen='workspace.png', opening=108., color='#c9c6bb', glow=.9):
    """The organizer's laptop. Origin: middle of the underside, on the table. The keyboard is towards -y."""
    me = prop('Laptop', stage.props)
    w, dp, t = 3.1, 2.1, .13
    shell, key = metal('Laptop shell', color, .38, .45), rubber('Laptop keys', '#26302d', .5)
    ink = Mat('Laptop bezel', '#0b0d0d', .12, Coat_Weight=.5)

    def base(P):
        x, y, z = P
        s = slab(rounded(x, y, w, dp, .16), z, .025, .025 + t, .045)
        s = smax(s, -slab(rounded(x, y - .26, 2.62, .98, .05), z, t + .003, t + .2, .008), .012)
        s = groove(s, np.where(z > .1, rounded(x, y + .66, .98, .56, .05), 9), .010, .012)
        # A thumb notch at the front edge
        return smax(s, -ellipsoid(P, (0, -dp / 2 - .02, t + .04), (.27, .06, .05)), .015)
    sculpt('Laptop base', base, (-w / 2 - .04, -dp / 2 - .04, -.01), (w / 2 + .04, dp / 2 + .04, t + .06), .013, shell, me)
    caps = []
    for y, n in ((.655, 13), (.485, 13), (.315, 12), (.145, 11)):
        pitch = 2.56 / n
        caps += [(-1.28 + pitch * (i + .5), y, pitch * .43) for i in range(n)]
    caps += [(x, -.025, hw) for x, hw in ((-1.17, .085), (-.95, .085), (-.72, .10), (0, .56), (.72, .10), (.95, .085), (1.17, .085))]
    items = [mesh(lambda P, c=c: smax(slab(rounded(P[0] - c[0], P[1] - c[1], 2 * c[2], .142, .028), P[2], t, t + .036, .012), -ellipsoid(P, (c[0], c[1], t + .072), (c[2] * 1.4, .13, .042)), .006),
                  (c[0] - c[2] - .02, c[1] - .09, t - .012), (c[0] + c[2] + .02, c[1] + .09, t + .05), .0105 * QUALITY) for c in caps]
    v, q = merge(items)
    surface('Laptop keys', v, Faces(q), key, me)
    sculpt('Laptop feet', lambda P: slab(np.minimum(rounded(P[0], P[1] - dp / 2 + .2, 2.3, .10, .045), rounded(P[0], P[1] + dp / 2 - .2, 2.3, .10, .045)), P[2], 0, .06, .01), (-1.3, -dp / 2, -.01), (1.3, dp / 2, .08), .013, key, me)
    # The lid stands on the hinge at the back.
    lid = prop('Laptop lid', stage.props)
    lid.parent = me
    put(lid, (0, dp / 2 - .07, t + .035), (90 - opening, 0, 0))
    lh = 2.02
    sculpt('Laptop lid', lambda P: slate([P[0], P[1], P[2] - lh / 2 - .02], w, lh, .16, -.035, .055, .035), (-w / 2 - .03, -.06, -.02), (w / 2 + .03, .08, lh + .06), .013, shell, lid)
    sculpt('Laptop bezel', lambda P: slate([P[0], P[1], P[2] - lh / 2 - .02], w - .06, lh - .06, .135, -.040, -.02, .004), (-w / 2, -.06, 0), (w / 2, 0, lh + .05), .012, ink, lid)
    sw = w - .24
    display('Laptop screen', screen, sw, sw * 900 / 1440, .045, -.0415, lid, glow, (0, lh / 2 + .045))
    sculpt('Laptop hinge', lambda P: capsule(P, (-1.05, dp / 2 - .07, t + .03), (1.05, dp / 2 - .07, t + .03), .05), (-1.15, dp / 2 - .15, t - .05), (1.15, dp / 2 + .01, t + .1), .012, key, me)
    inlay('Laptop mark', lambda x, z: mark(-x, z, (0, 0), 24), (0, lh / 2 + .02), .62, .045, .061, enamel('Laptop mark', GREEN), lid, .009, .004)
    return me
