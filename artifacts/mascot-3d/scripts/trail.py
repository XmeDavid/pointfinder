"""A removable trail vignette for the discovery performance. All coordinates in rig space."""
import math
import bpy
import numpy as np
from mathutils import Vector
from sdf import mesh, smax, smin, ellipsoid, length, step


def trail(rig):
    col = bpy.data.collections.new('Trail')
    bpy.context.scene.collection.children.link(col)
    rng = np.random.default_rng(85)

    def pigment(name, c, c2=None, scale=3):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        rgb = lambda h: (*[(int(h[i:i+2],16)/255)**2.2 for i in (0,2,4)], 1.)
        m.diffuse_color = rgb(c)
        n, link = m.node_tree.nodes, m.node_tree.links.new
        bs = n['Principled BSDF']
        bs.inputs['Base Color'].default_value = rgb(c)
        bs.inputs['Roughness'].default_value = .84
        bs.inputs['Specular IOR Level'].default_value = .21
        if c2:
            tex = n.new('ShaderNodeTexCoord')
            noise = n.new('ShaderNodeTexNoise')
            noise.inputs['Scale'].default_value = scale
            noise.inputs['Detail'].default_value = 5.
            link(tex.outputs['Object'],noise.inputs[0])
            color = n.new('ShaderNodeValToRGB')
            for e, t, h in zip(color.color_ramp.elements, [.35,.66], [c,c2]):
                e.position, e.color = t, rgb(h)
            link(noise.outputs[0],color.inputs[0])
            link(color.outputs[0],bs.inputs['Base Color'])
            grain = n.new('ShaderNodeTexNoise')
            grain.inputs['Scale'].default_value = 22.
            link(tex.outputs['Object'],grain.inputs[0])
            bump = n.new('ShaderNodeBump')
            bump.inputs['Strength'].default_value = .45
            bump.inputs['Distance'].default_value = .051
            link(grain.outputs[0],bump.inputs['Height'])
            link(bump.outputs[0],bs.inputs['Normal'])
        return m

    granite = pigment('River stone', '666b62','979684',3.6)
    moss = pigment('Meadow', '526c38','8f9e4a',5.8)
    greens = [pigment('Blade', h) for h in ['387043','699c43','a8b446','4d833b']]
    petals = pigment('Petal', 'fff3c7')
    pollen = pigment('Pollen', 'f4a424')

    def obj(name, v, f, mat):
        data = bpy.data.meshes.new(name)
        data.from_pydata(v, [], f)
        data.materials.append(mat)
        data.shade_smooth()
        ob = bpy.data.objects.new(name, data)
        col.objects.link(ob)
        ob.parent = rig
        return ob

    def slab(P):
        # Level at the sole. Small plane breaks and chipped corners over a rounded base.
        x,y,z = P
        a, b = x-1.39,y+1.85
        u, v = .914*a+.406*b, -.406*a+.914*b
        d = ellipsoid([u,v,z], (0,0,.13),(1.49,1.99,1.04),3.15)
        d = smax(d,.62*u+.61*v+.34*z-1.48,.18)
        d = smax(d,-.32*u-.91*v+.63*z-1.855,.15)
        d = smax(d,-.89*u+.45*v+.52*z-1.37,.2)
        d += (.043*np.cos(3*x+z*5)*np.sin(4*y-2*z)+.014*np.cos(x*6+y*12)) * step(.9,.36,z)
        return smax(smax(d,z-.925,.14),-.316-z,.29)

    def ground(P):
        x,y,z = P
        d0 = ellipsoid(P,(-1.33,.06,-.33),(2.27,2.14,.55),2.66)
        d1 = ellipsoid(P,(.08,-1.16,-.39),(2.41,1.81,.566),2.72)
        d = smin(d0,d1,.33)
        d += .037*np.sin(x*4+y*2)*np.sin(y*5-z)
        return smax(smax(d, z-.008,.16), -.38-z,.19)

    for name, fn, mat, lo, hi in [
        ('Outcrop',slab,granite,(-.5,-4.2,-.5),(3.43,.55,1.15)),
        ('Turf',ground,moss,(-3.9,-3.3,-.68),(2.9,2.5,.4))]:
        v,q = mesh(fn,lo,hi,.043)
        obj(name,v.tolist(),q.tolist(),mat)

    # Smooth closed rings for blades, stems, pebbles and flower heads.
    def rings(name, p, a, b, mat, sides=10):
        t = np.arange(sides)*2*np.pi/sides
        v = p[:,None]+a[:,None]*np.cos(t)[None,:,None]+b[:,None]*np.sin(t)[None,:,None]
        i = np.arange(len(p)*sides).reshape(-1,sides)
        j = np.roll(i,-1,1)
        faces = np.stack((i[:-1], j[:-1], j[1:], i[1:]), -1).reshape(-1,4).tolist()
        faces.extend([i[0,::-1].tolist(),i[-1].tolist()])
        obj(name,v.reshape(-1,3).tolist(),faces,mat)

    def bud(p, a, b, c, mat):
        t = np.linspace(-1.55,1.55,16)[:,None]
        rings('Petal' if mat==petals else 'Bud', p+np.sin(t)*c, np.cos(t)*a, np.cos(t)*b, mat,16)

    for x,y,z,w,d,h in [(-2.52,-.90,-.043,.42,.47,.365),(-2.05,-1.38,-.061,.262,.31,.238),
                         (-.32,-2.02,-.084,.476,.55,.40),(.33,-2.86,-.13,.556,.482,.365),
                         (2.72,-2.17,-.03,.458,.56,.381),(2.81,-2.54,-.10,.259,.366,.314),
                         (-2.98,-.37,-.127,.286,.46,.249)]:
        bud(np.array((x,y,z)),np.array((w,0,.04)),np.array((0,d,0)),np.array((0,0,h)),granite)

    def sprig(x,y,z,size):
        for j in range(9):
            yaw = (j+rng.uniform(-.35,.35))*.698
            height = size * rng.uniform(.52,1.13)
            t = np.linspace(0,1,13)[:, None]
            front = np.array([math.cos(yaw),math.sin(yaw),0])
            across = np.array([-front[1],front[0],0])
            width = (np.sin(t**1.27*np.pi)**.84+.018)*height*rng.uniform(.076,.176)
            run = rng.uniform(.23,.88)
            p = np.array((x,y,z))+(t+.9*t*t)*.58*run*height*front + height*(1-(1-t)**1.59)*[0,0,1]
            n = np.cross(np.gradient(p,axis=0),across)
            n /= np.linalg.norm(n,axis=1,keepdims=True)
            rings('Leaf',p,across*width,n*width*.246,greens[j%4])

    for x,y,z,h in [(-2.77,.75,-.21,1.18),(-3.06,.53,-.23,.72),(-2.606,-.23,-.17,.903),
                     (-2.06,-1.07,-.16,.537),(-.29,-1.55,-.18,.827),(-.6,-1.76,-.203,.639),
                     (2.95,-1.81,-.203,1.17),(2.85,-2.54,-.14,.75),(.119,-2.49,-.187,.545)]:
        sprig(x,y,z,h)
    for x,y,h,r in [(-2.54,.09,.843,.168),(-2.82,-.13,.531,.127),(-.28,-1.87,.62,.14),(2.94,-2.23,.61,.127)]:
        t = np.linspace(0,1,15)[:,None]
        p = np.array((x,y,-.19)) + (h+.19)*t*[0,0,1] - .11*t*t*[1,0,0]
        rings('Stem',p, np.ones_like(t)*[.017,0,0],np.ones_like(t)*[0,.017,0],greens[0])
        n = np.array((-.25,-.798,.548))
        across = np.array(Vector(n).cross(Vector((0,0,1))).normalized())
        up = np.cross(n,across)
        for a in np.arange(7)*np.pi*2/7:
            axis = np.cos(a)*across+np.sin(a)*up
            bud(p[-1]+axis*r*.69, axis*r*.51, np.cross(n,axis)*r*.285, n*r*.128,petals)
        bud(p[-1]+n*.019, across*r*.40,up*r*.40,n*r*.306,pollen)
