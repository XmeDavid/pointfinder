"""Checks the character files. blender -b --factory-startup -P characters_check.py -- GUIDE_BEFORE GUIDE_AFTER FRIEND..."""
import sys
import bpy
import numpy as np


def load(path):
    bpy.ops.wm.open_mainfile(filepath=path)
    objects = {o.name: o for o in bpy.data.collections['Mascot'].objects}
    rig = objects['Mascot Rig']
    meshes = {}
    for n, o in objects.items():
        if o.type == 'MESH':
            v = np.empty(len(o.data.vertices) * 3, np.float32)
            o.data.vertices.foreach_get('co', v)
            groups = [g.name for g in o.vertex_groups]
            meshes[n] = v, len(o.data.polygons), groups, sum(g.weight for i in range(0, len(o.data.vertices), 50) for g in o.data.vertices[i].groups)
            assert not groups or all(g in rig.data.bones for g in groups), (n, groups)
            for eye in ('Eye.L', 'Eye.R'):
                assert set(objects[eye].data.shape_keys.key_blocks.keys()) == {'Basis', 'Blink', 'Left', 'Right'}
    return meshes, {b.name: np.array(b.matrix_local) for b in rig.data.bones}


before, after, *friends = sys.argv[sys.argv.index('--') + 1:]
a, bones = load(before)
b, same = load(after)
assert a.keys() == b.keys(), a.keys() ^ b.keys()
for n in a:
    assert a[n][1:3] == b[n][1:3] and abs(a[n][3] - b[n][3]) < 1e-3 and np.array_equal(a[n][0], b[n][0]), n
print('CHECK guide unchanged:', len(a), 'meshes')
for path in friends:
    m, rest = load(path)
    assert {'Arm', 'Arm.R', 'Eye.L', 'Eye.R', 'Head'} <= m.keys()
    assert all(np.allclose(rest[n], bones[n]) for n in bones)
    print('CHECK', path, 'extra bones:', sorted(rest.keys() - bones.keys()), 'vertices:', sum(len(v[0]) // 3 for v in m.values()))
