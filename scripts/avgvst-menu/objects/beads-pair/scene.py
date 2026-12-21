"""Two interlocked Steklyarus hoops. Z up, dimensions in millimetres."""

from math import cos, sin, sqrt, pi, tau, radians

import bpy
from mathutils import Matrix, Vector


# The two upper sleeves are 6.6 mm long. The mitres on the lower three
# sleeves meet on their bisectors to avoid overlap at the inside corners.
HALF_WIDTH = 4.15
TOP = 18.45
HINGE = 11.80
SHOULDER = 5.02
HEEL = 2.16
CROWN = 14.72
WIRE = .325
FLUTES = 10
STEPS = FLUTES * 8
DEPTH = Vector((0, 1, 0))


class Hoop:
    def __init__(self):
        self.vertices = []
        self.faces = []
        self.shadows = []

    def vertex(self, point, shadow):
        self.vertices.append(point)
        self.shadows.append(shadow)
        return len(self.vertices) - 1

    def strip(self, a, b):
        for i in range(len(a)):
            self.faces.append((a[i-1], a[i], b[i], b[i-1]))

    def sleeve(self, start, end, incoming, outgoing):
        axis = (end - start).normalized()
        across = DEPTH.cross(axis)
        n0 = (incoming + axis).normalized()
        n1 = (outgoing + axis).normalized()

        # Each rib is an arc of a polished 1.48 mm bead arranged on a
        # 2.38 mm pitch circle. The recessed seams get a little occlusion.
        section = []
        for i in range(STEPS):
            phi = tau * i / STEPS
            d = (phi + pi / FLUTES) % (tau / FLUTES) - pi / FLUTES
            r = 1.19*cos(d) + sqrt(.74**2 - (1.19*sin(d))**2)
            v = across*cos(phi) + DEPTH*sin(phi)
            section.append((v, r, .53*(d*FLUTES/pi)**4))

        def loop(base, normal, inset, shrink, shade):
            ring = []
            for v, radius, depth in section:
                radial = v*(radius - shrink)
                offset = (inset - radial.dot(normal)) / axis.dot(normal)
                ring.append(self.vertex(base + radial + axis*offset, depth + shade))
            return ring

        # Round the perimeter of both flat ends, not the long straight sides.
        gap = .045
        profile = [(gap, .20, .22), (gap, .13, .18), (.063, .064, .14),
                   (.11, .018, .075), (.175, 0., .02), (.32, 0., 0.)]
        rings = [loop(start, n0, h, cut, shade) for h, cut, shade in profile]
        rings += [loop(end, n1, -h, cut, shade) for h, cut, shade in reversed(profile)]
        for a, b in zip(rings, rings[1:]):
            self.strip(a, b)
        # Triangle fans keep the end faces planar across the scalloped outline.
        a = self.vertex(start + axis*(gap/axis.dot(n0)), .19)
        b = self.vertex(end - axis*(gap/axis.dot(n1)), .19)
        for i in range(STEPS):
            self.faces.append((a, rings[0][i], rings[0][i-1]))
            self.faces.append((b, rings[-1][i-1], rings[-1][i]))

    def smooth_tube(self, path, count):
        # The ends are embedded in the sleeves, including the small collars
        # that bridge the two straight sections on either side of the hoop.
        prev = None
        for p, tangent, radius, shade in path:
            u = DEPTH.cross(tangent).normalized()
            ring = []
            for i in range(count):
                t = tau*i/count
                ring.append(self.vertex(p + radius*(cos(t)*u + sin(t)*DEPTH), shade))
            if prev is not None:
                self.strip(prev, ring)
            else:
                self.faces.append(tuple(reversed(ring)))
            prev = ring
        self.faces.append(tuple(prev))

    def build(self):
        points = [(-HALF_WIDTH, TOP), (-HALF_WIDTH, HINGE), (-HALF_WIDTH, SHOULDER),
                  (-HEEL, 0.), (HEEL, 0.), (HALF_WIDTH, SHOULDER),
                  (HALF_WIDTH, HINGE), (HALF_WIDTH, TOP)]
        path = [Vector((x, 0, z)) for x, z in points]
        axes = [(b-a).normalized() for a, b in zip(path, path[1:])]
        for j, (a, b) in enumerate(zip(path, path[1:])):
            self.sleeve(a, b, axes[max(0, j-1)], axes[min(len(axes)-1, j+1)])

        # Narrow inner collars join the metal across the six hairline seams.
        for j in range(1, len(path)-1):
            normal = (axes[j-1] + axes[j]).normalized()
            collars = [(path[j] + normal*h, normal, 1.29, .50) for h in (-.20, .20)]
            self.smooth_tube(collars, 28)

        pin = []
        for i in range(41):
            x = 2.54 * (i/20 - 1)
            z = CROWN - .215*x*x - .005*x**4
            tangent = Vector((1, 0, -.43*x - .020*x**3))
            pin.append((Vector((x, 0, z)), tangent, WIRE, .04 + .23*(x/2.54)**8))
        self.smooth_tube(pin, 20)

        silver = bpy.data.materials.new("Beads · Polished rhodium")
        silver.use_nodes = True
        shader = silver.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = (.907, .921, .942, 1.)
        shader.inputs['Metallic'].default_value = 1.
        shader.inputs['Roughness'].default_value = .142
        mesh = bpy.data.meshes.new("Steklyarus · Seven fluted sleeves and curved post")
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.materials.append(silver)
        mesh.polygons.foreach_set('use_smooth', [True]*len(self.faces))
        mesh.attributes.new('groove', 'FLOAT', 'POINT').data.foreach_set('value', self.shadows)
        mesh.update()
        return mesh


def create(root):
    mesh = Hoop().build()
    # Pivot the lower earring around the horizontal sleeve of the upper one.
    # Its wire runs through the eye, just above the silver, with the two
    # upper sleeves passing respectively in front of and behind the first hoop.
    upper = Matrix.Rotation(radians(-28), 4, 'Y') @ Matrix.Rotation(radians(43), 4, 'Z')
    lower = (upper @ Matrix.Rotation(radians(-11), 4, 'X')
             @ Matrix.Rotation(pi/2, 4, 'Z')
             @ Matrix.Translation((0, 0, 1.93 + WIRE + .02 - CROWN)))
    poses = [upper, lower]
    corners = [pose @ vertex.co for pose in poses for vertex in mesh.vertices]
    centre = Vector([(min(col)+max(col))/2 for col in zip(*corners)])
    for name, pose in zip(("Upper", "Lower"), poses):
        obj = bpy.data.objects.new("Linked hoop · " + name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = root
        obj.matrix_local = Matrix.Translation(-centre) @ pose
