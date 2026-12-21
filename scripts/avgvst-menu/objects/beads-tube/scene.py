"""Beads · four hollow fluted sections on two strands of ball chain.

Millimetres, X along the bore, Z up. The pose of the camera is external.
Each linked copy is exported as an instance of a single polished component.
"""
from math import cos, sin, pi, tau

import bpy
from mathutils import Vector

SECTIONS = 4
FLUTES = 8
PITCH = 5.0
SEAT = 1.872
RADIUS = 2.6 - SEAT
BALL = .463
SPACING = 1.085


def place(parent, name, mesh=None):
    item = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(item)
    item.parent = parent
    if mesh is None:
        item.empty_display_size = .6
    return item


def alloy(name, roughness):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.91, .926, .944, 1)
    shader.inputs['Metallic'].default_value = 1.
    shader.inputs['Roughness'].default_value = roughness
    return material


class Shell:
    """A stack of sections normal to the tangent, with optional axial holes."""

    def __init__(self):
        self.vertices, self.faces, self.contact = [], [], []

    def sweep(self, profile, sides, closed=False, fluted=False):
        loops = []
        for center, tangent, r, shadow in profile:
            normal = tangent.cross(Vector((0, 0, 1))).normalized()
            radial = tangent.cross(normal)
            ring = []
            for i in range(sides if r else 1):
                a = tau * i / sides
                ring.append(len(self.vertices))
                self.vertices.append(center + r * (normal * cos(a) + radial * sin(a)))
                # In the rib's local frame +Y faces out from the barrel.
                valley = min(1., max(0., (.72 + cos(a)) / .70)) if fluted else 0
                self.contact.append(min(1., shadow + .54 * valley ** 3))
            loops.append(ring if r else ring * sides)
        for lo, hi in zip(loops, loops[1:] + (loops[:1] if closed else [])):
            for i in range(sides):
                self.faces.append(tuple(dict.fromkeys((lo[i-1], lo[i], hi[i], hi[i-1]))))

    def mesh(self, name, material):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.materials.append(material)
        mesh.polygons.foreach_set('use_smooth', [True] * len(self.faces))
        mesh.attributes.new('groove', 'FLOAT', 'POINT').data.foreach_set('value', self.contact)
        mesh.update()
        return mesh


def turn(name, profile, sides, material, **kwargs):
    part = Shell()
    tangent = Vector((1, 0, 0))
    part.sweep([(Vector((x, 0, 0)), tangent, r, g) for x, r, g in profile], sides, **kwargs)
    return part.mesh(name, material)


def barrel(root, silver):
    # The long surfaces stay straight. Only the last .16 mm rolls into
    # a flat annular end, so the four faces meet in fine dark seams.
    end = PITCH * .5 - .018
    half = [(end, 0, .39), (end, RADIUS - .19, .32)]
    for i in range(5):
        a = i * pi / 8
        half.append((end - .16 * (1 - cos(a)), RADIUS - .16 * (1 - sin(a)), .28 * cos(a)))
    profile = [(-x, r, g) for x, r, g in half] + list(reversed(half))
    rib = turn("Steklyarus · 4.964 × 1.456", profile, 24, silver, fluted=True)
    for j in range(SECTIONS):
        section = place(root, f"Section {j+1}")
        section.location.x = (j - (SECTIONS - 1) * .5) * PITCH
        for i in range(FLUTES):
            theta = tau * i / FLUTES
            item = place(section, f"TubeRib {j+1}.{i+1:02d}", rib)
            item.location = (0, SEAT * cos(theta), SEAT * sin(theta))
            item.rotation_euler.x = theta

    # A continuous silver lining surrounds a real bore, open at both ends.
    # The central bead chain passes through the opening, not through a cap.
    half = [(9.62, 1.132, .92), (9.86, 1.132, .76), (9.94, 1.155, .44),
            (9.989, 1.223, .12), (10., 1.312, .03), (10., 1.724, .10),
            (9.985, 1.796, .18), (9.94, 1.844, .40), (9.83, 1.86, .71)]
    profile = [(-x, r, g) for x, r, g in half] + list(reversed(half))
    core = turn("Lining · Ø2.264 bore", profile, 48, silver, closed=True)
    place(root, "TubeCore", core)


def centerline(side, strand, u):
    """The lower strand fans away to the right, the upper one stays taut."""
    if side < 0:
        z = (-.13*u - .83*u*u) if strand > 0 else (-.22*u - 1.83*u*u)
    else:
        z = (-.15*u - .29*u*u) if strand > 0 else (-3.46*u - 3.05*u*u)
    return Vector((side * (9.9 + 8.95*u), .13*strand*sin(2.6*u), strand*.505 + z))


def chain(root, silver):
    anchor = place(root, "ChainAnchor")
    profile = [(-BALL, 0, .52)]
    for i in range(1, 10):
        a = pi * (i/10 - .5)
        profile.append((BALL * sin(a), BALL * cos(a), .43 * abs(sin(a))**6))
    profile.append((BALL, 0, .52))
    pearl = turn("Biser · Ø0.926", profile, 14, silver)
    wire = Shell()
    for strand in (-1, 1):
        wire.sweep([(Vector((x, 0, strand*.505)), Vector((1, 0, 0)), .105, .61)
                    for x in (-9.94, 9.94)], 10)
        for side in (-1, 1):
            # Sample by arc length so that the curved strands retain even pitch.
            line = [centerline(side, strand, i/48) for i in range(49)]
            samples = []
            length = 0.
            target = .26 if side == strand else .51
            for i, point in enumerate(line):
                tangent = (line[min(i+1, 48)] - line[max(i-1, 0)]).normalized()
                if i % 4 == 0:
                    samples.append((point, tangent, .105, .36))
                if i == 0:
                    continue
                step = (point - line[i-1]).length
                if length + step >= target:
                    item = place(anchor, "ChainPearl", pearl)
                    item.location = line[i-1].lerp(point, (target - length)/step)
                    item.rotation_mode = 'QUATERNION'
                    item.rotation_quaternion = tangent.to_track_quat('X', 'Z')
                    target += SPACING
                length += step
            wire.sweep(samples, 10)
    place(anchor, "ChainWire", wire.mesh("Ball-chain stems", silver))


def create(root):
    silver = alloy("Polished rhodium", .145)
    barrel(root, silver)
    chain(root, silver)
