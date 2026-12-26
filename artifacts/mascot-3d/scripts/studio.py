"""Poses, movement, camera and lights.

blender -b mascot.blend -P studio.py -- OUTPUT POSE [yaw] [height px] [samples] [view] [frames] [phase]
Use .blend to save a lit scene with editable keyframes, or .png for a still or frame sequence.
"""
import sys, math, pathlib
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
OUT, POSE = args[0], args[1]
YAW = float(args[2]) if len(args) > 2 else 20
PX = int(args[3]) if len(args) > 3 else 900
SPP = int(args[4]) if len(args) > 4 else 64
VIEW = args[5] if len(args) > 5 else 'full'
FRAMES = int(args[6]) if len(args) > 6 else 1
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from actor import Actor
from poses import POSES
from light import studio_lights, use_cycles
rig = bpy.data.objects['Mascot Rig']
me = Actor(rig)
if POSE == "discovery":
    import trail, butterfly
    trail.trail(rig)
    visitor = butterfly.build(rig)
pb = rig.pose.bones


def pose(u):
    me.reset()
    POSES[POSE](me, u)
    if POSE == "discovery":
        butterfly.fly(visitor, rig, u)
    me.place(yaw=YAW)


# ------------------------------------------------------------------ studio
sc = bpy.context.scene
use_cycles(sc, SPP)

cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
sc.collection.objects.link(cam)
sc.camera = cam
D = 28
VIEWS = {'trail': ((.45,4.86), 12.96), 'full': ((0, 5.35), 12.1), 'head': ((0.3, 8.6), 5.6), 'low': ((0, 2.3), 5.6), 'chest': ((0, 5.6), 5.0), 'boots': ((0, 1.05), 5.6), 'visitor': ((4.03,8.0),3.4), 'point': ((4.07,6.5),2.95), 'belt': ((0, 4.6), 3.6)}
(cx, cz), tall = VIEWS[VIEW]
eye = Vector((cx, -D, 6.4))
target = Vector((cx, 0, cz))
cam.location = eye
cam.rotation_euler = (target - eye).to_track_quat('-Z', 'Y').to_euler()
cam.data.sensor_fit = 'VERTICAL'
cam.data.angle = 2 * math.atan(tall / 2 / (target - eye).length)
cam.data.clip_end = 200
sc.render.resolution_x = sc.render.resolution_y = PX


studio_lights(sc)


def bake_motion():
    # Solve the poses with hidden high-resolution geometry to avoid re-skinning on
    # each intermediate IK step. Each shape is constant for one performance.
    meshes = [o for o in sc.objects if o.type=='MESH' and not o.hide_viewport]
    for o in meshes:
        o.hide_viewport = True
    face = [key for o in meshes if o.data.shape_keys for key in list(o.data.shape_keys.key_blocks)[1:]]
    extras = [visitor[0], *visitor[1]] if POSE == 'discovery' else []
    frames = []
    for f in range(FRAMES+1):
        pose((f % FRAMES)/FRAMES)
        frames.append(([(b.location.copy(), b.rotation_quaternion.copy()) for b in pb],
                       [shape.value for shape in face],
                       [(o.location.copy(), o.rotation_euler.copy()) for o in extras]))
    for o in meshes:
        o.hide_viewport = False
    last = {}
    for f, (bones, shapes, props) in enumerate(frames, start=1):
        for b, (loc, rot) in zip(pb, bones):
            if b.name in last and rot.dot(last[b.name]) < 0:
                rot.negate()
            last[b.name] = rot
            b.location, b.rotation_quaternion = loc, rot
            b.keyframe_insert('rotation_quaternion',frame=f,group=b.name)
            if b.name == 'hips':
                b.keyframe_insert('location',frame=f,group=b.name)
        for shape, amount in zip(face, shapes):
            shape.value = amount
            shape.keyframe_insert('value',frame=f)
        for o, (loc, euler) in zip(extras,props):
            o.location, o.rotation_euler = loc, euler
            o.keyframe_insert('location',frame=f)
            o.keyframe_insert('rotation_euler',frame=f)


def save_scene():
    """Bake the actual transforms and facial controls for native playback in Blender."""
    sc.frame_start, sc.frame_end, sc.render.fps = 1, FRAMES, 24
    sc.render.filepath = '//frames/'
    sc.render.use_persistent_data = True
    pose(float(args[7]) if FRAMES == 1 and len(args) > 7 else 0.)
    if FRAMES > 1:
        bake_motion()
    # Open in camera view with material colours even when a GPU isn't available.
    bpy.ops.object.select_all(action='DESELECT')
    sc.frame_set(1)
    rig.show_in_front = False
    bpy.context.view_layer.objects.active = rig
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                view = area.spaces.active
                view.overlay.show_overlays = False
                view.shading.color_type = 'MATERIAL'
                view.region_3d.view_perspective = 'CAMERA'
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=OUT,compress=True)
    print('SAVED', OUT, FRAMES, 'playback frames')


if OUT.endswith('.blend'):
    save_scene()
elif FRAMES == 1:
    pose(float(args[7]) if len(args)>7 else 0.0)
    sc.render.filepath = OUT
    bpy.ops.render.render(write_still=True)
else:
    sc.render.use_persistent_data = True
    for f in range(FRAMES):
        pose(f / FRAMES)
        sc.render.filepath = f'{OUT[:-4]}/{f:03d}.png'
        bpy.ops.render.render(write_still=True)
print('RENDERED', OUT)
