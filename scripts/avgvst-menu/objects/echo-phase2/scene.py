"""Echo, Phase 2. Continuous hollow fluted silver shell, without the ear wire."""
from math import cos, sin, tau, sqrt
import bpy

# Cubic meridians measured on the straight-on product photograph. Each control
# records crest radius, axial position, recess and scallop lift at the seam.
# The path wraps over a rolled lip, then follows the inside back to the throat.
PROFILE = (
    (9, 64, 0, 0),
    (10, 126, .4, 0), (12, 208, 2.4, 0), (18.7, 258, 3.8, 0),
    (27, 318, 5.2, 0), (47, 364, 9.6, 0), (77.6, 406, 14.2, 1),
    (91, 424, 16, 2), (96, 438, 16.8, 7), (92, 445, 16.5, 9),
    (89, 451, 16.2, 10), (82, 451, 15.1, 10), (79.5, 445, 14.7, 9),
    (77, 438, 14.4, 7), (77, 426, 14.3, 5), (66.5, 413, 12, 2),
    (36, 370, 7, 0), (17, 319, 3.4, 0), (9.5, 260, 2.7, 0),
    (7.2, 237, 1, 0), (5, 208, .4, 0), (3.4, 183, 0, 0)
)
FOLDS, STEPS = 12, 20
ROWS = (12, 11, 6, 8, 5, 8, 5)
MM = .09


def section(i,t):
    q = 1-t
    weights = (q**3, 3*t*q*q, 3*q*t*t, t**3)
    return [sum(weight*p[k] for weight,p in zip(weights,PROFILE[i*3:i*3+4])) for k in range(4)]


def create(root):
    vertices, faces, shadows = [], [], []
    count = FOLDS*STEPS
    for i, steps in enumerate(ROWS):
        for j in range(steps+int(i==len(ROWS)-1)):
            t = j/steps
            r, y, depth, cut = section(i,t)
            # Round ribs meet in a tight groove. Their outlines also shape the
            # lower edge so the impression of folds survives a side view.
            for k in range(count):
                theta = tau*k/count
                a = theta+.016*(y-300)/260
                g = .5-.5*cos(FOLDS*theta)
                trough = (1-sqrt(1-.992*g))/(1-sqrt(.008))
                radius = (r-depth*trough)*MM
                z = (321-y+cut*trough)*MM
                vertices.append((radius*sin(a),-radius*cos(a),z))
                shadows.append(min(1.,depth/5)*(.76*g**5 + (.12 if i>=4 else 0)))
            if len(vertices)>count:
                first = len(vertices)-2*count
                for k in range(count):
                    u,v=first+k,first+(k+1)%count
                    faces.append((u,u+count,v+count,v))
    faces += [tuple(range(count)),tuple(reversed(range(len(vertices)-count,len(vertices))))]
    mesh=bpy.data.meshes.new("Phase 2 · 12 flutes")
    mesh.from_pydata(vertices,[],faces)
    mesh.polygons.foreach_set('use_smooth',[True]*(len(faces)-2)+[False,False])
    mesh.attributes.new('groove','FLOAT','POINT').data.foreach_set('value',shadows)
    mesh.update()
    alloy=bpy.data.materials.new('Echo · Rhodium')
    alloy.use_nodes=True
    shader=alloy.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=(.85,.86,.89,1.)
    shader.inputs['Metallic'].default_value=1
    shader.inputs['Roughness'].default_value=.155
    mesh.materials.append(alloy)
    ob=bpy.data.objects.new('Phase2 · Scalloped bell',mesh)
    bpy.context.collection.objects.link(ob)
    ob.parent=root
