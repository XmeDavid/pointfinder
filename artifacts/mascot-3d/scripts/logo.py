"""Rasterise the canonical brand mark into a mask for the shirt and cap prints. Run with Pillow installed."""
import re, sys, pathlib
from PIL import Image, ImageDraw
root = pathlib.Path(__file__).resolve().parents[3]
d = re.search(r'\sd="([^"]+)"', (root / 'design-system/brand/pointfinder-mark.svg').read_text()).group(1)
t = re.findall(r'[MLCZ]|-?\d+(?:\.\d+)?', d); pts = []; i = 0; cmd = None
while i < len(t):
    if t[i].isalpha(): cmd = t[i]; i += 1
    if cmd == 'Z': break
    n = 6 if cmd == 'C' else 2; v = list(map(float, t[i:i + n])); i += n
    if cmd == 'C':
        x0, y0 = pts[-1]
        for s in range(1, 25):
            u = s / 24; a, b, c, e = (1-u)**3, 3*u*(1-u)**2, 3*u*u*(1-u), u**3
            pts.append((a*x0+b*v[0]+c*v[2]+e*v[4], a*y0+b*v[1]+c*v[3]+e*v[5]))
    else: pts.append(tuple(v))
S = 8; im = Image.new('L', (512 * S, 512 * S), 0)
ImageDraw.Draw(im).polygon([(x * S, y * S) for x, y in pts], fill=255)
im.resize((1024, 1024), Image.LANCZOS).save(root / 'artifacts/mascot-3d/textures/mark.png')
