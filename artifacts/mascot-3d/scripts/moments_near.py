"""Close-ups for checking contact, several from one scene: moments_near.py OUT WIDTH SAMPLES QUALITY scene:VIEW,VIEW ...

VIEW is a bone (L, R hand, H head, F, G foot), the number of the character, and the camera's yaw, pitch and height: `R_1_40_10_3`.
"""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import bpy
import kit, moments, stage

out, width, samples, quality, *jobs = sys.argv[sys.argv.index('--') + 1:]
kit.QUALITY = float(quality)
moments.fit = lambda *a, **k: None
BONES = {'L': 'hand.L', 'R': 'hand.R', 'H': 'head', 'F': 'foot.L', 'G': 'foot.R'}
for job in jobs:
    name, views = job.split(':')
    getattr(moments, name)(s := stage.Stage(int(width), int(samples)))
    s.ground = None
    rigs = [o for o in s.scene.objects if o.type == 'ARMATURE']
    bpy.context.view_layer.update()
    for v in views.split(','):
        bone, *n = v.split('_')
        who, yaw, pitch, tall = [float(k) for k in n] + [0, 0, 10, 3.6][len(n):]
        rig = rigs[int(who)]
        s.camera(look=tuple(rig.matrix_world @ rig.pose.bones[BONES[bone]].center), tall=tall, yaw=yaw, pitch=pitch)
        s.render(f'{out}/{name}__{v}.png')
