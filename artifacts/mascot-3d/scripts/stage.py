"""Stage a scene: characters from the model files, props, a set, a camera and the studio lights.

blender -b --factory-startup --python-exit-code 1 -P scripts/stage.py -- OUTPUT SCENE [width] [samples] [frames] [quality]

SCENE is `module:function`, or just a function in scenes.py, written as `def name(stage)`. It fills the stage and sets the camera, and may
return a function of the loop phase (0 to 1) that moves things. OUTPUT is a .png (frames > 1 makes a folder of
numbered files) or a .blend. The pictures have a transparent background. Characters are read from this directory
or from MASCOT_MODELS.
"""
import importlib, os, sys, math, pathlib
import bpy
from mathutils import Vector

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import kit
from actor import Actor
from poses import POSES
from light import studio_lights, use_cycles


class Stage:
    def __init__(self, width=1200, samples=48, models=os.environ.get('MASCOT_MODELS', HERE.parent)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.scene, self.models = bpy.context.scene, pathlib.Path(models)
        self.width, self.ground = width, None
        self.props = bpy.data.collections.new('Props')
        self.set = bpy.data.collections.new('Set')
        for c in (self.props, self.set):
            self.scene.collection.children.link(c)
        use_cycles(self.scene, samples)
        self.camera()

    def actor(self, who, pose='relaxed', u=0., at=(0, 0, 0), yaw=0.):
        """Bring in <who>.blend, posed. `pose` is a name from poses.py or a function of (actor, phase)."""
        with bpy.data.libraries.load(str(self.models / f'{who}.blend')) as (there, here):
            here.collections = ['Mascot']
        col = here.collections[0]
        col.name = who
        self.scene.collection.children.link(col)
        me = Actor(next(o for o in col.objects if o.type == 'ARMATURE'))
        me.act = POSES[pose] if isinstance(pose, str) else pose
        me.mark = (at, yaw)
        self.perform(me, u)
        return me

    def perform(self, me, u):
        me.reset()
        me.act(me, u)
        me.place(*me.mark)

    def camera(self, look=(0, 0, 5.35), tall=12.1, yaw=0., pitch=2.1, aspect=1., distance=28.):
        """`tall` is the height of the picture in character units; one character is 10.9 tall.

        Yaw walks the camera to the right of the scene, pitch lifts it (degrees). The lights follow the camera.
        """
        for o in [o for o in self.scene.collection.objects if o.type in ('CAMERA', 'LIGHT')]:
            bpy.data.objects.remove(o)
        a, b = math.radians(yaw), math.radians(pitch)
        look = Vector(look)
        eye = look + distance * Vector((math.sin(a) * math.cos(b), -math.cos(a) * math.cos(b), math.sin(b)))
        cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
        self.scene.collection.objects.link(cam)
        self.scene.camera = cam
        cam.location, cam.rotation_euler = eye, (look - eye).to_track_quat('-Z', 'Y').to_euler()
        cam.data.sensor_fit = 'VERTICAL'
        cam.data.angle = 2 * math.atan(tall / 2 / distance)
        cam.data.clip_end = 400
        r = self.scene.render
        r.resolution_x, r.resolution_y = self.width, round(self.width / aspect)
        size = max(1., tall * max(aspect, 1.) / 12.1)
        studio_lights(self.scene, Vector((look.x, look.y, 0)), a, size)

    def render(self, out):
        out = pathlib.Path(out).resolve()
        self.scene.render.filepath = str(out)
        bpy.ops.render.render(write_still=True)
        if self.ground:
            from ground import lay
            lay(self, out)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:]
    out, name = args[:2]
    width, samples, frames = (int(args[i]) if len(args) > i else d for i, d in ((2, 1200), (3, 48), (4, 1)))
    kit.QUALITY = float(args[5]) if len(args) > 5 else 1.
    stage = Stage(width, samples)
    module, _, scene = name.rpartition(':')
    move = getattr(importlib.import_module(module or 'scenes'), scene)(stage)
    if out.endswith('.blend'):
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str(pathlib.Path(out).resolve()), compress=True)
    elif frames == 1:
        stage.render(out)
    else:
        stage.scene.render.use_persistent_data = True
        for f in range(frames):
            move(f / frames)
            stage.render(f'{out[:-4]}/{f:03d}.png')
    print('STAGED', out)
