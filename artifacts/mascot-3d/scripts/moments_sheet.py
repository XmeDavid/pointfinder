"""Contact sheet and web pictures of the moments. Needs Pillow.

python scripts/moments_sheet.py sheet CUTOUTS OUT.png [cell]      on paper, on forest and at 160 px
python scripts/moments_sheet.py web CUTOUTS FOLDER                640 px webp files under 45 KB
python scripts/moments_sheet.py look CUTOUTS OUT.png name ...     a few of them large, on both grounds
"""
import io
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

NAMES = ('guide welcome signin join inbox empty-games empty-play no-results first-base arrived sent approved try-again '
         'finished all-reviewed offline lost club').split()
PAPER, FOREST, INK = '#f6f1e6', '#12201a', '#194b40'


def cutout(folder, name):
    for n in (name, name.replace('-', '_')):
        if (p := Path(folder) / f'{n}.png').exists():
            return Image.open(p).convert('RGBA')


def grid(ims, size, columns, ground, gap=0, label=None):
    rows = -(-len(ims) // columns)
    foot = 34 if label else 0
    out = Image.new('RGB', (columns * (size + gap) + gap, rows * (size + gap + foot) + gap), ground)
    draw = ImageDraw.Draw(out)
    font = ImageFont.truetype(next(iter(sorted(Path('/usr/share/fonts').rglob('DejaVuSans.ttf')))), 22)
    for i, (name, im) in enumerate(ims):
        x, y = gap + i % columns * (size + gap), gap + i // columns * (size + gap + foot)
        if im:
            im = im.resize((size, size), Image.LANCZOS)
            out.paste(im, (x, y), im)
        if label:
            draw.text((x + size / 2, y + size + 4), name, label, font, 'ma')
    return out


def stack(parts):
    out = Image.new('RGB', (max(p.width for p in parts), sum(p.height for p in parts)), PAPER)
    y = 0
    for p in parts:
        out.paste(p, (0, y))
        y += p.height
    return out


def sheet(folder, out, cell=460):
    ims = [(n, cutout(folder, n)) for n in NAMES]
    cell = int(cell)
    small = max(160, 0)
    parts = [grid(ims, cell, 6, PAPER, 14, INK), grid(ims, cell, 6, FOREST, 14, '#e9e2d4'),
             grid(ims, small, 17, PAPER, 8), grid(ims, small, 17, FOREST, 8)]
    width = max(p.width for p in parts)
    wide = []
    for p, c in zip(parts, (PAPER, FOREST) * 2):
        q = Image.new('RGB', (width, p.height), c)
        q.paste(p, ((width - p.width) // 2, 0))
        wide.append(q)
    stack(wide).save(out)


def small(folder, out):
    """Only the 160 px pictures, six to a row, on both grounds."""
    ims = [(n, cutout(folder, n)) for n in NAMES]
    stack([grid(ims, 160, 9, c, 4) for c in (PAPER, FOREST)]).save(out)


def look(folder, out, *names):
    ims = [(n, cutout(folder, n)) for n in names]
    size = min(900, ims[0][1].width)
    stack([grid(ims, size, len(ims), c) for c in (PAPER, FOREST)][:2 if len(names) < 5 else 1]).save(out)


def calm(im):
    """Make the transparency cheap to store: no grain in the shadow, solid figures, edges in steps too fine to see.

    WebP's own alpha_quality does this by using few levels, and that turns the soft shadow into visible rings.
    """
    a = im.getchannel('A')
    only = np.asarray(a.filter(ImageFilter.MaxFilter(5))) < 150            # shadow and nothing else
    k = np.exp(-(np.arange(-10, 11) / 4) ** 2 / 2)

    def soft(x):
        for axis in (0, 1):
            x = np.apply_along_axis(np.convolve, axis, x.astype(float), k / k.sum(), 'same')
        return x
    v = np.asarray(a, float)
    smooth = soft(v * only) / np.maximum(soft(only), 1e-3)
    rim = [np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / 12, 0, 1) for n in v.shape]
    smooth *= np.outer(*rim)                                                # nothing touches the edge
    v = np.where(only, np.round(smooth / 3) * 3, np.where(v >= 248, 255, np.round(v / 6) * 6))
    im.putalpha(Image.fromarray(v.astype(np.uint8)))
    return im


def web(folder, out):
    Path(out).mkdir(parents=True, exist_ok=True)

    def one(n):
        im = calm(cutout(folder, n).resize((640, 640), Image.LANCZOS))
        for quality in range(88, 40, -4):
            b = io.BytesIO()
            im.save(b, 'WEBP', quality=quality, alpha_quality=100, method=4)
            if b.tell() < 45000:
                break
        (Path(out) / f'{n}.webp').write_bytes(b.getvalue())
        return n, quality, b.tell()
    with ThreadPoolExecutor(4) as pool:
        for r in pool.map(one, NAMES):
            print(*r, flush=True)


if __name__ == '__main__':
    globals()[sys.argv[1]](*sys.argv[2:])
