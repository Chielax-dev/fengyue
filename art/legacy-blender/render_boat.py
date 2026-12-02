"""用 Blender（Cycles 光线追踪）俯视渲染小船与渔夫，输出透明 PNG。

依赖同目录下的 build_models.py（建模脚本）。运行：
    blender --background --python art/render_boat.py
    或 python art/render_boat.py（需要 pip install bpy）
输出：web/assets/boat_wait.png（等鱼）、web/assets/boat_pull.png（提竿）
"""
import importlib.util
import math
import os
import pathlib

import bpy

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent / "web" / "assets"
spec = importlib.util.spec_from_file_location("bm", HERE / "build_models.py")
bm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bm)


def setup():
    bm.reset()
    boat = bm.build_boat()
    bm.build_fisher(boat)
    scene = bpy.context.scene

    # 材质：读取顶点色
    mat = bpy.data.materials.new("VC")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.78
    glass = bpy.data.materials.new("Glass")
    glass.use_nodes = True
    g = glass.node_tree.nodes["Principled BSDF"]
    g.inputs["Emission Color"].default_value = (1.0, 0.8, 0.45, 1)
    g.inputs["Emission Strength"].default_value = 2.0
    for ob in bpy.data.objects:
        if ob.type == "MESH":
            ob.data.materials.clear()
            ob.data.materials.append(glass if ob.name == "LanternGlass" else mat)
            for p in ob.data.polygons:
                p.use_smooth = False

    # 船头朝屏幕右上方一点，与画面构图一致；双桨顺着船身收在两侧
    boat.rotation_euler = (0, 0, math.radians(18))
    bpy.data.objects["OarL"].rotation_euler = (math.radians(-8), 0, math.radians(62))
    bpy.data.objects["OarR"].rotation_euler = (math.radians(8), 0, math.pi - math.radians(62))

    # 相机：正交俯视
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 5.6
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    tilt = math.radians(24)
    cam.location = (0, -12 * math.sin(tilt), 12 * math.cos(tilt))
    cam.rotation_euler = (tilt, 0, 0)
    scene.camera = cam

    # 光：左上方的暖阳 + 青绿色环境光
    sun_d = bpy.data.lights.new("sun", "SUN")
    sun_d.energy = 2.7
    sun_d.angle = math.radians(6)
    sun_d.color = (1.0, 0.93, 0.8)
    sun = bpy.data.objects.new("sun", sun_d)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(38), 0, math.radians(-145))
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.32, 0.55, 0.5, 1)
    bg.inputs["Strength"].default_value = 0.5
    scene.world = world

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    scene.cycles.max_bounces = 4
    scene.render.film_transparent = True
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    return boat


def render(path):
    bpy.context.scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def project(name):
    """物体在渲染图里的像素坐标（左上角为原点）"""
    from bpy_extras.object_utils import world_to_camera_view
    sc = bpy.context.scene
    bpy.context.view_layer.update()
    co = world_to_camera_view(sc, sc.camera, bpy.data.objects[name].matrix_world.translation)
    return [round(co.x * sc.render.resolution_x, 1), round((1 - co.y) * sc.render.resolution_y, 1)]


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    boat = setup()
    rod = bpy.data.objects["Rod"]
    import json
    meta = {"size": 1024}
    rod.rotation_euler = (0, math.radians(-30), math.radians(-78))
    render(OUT / "boat_wait.png")
    meta["wait"] = {"tip": project("RodTip"), "lantern": project("LanternGlass"), "center": project("Boat")}
    rod.rotation_euler = (0, math.radians(-58), math.radians(-70))
    for n in ("ArmL", "ArmR"):
        bpy.data.objects[n].rotation_euler = (0, math.radians(-25), 0)
    render(OUT / "boat_pull.png")
    meta["pull"] = {"tip": project("RodTip"), "lantern": project("LanternGlass"), "center": project("Boat")}
    (OUT / "boat.json").write_text(json.dumps(meta, indent=1))
    print("rendered", meta)
