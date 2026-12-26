"""The studio: Cycles on the graphics card when there is one, and the warm key, cool fill and orange rims."""
import bpy
from mathutils import Matrix, Vector


def use_cycles(sc, samples):
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.device = 'CPU'
    p = bpy.context.preferences.addons['cycles'].preferences
    if any(device.type == 'OPTIX' for device in p.get_devices_for_type('OPTIX')):
        p.compute_device_type = 'OPTIX'
        sc.cycles.device = 'GPU'
        for device in p.devices:
            device.use = device.type == 'OPTIX'
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'Medium High Contrast'
    sc.view_settings.exposure = 0.0
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'


# Name, position, target, size, power, colour
LIGHTS = [
    ('Key', (8, -13, 16), (0, 0, 6.5), 7, 2630, (1.0, 0.965, 0.92)),
    ('Fill', (-13, -14, 7), (0, 0, 5), 10, 930, (0.86, 0.94, 1.0)),
    ('Bounce', (0, -9, -5), (0, 0, 5), 10, 200, (1.0, 0.62, 0.36)),
    ('Rim left', (-10, 9, 9), (0, 0, 6), 4, 3100, (1.0, 0.55, 0.22)),
    ('Rim right', (11, 10, 9), (0, 0, 6), 5, 1500, (0.95, 0.97, 1.0)),
    ('Skylight', (-3, 1, 16), (0, 0, 6), 7, 550, (.80, .91, 1.)),
]


def studio_lights(sc, center=Vector(), yaw=0., size=1.):
    """Place the lights around a point, turned with the camera. size grows the rig for wide scenes at equal exposure."""
    m = Matrix.Translation(center) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Scale(size, 4)
    for name, at, look, disk, power, color in LIGHTS:
        l = bpy.data.lights.new(name, 'AREA')
        l.shape, l.size, l.energy, l.color = 'DISK', disk * size, power * size * size, color
        o = bpy.data.objects.new(name, l)
        sc.collection.objects.link(o)
        o.location = m @ Vector(at)
        o.rotation_euler = (m @ Vector(look) - o.location).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('Studio')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.86, 0.78, 0.70, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.24


# Power and colour of each light at dusk: a low blue sky, a last warm edge from behind. Lanterns and fires do the rest.
DUSK = {'Key': (.20, (.62, .74, 1.)), 'Fill': (.42, (.50, .64, 1.)), 'Bounce': (.35, (1., .52, .26)),
        'Rim left': (.62, (1., .46, .20)), 'Rim right': (.55, (.52, .62, 1.)), 'Skylight': (.55, (.46, .58, 1.))}


def mood(sc, name='day'):
    """Turn the lights that are already placed to dusk. Call it after stage.camera. 'day' leaves the studio as it is."""
    if name == 'day':
        return
    for ob in sc.collection.objects:
        key = ob.name.split('.')[0]
        if ob.type == 'LIGHT' and key in DUSK:
            k, color = DUSK[key]
            ob.data.energy, ob.data.color = ob.data.energy * k, color
    back = sc.world.node_tree.nodes['Background'].inputs
    back[0].default_value, back[1].default_value = (.36, .46, .78, 1), .22
