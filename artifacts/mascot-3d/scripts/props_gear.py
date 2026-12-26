"""What teams carry: flags, binoculars, a bottle, a lantern, a notebook and a backpack set down on the ground."""
from props_paint import *
from props_bases import bend
import parts

TEAMS = {'rust': '#b5482f', 'ochre': '#d9962f', 'blue': '#2f62a3', 'green': '#2f7a50', 'plum': '#7a4a78'}


def shade_of(color, k):
    c = [min(max(int(int(color[i:i + 2], 16) * k), 0), 255) for i in (1, 3, 5)]
    return '#%02x%02x%02x' % tuple(c)


def revolve(P, zs, rs, k=.02):
    """A turned shape: straight walls between the given heights and radii, with softened corners."""
    r, z = length(P[0], P[1]), P[2]
    p = np.array([(0, zs[0]), *zip(rs, zs), (0, zs[-1])], float)
    d, sign = None, None
    for (ax, az), (bx, bz) in zip(p, p[1:]):
        dx, dz = bx - ax, bz - az
        t = np.clip(((r - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz + 1e-12), 0, 1)
        s = length(r - ax - t * dx, z - az - t * dz)
        d = s if d is None else np.minimum(d, s)
        cross = ((az <= z) & (bz > z)) | ((bz <= z) & (az > z))
        hit = cross & (r < ax + (z - az) * dx / (dz if dz else 1e-9))
        sign = hit if sign is None else sign ^ hit
    return np.where(sign, -d, d) - F(k)


def flag(stage, color='rust', shape='pennant', height=5.2, mark_on=True):
    """A team flag on a wooden pole. Origin: the foot of the pole. color is a name in TEAMS or a hex value.

    It blows towards +x. `flutter(handle, u)` moves the cloth through a loop.
    """
    color = TEAMS.get(color, color)
    me = prop('Team flag', stage.props)
    ash, gold = wood('Pole', '#8a5c36', '#b98a57', '#dbb27c', (.02, .02), 1.6), metal('Flag brass')
    cloth = fabric('Flag cloth', color, shade_of(color, .82), shade_of(color, 1.13), 50, .34, .84, .14, .10)
    sculpt('Flag pole', lambda P: slab(length(P[0], P[1]) - .075, P[2], 0, height, .03), (-.1, -.1, -.02), (.1, .1, height + .02), .012, ash, me)
    sculpt('Flag knob', lambda P: smin(sphere(P, (0, 0, height + .09), .125), slab(length(P[0], P[1]) - .10, P[2], height - .10, height + .02, .02), .04), (-.15, -.15, height - .13), (.15, .15, height + .24), .010, gold, me)
    w, h = (2.35, 1.42) if shape == 'pennant' else (2.05, 1.36)
    nu, nv = 97, 49
    u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(-1, 1, nv))
    end = .10 if shape == 'pennant' else 1.
    half = h / 2 * (1 - (1 - end) * u)
    if shape == 'pennant':                           # a rounded point
        half = half * np.sqrt(np.clip((1.002 - u) / .035, 0, 1))
    top = height - .22 - h / 2
    flat = np.stack([.09 + u * w, np.zeros_like(u), top + v * half], -1)
    i = np.arange(nu * nv).reshape(nv, nu)
    q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    if mark_on:
        size = .92 if shape == 'pennant' else 1.02
        cloth.printed((.09 + (.60 if shape == 'pennant' else w / 2), 0, top), size, ((1, 0, 0), (0, 0, 1)), '#f0e6d4', 99.)
    cloth.creases(.3, .12, (1, .8, .7))
    ob = surface('Flag cloth', flat.reshape(-1, 3), q, cloth, me)
    ob['half'], ob['sheet'] = [float(k) for k in (w, top)], (nv, nu)
    thick = ob.modifiers.new('Thickness', 'SOLIDIFY')
    thick.thickness, thick.offset = .03, 0
    # Hem stitches run along the cloth as vertices of their own, so that they move with it.
    e = np.linspace(.03, .955 if shape == 'pennant' else .97, 200)
    hem = h / 2 * (1 - (1 - end) * e) - .055
    dash, V, Q, o = [], [], [], 0
    lines = [np.stack([.09 + e * w, 0 * e, top + s * hem], 1) for s in (-1, 1)]
    if shape != 'pennant':
        z = np.linspace(-hem[-1], hem[-1], 120)
        lines.append(np.stack([0 * z + .09 + .97 * w, 0 * z, top + z], 1))
    z = np.linspace(-h / 2 + .06, h / 2 - .06, 120)
    lines.append(np.stack([0 * z + .30, 0 * z, top + z], 1))
    for c in lines:
        for s in (-1, 1):
            dash += [tube(c[k:k + 5] + (0, .0165 * s, 0), .0095, 6) for k in range(0, len(c) - 5, 8)]
    sv, sq = merge(dash)
    surface('Flag stitches', sv, Faces(sq), Mat('Flag thread', shade_of(color, 1.32), .8), me)
    # Sleeve around the pole, with two cord ties
    sculpt('Flag sleeve', lambda P: slab(np.abs(length(P[0] * .92, P[1]) - .098) - .014, P[2] - top, -h / 2, h / 2, .012), (-.15, -.15, top - h / 2 - .03), (.15, .15, top + h / 2 + .03), .012, cloth, me)
    tie = fabric('Flag tie', '#eadfc8', '#d6c7aa', '#f7efdf', 66)
    tubes('Flag ties', [[(.098 * math.cos(a), .098 * math.sin(a), z + .004 * a) for a in np.linspace(0, 15.7, 60)] for z in (top - h / 2 - .09, top + h / 2 + .02)], .018, tie, me, 8)
    flutter(me, .15)
    me['grip'] = (0, 0, height * .33)
    return me


def flutter(me, u):
    for ob in me.children:
        if not ob.name.startswith(('Flag cloth', 'Flag stitches')):
            continue
        n = len(ob.data.vertices)
        rest = np.empty(n * 3, F)
        ob.data.attributes['rest'].data.foreach_get('vector', rest)
        p = rest.reshape(-1, 3).astype(float)
        cloth = next(c for c in me.children if c.name.startswith('Flag cloth'))
        w, top = cloth['half']
        s = np.clip((p[:, 0] - .09) / w, 0, 1)
        grow = s ** .8 * (1.15 - .25 * s)
        a = 2 * np.pi * (1.22 * s - u) + .55 * (p[:, 2] - top)
        q = p.copy()
        q[:, 1] += grow * (.21 * np.sin(a) + .05 * np.sin(2 * a + 1.3))
        q[:, 0] -= s * .10 + .03 * grow * np.cos(a)
        q[:, 2] -= .17 * s ** 1.6 + .03 * grow * np.sin(a + .8)
        ob.data.vertices.foreach_set('co', q.astype(F).ravel())
        ob.data.update()


def bottle(stage, color=GREEN):
    """A steel water bottle with a loop on its lid. Origin: on the ground. It is about .56 wide where it is held."""
    me = prop('Bottle', stage.props)
    paint, steel, lid = enamel('Bottle paint', color, .42, .15, .06), metal('Bottle steel', '#b9b7ac', .28, .8), rubber('Bottle lid', '#26302d', .5)
    paint.bump(paint.noise(75, 2), .16, .008)
    paint.printed((0, 0, .80), .50, ((1, 0, 0), (0, 0, 1)), CREAM, 0.)
    top = 1.62
    sculpt('Bottle body', lambda P: revolve(P, (.13, .15, 1.12, 1.30, 1.38, 1.40), (.23, .255, .255, .19, .155, .15), .03), (-.32, -.32, .05), (.32, .32, 1.46), .0085, paint, me)
    sculpt('Bottle foot', lambda P: slab(length(P[0], P[1]) - .262, P[2], 0, .115, .028), (-.3, -.3, -.02), (.3, .3, .14), .0085, steel, me)
    sculpt('Bottle neck', lambda P: slab(length(P[0], P[1]) - .172, P[2], 1.38, 1.455, .014), (-.2, -.2, 1.35), (.2, .2, 1.48), .008, steel, me)

    def cap(P):
        a = np.arctan2(P[1], P[0])
        d = slab(length(P[0], P[1]) - .205 + .005 * np.cos(a * 26), P[2], 1.455, top, .03)
        hoop = slab(np.abs(rounded(P[0], P[2] - top - .03, .30, .26, .10)) - .030, P[1], -.055, .055, .022)
        return smin(d, np.maximum(hoop, 1.55 - P[2]), .03)
    sculpt('Bottle lid', cap, (-.24, -.24, 1.43), (.24, .24, 1.83), .0075, lid, me)
    me['grip'] = (0, 0, .72)
    return me


def lantern(stage, color=GREEN, lit=True):
    """A camping lantern with a wire handle. Origin: on the ground; handle['grip'] is the middle of the wooden grip."""
    me = prop('Lantern', stage.props)
    paint, gold = enamel('Lantern paint', color, .36, .3), metal('Lantern brass')
    glass = Mat('Lantern glass', '#ffe9c4', .05, Alpha=.13, Specular_IOR_Level=.8, Coat_Weight=.6)
    sculpt('Lantern foot', lambda P: smin(revolve(P, (.03, .05, .22, .34, .40), (.50, .52, .52, .40, .36), .03), slab(length(P[0], P[1]) - .565, P[2], 0, .08, .03), .02), (-.62, -.62, -.02), (.62, .62, .47), .0115, paint, me)
    sculpt('Lantern bands', lambda P: np.minimum(slab(length(P[0], P[1]) - .425, P[2], .405, .485, .02), slab(length(P[0], P[1]) - .425, P[2], 1.235, 1.31, .02)), (-.47, -.47, .38), (.47, .47, 1.34), .0105, gold, me)

    def chimney(P):
        r = smooth_interp(P[2], (.46, .60, .85, 1.10, 1.26), (.345, .40, .43, .395, .335))
        d = (length(P[0], P[1]) - r) * F(.95)
        return smax(np.maximum(d, -d - .028), np.maximum(.46 - P[2], P[2] - 1.26), .01)
    sculpt('Lantern glass', chimney, (-.47, -.47, .43), (.47, .47, 1.29), .0105, glass, me)

    def hood(P):
        d = revolve(P, (1.31, 1.33, 1.42, 1.56, 1.60, 1.74, 1.76), (.44, .47, .47, .25, .21, .21, .20), .03)
        a = np.arctan2(P[1], P[0])
        vent = smax(np.abs(np.sin(a * 5)) * .21 - .11, np.abs(P[2] - 1.675) - .05, .02)
        return smax(d, -np.maximum(vent, .19 - length(P[0], P[1])), .01)
    sculpt('Lantern hood', hood, (-.54, -.54, 1.25), (.54, .54, 1.83), .0115, paint, me)
    sculpt('Lantern knob', lambda P: ellipsoid(P, (0, 0, 1.83), (.11, .11, .075)), (-.14, -.14, 1.73), (.14, .14, 1.93), .009, gold, me)
    cage = [[(r * math.cos(a), r * math.sin(a), z) for r, z in ((.44, .44), (.475, .62), (.485, .86), (.475, 1.1), (.44, 1.27))] for a in np.radians((45, 135, 225, 315))]
    tubes('Lantern cage', [bend(c) for c in cage], .020, gold, me)
    # The flame is a plain warm lamp, bright enough to colour what stands around it.
    sculpt('Lantern burner', lambda P: revolve(P, (.42, .56, .60), (.13, .10, .06), .02), (-.2, -.2, .38), (.2, .2, .66), .009, gold, me)
    flame = lambda P: smin(ellipsoid(P, (0, 0, .78), (.125, .125, .155)), capsule(P, (0, 0, .86), (0, 0, 1.03), .07, .012), .06)
    sculpt('Lantern flame', flame, (-.16, -.16, .58), (.16, .16, 1.09), .009, light('Lantern light', '#ff8426', 1.7 if lit else .0), me)
    if lit:
        l = bpy.data.lights.new('Lantern glow', 'POINT')
        l.energy, l.color, l.shadow_soft_size = 28, (1., .60, .24), .16
        ob = bpy.data.objects.new('Lantern glow', l)
        stage.props.objects.link(ob)
        ob.parent, ob.location = me, (0, 0, .84)
        ob.visible_camera = ob.visible_transmission = ob.visible_glossy = False
    up = 2.38
    arc = bend([(-.53, 0, 1.36), (-.56, 0, 1.62), (-.48, 0, 2.06), (-.27, 0, up - .03), (0, 0, up), (.27, 0, up - .03), (.48, 0, 2.06), (.56, 0, 1.62), (.53, 0, 1.36)])
    tubes('Lantern handle', [arc], .022, gold, me)
    sculpt('Lantern hinges', lambda P: slab(length(P[1], P[2] - 1.375) - .055, np.abs(P[0]), .46, .555, .015), (-.6, -.09, 1.29), (.6, .09, 1.46), .009, gold, me)
    sculpt('Lantern grip', lambda P: smax(length(P[1], P[2] - up + .012) - (.075 - .02 * (P[0] / .22) ** 2), np.abs(P[0]) - .23, .03), (-.26, -.1, up - .12), (.26, .1, up + .1), .009, wood('Lantern wood', heart=(.05, .05), fine=1.6), me)
    me['grip'] = (0, 0, up - .012)
    return me


def binoculars(stage, color='#33433a'):
    """Chunky field glasses. They look towards -y; origin between the two eyepieces, where they meet the face."""
    me = prop('Binoculars', stage.props)
    skin, gold, dark = rubber('Binocular rubber', color, .7), metal('Binocular brass'), rubber('Binocular cups', '#1c2220', .55)
    skin.bump(skin.noise(16, 2, .5), .10, .02)
    glass = Mat('Binocular glass', '#1a2f45', .05, Coat_Weight=1., Coat_Roughness=.02, Coat_Tint=(.6, .8, 1., 1))
    X, Z = .335, 0.

    def turned(ys, rs, k=.015):
        return lambda P: revolve([np.abs(P[0]) - X, P[2] - Z, -P[1]], ys, rs, k)
    hollow = lambda P: np.maximum(length(np.abs(P[0]) - X, P[2]) - .238, P[1] + .87)
    sculpt('Binocular barrels', lambda P: smax(groove(smin(turned((.16, .20, .42, .62, .92, .95), (.17, .19, .20, .275, .285, .27), .025)(P), box(P, (0, -.40, .0), (.36, .17, .105), .07), .06), P[1] + .66, .014, .016), -hollow(P), .01),
           (-.70, -1.02, -.36), (.70, -.10, .36), .011, skin, me)
    sculpt('Binocular cups', turned((.0, .02, .15, .17), (.165, .175, .150, .14), .02), (-.56, -.22, -.22), (.56, .04, .22), .009, dark, me)
    ring = turned((.94, .985), (.285, .285), .016)
    sculpt('Binocular rings', lambda P: smax(ring(P), -(length(np.abs(P[0]) - X, P[2]) - .235), .012), (-.68, -1.04, -.34), (.68, -.90, .34), .009, gold, me)
    lens = lambda P: smax(ellipsoid([np.abs(P[0]) - X, P[1], P[2]], (0, -.88, 0), (.27, .07, .27)), length(np.abs(P[0]) - X, P[2]) - .24, .01)
    sculpt('Binocular lenses', lens, (-.62, -1.0, -.27), (.62, -.78, .27), .009, glass, me)
    sculpt('Binocular eyepieces', lambda P: slab(length(np.abs(P[0]) - X, P[2]) - .125, P[1], -.03, -.012 + .02, .004), (-.5, -.06, -.16), (.5, .03, .16), .008, glass, me)

    def wheel(P):
        a = np.arctan2(P[2] - .10, P[0])
        return slab(length(P[0], P[2] - .10) - .088 + .006 * np.cos(a * 18), P[1], -.52, -.28, .02)
    sculpt('Binocular wheel', wheel, (-.12, -.55, -.02), (.12, -.25, .22), .0065, gold, me)
    me['grip.L'], me['grip.R'] = (.60, -.55, 0), (-.60, -.55, 0)
    return me


def notebook(stage, color='#79452b'):
    """A leather field notebook with an elastic band and a pencil. Origin: on the ground under its middle, cover up."""
    me = prop('Notebook', stage.props)
    hide = Mat('Notebook leather', color, .56, Specular_IOR_Level=.3)
    hide.set_color(hide.ramp(hide.noise(2.4, 4, .6), [(.3, shade_of(color, .82)), (.7, shade_of(color, 1.18))]))
    hide.printed((.05, -.02, 0), .62, ((1, 0, 0), (0, 1, 0)), '#d3a25f', 99.)
    hide.creases(.45, .07, (1, .7, .5))
    hide.bump(hide.noise(48, 3, .6), .30, .016)
    w, h, t = 1.18, 1.62, .20

    def cover(P):
        x, y, z = P
        s = slab(rounded(x, y, w, h, .10), z, 0, t, .03)
        s = smax(s, -box([x - .16, y, z], (.05, 0, t / 2), (w / 2 + .1, h, t / 2 - .032), .012), .01)
        s = groove(s, np.where(z > t / 2, x + w / 2 - .17, 9), .015, .014)
        cut = np.maximum(mark(x, y, (.05, -.02), .62), t - .010 - z)
        return smax(s, -cut, .006)
    sculpt('Notebook cover', cover, (-w / 2 - .03, -h / 2 - .03, -.02), (w / 2 + .03, h / 2 + .03, t + .02), .0095, hide, me)
    page = Mat('Notebook pages', '#efe4cb', .85)
    page.shade(page.math('MULTIPLY_ADD', page.math('SINE', page.math('MULTIPLY', coords(page)[2], 330.)), .10, .92))
    sculpt('Notebook pages', lambda P: box(P, (.035, 0, t / 2), (w / 2 - .07, h / 2 - .045, t / 2 - .028), .02), (-w / 2, -h / 2, 0), (w / 2, h / 2, t), .010, page, me)
    band = rubber('Notebook band', GREEN)
    sculpt('Notebook band', lambda P: smax(np.abs(box(P, (0, 0, t / 2), (w * .6, h / 2 + .008, t / 2 + .008), .03)) - .008, np.abs(P[0] - .42) - .042, .008), (.33, -h / 2 - .04, -.03), (.51, h / 2 + .04, t + .04), .0075, band, me)
    pen = prop('Pencil', stage.props)
    pen.parent = me
    put(pen, (w / 2 + .10, -.62, .058), (-90, 0, 0))
    hexa = lambda P, r: np.maximum(np.maximum(np.abs(P[0]), np.abs(P[0] * .5 + P[1] * .866)), np.abs(P[0] * .5 - P[1] * .866)) - r
    sculpt('Pencil', lambda P: slab(hexa(P, .055), P[2], .0, 1.12, .008), (-.08, -.08, -.02), (.08, .08, 1.14), .006, enamel('Pencil paint', '#d9962f'), pen)
    sculpt('Pencil tip', lambda P: smax((length(P[0], P[1]) - .056 * (1.32 - P[2]) / .20) * .96, 1.11 - P[2], .005), (-.08, -.08, 1.09), (.08, .08, 1.33), .006, wood('Pencil wood', '#c99a62', '#dcb27c', '#ecca98', (0, 0), 3), pen)
    sculpt('Pencil lead', lambda P: smax((length(P[0], P[1]) - .058 * (1.32 - P[2]) / .20) * .96, 1.262 - P[2], .003), (-.04, -.04, 1.24), (.04, .04, 1.34), .004, Mat('Lead', '#2a2a2c', .4), pen)
    return me


def backpack(stage, color=None, roll=True):
    """The guide's own pack, set down: it stands on the ground with its pockets towards -y and loose straps behind."""
    me = prop('Backpack', stage.props)
    c = color or '#5d5b37'
    cloth = fabric('Loose pack', c, shade_of(c, .86), shade_of(c, 1.13), 44, .32, .82, .08, .12)
    web = fabric('Loose strap', shade_of(c, 1.1), shade_of(c, .98), shade_of(c, 1.24), 48, .30, .85, .08, .12)
    for m in (cloth, web):
        m.creases(.5, .14, (1, .95, .7))
    thread, gold, tan = Mat('Loose thread', shade_of(c, 1.42), .8), metal('Loose brass'), Mat('Loose leather', '#a8683a', .55, Specular_IOR_Level=.35)
    tan.bump(tan.noise(43, 3, .6), .3, .02)
    tan.creases(.4, .08, (1, .7, .5))
    # Its sculpture lives on the guide's back: turn it round and set it on the floor.
    floor, mid = 3.80, 1.74
    back = lambda P: [-P[0], F(mid) - P[1], P[2] + F(floor)]

    def settle(fn):
        def f(P):
            x, y, z = P
            # Slightly slumped, wider at the foot, and flat where it stands
            k = 1 + .05 * np.exp(-(z / .7) ** 2)
            return smax(fn(back([x / k, y / k + .02 * np.sin(z), z])), .0 - z, .09)
        return f
    body, pockets, bed = settle(parts.pack_body), settle(parts.pack_pockets), settle(parts.bedroll)
    sculpt('Pack body', body, (-1.6, -.95, -.05), (1.6, .85, 2.9), .021, cloth, me)
    sculpt('Pack pockets', pockets, (-2.2, -1.15, -.05), (2.2, .75, 2.2), .018, cloth, me)
    if roll:
        sculpt('Pack roll', bed, (-1.85, -.55, 2.5), (1.85, .75, 3.75), .018, web, me)
    # Two leather straps close the front pocket
    for s in (-1, 1):
        belt = lambda P, s=s: smax(np.abs(pockets(P) - .022) - .020, smax(np.abs(P[0] - .50 * s) - .085, np.maximum(np.abs(P[2] - 1.47) - .40, P[1] + .55), .02), .02)
        sculpt('Pack belt', belt, (.38 * s - (.0 if s > 0 else .26), -1.15, 1.0), (.38 * s + (.26 if s > 0 else 0.), -.45, 1.95), .011, tan, me)
        p, _ = snap(pockets, [[.50 * s, -1.05, 1.30]], .05)
        b = prop('Pack buckle', stage.props)
        b.parent, b.location = me, p[0]
        b.rotation_euler = (math.radians(90), 0, 0)
        sculpt('Pack buckle', ring_buckle(.135, .10, .030), (-.2, -.16, -.08), (.2, .16, .08), .008, gold, b)
    e = np.linspace(-.80, .80, 60)
    stitch('Pack stitches', pockets, [np.stack([e, 0 * e - 1.1, 0 * e + 1.565], 1)] + [np.stack([0 * z + .82 * s, 0 * z - 1.08, z], 1) for s in (-1, 1) for z in [np.linspace(.62, 1.40, 30)]], thread, me)
    stitch('Pack lid stitches', body, [np.stack([x, 0 * x - .85, 0 * x + 2.27], 1) for x in [np.linspace(-1.2, 1.2, 70)]], thread, me)
    # Shoulder straps fall in loose arcs behind and beside it
    for s in (-1, 1):
        line = bend([(.62 * s, .58, 2.62), (.72 * s, .92, 2.52), (.95 * s, 1.22, 1.85), (1.14 * s, 1.26, 1.10), (1.18 * s, 1.12, .48), (1.12 * s, .78, .20), (1.0 * s, .50, .24)], 12)

        def ribbon(P, line=line):
            # Webbing keeps its width along x and follows the line in the y-z plane
            d, mid = None, None
            for a, b in zip(line, line[1:]):
                v = b - a
                t = np.clip(((P[1] - F(a[1])) * F(v[1]) + (P[2] - F(a[2])) * F(v[2])) / F(v[1] ** 2 + v[2] ** 2), 0, 1)
                e, x = length(P[1] - F(a[1]) - t * F(v[1]), P[2] - F(a[2]) - t * F(v[2])), F(a[0]) + t * F(v[0])
                mid = x if d is None else np.where(e < d, x, mid)
                d = e if d is None else np.minimum(d, e)
            X = np.abs(P[0] - mid)
            return length(np.maximum(X - .19, 0), np.maximum(d - .035, 0)) - .045 - .022 * step(.17, .09, X)
        x0, x1 = sorted((.35 * s, 1.5 * s))
        sculpt('Loose strap', ribbon, (x0, .3, .0), (x1, 1.45, 2.85), .022, web, me)
    tubes('Pack handle', [bend([(-.24, .52, 2.72), (-.22, .74, 2.94), (0, .80, 3.0), (.22, .74, 2.94), (.24, .52, 2.72)])], .055, web, me)
    return me
