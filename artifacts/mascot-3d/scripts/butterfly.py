"""A tiny visitor for the trail shot. Position is relative to the posed index finger."""
import math
import bpy
import numpy as np
from mathutils import Vector


def build(rig):
    col = bpy.data.collections.new('Butterfly')
    bpy.context.scene.collection.children.link(col)

    def empty(name, parent):
        ob = bpy.data.objects.new(name, None)
        col.objects.link(ob)
        ob.parent = parent
        ob.empty_display_size = .1
        return ob

    body = empty('Visitor', rig)
    wings = [empty('Wing.'+s, body) for s in ('L','R')]

    def color(label, h):
        m = bpy.data.materials.new(label)
        m.use_nodes = True
        c = tuple((int(h[i:i+2],16)/255)**2.2 for i in (0,2,4)) + (1.,)
        m.diffuse_color = c
        bs = m.node_tree.nodes['Principled BSDF']
        bs.inputs['Base Color'].default_value = c
        bs.inputs['Roughness'].default_value = .66
        bs.inputs['Emission Color'].default_value = c
        bs.inputs['Emission Strength'].default_value = .17
        return m

    velvet = color('Velvet', '4f2816')
    gold = color('Buttercup', 'ffb621')
    orange = color('Clementine', 'f67b15')
    cream = color('Sun spot', 'fff1ba')

    def ball(parent, name, pos, size, mat, turn=0, axis=None):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, location=pos)
        o = bpy.context.object
        o.name, o.parent, o.scale = name, parent, size
        for c in list(o.users_collection):
            c.objects.unlink(o)
        col.objects.link(o)
        if axis is None:
            o.rotation_euler[2] = turn
        else:
            o.rotation_euler = Vector(axis).to_track_quat('Z','Y').to_euler()
        o.data.materials.append(mat)
        o.data.shade_smooth()

    def filament(a,b,r=.006):
        p,q = Vector(a),Vector(b)
        ball(body,'Filament',(p+q)*.5,(r,r,(p-q).length*.56),velvet,axis=q-p)

    ball(body,'Abdomen',(.052,0,.0),(.184,.039,.045),velvet)
    ball(body,'Head',(-.122,0,.024),(.066,.065,.069),velvet)
    for k, wing in zip((1,-1),wings):
        bend, tip = (-.241,.068*k,.141),(-.36,.125*k,.185)
        filament((-.134,.026*k,.059),bend,.008)
        filament(bend,tip,.007)
        ball(body,'Club',tip,(.017,.016,.017),velvet)
        for x in (-.075,.073):
            filament((x,0,0),(x*1.19,k*.057,-.105),.009)
        for fore in (True,False):
            # Rounded, tapered two-sided wings. Inlays follow both wing surfaces.
            x,y = (-.135,.326) if fore else (.165,.252)
            rx,ry,h = (.255,.378,.026) if fore else (.21,.268,.022)
            a = .447 if fore else -.535
            def at(dx,dy,z=0.):
                return x+dx*math.cos(a)-dy*math.sin(a), k*(y+dx*math.sin(a)+dy*math.cos(a)),z
            ball(wing,'Wing edge',at(0,0),(rx,ry,h),velvet,a*k)
            for sign in (1,-1):
                ball(wing,'Auburn',at(0,-.046,.012*sign),(rx*.92,ry*.85,.019),orange,a*k)
                ball(wing,'Amber',at(-.023,-.085,.022*sign),(rx*.77,ry*.66,.016),gold,a*k)
                for j in (-1,0,1):
                    ball(wing,'Speckle',at(j*rx*.43,ry*(.865-.107*abs(j)),.014*sign),
                         (.026,.019,.01),cream,k*(a-j*.5))
    return body, wings


def fly(visitor, rig, u):
    body, wings = visitor
    bone = rig.pose.bones['index.3.L']
    tip = bone.tail - .10 * bone.vector.normalized()
    step = lambda a,b: max(0,min(1,(u-a)/(b-a)))
    flight = step(.056,.43)
    rise = math.sin(math.pi*flight)**2
    flutter = min(1., 6*rise)
    body.location = tip + Vector((rise*(.36+.37*math.cos(5*flight)), -.08,
                          .213+rise*(1.25+.118*math.sin(10*math.pi*flight))))
    body.rotation_euler = (0,.159+.19*rise, .36-.24*rise)
    opening = 54+10*math.cos(8*math.pi*u)+flutter*(3+24*math.sin(10*math.pi*flight))
    for k, wing in zip((1,-1),wings):
        wing.rotation_euler.x = k*math.radians(opening)
