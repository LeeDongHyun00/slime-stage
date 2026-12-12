"""Blender 4.3 script to pose the three original actors in slimes.blend."""

import sys
from math import cos, pi, radians, sin, sqrt
from pathlib import Path

import bpy

out = Path(sys.argv[sys.argv.index("--") + 1])
out.mkdir(exist_ok=True, parents=True)
scene = bpy.context.scene
scene.render.resolution_x = scene.render.resolution_y = 448
scene.render.image_settings.file_format = "PNG"
scene.render.film_transparent = True
scene.cycles.samples = 28
scene.cycles.seed = 21
scene.cycles.max_bounces = 2
scene.cycles.use_denoising = False
scene.render.use_crop_to_border = True
scene.render.border_min_x = 0.25
scene.render.border_max_x = 0.75
scene.render.border_min_y = 0.25
scene.render.border_max_y = 0.625

# Stop the original visibility keys from resetting a pose whenever Cycles evaluates the scene.
for item in scene.objects:
    item.animation_data_clear()


def front(x, z):
    """Project lip geometry onto the front of the face."""
    t = (z - 0.835) / 1.065
    radius = 1.15 * sqrt(1 - t * t) * (1 - 0.16 * t)
    return -0.845 * sqrt(radius * radius - x * x)


def surface(actor, name, points, color):
    # The outline and tongue follow the body surface. Add a central vertex to avoid
    # cutting through the curved face when the mouth is fully open.
    x = sum(p[0] for p in points) / len(points)
    z = sum(p[1] for p in points) / len(points)
    vertices = [(x, front(x, z) - 0.045, z)] + [(x, front(x, z) - 0.045, z) for x, z in points]
    mesh = bpy.data.meshes.new(name)
    n = len(points)
    mesh.from_pydata(vertices, [], [(0, i + 1, (i + 1) % n + 1) for i in range(n)])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(bpy.data.materials[color])
    obj.parent = actor
    return obj


def stroke(actor, points, radius, closed=False):
    curve = bpy.data.curves.new("Lips", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 4
    curve.use_fill_caps = True
    path = curve.splines.new("POLY")
    path.points.add(len(points) - 1)
    path.use_cyclic_u = closed
    for p, (x, z) in zip(path.points, points):
        p.co = x, front(x, z) - 0.063, z, 1
    obj = bpy.data.objects.new("Lip edge", curve)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(bpy.data.materials["Licorice"])
    obj.parent = actor
    return obj


def mouth(actor, index):
    is_dino = actor.name == "dino"
    w, h, smile = [
        (0.19, 0.0, 0.08),
        (0.168, 0.096, 0.038),
        (0.144, 0.175, 0.025),
        (0.207, 0.246, 0.053),
        (0.236, 0.326, 0.061),
    ][index]
    base = 0.872 if actor.name == "dog" else 0.91
    if is_dino:
        base += 0.02
        w *= 1.09
    if not index:
        points = []
        for j in range(-16, 17):
            t = j / 16
            rise = (1 - cos(abs(t) * pi)) * 0.5
            if actor.name == "cat":
                rise = (1 + cos(2 * t * pi)) * 0.5
            points.append((w * t, base - 0.09 + rise * smile))
        return [stroke(actor, points, 0.026)]
    edge = []
    for i in range(64):
        t = i * pi / 32
        x = w * cos(t)
        z = base - smile * (sin(t) ** 2) + (sin(t) * h if sin(t) < 0 else 0.006 * sin(t))
        edge.append((x, z))
    shapes = [surface(actor, "Voice", edge, "Mulberry"), stroke(actor, edge, 0.017, True)]
    if index > 1:
        tongue = [
            (w * 0.643 * cos(i * pi / 24), base - smile - h * 0.70 + h * 0.225 * sin(i * pi / 24))
            for i in range(48)
        ]
        pink = surface(actor, "Tongue", tongue, "Raspberry")
        pink.location.y -= 0.017
        shapes.append(pink)
    if is_dino and index >= 3:
        for k in (-1, 1):
            tooth = surface(
                actor,
                "Fang",
                [
                    (w * 0.42 * k, base - 0.052),
                    (w * 0.60 * k, base - 0.124),
                    (w * 0.75 * k, base - 0.042),
                ],
                "Cream",
            )
            tooth.location.y -= 0.028
            shapes.append(tooth)
    return shapes


def render(file, patch):
    if file.exists():
        return
    scene.render.use_border = patch
    scene.render.filepath = str(file)
    bpy.ops.render.render(write_still=True)


def bake(name):
    actor = bpy.data.objects[name]
    for obj in scene.objects:
        if obj.type not in {"CURVE", "MESH"}:
            continue
        label = obj.name.split(".")[0]
        obj.hide_render = (
            obj.parent != actor
            or label in {"Purr", "Wink", "Smile", "Tongue", "Smile outline", "Tooth"}
            or (label == "Round tip" and abs(obj.location.x) < 0.70)
        )
    if name == "dog":
        # Turn the original wink into a fully articulated second button eye.
        for obj in list(actor.children):
            if obj.name.startswith(("Button eye", "Catchlight", "Shimmer")):
                other = obj.copy()
                bpy.context.collection.objects.link(other)
                other.location.x -= 0.86
                other.rotation_euler.z *= -1
                if obj.name.startswith("Catchlight"):
                    other.location.y += 0.024
                if obj.name.startswith("Shimmer"):
                    other.location.y -= 0.024

    mouths = [mouth(actor, i) for i in range(5)]
    eyes = [
        (obj, obj.scale.copy(), obj.location.copy())
        for obj in actor.children
        if obj.name.startswith(("Button eye", "Catchlight", "Shimmer"))
    ]
    hands = [
        (obj, obj.location.copy(), obj.rotation_euler.copy())
        for obj in actor.children
        if obj.name.startswith("Paw")
    ]

    def expression(level, openness):
        for i, shape in enumerate(mouths):
            for mesh in shape:
                mesh.hide_render = i != level
        for obj, scale, pos in eyes:
            obj.scale.z = scale.z * openness
            obj.location.z = 1.02 + (pos.z - 1.02) * openness
            obj.hide_render = openness < 0.2 and not obj.name.startswith("Button eye")

    for pose in (3, 4, 2, 5, 1, 6, 0):
        t = (pose - 3) / 3
        actor.rotation_euler.z = radians(9 * t)
        for obj, pos, rot in hands:
            side = 1 if pos.x > 0 else -1
            lift = max(0, side * t)
            obj.location.z = pos.z + 0.26 * lift
            obj.location.y = pos.y - 0.115 * lift
            obj.location.x = pos.x - side * 0.045 * lift
            obj.rotation_euler.y = rot.y + side * radians(91 * lift)
        expression(0, 1)
        render(out / f"{name}-{pose}.png", False)
        for level in range(1, 5):
            expression(level, 1)
            render(out / f"{name}-{pose}-lip{level}.png", True)
        for i, openness in enumerate((0.53, 0.12), 1):
            expression(0, openness)
            render(out / f"{name}-{pose}-eye{i}.png", True)
    actor.hide_render = True


for animal in ("cat", "dog", "dino"):
    bake(animal)
