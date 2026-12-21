"""Echo / Phase 3. Millimetres, Z up. The turntable owns the camera pitch."""

from math import cos, sin, sqrt, tau

import bpy

# Paired cubic curves in the source photograph: (crest r, y, valley r, y).
# The final two sections turn under the rim and sweep back up the inside.
PROFILE = (
    (22, -70, 22, -70),
    (26, 95, 26, 95), (32, 312, 32, 312), (40, 478, 39.6, 478),
    (48, 644, 47.2, 644), (56, 722, 52, 722), (94, 783, 82, 785),
    (132, 844, 112, 848), (228, 863, 177, 867), (246, 892, 189, 895),
    (259, 914, 202, 916), (242, 927, 190, 912), (215, 926, 174, 912),
    (164, 924, 134, 895), (65, 851, 52, 849), (26, 806, 24, 806),
)
PIECES = (len(PROFILE) - 1) // 3
FOLDS = 12
SEGMENTS, ROWS = FOLDS * 48, PIECES * 36


def smooth(t):
    t = min(1., max(0., t))
    return t * t * (3 - 2 * t)


def surface(t, angle):
    segment = min(int(t), PIECES - 1)
    u = t - segment
    v = 1 - u
    phase = angle + .012 * smooth((t - 1) / 2.4) + .008 * sin(3 * angle + .4)
    groove = .5 + .5 * cos(FOLDS * phase)
    amount = (1 - sqrt(1 - .985 * groove)) / (1 - sqrt(.015))
    amount *= 1 - .29 * (1 - amount) * smooth(t - 2)

    r = y = 0.
    weights = (v**3, 3 * v * v * u, 3 * v * u * u, u**3)
    for i, weight in enumerate(weights):
        cr, cy, vr, vy = PROFILE[3 * segment + i]
        r += weight * (cr + (vr - cr) * amount)
        y += weight * (cy + (vy - cy) * amount)

    hem = smooth((t - 1.6) / 1.55)
    r *= 1 + hem * (.009 * cos(3 * angle - .45) + .006 * sin(5 * angle))
    y += hem * (2.3 * sin(2 * angle + .35) + 1.4 * cos(5 * angle + .75))
    p = (.02 * r * sin(angle), -.02 * r * cos(angle), .02 * (920 - y))
    return p, groove**4 * smooth((t - 1) / 1.5)


def create(root):
    vertices, faces, grooves = [], [], []
    for j in range(ROWS + 1):
        for i in range(SEGMENTS):
            vertex, groove = surface(PIECES * j / ROWS, tau * i / SEGMENTS)
            vertices.append(vertex)
            grooves.append(groove)
            if j:
                a = (j - 1) * SEGMENTS + i
                b = (j - 1) * SEGMENTS + (i + 1) % SEGMENTS
                faces.append((a, a + SEGMENTS, b + SEGMENTS, b))

    faces.append(tuple(range(SEGMENTS)))
    faces.append(tuple(reversed(range(ROWS * SEGMENTS, len(vertices)))))
    mesh = bpy.data.meshes.new("Echo • Fluted drop")
    mesh.from_pydata(vertices, [], faces)
    mesh.polygons.foreach_set('use_smooth', [True] * (len(faces) - 2) + [False, False])
    mesh.attributes.new("groove", 'FLOAT', 'POINT').data.foreach_set('value', grooves)
    mesh.update()

    silver = bpy.data.materials.new("Echo • Polished silver")
    silver.use_nodes = True
    shader = silver.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.86, .88, .91, 1)
    shader.inputs['Metallic'].default_value = 1
    shader.inputs['Roughness'].default_value = .17
    mesh.materials.append(silver)
    drop = bpy.data.objects.new("Echo • Phase 3", mesh)
    bpy.context.collection.objects.link(drop)
    drop.parent = root
