"""Render source PNGs in Blender 4.3 with blender -b --factory-startup -P art/mascots.py
Pass -- draft for a quick proof. Each timeline marker selects a character.
"""

import os
import sys
from math import atan, cos, exp, pi, radians, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Euler, Vector

root = Path(__file__).resolve().parents[1]
draft = "draft" in sys.argv
out = Path(os.getenv("SLIME_RENDER_DIR", root / "art/proofs"))
out.mkdir(exist_ok=True, parents=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 10 if draft else 172
scene.cycles.max_bounces = 3
scene.cycles.diffuse_bounces = 2
scene.cycles.glossy_bounces = 2
scene.cycles.use_denoising = False
scene.render.resolution_x = scene.render.resolution_y = 400 if draft else 1024
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "Khronos PBR Neutral"
scene.world = bpy.data.worlds.new("Lilac haze")
scene.world.color = (0.15, 0.105, 0.26)
scene.frame_start = 1
scene.frame_end = 3
bpy.context.preferences.filepaths.save_version = 0


def rgb(color):
    return tuple((int(color[i : i + 2], 16) / 255.0) ** 2.2 for i in [0, 2, 4]) + (1.0,)


def paint(name, color, gloss=0.25, glow=0.15, top=None, base=None, rim=None):
    m = bpy.data.materials.new(name)
    m.diffuse_color = rgb(color)
    m.use_nodes = True
    nodes, link = m.node_tree.nodes, m.node_tree.links.new
    shader = nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = rgb(color)
    shader.inputs["Roughness"].default_value = gloss
    shader.inputs["Specular IOR Level"].default_value = 0.38
    shader.inputs["Emission Color"].default_value = rgb(color)
    shader.inputs["Emission Strength"].default_value = glow
    # Use world height so the tint stays continuous across the separate paws and ears.
    if top:
        pos = nodes.new("ShaderNodeNewGeometry")
        pos.location = -990, 200
        xyz = nodes.new("ShaderNodeSeparateXYZ")
        xyz.location = -800, 200
        link(pos.outputs["Position"], xyz.inputs[0])
        factor = nodes.new("ShaderNodeMath")
        factor.operation = "MULTIPLY"
        factor.inputs[1].default_value = 0.52
        factor.location = -620, 200
        link(xyz.outputs["Z"], factor.inputs[0])
        gradient = nodes.new("ShaderNodeValToRGB")
        gradient.location = -405, 200
        gradient.color_ramp.elements[0].color = rgb(base)
        gradient.color_ramp.elements[1].color = rgb(top)
        gradient.color_ramp.elements.new(0.50).color = rgb(color)
        link(factor.outputs[0], gradient.inputs[0])
        link(gradient.outputs[0], shader.inputs["Base Color"])
    if rim:
        layer = nodes.new("ShaderNodeLayerWeight")
        layer.location = -640, -190
        luminous = nodes.new("ShaderNodeValToRGB")
        luminous.location = -410, -190
        luminous.color_ramp.elements[0].color = rgb(color)
        luminous.color_ramp.elements[0].position = 0.16
        luminous.color_ramp.elements[1].color = rgb(rim)
        link(layer.outputs["Facing"], luminous.inputs[0])
        link(luminous.outputs[0], shader.inputs["Emission Color"])
    return m


ink = paint("Licorice", "260e28", 0.28, 0.02)
ink.node_tree.nodes.get("Principled BSDF").inputs["Specular IOR Level"].default_value = 0.09
inside = paint("Mulberry", "4c1028", 0.48)
tongue = paint("Raspberry", "ff5170", 0.32, 0.42)
white = paint("Glints", "fffefc", 0.3, 2)
cheek = paint("Rosy", "ff6482", 0.43, 0.38)
blush = paint("Strawberry", "ef276e", 0.4, 0.52)
pink = paint("Strawberry soda", "ff529e", 0.145, 0.29, "ffa9c4", "d91c68", "ffbddc")
peach = paint("Sakura", "ffd3c0", 0.28)
gold = paint("Mango", "ffb321", 0.16, 0.27, "ffde53", "ef6514", "ffe94d")
brown = paint("Toffee", "b45319", 0.25)
light = paint("Cream", "fff2c6", 0.38)
green = paint("Melon", "21d9ac", 0.16, 0.3, "72f9c0", "049cb0", "aefff8")
turquoise = paint("Ocean", "008881", 0.29)
spike = paint("Lemon", "ffcf24", 0.23, 0.37)


def track(obj, point):
    obj.rotation_euler = (Vector(point) - obj.location).to_track_quat("-Z", "Y").to_euler()


bpy.ops.object.camera_add(location=(0, -12, 2.82))
cam = scene.camera = bpy.context.object
cam.data.type = "ORTHO"
cam.data.ortho_scale = 3.36
track(cam, (0, 0, 1.08))
for name, pos, power, dim, tint in [
    ("Softbox", (-4, -4, 7.5), 530, 2.6, "fff6eb"),
    ("Gel", (4.5, -2, 2.5), 210, 2.8, "d9e2ff"),
    ("Strip", (1, 3.5, 4), 1000, 2.8, "eeeaff"),
    ("Bounce", (-3, 1, 1.1), 118, 2.56, "ffd4b5"),
]:
    bpy.ops.object.light_add(type="AREA", location=pos)
    obj = bpy.context.object
    obj.name = name
    obj.data.energy = power
    obj.data.shape = "DISK"
    obj.data.size = dim
    obj.data.color = rgb(tint)[:3]
    track(obj, (0, 0, 1.0))


def finish(obj, name, material):
    obj.name = name
    if obj.type == "MESH":
        obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.materials.append(material)
    obj.parent = group
    return obj


bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24)
unit = bpy.context.object.data
bpy.data.objects.remove(bpy.context.object, do_unlink=True)


def sphere(name, xyz, sz, material, angle=0, yaw=0):
    obj = bpy.data.objects.new(name, unit.copy())
    bpy.context.collection.objects.link(obj)
    obj.location = xyz
    obj.scale = sz
    obj.rotation_euler = (0, radians(angle), radians(yaw))
    return finish(obj, name, material)


def surface(name, rings, material, smooth=0):
    mesh = bpy.data.meshes.new(name)
    n = len(rings[0])
    faces = [tuple(reversed(range(n)))]
    for row in range(len(rings) - 1):
        for i in range(n):
            a, b = row * n + i, row * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    faces.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    mesh.from_pydata([v for ring in rings for v in ring], [], faces)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if smooth:
        sub = obj.modifiers.new("Round corners", "SUBSURF")
        sub.levels = sub.render_levels = smooth
    return finish(obj, name, material)


def sculpt(name, slices, material):
    rings = []
    for x, y, z, rx, ry in slices:
        rings.append([(x + rx * cos(i * pi / 10), y + ry * sin(i * pi / 10), z) for i in range(20)])
    return surface(name, rings, material, 2)


def radius(z, t):
    """Taper the dome and extend a scalloped skirt near the floor."""
    q = (z - 0.835) / 1.065
    return 1.15 * sqrt(max(0, 1 - q * q)) * (1 - 0.16 * q) + (0.215 + 0.085 * cos(t * 7)) * exp(
        -(((z - 0.18) / 0.244) ** 2)
    )


def jelly(material):
    rings = []
    for j in range(91):
        z = 1.89999 * sin(pi * 0.5 * j / 90)
        row = []
        for i in range(160):
            t = pi * i / 80
            r = radius(z, t)
            if z < 0.13:
                r -= 0.16 * (1 - z / 0.13) ** 2
            row.append((r * sin(t), -0.845 * r * cos(t), z))
        rings.append(row)
    return surface("Squishy", rings, material, 0)


def y0(x, z):
    return -0.845 * sqrt(max(0.001, radius(z, 0) ** 2 - x * x))


def face(name, x, z, w, h, mat, depth=0.032, tilt=0, offset=0.008):
    """Align the decal to the local tangent plane on the front of the jelly."""
    yaw = atan(0.845 * x / sqrt(max(0.01, radius(z, 0) ** 2 - x * x)))
    rot = atan((y0(x, z + 0.01) - y0(x, z - 0.01)) / 0.02) * -1
    obj = sphere(name, (x, y0(x, z) - offset, z), (w, depth, h), mat)
    obj.rotation_euler = Euler((rot, 0, yaw)).to_quaternion().to_euler()
    obj.rotation_euler.rotate_axis("Y", radians(tilt))
    return obj


def line(name, points, r, mat, gap=0.032):
    coords = [(x, y0(x, z) - gap, z) for x, z in points]
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = r
    data.bevel_resolution = 5
    path = data.splines.new("BEZIER")
    path.bezier_points.add(len(coords) - 1)
    for p, co in zip(path.bezier_points, coords):
        p.co = co
        p.handle_left_type = p.handle_right_type = "AUTO"
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    for co in coords[:: len(coords) - 1]:
        sphere("Round tip", co, (r, r, r), mat)
    return finish(obj, name, mat)


def grin(w, z, h, fangs=False):
    def patch(name, coords, mat, gap):
        mesh = bpy.data.meshes.new(name)
        verts = [(x, y0(x, v) - gap, v) for x, v in coords]
        center = (0, y0(0, z - h * 0.63) - gap, z - h * 0.63)
        n = len(verts)
        mesh.from_pydata([center] + verts, [], [(0, i + 1, (i + 1) % n + 1) for i in range(n)])
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        finish(obj, name, mat)

    edge = [(w * cos(i * pi / 40), z + h * sin(i * pi / 40)) for i in range(40, 81)]
    edge += [(w * cos(i * pi / 40), z - 0.04 * sin(i * pi / 40)) for i in range(1, 40)]
    patch("Smile", edge, inside, 0.035)
    lip = [(x, v) for x, v in edge[:41] if v < z - h * 0.64]
    lip += [
        (w * 0.76 * cos(i * pi / 20), z - h * (0.65 - 0.21 * sin(i * pi / 20))) for i in range(21)
    ]
    patch("Tongue", lip, tongue, 0.041)
    line("Smile outline", edge + [edge[0]], 0.018, ink, 0.044)
    if fangs:
        for k in [-1, 1]:
            sculpt(
                "Tooth",
                [
                    (x * k, y0(x, v) - 0.073, v, s, 0.021)
                    for x, v, s in [
                        (0.144, z - 0.124, 0.006),
                        (0.15, z - 0.051, 0.04),
                        (0.15, z - 0.024, 0.048),
                        (0.15, z - 0.021, 0.016),
                    ]
                ],
                light,
            )


def persona(kind, mat, turn):
    global group
    bpy.ops.object.empty_add(type="PLAIN_AXES")
    group = bpy.context.object
    group.name = kind
    group.rotation_euler.z = radians(turn)
    jelly(mat)
    for k in [-1, 1]:
        x = k * 0.43
        z = 1.02
        if kind == "dog" and k == -1:
            line("Wink", [(x - 0.116, z + 0.082), (x + 0.087, z), (x - 0.116, z - 0.058)], 0.036, ink)
        else:
            face("Button eye", x, z, 0.126, 0.158, ink, 0.069)
            sphere(
                "Catchlight",
                (x - 0.031, y0(x - 0.031, z + 0.057) - 0.073, z + 0.057),
                (0.042, 0.014, 0.044),
                white,
            )
            sphere(
                "Shimmer",
                (x + 0.034, y0(x + 0.034, z - 0.069) - 0.074, z - 0.069),
                (0.018, 0.01, 0.018),
                white,
            )
        face("Blush", k * 0.68, 0.825, 0.147, 0.073, blush if kind == "cat" else cheek, 0.028, -k * 5)
        sphere("Paw", (k * 0.86, -0.63, 0.437), (0.173, 0.182, 0.227), mat, -k * 36)
        if kind == "cat":
            sculpt(
                "Ear",
                [
                    (k * x, y, z, w, d)
                    for x, y, z, w, d in [
                        (0.60, 0.01, 1.25, 0.41, 0.34),
                        (0.66, 0.0, 1.6, 0.354, 0.275),
                        (0.829, 0.00, 2.079, 0.168, 0.142),
                        (0.855, 0.0, 2.16, 0.09, 0.099),
                        (0.855, 0, 2.18, 0.015, 0.016),
                    ]
                ],
                mat,
            )
            sculpt(
                "Inner ear",
                [
                    (k * x, y, z, w, d)
                    for x, y, z, w, d in [
                        (0.703, -0.182, 1.614, 0.169, 0.074),
                        (0.734, -0.211, 1.65, 0.148, 0.074),
                        (0.827, -0.167, 1.96, 0.077, 0.043),
                        (0.84, -0.133, 2.027, 0.007, 0.009),
                    ]
                ],
                peach,
            )
            for a, b in [(1.02, 1.065), (0.944, 0.926)]:
                line("Whiskers", [(0.743 * k, a), (0.916 * k, b)], 0.015, ink, 0.026)
            line(
                "Purr",
                [(0, 0.905), (k * 0.086, 0.827), (k * 0.16, 0.834), (k * 0.206, 0.883)],
                0.026,
                ink,
            )
        if kind == "dog":
            sphere("Floppy ear", (k * 0.946, -0.279, 1.365), (0.327, 0.321, 0.55), brown, -k * 27)
            face("Eyebrow", k * 0.446, 1.322, 0.081, 0.041, brown, 0.026, k * 10)
        if kind == "dino":
            face("Nostril", k * 0.072, 1.064, 0.021, 0.031, turquoise, 0.019, k * 27)
            for x, z, r in [(0.721, 1.23, 0.064), (0.785, 1.09, 0.037), (0.622, 1.3, 0.032)]:
                face("Freckle", k * x, z, r, r, turquoise, 0.015)
    if kind == "dog":
        face("Nose", 0, 1.015, 0.114, 0.078, ink, 0.053)
        grin(0.206, 0.884, 0.248)
    if kind == "dino":
        grin(0.263, 0.942, 0.256, True)
        for i in (-1, 0, 1):
            sculpt(
                "Spine",
                [
                    (i * x, 0.075, z - 0.119 * abs(i), w, d)
                    for x, z, w, d in [
                        (0.446, 1.602, 0.268, 0.24),
                        (0.491, 1.879, 0.212, 0.179),
                        (0.628, 2.133, 0.108, 0.119),
                        (0.646, 2.183, 0.027, 0.036),
                    ]
                ],
                spike,
            )
        sculpt(
            "Tail",
            [
                (x, 0.259, z, w, d)
                for x, z, w, d in [
                    (1, 0.003, 0.24, 0.224),
                    (1.147, 0.139, 0.312, 0.34),
                    (1.368, 0.356, 0.213, 0.221),
                    (1.507, 0.624, 0.09, 0.12),
                    (1.505, 0.668, 0.022, 0.04),
                ]
            ],
            green,
        )
        # Fit the pale patch to the uneven lower edge of the dinosaur.
        rings = []
        for j in range(21):
            z = 0.01 + 0.517 * sin(j * pi / 40)
            w = 0.47 * sqrt(1 - ((z - 0.148) / 0.38) ** 2 + 0.003)
            v = []
            for i in range(42):
                t = i * pi / 21
                x = w * cos(t)
                a = -x / 1.21
                y = -0.845 * sqrt(max(0.001, radius(z, a) ** 2 - x**2))
                if z < 0.13:
                    y += 0.138 * (1 - z / 0.13) ** 2
                v.append((x, y + 0.004 + 0.022 * sin(t), z))
            rings.append(v)
        surface("Tummy", rings, light, 1)
    for x, z, r, h in [(-0.34, 1.629, 0.139, 0.059), (-0.539, 1.511, 0.045, 0.04)]:
        obj = face("Sugar shine", x, z, r, h, white, 0.022, -22)
        obj.visible_shadow = False
    return group


groups = [persona("cat", pink, 0), persona("dog", gold, 10), persona("dino", green, -10)]
for i, subject in enumerate(groups, 1):
    scene.frame_set(i)
    scene.timeline_markers.new(subject.name, frame=i)
    for g in groups:
        for obj in [g] + list(g.children):
            obj.hide_render = obj.hide_viewport = g != subject
            obj.keyframe_insert(data_path="hide_render")
            obj.keyframe_insert(data_path="hide_viewport")
    scene.render.filepath = str(out / (subject.name + ".png"))
    bpy.ops.render.render(write_still=True)
scene.frame_set(1)
scene.render.filepath = "//proofs/"
if not draft:
    bpy.ops.wm.save_as_mainfile(filepath=str(root / "art" / "slimes.blend"), compress=True)
