"""One continuous glass shell. The fast renderer reads its lathed profile."""

import json
import math
from pathlib import Path
import struct

import bpy

RADIUS = 6.0  # Blender units in mm
TINTS = {
    # Linear absorption colour. A short ray through the rim stays nearly white.
    "yellow": (1.0, .83, .14),
    "white": (.92, .92, .97),
    "amber": (1.0, .61, .22),
    "rose": (1.0, .54, .74),
    "mint": (.09, .90, .58),
}


def _glass(name, tint):
    material = bpy.data.materials.new(f"Glass · {name}")
    material.use_nodes = True
    material.use_fake_user = True
    material.diffuse_color = (*tint, 1)
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (.99, .99, .99, 1)
    bsdf.inputs["Transmission Weight"].default_value = .97
    bsdf.inputs["IOR"].default_value = 1.48
    bsdf.inputs["Coat Weight"].default_value = .2
    bsdf.inputs["Coat Roughness"].default_value = .025
    # More diffuse near the pin, with a polished shoulder and dome.
    coords = nodes.new("ShaderNodeTexCoord")
    coords.location = (-950, 210)
    xyz = nodes.new("ShaderNodeSeparateXYZ")
    xyz.location = (-750, 210)
    frost = nodes.new("ShaderNodeMapRange")
    frost.location = (-535, 210)
    frost.interpolation_type = "SMOOTHSTEP"
    for key, value in (("From Min", .10), ("From Max", .42), ("To Min", .26), ("To Max", .06)):
        frost.inputs[key].default_value = value
    links.new(coords.outputs["Generated"], xyz.inputs["Vector"])
    links.new(xyz.outputs["Z"], frost.inputs["Value"])
    links.new(frost.outputs["Result"], bsdf.inputs["Roughness"])
    absorb = nodes.new("ShaderNodeVolumeAbsorption")
    absorb.location = (-30, -540)
    absorb.inputs["Color"].default_value = (*tint, 1)
    absorb.inputs["Density"].default_value = .18
    links.new(absorb.outputs[0], nodes.get("Material Output").inputs["Volume"])
    return material


def _smooth(a, b, x):
    t = min(1., max(0., (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def _radius(z):
    h = abs(z)
    band = (.017 + .053 * (h / .28)**2) * _smooth(.32, .259, h)
    t = ((h - .322) / .013)**2
    lip = .009 * _smooth(.364, .333, h) / (1 + t * (1 + .55 * t))
    return math.sqrt(1 - h*h + band - lip)


def _shell():
    # Keep loops dense only where curvature changes rapidly at the shoulders.
    levels = [i / 1000 for i in range(10, 250, 10)]
    levels += [i / 2000 for i in range(500, 741)]
    polar = math.acos(.37)
    levels += [math.cos(polar * i / 56) for i in range(55, 0, -1)]
    levels = [-h for h in reversed(levels)] + [0.] + levels
    n = 128
    angles = [math.tau*i/n for i in range(n)]
    verts, faces = [(0., 0., -RADIUS)], []
    for z in levels:
        r = _radius(z)*RADIUS
        start = len(verts)
        verts.extend((r*math.cos(a), r*math.sin(a), z*RADIUS) for a in angles)
        for i in range(n):
            a, b = start + i, start + (i+1) % n
            faces.append((0, b, a) if start == 1 else (a-n, b-n, b, a))
    top = len(verts)
    verts.append((0., 0., RADIUS))
    faces.extend((top-n+i, top-n+(i+1) % n, top) for i in range(n))
    mesh = bpy.data.meshes.new("Lollipops · glass")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.polygons.foreach_set("use_smooth", [True] * len(faces))
    return mesh


def create(root):
    settings = json.loads(Path(__file__).with_name("settings.json").read_text())
    shell = bpy.data.objects.new("Glass", _shell())
    bpy.context.collection.objects.link(shell)
    shell.parent = root
    shell["glass_profile"] = True
    palette = {name: _glass(name, tint) for name, tint in TINTS.items()}
    shell.data.materials.append(palette[settings["color"]])

    # Same defaults as the live DialKit shaft and depth controls.
    tip = RADIUS * (settings["model"]["depth"]/100 - 1)
    radius = RADIUS * settings["model"]["shaft"]/100
    bottom = -RADIUS * 3
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=96, radius=radius, depth=tip-bottom, location=(0, 0, (bottom+tip)/2))
    pin = bpy.context.object
    pin.name = "Silver pin"
    pin.parent = root
    for polygon in pin.data.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
    bevel = pin.modifiers.new("Polished ends", "BEVEL")
    bevel.width, bevel.segments = .025, 3
    silver = bpy.data.materials.new("Polished silver")
    silver.use_nodes = True
    bsdf = silver.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (.92, .93, .95, 1)
    bsdf.inputs["Metallic"].default_value = 1.
    bsdf.inputs["Roughness"].default_value = .135
    pin.data.materials.append(silver)


def export_profile(root, path):
    """Export the edited lathe in root space, in units of the sphere radius."""
    obj, = [child for child in root.children if child.get("glass_profile")]
    glass = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    transform = root.matrix_world.inverted() @ glass.matrix_world
    rings = {}
    for vertex in glass.data.vertices:
        x, y, z = (transform @ vertex.co) / RADIUS
        rings.setdefault(round(z, 6), []).append(x*x + y*y)
    samples = []
    for h, row in sorted(rings.items()):
        if max(row) - min(row) > .0001 or (abs(h) < 1 and len(row) < 3):
            raise ValueError("Keep the glass rotationally symmetric around Z")
        samples.append((h, sum(row) / len(row)))
    if samples[0] != (-1., 0.) or samples[-1] != (1., 0.):
        raise ValueError("The glass poles must be at ±6 mm on the Z axis")
    # AVP1, knot count, then pairs of height and squared radius.
    with path.open("wb") as stream:
        stream.write(struct.pack("<4sI", b"AVP1", len(samples)))
        for sample in samples:
            stream.write(struct.pack("<dd", *sample))
