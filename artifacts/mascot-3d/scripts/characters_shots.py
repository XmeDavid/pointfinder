"""Several pictures in one Blender run. blender -b -P characters_shots.py -- FOLDER WIDTH SAMPLES SCENE[=WIDTH] ...

A scene is a function in characters_views.py, or poses:WHO for every pose from the front, three-quarter and back.
"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import characters_views as V
from poses import POSES
from stage import Stage

folder, width, samples, *names = sys.argv[sys.argv.index('--') + 1:]
for name in names:
    name, _, own = name.partition('=')
    stage = Stage(int(own or width), int(samples))
    kind, _, who = name.partition(':')
    if not who:
        getattr(V, kind)(stage)
        stage.render(f'{folder}/{kind}.png')
        continue
    me = stage.actor(who)
    # The camera and its lights walk around, so the character is only set up once for each pose.
    stage.scene.render.use_persistent_data = True
    for pose, u in V.CHECKS:
        me.act = POSES[pose]
        stage.perform(me, u)
        for view, yaw in V.VIEWS.items():
            stage.camera(look=(0, 0, 5.6), tall=12.6, yaw=-yaw)
            stage.render(f'{folder}/{who}/{pose}{f"-{u:.2f}" if pose == "walk" else ""}-{view}.png')
