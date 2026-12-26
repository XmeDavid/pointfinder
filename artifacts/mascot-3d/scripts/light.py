"""Cycles on the graphics card when there is one, and the light of an open place: one sun and the sky."""
import math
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


# One light in the sky, and the sky itself. Nothing shines from behind: a second light there draws a bright line around the
# characters, which only happens in a studio. At dusk lanterns, windows and fires in the set add their own.
# lamp: where it stands for a camera at -y, power, colour, width in degrees. sky: overhead, horizon, ground, power.
MOODS = dict(
    day=dict(lamp=((11, -10, 14), 2.5, (1., .96, .90), 14), sky=((.74, .87, 1.), (1., .97, .92), (.62, .60, .42), .72)),
    dusk=dict(lamp=((9, -12, 16), 1.5, (.55, .70, 1.), 20), sky=((.16, .28, .72), (.34, .42, .72), (.10, .12, .18), .58)),
)


def outdoors(sc, yaw=0., mood='day'):
    """Light the scene like an open place. yaw turns the sun with the camera. Calling it again replaces the light."""
    for o in [o for o in sc.collection.objects if o.name.split('.')[0] == 'Sun']:
        bpy.data.objects.remove(o)
    at, power, color, width = MOODS[mood]['lamp']
    l = bpy.data.lights.new('Sun', 'SUN')
    l.energy, l.color, l.angle = power, color, math.radians(width)
    o = bpy.data.objects.new('Sun', l)
    sc.collection.objects.link(o)
    o.rotation_euler = (Matrix.Rotation(yaw, 4, 'Z') @ -Vector(at)).to_track_quat('-Z', 'Y').to_euler()

    up, side, down, power = MOODS[mood]['sky']
    w = sc.world = bpy.data.worlds.new('Sky')
    w.use_nodes = True
    n, link = w.node_tree.nodes, w.node_tree.links.new
    back = n['Background']                               # ground.py turns this one off for the shadow
    geo, axes, height, ramp = (n.new('ShaderNode' + t) for t in ('NewGeometry', 'SeparateXYZ', 'MapRange', 'ValToRGB'))
    height.inputs['From Min'].default_value, height.inputs['From Max'].default_value = 1, -1    # Incoming points back at the viewer
    link(geo.outputs['Incoming'], axes.inputs[0])
    link(axes.outputs['Z'], height.inputs['Value'])
    link(height.outputs[0], ramp.inputs[0])
    link(ramp.outputs[0], back.inputs[0])
    r = ramp.color_ramp
    r.elements[0].position, r.elements[0].color = .42, (*down, 1)
    r.elements[1].position, r.elements[1].color = 1, (*up, 1)
    r.elements.new(.56).color = (*side, 1)
    back.inputs[1].default_value = power


def mood(sc, name='day'):
    """Change the hour: 'day' or 'dusk'. Call it after stage.camera."""
    outdoors(sc, sc.camera.rotation_euler.z, name)
