"""The front page pictures as webp: python scripts/site_web.py CUTOUTS FOLDER. Needs Pillow."""
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

# scene: file, width, height, quality
PICTURES = dict(
    board=('board-day', 2070, 1000, 82), board_dusk=('board-night', 2070, 1000, 82), campfire=('campfire', 1600, 941, 80),
    place=('place', 1200, 960, 80), leave=('leave', 1200, 960, 80), send=('send', 1200, 960, 80),
    organizer=('organizer', 640, 800, 84), team=('team', 360, 360, 86),
    kit_phone=('kit-phone', 480, 480, 84), kit_tags=('kit-tags', 480, 480, 84), kit_map=('kit-map', 480, 480, 84))

if __name__ == '__main__':
    cutouts, folder = map(Path, sys.argv[1:])

    def one(scene):
        name, w, h, quality = PICTURES[scene]
        im = Image.open(cutouts / f'{scene}.png').convert('RGBA')
        assert abs(im.width / im.height - w / h) < .02, (scene, im.size)
        out = folder / f'{name}.webp'
        im.resize((w, h), Image.LANCZOS).save(out, quality=quality, method=6)
        return f'{name} {out.stat().st_size // 1000} KB'
    with ThreadPoolExecutor(4) as pool:
        print(*pool.map(one, PICTURES), sep='\n')
