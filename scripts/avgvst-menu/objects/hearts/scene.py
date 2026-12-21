"""Loose YES/NO insert. The local X axis is the transverse axle."""

from math import cos, exp, pi, sin, sqrt, tau

import bpy
from mathutils.bvhtree import BVHTree

ROWS, COLUMNS = 192, 256
SCALE, AXLE = 6., .179


def smooth(a, b, x):
    t = min(1., max(0., (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def surface(t, angle):
    y = sin(t)
    tip = .045 * exp(-((1 + y) / .135)**2)
    shoulder = .115 * max(0., (y - .61) / .39)**2
    r = (.088 + tip + shoulder + .009 * smooth(.28, -.45, y)) * cos(t) + .022 * (1 - y * y)
    r += .5 * (1 + y) * sqrt(max(0., 1 - max(0., y)**3.6))
    x = r * cos(angle)
    # The cleft fades into the face before it reaches the inscription.
    blend = .031 + .18 * (1 - smooth(.6, 1, y))
    notch = max(0., 1 - (sqrt(x*x + blend*blend) - blend) / (.52 - .5 * blend))**2
    bell = 1 / (1 + (x / .29)**2 * (1 + .7 * (x / .29)**2))
    depth = r * sin(angle) * (.407 - .034 * y) * (1 - .085 * smooth(.3, .875, y) * bell)
    height = y + smooth(.53, 1, y) * (.042 - .262 * notch)
    return (.988 * x * SCALE, -depth * SCALE, (height - AXLE) * SCALE)


def lettering(root, bvh, material, front):
    """Project editable strokes onto each face, with NO upright after a half turn."""
    word = "YES" if front else "NO"
    sign = 1 if front else -1
    curve = bpy.data.curves.new(word, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = .207 * SCALE
    curve.bevel_resolution = 3
    curve.use_fill_caps = True
    curve.materials.append(material)

    def stroke(points):
        line = curve.splines.new('POLY')
        line.points.add(len(points) - 1)
        for point, (x, y, radius) in zip(line.points, points):
            u = (.022 + x * .199 if front else x * .219) * SCALE
            v = (.435 + sign * .207 * y - AXLE) * SCALE
            hit, normal, _, _ = bvh.ray_cast((u, -sign * SCALE, v), (0, sign, 0))
            if hit is None:
                raise ValueError(f"{word} stroke falls outside the heart")
            point.co = (*hit, 1.)
            point.radius = radius

    def line(x1, y1, x2, y2, r):
        stroke([(x1 + (x2-x1)*i/8, y1 + (y2-y1)*i/8, r) for i in range(9)])

    def serif(x, y):
        line(x-.167, y, x+.167, y, .045)

    if front:
        line(-1.408, .45, -1.07, -.045, .078)
        line(-.736, .46, -1.07, -.045, .046)
        line(-1.078, -.04, -1.078, -.46, .079)
        serif(-1.423, .46)
        serif(-.738, .46)
        serif(-1.078, -.46)
        line(-.26, .45, -.26, -.45, .077)
        for y in (-.46, .46):
            line(-.40, y, .343, y, .046)
            line(.343, y, .356, y*.615, .045)
        line(-.25, .017, .19, .017, .048)
        line(.19, .149, .19, -.108, .04)
        line(.65, -.27, .64, -.454, .045)
        line(1.246, .29, 1.25, .46, .045)
        arcs = (
            ((.28,.315,.044), (.213,.536,.04), (-.303,.531,.036), (-.303,.253,.061)),
            ((-.303,.253,.061), (-.303,-.012,.079), (.31,.025,.089), (.31,-.259,.06)),
            ((.31,-.259,.06), (.31,-.536,.039), (-.208,-.539,.04), (-.313,-.318,.045)),
        )
        points = []
        for arc in arcs:
            for i in range(0 if not points else 1, 17):
                t = i / 16
                s = 1 - t
                weights = (s**3, 3*s*s*t, 3*s*t*t, t**3)
                x, y, r = (sum(w * value for w, value in zip(weights, col)) for col in zip(*arc))
                points.append((x + .96, y, r))
        stroke(points)
    else:
        line(-.98, .45, -.98, -.45, .047)
        line(-.185, .45, -.185, -.45, .047)
        line(-.965, .445, -.21, -.44, .073)
        serif(-.185, .46)
        serif(-.98, .46)
        serif(-.98, -.46)
        stroke([(.664 + .49*cos(a), .46*sin(a), .056 + .032*cos(a)**2)
                for a in (i*tau/48 for i in range(49))])

    obj = bpy.data.objects.new(word, curve)
    bpy.context.collection.objects.link(obj)
    obj.parent = root
    # The menu shader already cuts the same serif artwork into the metal.
    obj["preview_only"] = True


def create(root):
    vertices = [surface(-pi/2, 0.)]
    for j in range(1, ROWS):
        vertices.extend(surface((j/ROWS - .5)*pi, i*tau/COLUMNS) for i in range(COLUMNS))
    vertices.append(surface(pi/2, 0.))

    def index(j, i):
        if j == 0:
            return 0
        if j == ROWS:
            return len(vertices) - 1
        return 1 + (j-1) * COLUMNS + i % COLUMNS

    faces = []
    for j in range(ROWS):
        for i in range(COLUMNS):
            # One shared pole at either end avoids collapsed quads at the tip and cleft.
            quad = (index(j, i), index(j+1, i), index(j+1, i+1), index(j, i+1))
            faces.append(tuple(dict.fromkeys(quad)))

    mesh = bpy.data.meshes.new("Hearts • Insert")
    mesh.from_pydata(vertices, [], faces)
    mesh.polygons.foreach_set('use_smooth', [True] * len(faces))
    mesh.update()
    gold = bpy.data.materials.new("Hearts • White gold")
    gold.use_nodes = True
    shader = gold.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.92, .91, .88, 1)
    shader.inputs['Metallic'].default_value = 1
    shader.inputs['Roughness'].default_value = .18
    mesh.materials.append(gold)
    insert = bpy.data.objects.new("Hearts • YES / NO", mesh)
    bpy.context.collection.objects.link(insert)
    insert.parent = root

    cut = gold.copy()
    cut.name = "Hearts • Lettering"
    shader = cut.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.28, .27, .25, 1)
    shader.inputs['Roughness'].default_value = .32
    bvh = BVHTree.FromPolygons(vertices, faces)
    for front in (True, False):
        lettering(root, bvh, cut, front)
