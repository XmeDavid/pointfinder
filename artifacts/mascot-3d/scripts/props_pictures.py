"""Draws the pictures that the props show: phone screens, the trail map and the two cards.

uv run --with numpy --with pillow python3 scripts/props_pictures.py CHECKOUT [name ...]

CHECKOUT is a PointFinder checkout with web/node_modules: colours come from its tokens, letters and icons from the app.
Needs a Chromium headless shell (CHROME) and qrencode. The results are committed to textures/, so scenes never run this.
"""
import base64, glob, io, json, math, os, pathlib, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

ROOT = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parent.parent / 'textures'
CHROME = os.environ.get('CHROME') or sorted(glob.glob(os.path.expanduser('~/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell')))[-1]
TOKENS = json.loads((ROOT / 'design-system/tokens.json').read_text())


def token(path):
    d = TOKENS
    for k in path.split('/'):
        d = d[k]
    return d['$value']


def c(name):
    return token('color/light/' + name)


def icon(name, size=20, color='currentColor', width=2):
    """One of the app's Lucide icons."""
    js = (ROOT / f'web/node_modules/lucide-react/dist/esm/icons/{name}.js').read_text()
    nodes = re.findall(r'\[\s*"(\w+)",\s*\{([^}]*)\}', js)
    body = ''.join('<%s %s/>' % (tag, ' '.join(f'{k}={v}' for k, v in re.findall(r'(\w+): ("[^"]*")', at) if k != 'key')) for tag, at in nodes)
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="{color}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round">{body}</svg>'


def mark(size, color):
    d = re.search(r'\sd="([^"]+)"', (ROOT / 'design-system/brand/pointfinder-mark.svg').read_text()).group(1)
    return f'<svg width="{size}" height="{size}" viewBox="60 60 392 392"><path fill="{color}" fill-rule="evenodd" d="{d}"/></svg>'


def shoot(name, html, w, h, scale):
    fonts = ROOT / 'web/public/fonts'
    css = (fonts / 'inter.css').read_text() + (fonts / 'gabarito-jetbrains-mono.css').read_text()
    css = re.sub(r'url\([^)]*?([\w-]+\.woff2)[^)]*\)', lambda m: f'url(file://{fonts}/{m.group(1)})', css)
    page = f'''<!doctype html><meta charset=utf-8><style>{css}
    *{{box-sizing:border-box;margin:0}} body{{width:{w}px;height:{h}px;overflow:hidden;position:relative;font:400 16px/1.4 Inter;color:{token('dataColor/atlasInk')};-webkit-font-smoothing:antialiased}}
    svg{{display:block}} .abs{{position:absolute}} .row{{display:flex;align-items:center}}
    .card{{background:#fff;border:1px solid #d6d8ca;border-radius:12px}} .up{{box-shadow:0 12px 32px -16px #0000003d,0 2px 6px #0000001f}}
    .btn{{display:flex;align-items:center;justify-content:center;gap:8px;height:48px;border-radius:8px;background:{c('action/primary')};color:#fff;font-weight:600}}
    .ib{{width:40px;height:40px;border:1px solid #d6d8ca;border-radius:8px;display:grid;place-items:center;background:#fff}}
    .title{{font-family:Gabarito;font-weight:700;line-height:1.2}} .mut{{color:{c('content/muted')}}}
    </style>{html}'''
    with tempfile.TemporaryDirectory() as t:
        p = pathlib.Path(t) / 'page.html'
        p.write_text(page)
        subprocess.run([CHROME, '--no-sandbox', '--hide-scrollbars', '--allow-file-access-from-files', f'--force-device-scale-factor={scale}',
                        f'--window-size={w},{h}', '--virtual-time-budget=2000', f'--screenshot={t}/out.png', f'file://{p}'], check=True, capture_output=True, timeout=50)
        im = Image.open(f'{t}/out.png').convert('RGB')
    im.save(OUT / name)
    print(name, im.size, (OUT / name).stat().st_size // 1024, 'KB')


# ------------------------------------------------------------------ country
def noise(rng, w, h, cells):
    g = Image.fromarray(rng.random((max(int(cells * h / w), 2) + 3, cells + 3)).astype(np.float32))
    return np.asarray(g.resize((w, h), Image.BICUBIC)) - .5


def country(w, h, seed, lakes, hills, rivers, style, step=.075):
    """A shaded map picture as a data URL. Positions and sizes are fractions of the width."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w] / w
    z = .9 * noise(rng, w, h, 3) + .42 * noise(rng, w, h, 7) + .10 * noise(rng, w, h, 15)
    for hx, hy, r, a in hills:
        z += a * np.exp(-((x - hx) ** 2 + (y - hy) ** 2) / r ** 2)
    shore = np.full((h, w), 9.)
    for lx, ly, rx, ry in lakes:
        a = np.arctan2(y - ly, x - lx)
        wob = 1 + .16 * np.sin(2 * a + lx * 40) + .09 * np.sin(3 * a + ly * 50) + .05 * np.sin(5 * a)
        shore = np.minimum(shore, (np.hypot((x - lx) / rx, (y - ly) / ry) / wob - 1) * min(rx, ry))
    for k, river in enumerate(rivers):
        pts = spline(river, 8)
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            dx, dy = bx - ax, by - ay
            t = np.clip(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1)
            shore = np.minimum(shore, np.hypot(x - ax - t * dx, y - ay - t * dy) - style['river'] * (1 - .35 * k))
    z -= .35 * np.exp(-np.maximum(shore, 0) / .05)
    gy, gx = np.gradient(z, 1 / w)
    px = 1 / w
    rgb = lambda s: np.array([int(s[i:i + 2], 16) for i in (1, 3, 5)], float)
    over = lambda im, color, k: im + (rgb(color) - im) * np.clip(k, 0, 1)[..., None]
    im = np.ones((h, w, 3)) * rgb(style['land'])
    im = over(im, style['high'], (z - .15) * 1.3)
    wood = noise(rng, w, h, 5) + .5 * noise(rng, w, h, 13) + .12 * noise(rng, w, h, 60)
    im = over(im, style['wood'], (wood - .06) / .012)
    im *= (1 + style['shade'] * np.clip(-(gx * .7 + gy * .7) / 6, -1, 1))[..., None]
    slope = np.hypot(gx, gy) + 1e-6
    for every, width, k in ((step, style['line'], .55), (step * 5, style['line'] * 1.9, .8)):
        d = np.abs((z / every + .5) % 1 - .5) * every / slope
        im = over(im, style['contour'], k * np.clip((width - d) / px + .5, 0, 1) * (shore > 0))
    im = over(im, style['bank'], np.clip((style['line'] * 2.2 - shore) / px + .5, 0, 1))
    im = over(im, style['water'], np.clip(-shore / px + .5, 0, 1))
    im = over(im, style['deep'], np.clip(-(shore + .022) / px + .5, 0, 1) * .55)
    b = io.BytesIO()
    Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(b, 'PNG')
    return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()


def spline(p, n=14):
    p = np.asarray(p, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = [.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t ** 2 + (3 * b - a - 3 * d + e) * t ** 3) for a, b, d, e in zip(p, p[1:], p[2:], p[3:])]
    return np.vstack(out + [p[-2:-1]])


def line(points, scale):
    return 'M' + 'L'.join(f'{a * scale:.1f} {b * scale:.1f}' for a, b in spline(points))


# ------------------------------------------------------------------ phone screens, 390 x 844
W, H = 390, 844
INK = token('dataColor/atlasInk')
GREEN, BLUE = c('status/completed'), c('status/checkedIn')
APP = dict(land='#e6ebdf', high='#f1f0e2', wood='#cfdfc2', contour='#b9c4ab', water='#a9d3e6', deep='#8fc3dd', bank='#8db9cb', shade=.16, line=.0011, river=.011)


def status_bar(color=INK):
    return f'''<div class="abs row" style="left:0;right:0;top:0;height:50px;padding:6px 28px 0 44px;justify-content:space-between;font-weight:600;font-size:16px;color:{color}">
    <span>10:24</span><span class=row style="gap:6px"><svg width=18 height=12><g fill="{color}"><rect y=8 width=3 height=4 rx=1 /><rect x=5 y=5 width=3 height=7 rx=1 /><rect x=10 y=2.5 width=3 height=9.5 rx=1 /><rect x=15 width=3 height=12 rx=1 /></g></svg>
    <svg width=27 height=13><rect x=.5 y=.5 width=22 height=12 rx=3.5 fill=none stroke="{color}" opacity=.5 /><rect x=2 y=2 width=17 height=9 rx=2 fill="{color}"/><rect x=24 y=4 width=2 height=5 rx=1 fill="{color}" opacity=.5 /></svg></span></div>
    <div class=abs style="left:128px;bottom:8px;width:134px;height:5px;border-radius:9px;background:{color}"></div>'''


def pin(state, width=32):
    """The app's base pin (components/map/BasePin.tsx)."""
    name, body, edge, glyph = dict(done=('check', GREEN, '#fff', '#fff'), here=('nfc', BLUE, '#fff', '#fff'), open=('map-pin', '#fff', c('content/muted'), c('content/muted')))[state]
    d = 'M16 39c-.7 0-1.3-.3-1.8-.9C8.7 31.4 3 24.5 3 16a13 13 0 0 1 26 0c0 8.5-5.7 15.4-11.2 22.1-.5.6-1.1.9-1.8.9Z'
    return f'''<span style="position:relative;display:block;width:{width}px;height:{width * 1.25}px"><svg width={width} height={width * 1.25} viewBox="0 0 32 40" style="filter:drop-shadow(0 1px 1.5px #0004)"><path d="{d}" fill="{body}" stroke="{edge}" stroke-width=2 stroke-linejoin=round /></svg>
    <span class=abs style="left:0;top:0;width:{width}px;height:{width}px;display:grid;place-items:center">{icon(name, width * .46, glyph, 2.5)}</span></span>'''


def screen_map():
    land = country(W * 3, H * 3, 11, [(.80, 1.28, .17, .12), (.13, .82, .12, .09)], [(.35, 1.0, .25, .6), (.85, .75, .22, .5), (.2, 1.6, .2, .4)],
                   [[(.80, 1.28), (.98, 1.05), (.86, .92), (.93, .5), (1.1, .4)]], APP)
    pins = ''
    for x, y, state, label in ((.17, 1.44, 'done', 'Lookout'), (.27, 1.13, 'done', 'Old mill'), (.76, .56, 'open', 'Watchtower'), (.64, .84, 'open', 'Tall pine'), (.50, 1.06, 'here', 'Stone bridge')):
        big = state == 'here'
        w = 42 if big else 34
        foot = '<span class=abs style="left:50%;bottom:-5px;width:30px;height:11px;margin-left:-15px;border-radius:50%;background:#14261b40;box-shadow:0 0 0 2px #fff"></span>' if big else ''
        pins += f'''<div class=abs style="left:{x * W}px;top:{y * W}px;transform:translate(-50%,-{w * 1.25}px);display:grid;justify-items:center"><span style="position:relative">{foot}{pin(state, w)}</span>
        <span style="margin-top:7px;padding:2px 7px;border-radius:6px;background:#fffffff2;font-size:{13 if big else 12}px;font-weight:600;box-shadow:0 1px 2px #0002;white-space:nowrap">{label}</span></div>'''
    me = (.41 * W, 1.21 * W)
    html = f'''<img class=abs style="inset:0;width:100%;height:100%" src="{land}">
    <svg class=abs style="inset:0" width={W} height={H}><circle cx={me[0]} cy={me[1]} r=24 fill="{BLUE}" opacity=.18 /><circle cx={me[0]} cy={me[1]} r=8.5 fill="{c('visualization/mapCurrentLocation')}" stroke="#fff" stroke-width=3 /></svg>{pins}
    {status_bar()}
    <div class="abs card up row" style="left:12px;right:12px;top:56px;padding:6px 6px 6px 14px;justify-content:space-between"><div class=row style="gap:8px"><div><div class=title style="font-size:18px">Ridge trail day</div><div class=mut style="font-size:14px">Otters · 2 of 5</div></div><span class=mut>{icon('chevron-right', 18)}</span></div>
      <div class=row style="gap:6px"><span class=ib style="width:44px;height:44px">{icon('bell')}</span><span class=ib style="width:auto;height:44px;padding:0 13px;grid-auto-flow:column;gap:8px;font-size:15px;font-weight:500">{icon('menu', 18)} Menu</span></div></div>
    <div class="abs row" style="left:12px;right:12px;bottom:196px;justify-content:space-between"><span class="card up row" style="height:44px;padding:0 13px;gap:8px;font-size:15px;font-weight:500">{icon('info', 16)} Legend</span><span class="ib up" style="width:44px;height:44px">{icon('locate-fixed')}</span></div>
    <div class="abs card up" style="left:12px;right:12px;bottom:28px;padding:14px"><div class=row style="gap:14px;margin-bottom:14px">{pin('here', 36)}<div style="flex:1"><div class=mut style="font-size:14px">You're here</div><div class=title style="font-size:20px">Stone bridge</div><div class=mut style="font-size:14px">Checked in</div></div><span class=mut>{icon('chevron-right')}</span></div>
      <div class=btn>Solve the challenge</div></div>'''
    shoot('screen_map.png', html, W, H, 3)


def bridge(w, h):
    arch = ''.join(f'<path d="M{x - 27} {h} V{h * .66} a27 30 0 0 1 54 0 V{h} Z" fill="#8fc3dd"/><path d="M{x - 27} {h * .66} a27 30 0 0 1 54 0" fill=none stroke="#7b6c57" stroke-width=5 />' for x in (72, 163, 254))
    trees = ''.join(f'<g transform="translate({x} {y}) scale({s})"><path d="M0-46 17-14H8L23 8H-23L-8-14H-17Z" fill="{col}"/><rect x=-3 y=8 width=6 height=9 fill="#6e4a2f"/></g>' for x, y, s, col in
                    ((26, 62, .9, '#2f6b4a'), (62, 57, .7, '#478058'), (268, 60, 1., '#2f6b4a'), (300, 66, .8, '#478058'), (225, 54, .55, '#5c9166')))
    return f'''<svg width="{w}" height="{h}" viewBox="0 0 326 {h}" preserveAspectRatio="xMidYMid slice"><rect width=326 height={h} fill="#f6e3bd"/><circle cx=196 cy=36 r=19 fill="#fff4d8"/><path d="M0 {h * .48} Q60 18 132 {h * .42} T326 {h * .34} V{h} H0Z" fill="#a9c18b"/>{trees}
    <path d="M0 {h * .56} Q163 {h * .28} 326 {h * .56} V{h} H0Z" fill="#b3a084"/><path d="M0 {h * .56} Q163 {h * .28} 326 {h * .56}" fill=none stroke="#7b6c57" stroke-width=6 />{arch}<path d="M0 {h - 13} q20-7 41 0 t41 0 41 0 41 0 41 0 41 0 41 0 41 0 V{h} H0Z" fill="#6daccb"/></svg>'''


def screen_challenge():
    html = f'''<div class=abs style="inset:0;background:{c('surface/canvas')}"></div>{status_bar()}
    <div class=abs style="left:16px;right:16px;top:62px;display:flex;flex-direction:column;gap:16px">
    <div class="row mut" style="gap:6px;font-weight:500">{icon('chevron-left', 18)} Map</div>
    <div class=row style="gap:16px">{pin('here', 38)}<div><div class=title style="font-size:29px">Stone bridge</div><div class=mut>Checked in 10:24</div></div></div>
    <div style="border-radius:12px;overflow:hidden">{bridge(358, 193)}</div>
    <div style="font-size:18px;line-height:1.55">Walk down to the river together. How many arches carry the bridge?</div></div>
    <div class=abs style="left:16px;right:16px;bottom:122px"><div style="font-weight:600;margin-bottom:8px">Your answer</div><div class="card mut" style="height:104px;padding:13px 15px;font-size:18px">Type your answer</div></div>
    <div class=abs style="left:0;right:0;bottom:0;height:104px;border-top:1px solid #d6d8ca;padding:13px 12px"><div class=btn style="height:50px;font-size:17px">Send answer</div></div>{status_bar()}'''
    shoot('screen_challenge.png', html, W, H, 3)


def screen_checkin():
    guide = base64.b64encode((ROOT / 'web/public/scenes/arrived.webp').read_bytes()).decode()
    html = f'''<div class=abs style="inset:0;background:{c('surface/canvas')}"></div>{status_bar()}
    <div class=abs style="left:0;right:0;top:128px;display:grid;justify-items:center"><span style="position:relative"><span class=abs style="left:50%;bottom:-13px;width:78px;height:27px;margin-left:-39px;border-radius:50%;background:#14261b40"></span>{pin('here', 112)}</span></div>
    <div class=abs style="left:24px;right:24px;top:314px;text-align:center"><div class=mut style="font-size:19px">You're at</div><div class=title style="font-size:38px;margin-top:3px">Stone bridge</div></div>
    <div class=abs style="left:0;right:0;top:414px;display:grid;justify-items:center"><img width=330 height=330 src="data:image/webp;base64,{guide}"></div>'''
    shoot('screen_checkin.png', html, W, H, 3)


# ------------------------------------------------------------------ paper
PAPER = dict(land='#dcdcb2', high='#efe4c6', wood='#a3b97c', contour='#a98a55', water='#7fc0d6', deep='#5da9c6', bank='#3f86a5', shade=.17, line=.0008, river=.0055)


def trail_map():
    """The sheet of paper_map: 3 x 2, folded into 4 x 2 panels."""
    w, h, s = 1200, 800, 2
    route = [(.10, .50), (.19, .43), (.25, .29), (.38, .22), (.47, .33), (.45, .46), (.58, .53), (.71, .49), (.77, .35), (.90, .27)]
    lakes = [(.60, .27, .085, .058), (.20, .56, .05, .032), (.86, .54, .055, .036)]
    land = country(w * s, h * s, 5, lakes, [(.36, .36, .10, .8), (.80, .16, .12, .8), (.10, .2, .1, .5), (.68, .60, .1, .35)],
                   [[(.60, .27), (.55, .13), (.60, -.02)], [(.60, .27), (.68, .37), (.655, .46), (.76, .56), (.86, .54)]], PAPER, .085)
    side = [[(.25, .29), (.13, .17), (.20, .03)], [(.47, .33), (.52, .38), (.60, .36)], [(.71, .49), (.80, .45), (1.0, .43)], [(.38, .22), (.42, .10), (.37, -.02)]]
    svg = ''
    for p in side:
        svg += f'<path d="{line(p, w)}" fill=none stroke="#fbf4da" stroke-width=7 /><path d="{line(p, w)}" fill=none stroke="#9a7b4d" stroke-width=1.6 stroke-dasharray="7 5"/>'
    svg += f'<path d="{line(route, w)}" fill=none stroke="#fff8e4" stroke-width=15 stroke-linecap=round /><path d="{line(route, w)}" fill=none stroke="#b5482f" stroke-width=6.5 stroke-dasharray="15 11" stroke-linecap=round />'
    for i, col in ((0, '#174a32'), (2, '#174a32'), (4, '#174a32'), (6, '#174a32'), (9, '#b5482f')):
        x, y = route[i][0] * w, route[i][1] * w
        svg += f'<g transform="translate({x} {y})"><ellipse cy=2 rx=13 ry=5 fill="#0003"/><path d="M0 0C-9-15-25-25-25-42a25 25 0 0 1 50 0C25-25 9-15 0 0Z" fill="{col}" stroke="#fff8e4" stroke-width=4 /><circle cy=-42 r=10 fill="#fff8e4"/></g>'
    for x, y in ((.33, .47), (.355, .485), (.31, .49), (.70, .12), (.725, .135), (.92, .14), (.05, .34), (.07, .355), (.52, .60), (.54, .59)):
        svg += f'<path transform="translate({x * w} {y * w}) scale(.62)" d="M0-46 17-14H8L23 8H3V20H-3V8H-23L-8-14H-17Z" fill="#4f7a3f"/>'
    svg += f'<g transform="translate({.93 * w} {.085 * w})"><circle r=42 fill="#f7efd6" stroke="#174a32" stroke-width=2.5 /><path d="M0-36 9 0H-9Z" fill="#b5482f"/><path d="M0 36 9 0H-9Z" fill="#174a32"/><path d="M-30 0H-13M13 0H30" stroke="#174a32" stroke-width=3 /></g>'
    # Creases: a worn light line with a soft shadow on one side.
    fold = ''.join(f'<path d="M{x} 0V{h}" stroke="#fffaf0" stroke-width=2.4 opacity=.75 /><path d="M{x + 3} 0V{h}" stroke="#6b5a30" stroke-width=4 opacity=.13 />' for x in (300, 600, 900))
    fold += f'<path d="M0 400H{w}" stroke="#fffaf0" stroke-width=2.4 opacity=.75 /><path d="M0 403H{w}" stroke="#6b5a30" stroke-width=4 opacity=.13 />'
    m = 26
    html = f'''<div class=abs style="inset:0;background:#f7efd9"></div><div class=abs style="inset:{m}px;overflow:hidden;border:2.5px solid #174a32"><div class=abs style="left:-{m}px;top:-{m}px;width:{w}px;height:{h}px"><img style="width:100%;height:100%;display:block" src="{land}"><svg class=abs style="inset:0" width={w} height={h}>{svg}</svg></div></div>
    <div class=abs style="left:46px;bottom:46px;width:104px;height:104px;border-radius:14px;background:#174a32;display:grid;place-items:center">{mark(74, '#f7efd9')}</div>
    <svg class=abs style="inset:0" width={w} height={h}>{fold}</svg>'''
    shoot('trail_map.png', html, w, h, s)


def map_back():
    """The other side of the sheet, drawn as it is seen through it: the cover is the panel that ends up outside."""
    w, h = 1200, 800
    rings = ''.join(f'<path d="{line([(x + r * math.cos(a) * (1 + .13 * math.sin(3 * a + x * 9)), y + r * .8 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 15)], w)}" fill=none stroke="#cdbd94" stroke-width=2 />'
                    for x, y, n in ((.36, .20, 7), (.70, .47, 8), (.13, .52, 6), (.92, .12, 6)) for r in np.arange(1, n) * .026)
    fold = ''.join(f'<path d="M{x} 0V{h}" stroke="#fffaf0" stroke-width=3 opacity=.8 /><path d="M{x + 3} 0V{h}" stroke="#6b5a30" stroke-width=5 opacity=.15 />' for x in (300, 600, 900))
    fold += f'<path d="M0 400H{w}" stroke="#fffaf0" stroke-width=3 opacity=.8 /><path d="M0 403H{w}" stroke="#6b5a30" stroke-width=5 opacity=.15 />'
    html = f'''<div class=abs style="inset:0;background:#efe5cb"></div><svg class=abs style="inset:0" width={w} height={h}>{rings}</svg>
    <div class=abs style="left:300px;top:0;width:300px;height:400px;background:#174a32"></div><div class=abs style="left:350px;top:78px;transform:scaleX(-1)">{mark(200, '#f4ead2')}</div>
    <div class=abs style="left:350px;top:312px;width:200px;height:9px;border-radius:9px;background:#d9962f"></div><svg class=abs style="inset:0" width={w} height={h}>{fold}</svg>'''
    shoot('map_back.png', html, w, h, 1)


def join_card():
    svg = subprocess.run(['qrencode', '-t', 'SVG', '-l', 'M', '-m', '0', '-o', '-', 'https://pointfinder.pt'], check=True, capture_output=True, text=True).stdout
    n = int(re.search(r'viewBox="0 0 (\d+)', svg).group(1))
    cells = ''.join(re.findall(r'<(?:rect|use|path)[^>]*?/>', svg[svg.index('<g id="Pattern"'):]))
    defs = f'<rect width={n} height={n} fill="#fffdf6"/>' + re.sub(r'<rect x="0" y="0" width="\d+" height="\d+" fill="#ffffff"/>', '', cells).replace('#000000', '#14261b')
    html = f'''<div class=abs style="inset:0;background:#174a32"></div><div class=abs style="left:0;right:0;top:34px;display:grid;place-items:center">{mark(118, '#f7efd9')}</div>
    <div class=abs style="left:44px;top:178px;width:392px;height:392px;border-radius:26px;background:#fffdf6;padding:40px"><svg width=312 height=312 viewBox="0 0 {n} {n}" shape-rendering=crispEdges>{defs}</svg></div>
    <div class=abs style="left:0;right:0;bottom:26px;text-align:center;color:#f7efd9;font-size:35px;font-weight:650;letter-spacing:-.3px">pointfinder.pt</div>'''
    shoot('join_card.png', html, 480, 660, 2)


def challenge_card():
    bar = lambda y, w, k: f'<div class=abs style="left:56px;top:{y}px;width:{w}px;height:20px;border-radius:10px;background:#174a32;opacity:{k}"></div>'
    html = f'''<div class=abs style="inset:0;background:#f4ead2"></div><div class=abs style="inset:20px;border:4px solid #174a32;border-radius:34px;opacity:.9"></div>
    <div class=abs style="left:130px;top:82px;width:220px;height:220px;border-radius:50%;background:#174a32;display:grid;place-items:center">{icon('puzzle', 132, '#f4ead2', 1.9)}</div>
    {bar(360, 368, .85)}{bar(408, 368, .42)}{bar(448, 300, .42)}{bar(488, 336, .42)}
    <div class=abs style="left:56px;bottom:62px;width:368px;height:60px;border-radius:16px;background:#b5482f;display:grid;place-items:center">{icon('camera', 36, '#f4ead2', 2.2)}</div>'''
    shoot('challenge_card.png', html, 480, 660, 2)


def workspace():
    im = Image.open(ROOT / 'web/public/landing/workspace.webp').convert('RGB')
    im.save(OUT / 'workspace.png', optimize=True)
    print('workspace.png', im.size)


if __name__ == '__main__':
    jobs = dict(screen_map=screen_map, screen_challenge=screen_challenge, screen_checkin=screen_checkin, trail_map=trail_map, map_back=map_back,
                join_card=join_card, challenge_card=challenge_card, workspace=workspace)
    with ThreadPoolExecutor(4) as pool:
        for r in [pool.submit(jobs[n]) for n in (sys.argv[2:] or jobs)]:
            r.result()
