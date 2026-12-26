"""Render several page scenes in one Blender run: site_batch.py OUT SAMPLES QUALITY module:scene:width ..."""
import importlib, pathlib, sys, time, traceback
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import kit, stage

out, samples, quality, *jobs = sys.argv[sys.argv.index('--') + 1:]
kit.QUALITY = float(quality)
for job in jobs:
    module, name, width = job.split(':')
    t = time.time()
    try:
        getattr(importlib.import_module(module), name)(s := stage.Stage(int(width), int(samples)))
        s.render(f'{out}/{name}.png')
        print(f'SCENE {name}: {time.time() - t:.0f}s')
    except Exception:
        print(f'FAILED {name}')
        traceback.print_exc()
