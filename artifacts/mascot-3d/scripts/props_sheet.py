"""Lay finished cutouts out on one contact sheet.

uv run --with pillow python3 scripts/props_sheet.py CUTOUTS OUT.png
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
WIDTH, MARGIN, GAP = 2800, 70, 70
CREAM, INK = '#e9e2d4', '#194b40'
ROWS = [(900, 'guide_show guide_read guide_tap guide_map guide_gear guide_bottle'),
        (620, 'show_near tap_near map_near bottle_near'),
        (520, 'phone tablet laptop pins'),
        (620, 'post plaque tag cards'),
        (560, 'map_flat map_held flags lantern'),
        (520, 'bottle binoculars notebook backpack backpack_back')]


def cutout(folder, name):
    im = Image.open(folder / f'{name}.png').convert('RGBA')
    return im.crop(im.getchannel('A').point(lambda a: 255 * (a > 8)).getbbox())


def main(folder, out):
    font = ImageFont.truetype(next(iter(sorted(Path('/usr/share/fonts').rglob('DejaVuSans.ttf')))), 24)
    rows = []
    for height, names in ROWS:
        names = names.split()
        ims = [cutout(folder, n) for n in names]
        room = WIDTH - 2 * MARGIN - GAP * (len(ims) - 1)
        # Every picture in a row shares a height, unless the row would overflow
        h = min(height, int(room / sum(i.width / i.height for i in ims)))
        rows.append((h, names, [i.resize((round(i.width * h / i.height), h), Image.LANCZOS) for i in ims]))
    sheet = Image.new('RGB', (WIDTH, MARGIN + sum(h + 90 for h, *_ in rows)), CREAM)
    draw, y = ImageDraw.Draw(sheet), MARGIN
    for h, names, ims in rows:
        space = (WIDTH - 2 * MARGIN - sum(i.width for i in ims)) / len(ims)
        x = MARGIN + space / 2
        for n, im in zip(names, ims):
            sheet.paste(im, (round(x), y), im)
            draw.text((x + im.width / 2, y + h + 14), n.replace('_', ' '), INK, font, 'ma')
            x += im.width + space
        y += h + 90
    sheet.save(out)


main(Path(sys.argv[1]), sys.argv[2])
