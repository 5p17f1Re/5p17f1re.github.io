"""Steklyarus & Biser. 12 mm wide, nominal size 17, dimensions in mm."""
from math import sin, cos, pi, tau, radians
import bpy

COUNT = 36
BORE = 8.5
SEAT = 9.39


def alloy(name, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.91, .926, .944, 1)
    shader.inputs['Metallic'].default_value = 1
    shader.inputs['Roughness'].default_value = roughness
    return mat


def place(parent, name, mesh=None):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    if mesh is None:
        obj.empty_display_size = 1
    return obj


def lathe(name, profile, segments, material, closed=False):
    """Linked smooth solids. Groove is a local contact shadow, independent of light."""
    vertices, faces, groove = [], [], []
    rings = []
    for r, height, contact in profile:
        ring = []
        for j in range(segments if r else 1):
            t = tau * j / segments
            ring.append(len(vertices))
            vertices.append((r*cos(t), r*sin(t), height))
            groove.append(contact)
        rings.append(ring * segments if not r else ring)
    for lo, hi in zip(rings, rings[1:] + (rings[:1] if closed else [])):
        for i in range(segments):
            faces.append(tuple(dict.fromkeys((lo[i-1], lo[i], hi[i], hi[i-1]))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(material)
    mesh.polygons.foreach_set('use_smooth', [True] * len(faces))
    mesh.attributes.new("groove", 'FLOAT', 'POINT').data.foreach_set("value", groove)
    mesh.update()
    return mesh


def repeat(parent, name, mesh, z, offset=0):
    row = place(parent, name)
    row.location.z = z
    for i in range(COUNT):
        angle = tau * (i + offset) / COUNT
        piece = place(row, f"{name} · {i+1:02d}", mesh)
        piece.location = (SEAT*cos(angle), SEAT*sin(angle), 0)
        piece.rotation_euler.z = angle


def create(root):
    mount = place(root, "Pose · three quarters")
    mount.rotation_euler = (radians(100), 0, radians(59))
    silver = alloy("Polished rhodium", .135)
    satin = alloy("Satin inner wall", .35)
    # A thin sleeve connects the ornament to the inside of the ring.
    wall = lathe("Sleeve", [
        (BORE,-5.77,2), (8.53,-5.895,1.9), (8.63,-5.955,1.65),
        (8.79,-5.97,1.5), (9.13,-5.97,1.5), (9.27,-5.90,1.5),
        (9.53,-5.69,1.4), (9.53,5.08,1.4), (9.29,5.43,1.5),
        (8.78,5.6,1.5), (8.60,5.53,1.6), (8.51,5.39,1.9), (BORE,5.24,2)
    ], 288, satin, True)
    # Inside, keep a continuous axial coordinate for the brushed finish.
    for vertex, attr in zip(wall.vertices, wall.attributes["groove"].data):
        if attr.value >= 1.9:
            attr.value = 2.0 + vertex.co.z * .032
    place(mount, "Satin silver · Ø17 mm", wall)
    # Flat-sided flutes with a small rolled edge, no crown along their length.
    rod = [(0,-6,.10)]
    for j in range(7):
        a = pi/2 * j/6
        rod.append((.600+.235*sin(a), -5.765-.235*cos(a), .10*(1-sin(a))))
    for j in range(7):
        a = pi/2 * j/6
        rod.append((.600+.235*cos(a), .505+.235*sin(a), .36*sin(a)))
    rod.append((0,.740,.5))
    flutes = lathe("Bugle · 6.74 mm", rod, 36, silver)
    repeat(mount, "Bugle", flutes, 0)
    trim = [(9.84+.295*cos(a), .82+.207*sin(a), .13+.14*abs(sin(a)))
            for a in (j*tau/24 for j in range(24))]
    place(mount, "Divider", lathe("Rolled seam", trim, 288, silver, True))
    profile = [(0,-.85,3.8)]
    for i in range(1, 16):
        a = pi*(i/16-.5)
        profile.append((.85*cos(a), .85*sin(a), 3.0+.45*abs(sin(a))**5))
    profile.append((0,.85,3.8))
    pearl = lathe("Biser · Ø1.7 mm", profile, 24, silver)
    for j, z in enumerate((1.855,3.50,5.15)):
        repeat(mount, f"Biser {j+1}", pearl, z, .035*j)
