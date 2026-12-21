"""Generate editable jewellery scenes or export an edited scene to the menu.

Use Blender 4.5 in background mode or Python 3.11 with bpy 4.5.
create won't overwrite hand edits unless --replace is specified.
"""
import argparse
import importlib.util
import math
from pathlib import Path
import struct
import sys

import bpy
import numpy as np
from mathutils import Vector

OBJECTS = Path(__file__).resolve().parent / "objects"
BASE = ("beads", "hearts", "echo", "lollipops")
VARIANTS = ("beads-tube", "beads-pair", "echo-phase2")
IDS = BASE + VARIANTS
H, W = 672, 576
FOCAL = 85 * H / 36
FRAMES = 288


def add(name, data=None, parent=None):
    ob = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


def setup_camera(key):
    # Match the detail atlas. Distance and shifts are in mm and sensor fractions.
    pitch = shift = 0
    if key == "beads":
        distance = 11.7 * math.hypot(1, FOCAL / (.46 * W))
    elif key == "beads-pair":
        distance = 87.
    elif key == "beads-tube":
        distance = 32 * FOCAL / W
    elif key == "echo-phase2":
        pitch = -.092
        distance = 29.5 * FOCAL / H
    elif key == "hearts":
        distance = 6 * FOCAL / (.401 * H)
    elif key == "echo":
        pitch = .056
        distance = 10 * FOCAL / (.862 * W)
        shift = .355 - W * .862 / 500 * 22 / H
    else:
        pitch = math.radians(2.8)
        distance = 6 * math.hypot(1, FOCAL / (.45 * W))
    camera = add("85 mm", bpy.data.cameras.new("85 mm"))
    camera.location = (0, -distance * math.cos(pitch), distance * math.sin(pitch))
    camera.rotation_euler = (math.pi / 2 - pitch, 0, 0)
    camera.data.lens = 85
    camera.data.sensor_width = 36
    camera.data.sensor_fit = 'AUTO'
    camera.data.shift_y = shift
    camera.data.display_size = 3
    bpy.context.scene.camera = camera


def studio(key):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.name = "AVGVST · " + key.title()
    s.unit_settings.system = 'METRIC'
    s.unit_settings.scale_length = .001
    s.unit_settings.length_unit = 'MILLIMETERS'
    s.render.engine = 'CYCLES'
    s.cycles.samples = 32
    s.cycles.use_denoising = True
    s.render.resolution_x, s.render.resolution_y = W, H
    s.render.resolution_percentage = 100
    s.render.fps = 60
    s.frame_end = FRAMES
    s.render.film_transparent = True
    s.view_settings.view_transform = 'Khronos PBR Neutral'
    glass = key == 'lollipops'
    s.view_settings.exposure = -.10 if glass else -.36
    s.world = bpy.data.worlds.new("Neutral studio")
    s.world.use_nodes = True
    s.world.node_tree.nodes.get('Background').inputs[0].default_value = (1, 1, 1, 1) if glass else (.64, .65, .66, 1)
    setup_camera(key)
    for name, pos, a, b, watts in (
        ("Top", (-12, -16, 29), 26, 19, 17000),
        ("Strip left", (-24, -10, 4), 6, 40, 7500),
        ("Strip right", (24, 1, 7), 7, 33, 11500),
        ("Rim", (-1, 22, -5), 28, 12, 6800)
    ):
        light = add(name, bpy.data.lights.new(name, 'AREA'))
        light.location = (pos[0], pos[1], 19) if glass and name == "Rim" else pos
        light.rotation_euler = (-Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        light.data.shape = 'RECTANGLE'
        light.data.size, light.data.size_y, light.data.energy = a, b, watts
    dark = bpy.data.materials.new("Black flags")
    dark.use_nodes = True
    dark.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (.008, .008, .008, 1)
    for x in (-1, 1):
        m = bpy.data.meshes.new("Flag")
        m.from_pydata([(-2,0,-18),(2,0,-18),(2,0,18),(-2,0,18)], [], [(0,1,2,3)])
        flag = add("Negative fill", m)
        flag.location = (x*12, -24, 0)
        flag.rotation_euler.z = x * .49
        flag.visible_camera = False
        flag.visible_shadow = False
        flag.display_type = 'WIRE'
        m.materials.append(dark)
    pivot = add("Pivot")
    pivot.empty_display_size = 2
    axis = 0 if key in ("hearts", "beads-tube") else 2
    for frame, angle in ((1, 0), (FRAMES + 1, math.tau)):
        pivot.rotation_euler[axis] = angle
        pivot.keyframe_insert(data_path="rotation_euler", index=axis, frame=frame)
    for fc in pivot.animation_data.action.fcurves:
        for point in fc.keyframe_points:
            point.interpolation = 'LINEAR'
    s.frame_set(1)
    return pivot


def save_scene(root, file):
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.objects.active = root
    for ob in bpy.context.scene.objects:
        ob.select_set(False)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                view = area.spaces.active
                view.region_3d.view_perspective = 'CAMERA'
                view.region_3d.view_camera_zoom = 12
                view.region_3d.view_distance = 36
                view.overlay.show_overlays = False
                view.shading.light = 'STUDIO'
                view.shading.show_cavity = True
                view.shading.cavity_type = 'BOTH'
    bpy.ops.wm.save_as_mainfile(filepath=str(file), compress=True, check_existing=False)


def export_mesh(root, file):
    graph = bpy.context.evaluated_depsgraph_get()
    vertices, triangles, offset = [], [], 0
    for obj in sorted(root.children_recursive, key=lambda x: x.name):
        if obj.type != 'MESH' or obj.hide_render or obj.get("preview_only"):
            continue
        ev = obj.evaluated_get(graph)
        mesh = ev.to_mesh()
        mesh.transform(ev.matrix_world)
        if ev.matrix_world.to_3x3().determinant() < 0:
            mesh.flip_normals()
        mesh.calc_loop_triangles()
        coords = np.empty((len(mesh.vertices), 3), dtype='<f4')
        normals = np.empty_like(coords)
        mesh.vertices.foreach_get("co", coords.reshape(-1))
        mesh.vertices.foreach_get("normal", normals.reshape(-1))
        groove = np.zeros((len(coords), 1), dtype='<f4')
        if attr := mesh.attributes.get("groove"):
            attr.data.foreach_get("value", groove.reshape(-1))
        faces = np.empty((len(mesh.loop_triangles), 3), dtype='<u4')
        mesh.loop_triangles.foreach_get("vertices", faces.reshape(-1))
        vertices.append(np.hstack((coords, normals, groove)))
        triangles.append(faces + offset)
        offset += len(coords)
        ev.to_mesh_clear()
    data, indices = np.vstack(vertices), np.vstack(triangles)
    if not len(indices) or not np.isfinite(data).all() or indices.max() >= len(data):
        raise ValueError(f"Invalid surface in {file}")
    content = struct.pack("<4sII", b"AVG1", len(data), len(indices)) + data.tobytes() + indices.tobytes()
    if not file.exists() or file.read_bytes() != content:
        tmp = file.with_suffix(".mesh.tmp")
        tmp.write_bytes(content)
        tmp.replace(file)
    print(file.name, len(data), "vertices,", len(indices), "triangles")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("create", "export", "preview"))
    parser.add_argument("objects", nargs="*", metavar="ID")
    parser.add_argument("--replace", action="store_true", help="Regenerate an existing scene, replacing manual edits")
    parser.add_argument("--out", type=Path, help="Directory for Cycles preview PNGs")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else sys.argv[1:])
    sys.dont_write_bytecode = True
    for key in args.objects or IDS:
        if key not in IDS:
            parser.error(f"Unknown model: {key}")
        folder = OBJECTS / key
        file = folder / (key + ".blend")
        spec = importlib.util.spec_from_file_location(key, folder / "scene.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        if args.action == "create":
            if file.exists() and not args.replace:
                parser.error(f"{file.name} already exists. Use export to keep edits or --replace to regenerate.")
            root = studio(key)
            module.create(root)
            if key == "beads-tube":
                # Keep the chains still as the sleeve turns on the X axis.
                anchor = bpy.data.objects["ChainAnchor"]
                for frame, angle in ((1, 0), (FRAMES + 1, -math.tau)):
                    anchor.rotation_euler.x = angle
                    anchor.keyframe_insert(data_path="rotation_euler", index=0, frame=frame)
                for fc in anchor.animation_data.action.fcurves:
                    for point in fc.keyframe_points:
                        point.interpolation = 'LINEAR'
            save_scene(root, file)
        bpy.ops.wm.open_mainfile(filepath=str(file), use_scripts=False)
        scene = bpy.context.scene
        scene.frame_set(1)
        root = bpy.data.objects["Pivot"]
        if args.action == "preview":
            if not args.out:
                parser.error("Choose an output directory with --out")
            scene.render.filepath = str(args.out.resolve() / (key + ".png"))
            bpy.ops.render.render(write_still=True)
        elif key in VARIANTS:
            # The extra forms use the GLB pipeline only.
            if args.action == "export":
                from runpy import run_path
                run_path(str(OBJECTS.parent / "export-glb.py"))["export"](key)
        elif key == "lollipops":
            module.export_profile(root, folder / "profile.bin")
        else:
            export_mesh(root, folder / "model.mesh")


if __name__ == "__main__":
    main()
