"""Render several preview scenes in one Blender run, which saves most of the waiting.

./bench.sh props renders/views scripts/props_batch.py renders/views WIDTH SAMPLES QUALITY phone post ...
"""
import pathlib, sys, time
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import kit, stage, props_paint, props_views

out, width, samples, quality, *names = sys.argv[sys.argv.index('--') + 1:]
kit.QUALITY = float(quality)
for name in names:
    t = time.time()
    getattr(props_views, name)(s := stage.Stage(int(width), int(samples)))
    made = time.time()
    s.render(f'{out}/{name}.png')
    print(f'VIEW {name}: made in {made - t:.1f}s, rendered in {time.time() - made:.1f}s')
