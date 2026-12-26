"""Run inside Blender on a saved guide or discovery scene."""
import bpy
import numpy as np

scene = bpy.context.scene
rig = bpy.data.objects['Mascot Rig']
objects = bpy.data.objects
assert scene.camera and scene.render.film_transparent
assert bpy.data.images['mark.png'].packed_file, 'Pack the mark for standalone use'
assert not any(o.name.startswith(('Brow', 'Freckle', 'Smile')) for o in objects)
for eye in ('Eye.L', 'Eye.R'):
    mesh = objects[eye].data
    assert set(mesh.shape_keys.key_blocks.keys()) == {'Basis', 'Blink', 'Left', 'Right'}
    shader = mesh.materials[0].node_tree.nodes['Principled BSDF']
    color = shader.inputs['Base Color']
    assert not color.is_linked and max(color.default_value[:3]) < .01
    assert shader.inputs['Emission Strength'].default_value == 0.
for side, arm in (('L', 'Arm'), ('R', 'Arm.R')):
    assert not objects[arm].hide_render and not objects[arm].hide_viewport
    joints = [f'{digit}.{j}.{side}' for digit in ('index', 'middle', 'little', 'thumb') for j in (1, 2, 3)]
    assert all(rig.data.bones[j].use_deform and j in objects[arm].vertex_groups for j in joints), 'Every finger joint moves the skin'


def bend(finger, side):
    first, last = (rig.pose.bones[f'{finger}.{j}.{side}'].vector.normalized() for j in (1, 3))
    return np.degrees(np.arccos(np.clip(first.dot(last), -1, 1)))


assert bend('index', 'L') < 25 and bend('middle', 'L') > 90, 'His left hand points'
assert all(bend(finger, 'R') > 90 for finger in ('index', 'middle', 'little')), 'His right hand holds the strap'


def snapshot(frame):
    scene.frame_set(frame)
    transforms = [bone.matrix for bone in rig.pose.bones]
    transforms.extend(objects[n].matrix_world for n in ('Visitor', 'Wing.L', 'Wing.R'))
    controls = [k.value for keys in bpy.data.shape_keys for k in keys.key_blocks[1:]]
    return np.concatenate((np.asarray(transforms).ravel(), controls))


if scene.frame_end == 1:
    assert not rig.animation_data or not rig.animation_data.action
    assert 'Visitor' not in objects
    print('Verified unkeyed guide, packed logo, camera and hands')
else:
    assert scene.render.fps == 24 and scene.frame_start == 1
    first = snapshot(1)
    last = snapshot(scene.frame_end + 1)
    np.testing.assert_allclose(first, last, atol=1e-5)
    assert np.linalg.norm(snapshot(scene.frame_end // 3) - first) > .5
    closed = []
    for frame in range(1, scene.frame_end + 1):
        scene.frame_set(frame)
        left, right = [objects['Eye.' + s].data.shape_keys.key_blocks['Blink'].value for s in 'LR']
        assert abs(left - right) < 1e-5, 'Both eyes should blink together'
        if left > .90:
            closed.append(frame)
    assert 1 <= len(closed) <= 3, closed
    print('Verified loop closure, gesture, synchronized blink, packed logo, camera and hands')
