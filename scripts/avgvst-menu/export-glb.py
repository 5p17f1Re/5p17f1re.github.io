"""Export the edited .blend scenes for /a/menu/three/, with no add-ons.

blender -b --factory-startup --python-exit-code 1 -P scripts/avgvst-menu/export-glb.py -- beads
Omit the name to export all. The viewer uses numeric millimetres, Y up, camera on +Z.
"""
import argparse
import json
from pathlib import Path
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix

HERE = Path(__file__).resolve().parent
DEST = HERE.parents[1] / "public/a/menu/three/models"
IDS = ("beads", "hearts", "echo", "lollipops", "beads-tube", "beads-pair", "echo-phase2")
INSTANCES = "EXT_mesh_gpu_instancing"
Y_UP = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
PARTS = {
    "beads-tube": {"TubeCore": "TubeCore", "TubeRib": "TubeRib", "ChainPearl": "ChainPearl", "ChainWire": "ChainWire"},
    "beads-pair": {"Linked hoop": "Rods"},
    "echo-phase2": {"Phase2": "Phase2"},
    "beads": {"Satin silver": "Sleeve", "Bugle": "Rods", "Biser": "Beads", "Divider": "Divider"},
    "hearts": {"Hearts": "Heart", "YES": "YES", "NO": "NO"},
    "lollipops": {"Glass": "Glass", "Silver pin": "SilverPin"},
    "echo": {"Echo": "Echo"},
}


def reduce_grid(name, mesh, coords, normals):
    """Sample existing vertex loops. Retain the high-resolution normals for metallic highlights."""
    # Angular samples and profile loops refer to scene.py's ordered mesh.
    # After an artist's topology edit, use Blender's evaluated triangles instead.
    count = len(coords)
    poles = closed = False
    if name == 'Echo' and count == 576 * 181:
        n, samples = 576, 288
        rows = [*range(0, 36, 6), *range(36, 72, 3), *range(72, 144, 2), *range(144, 181, 4)]
    elif name == 'Heart' and count == 256 * 191 + 2:
        n, samples, poles = 256, 128, True
        rows = range(1, 191, 2)
    elif name == 'Glass' and count == 128 * 641 + 2:
        n, samples, poles = 128, 128, True
        # The curved shoulder has tightly spaced loops, the dome can use wider steps.
        half = [*range(0, 25, 4), *range(28, 265, 8), *range(266, 320, 2)]
        rows = sorted({320 + sign * i for sign in (-1, 1) for i in half})
    elif name == 'Sleeve' and count == 288 * 13:
        n, samples, closed, rows = 288, 144, True, range(13)
    elif name == 'Divider' and count == 288 * 24:
        n, samples, closed, rows = 288, 144, True, range(0, 24, 2)
    elif name == 'Beads' and count == 24 * 15 + 2:
        n, samples, poles = 24, 16, True
        rows = [0, 2, 4, 5, 6, 7, 8, 9, 10, 12, 14]
    elif name == 'Rods' and count == 36 * 14 + 2:
        n, samples, poles = 36, 18, True
        rows = [0, 2, 4, 6, 7, 9, 11, 13]
    else:
        mesh.calc_loop_triangles()
        faces = np.empty((len(mesh.loop_triangles), 3), dtype=np.int32)
        mesh.loop_triangles.foreach_get("vertices", faces.ravel())
        return np.arange(count), faces

    cols = np.rint(np.arange(samples) * n / samples).astype(np.int32)
    keep = (np.array(rows)[:, None] * n + cols + int(poles)).ravel()
    ids = np.arange(len(keep)).reshape(-1, samples)
    if closed:
        ids = np.vstack([ids, ids[0]])
    if poles:
        ids = np.vstack([np.full(samples, len(keep)), ids, np.full(samples, len(keep) + 1)])
        keep = np.r_[keep, 0, count - 1]
    a, d = ids[:-1].ravel(), ids[1:].ravel()
    b, c = np.roll(ids, -1, axis=1)[:-1].ravel(), np.roll(ids, -1, axis=1)[1:].ravel()
    faces = np.column_stack((a, b, d, b, c, d)).reshape(-1, 3)
    faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2])]
    # Heart and Echo use the reverse loop order to surfaces of revolution.
    x, y, z = coords[keep[faces]].transpose(1, 0, 2)
    if np.sum(np.cross(y - x, z - x) * normals[keep[faces[:, 0]]]) < 0:
        faces = faces[:, ::-1]
    return keep, faces


class GLB:
    def __init__(self):
        self.binary = bytearray()
        self.document = {
            "asset": {"version": "2.0", "generator": "AVGVST / Blender", "extras": {"unit": "mm"}},
            "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "materials": [], "meshes": [],
            "accessors": [], "bufferViews": []
        }
        self.triangles = 0

    def accessor(self, data, *, indices=False, bounds=False, target=34962):
        if not np.isfinite(data).all():
            raise ValueError("Non-finite attribute")
        if indices:
            if data.min() < 0:
                raise ValueError("Negative index")
            data = data.astype('<u2' if data.max() < 65535 else '<u4')
            component = 5123 if data.itemsize == 2 else 5125
        else:
            data, component = data.astype('<f4'), 5126
        views, accessors = self.document['bufferViews'], self.document['accessors']
        view = dict(buffer=0, byteLength=data.nbytes, byteOffset=len(self.binary))
        if target:
            view['target'] = target
        entry = dict(bufferView=len(views), componentType=component, count=len(data),
                     type='SCALAR' if data.ndim == 1 else 'VEC' + str(data.shape[1]))
        if bounds:
            entry.update(min=data.min(axis=0).tolist(), max=data.max(axis=0).tolist())
        self.binary.extend(data.tobytes())
        self.binary.extend(b'\0' * (-len(self.binary) % 4))
        views.append(view)
        accessors.append(entry)
        return len(accessors) - 1

    def add(self, name, objects, graph):
        obj = objects[0].evaluated_get(graph)
        mesh = obj.to_mesh()
        repeated = len(objects) > 1
        if repeated and not all(item.data == objects[0].data and not item.modifiers for item in objects):
            raise ValueError(f"{name}: keep the linked copies identical for GPU instancing")
        mesh.transform(Y_UP if repeated else Y_UP @ obj.matrix_world)
        coords = np.empty((len(mesh.vertices), 3), dtype=np.float32)
        normals = np.empty_like(coords)
        mesh.vertices.foreach_get("co", coords.ravel())
        mesh.vertices.foreach_get("normal", normals.ravel())
        keep, faces = reduce_grid(name, mesh, coords, normals)
        if faces.max() >= len(keep) or not np.allclose(np.linalg.norm(normals[keep], axis=1), 1, atol=.001):
            raise ValueError(f"Bad mesh indices or normals in {name}")
        coords, normals = coords[keep], normals[keep]
        attr = mesh.attributes.get('groove')
        if attr:
            values = np.empty(len(mesh.vertices), dtype=np.float32)
            attr.data.foreach_get("value", values)
            values = values[keep]
        if name == 'Echo' and len(mesh.vertices) == 576 * 181:
            # Close its non-planar ridges from the centre of each terminal
            # loop. The outer and inner ends face opposite directions.
            loops = np.arange(len(keep)).reshape(-1, 288)
            for loop, axis in ((loops[0], 1), (loops[-1, ::-1], -1)):
                fan = np.column_stack((loop, np.roll(loop, -1), np.full(len(loop), len(coords))))
                faces = np.vstack([faces, fan])
                coords = np.vstack([coords, coords[loop].mean(axis=0)])
                normals = np.vstack([normals, [0, axis, 0]])
                if attr:
                    values = np.append(values, 0.)
        attrs = {"POSITION": self.accessor(coords, bounds=True), "NORMAL": self.accessor(normals)}
        if attr:
            attrs['_GROOVE'] = self.accessor(values)
        shader = mesh.materials[0].node_tree.nodes.get('Principled BSDF').inputs
        pbr = dict(baseColorFactor=list(shader['Base Color'].default_value),
                   metallicFactor=shader['Metallic'].default_value,
                   roughnessFactor=shader['Roughness'].default_value)
        material = dict(name=name, pbrMetallicRoughness=pbr)
        if name == 'Glass':
            material['alphaMode'] = 'BLEND'
            pbr['baseColorFactor'] = [*mesh.materials[0].diffuse_color[:3], .68]
        obj.to_mesh_clear()
        doc = self.document
        number = len(doc['nodes'])
        node = dict(name=name, mesh=number)
        if repeated:
            transforms = [(Y_UP @ ob.matrix_world @ Y_UP.transposed()).decompose() for ob in objects]
            positions, rotations, scales = zip(*transforms)
            if not np.allclose(np.array(scales), 1, atol=1e-5):
                raise ValueError(f"Apply scale before instancing {name}")
            transform = {
                'TRANSLATION': self.accessor(np.array(positions), target=None),
                'ROTATION': self.accessor(np.array([(q.x, q.y, q.z, q.w) for q in rotations]), target=None)
            }
            node['extensions'] = {INSTANCES: {'attributes': transform}}
            doc['extensionsRequired'] = doc['extensionsUsed'] = [INSTANCES]
        primitive = dict(attributes=attrs, material=number,
                         indices=self.accessor(faces.ravel(), indices=True, target=34963))
        doc['materials'].append(material)
        doc['meshes'].append(dict(name=name, primitives=[primitive]))
        doc['nodes'].append(node)
        doc['scenes'][0]['nodes'].append(number)
        self.triangles += len(faces) * len(objects)

    def write(self, file):
        self.document["buffers"] = [{"byteLength": len(self.binary)}]
        payload = json.dumps(self.document, separators=(',', ':'), allow_nan=False).encode()
        payload += b' ' * (-len(payload) % 4)
        size = 28 + len(payload) + len(self.binary)
        content = (struct.pack('<4sIII4s', b'glTF', 2, size, len(payload), b'JSON') + payload
                   + struct.pack('<I4s', len(self.binary), b'BIN\0') + self.binary)
        if not file.exists() or file.read_bytes() != content:
            temp = file.with_suffix('.glb.tmp')
            temp.write_bytes(content)
            temp.replace(file)
        print(f"{file.name}: {size:,} bytes, {self.triangles:,} triangles, {len(self.document['nodes'])} draws")


def export(key):
    source = HERE / 'objects' / key / (key + '.blend')
    bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False)
    bpy.context.scene.frame_set(1)
    graph = bpy.context.evaluated_depsgraph_get()
    children = sorted(bpy.data.objects['Pivot'].children_recursive, key=lambda ob: ob.name)
    model = GLB()
    for prefix, name in PARTS[key].items():
        items = [ob for ob in children if ob.type in ('MESH', 'CURVE')
                 and not ob.hide_render and ob.name.startswith(prefix)]
        if not items:
            raise ValueError(f"{key}: missing {name} under Pivot")
        model.add(name, items, graph)
    model.write(DEST / (key + '.glb'))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("objects", nargs="*", metavar="ID")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else sys.argv[1:])
    DEST.mkdir(parents=True, exist_ok=True)
    for model_key in args.objects or IDS:
        if model_key not in IDS:
            parser.error(f"Unknown model: {model_key}")
        export(model_key)
