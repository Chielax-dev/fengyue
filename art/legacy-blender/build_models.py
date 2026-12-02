"""一竿风月 · Blender 建模脚本

用 Blender 的 Python 接口程序化生成全部低多边形模型（顶点色，无贴图），导出为 web/models/fengyue.glb。

运行方式（二选一）：
    blender --background --python blender/build_models.py
    python blender/build_models.py            # 需要 pip install bpy

坐标约定：Blender 中 Z 向上、船头朝 +X；导出为 glTF 后 Y 向上。
"""
import math
import os
import random

import bpy  # noqa: E402  (bpy 需先于 bmesh / mathutils 导入)
import bmesh
from mathutils import Matrix, Vector, noise

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "web", "models", "fengyue.glb")


# ---------------------------------------------------------------- 基础工具
def hexc(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def mixc(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def shade(c, k):
    return tuple(max(0.0, min(1.0, v * k)) for v in c)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mesh_object(name, verts, faces, color_fn, smooth=False):
    """由顶点与面建网格；color_fn(face_center, face_normal, face_index) -> sRGB"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate(clean_customdata=False)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    paint(ob, color_fn)
    for p in me.polygons:
        p.use_smooth = smooth
    return ob


def paint(ob, color_fn):
    me = ob.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    ca = me.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = 0
    for p in me.polygons:
        c = color_fn(Vector(p.center), Vector(p.normal), p.index)
        for li in p.loop_indices:
            ca.data[li].color_srgb = (c[0], c[1], c[2], 1.0)


def bm_object(name, bm, color_fn, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    paint(ob, color_fn)
    for p in me.polygons:
        p.use_smooth = smooth
    return ob


def join(objs, name):
    objs = [o for o in objs if o]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def apply_all(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def set_origin(ob, point):
    """把物体原点移到 point（世界坐标），几何保持不动"""
    off = Vector(point) - ob.location
    ob.data.transform(Matrix.Translation(-off))
    ob.location = Vector(point)


def loft(rings, cap_start=False, cap_end=False):
    """rings: 每个截面的顶点列表（数量相同），依次连成筒"""
    verts, faces = [], []
    n = len(rings[0])
    for r in rings:
        verts.extend(r)
    for i in range(len(rings) - 1):
        a, b = i * n, (i + 1) * n
        for j in range(n):
            k = (j + 1) % n
            faces.append((a + j, a + k, b + k, b + j))
    if cap_start:
        faces.append(tuple(reversed(range(n))))
    if cap_end:
        base = (len(rings) - 1) * n
        faces.append(tuple(base + j for j in range(n)))
    return verts, faces


def tube(points, radii, sides=6):
    """沿折线生成锥管"""
    rings = []
    for i, p in enumerate(points):
        p = Vector(p)
        if i < len(points) - 1:
            d = (Vector(points[i + 1]) - p).normalized()
        else:
            d = (p - Vector(points[i - 1])).normalized()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        side = d.cross(up).normalized()
        up2 = side.cross(d).normalized()
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        rings.append([p + (side * math.cos(a) + up2 * math.sin(a)) * r for a in [k / sides * math.tau for k in range(sides)]])
    return loft(rings, True, True)


def ico(radius=1.0, subdiv=2):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    return bm


def box(cx, cy, cz, sx, sy, sz):
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    v = [(cx + x * hx, cy + y * hy, cz + z * hz) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return v, f


def merge_parts(parts):
    verts, faces = [], []
    for v, f in parts:
        base = len(verts)
        verts.extend(v)
        faces.extend(tuple(i + base for i in face) for face in f)
    return verts, faces


def uvsphere(cx, cy, cz, rx, ry, rz, seg=10, rings=6):
    verts = [(cx, cy, cz + rz)]
    for i in range(1, rings):
        t = math.pi * i / rings
        for j in range(seg):
            a = math.tau * j / seg
            verts.append((cx + rx * math.sin(t) * math.cos(a), cy + ry * math.sin(t) * math.sin(a), cz + rz * math.cos(t)))
    verts.append((cx, cy, cz - rz))
    faces = []
    for j in range(seg):
        faces.append((0, 1 + j, 1 + (j + 1) % seg))
    for i in range(rings - 2):
        a, b = 1 + i * seg, 1 + (i + 1) * seg
        for j in range(seg):
            k = (j + 1) % seg
            faces.append((a + j, b + j, b + k, a + k))
    last = len(verts) - 1
    base = 1 + (rings - 2) * seg
    for j in range(seg):
        faces.append((base + (j + 1) % seg, base + j, last))
    return verts, faces


def cylinder(cx, cy, z0, z1, r0, r1=None, seg=10):
    r1 = r0 if r1 is None else r1
    rings = [[(cx + r * math.cos(a), cy + r * math.sin(a), z) for a in [math.tau * k / seg for k in range(seg)]] for z, r in ((z0, r0), (z1, r1))]
    return loft(rings, True, True)


# ---------------------------------------------------------------- 调色
C = {
    "wood": hexc("#ecd4a6"), "wood2": hexc("#ddbb88"), "wood3": hexc("#c49a68"), "woodDark": hexc("#9a714c"),
    "coral": hexc("#e2705c"), "coralDark": hexc("#c4574a"), "cream": hexc("#f6eedb"),
    "blue": hexc("#3e6fb8"), "blueDark": hexc("#2f5795"), "shirt": hexc("#f4f0e6"), "skin": hexc("#e7b48c"),
    "hat": hexc("#efd79c"), "hatDark": hexc("#d9bd7c"), "band": hexc("#a0623f"), "boot": hexc("#6e4b35"), "eye": hexc("#2b2520"),
    "metal": hexc("#4b4f55"), "glass": hexc("#ffd98a"), "crate": hexc("#8fb39a"), "crateDark": hexc("#6f957d"),
    "rock": hexc("#a9b8b1"), "rockDark": hexc("#7f938c"), "moss": hexc("#8fbf8a"),
    "lily": hexc("#8ccb6c"), "lily2": hexc("#6eb45c"), "lilyDark": hexc("#4f9a4c"),
    "petal": hexc("#fdf9f1"), "pink": hexc("#f3a3b8"), "yellow": hexc("#f6d25c"),
    "grass": hexc("#3e9b74"), "grassTip": hexc("#8fd37a"), "leaf": hexc("#46b38e"), "leafLight": hexc("#7fd6ae"),
    "reed": hexc("#dcae6e"), "reedDark": hexc("#b07c44"), "purple": hexc("#8b7ad6"), "purpleLight": hexc("#b6a8f4"),
    "star": hexc("#f28b5e"), "star2": hexc("#ef6f72"), "sand": hexc("#d9c9a1"),
    "red": hexc("#e2503f"), "white": hexc("#f7f4ee"),
}


# ---------------------------------------------------------------- 小船
L_BOW, L_STERN = 1.62, -1.55


def hull_w(x):
    if x >= 0:
        u = x / L_BOW
        return 0.74 * max(0.0, 1 - u ** 2.3) ** 0.6
    u = (x / L_STERN) * 0.8
    return 0.74 * max(0.0, 1 - u ** 2.2) ** 0.55


def hull_top(x):
    u = x / L_BOW if x >= 0 else x / -L_STERN
    return 0.5 + 0.1 * u * u + (0.12 * u ** 3 if x > 0 else 0)


def hull_bottom(x):
    return 0.0 + (0.22 * (x / L_BOW) ** 4 if x > 0 else 0.05 * (x / L_STERN) ** 4)


def build_boat():
    n_st, n_pf = 26, 7
    xs = [L_STERN + (L_BOW - L_STERN) * i / (n_st - 1) for i in range(n_st)]
    rings = []
    for x in xs:
        w, zt, zb = hull_w(x), hull_top(x), hull_bottom(x)
        w = max(w, 0.002)
        ring = []
        for k in range(-n_pf, n_pf + 1):
            a = (k / n_pf) * (math.pi / 2)            # -90°..90°
            s = math.cos(a)                            # 0 at gunwale, 1 at keel
            y = w * math.copysign(abs(math.sin(a)) ** 0.75, a)
            z = zb + (zt - zb) * (1 - s ** 1.6)
            ring.append((x, y, z))
        rings.append(ring)
    verts, faces = [], []
    n = len(rings[0])
    for r in rings:
        verts.extend(r)
    for i in range(len(rings) - 1):
        a, b = i * n, (i + 1) * n
        for j in range(n - 1):
            faces.append((a + j, b + j, b + j + 1, a + j + 1))
    faces.append(tuple(range(n)))  # 船尾板
    me = bpy.data.meshes.new("hull")
    me.from_pydata(verts, [], faces)
    me.update()
    hull = bpy.data.objects.new("Hull", me)
    bpy.context.scene.collection.objects.link(hull)
    bpy.context.view_layer.objects.active = hull
    hull.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.004)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    sol = hull.modifiers.new("solid", "SOLIDIFY")
    sol.thickness = 0.055
    sol.offset = -1
    apply_all(hull)

    def hull_color(c, nrm, i):
        axis = Vector((0, c.y, c.z - 0.55))
        outward = nrm.dot(axis.normalized()) if axis.length > 1e-4 else 0
        if c.x < L_STERN + 0.03 and nrm.x < -0.5:
            return C["coral"]
        if nrm.z > 0.75 and c.z > 0.4:
            return C["coralDark"]
        if outward > 0.05:
            if 0.24 < c.z < 0.31:
                return C["cream"]
            return C["coral"] if c.z > 0.24 else C["coralDark"]
        band = int((c.z + 0.02) / 0.085)
        return C["wood"] if band % 2 == 0 else C["wood2"]
    paint(hull, hull_color)

    parts = []
    # 船舷护条
    rail = []
    for side in (1, -1):
        pts = [(x, side * hull_w(x) * 1.0, hull_top(x) + 0.012) for x in xs[1:-1]]
        rail.append(tube(pts, 0.032, 4))
    rail_ob = mesh_object("Rail", *merge_parts(rail), lambda c, n, i: C["coralDark"])

    # 肋骨
    ribs = []
    for x in (-1.05, -0.5, 0.05, 0.6, 1.1):
        w, zt, zb = hull_w(x), hull_top(x), hull_bottom(x)
        pts = []
        for k in range(-6, 7):
            a = (k / 6) * (math.pi / 2)
            s = math.cos(a)
            y = (w - 0.06) * math.copysign(abs(math.sin(a)) ** 0.75, a)
            z = zb + 0.05 + (zt - 0.04 - zb - 0.05) * (1 - s ** 1.6)
            pts.append((x, y, z))
        ribs.append(tube(pts, 0.022, 4))
    rib_ob = mesh_object("Ribs", *merge_parts(ribs), lambda c, n, i: C["wood3"])

    # 船底踏板
    planks = []
    for yi, y in enumerate((-0.3, -0.15, 0.0, 0.15, 0.3)):
        xs_ok = [x for x in xs if hull_w(x) * 0.72 > abs(y) + 0.06 and -1.3 < x < 1.15]
        if len(xs_ok) < 2:
            continue
        x0, x1 = xs_ok[0], xs_ok[-1]
        planks.append(box((x0 + x1) / 2, y, 0.13, x1 - x0, 0.125, 0.03))
    plank_ob = mesh_object("Planks", *merge_parts(planks), lambda c, n, i: C["wood"] if int((c.y + 1) * 6.7) % 2 else C["wood2"])

    # 坐板
    seats = []
    for x, d in ((-1.2, 0.3), (-0.55, 0.26), (0.55, 0.24)):
        w = hull_w(x) - 0.05
        seats.append(box(x, 0, 0.4, d, w * 2, 0.05))
        seats.append(box(x, 0, 0.27, 0.06, 0.08, 0.22))
    seat_ob = mesh_object("Seats", *merge_parts(seats), lambda c, n, i: C["wood2"] if n.z > 0.5 else C["wood3"])

    # 渔具箱
    crate = merge_parts([box(0.18, 0.18, 0.27, 0.36, 0.3, 0.24), box(0.18, 0.18, 0.405, 0.38, 0.32, 0.035), box(0.18, 0.18, 0.43, 0.12, 0.05, 0.02)])
    crate_ob = mesh_object("Crate", *crate, lambda c, n, i: C["crate"] if c.z > 0.39 else C["crateDark"] if abs(n.z) < 0.5 and int(c.z * 30) % 3 == 0 else C["crate"])

    # 桨架
    locks = []
    for side in (1, -1):
        x = -0.3
        y = side * (hull_w(x) + 0.01)
        locks.append(cylinder(x, y, hull_top(x), hull_top(x) + 0.09, 0.025, 0.02, 6))
    lock_ob = mesh_object("Locks", *merge_parts(locks), lambda c, n, i: C["metal"])

    # 灯杆与灯
    xb = 1.32
    zt = hull_top(xb)
    pole = merge_parts([
        tube([(xb, 0, zt - 0.05), (xb, 0, zt + 0.55), (xb + 0.04, 0, zt + 0.62), (xb + 0.16, 0, zt + 0.62)], 0.022, 5),
        box(xb + 0.16, 0, zt + 0.58, 0.012, 0.012, 0.08),
        box(xb + 0.16, 0, zt + 0.42, 0.13, 0.13, 0.025),
        box(xb + 0.16, 0, zt + 0.535, 0.12, 0.12, 0.02),
        cylinder(xb + 0.16, 0, zt + 0.545, zt + 0.6, 0.065, 0.01, 4),
    ] + [box(xb + 0.16 + dx * 0.058, dy * 0.058, zt + 0.48, 0.014, 0.014, 0.11) for dx in (-1, 1) for dy in (-1, 1)])
    lamp_ob = mesh_object("LanternFrame", *pole, lambda c, n, i: C["woodDark"] if c.z < zt + 0.4 else C["metal"])
    glass = mesh_object("LanternGlass", *box(xb + 0.16, 0, zt + 0.48, 0.1, 0.1, 0.1), lambda c, n, i: C["glass"])

    boat = join([hull, rail_ob, rib_ob, plank_ob, seat_ob, crate_ob, lock_ob, lamp_ob], "Boat")
    glass.parent = boat
    glass.matrix_parent_inverse = boat.matrix_world.inverted()

    # 桨（原点在桨架，沿 +Y 伸出，桨叶在远端）
    def oar(name, side):
        pts = [(0, -0.35, 0), (0, 1.55, 0)]
        shaft = tube(pts, [0.024, 0.02], 6)
        grip = tube([(0, -0.55, 0), (0, -0.35, 0)], 0.03, 6)
        bl = []
        ny = 1.5
        for t in range(5):
            y = ny + t * 0.13
            wdt = 0.06 + 0.06 * math.sin(min(1, t / 3) * math.pi / 2)
            bl.append([(-wdt, y, -0.012), (wdt, y, -0.012), (wdt, y, 0.012), (-wdt, y, 0.012)])
        bl.append([(-0.0, ny + 0.6, -0.01), (0.0, ny + 0.6, -0.01), (0.0, ny + 0.6, 0.01), (-0.0, ny + 0.6, 0.01)])
        blade = loft(bl, True, True)
        ob = mesh_object(name, *merge_parts([shaft, grip, blade]), lambda c, n, i: C["coral"] if c.y > 1.85 else C["wood"] if c.y > -0.35 else C["woodDark"])
        x = -0.3
        y = side * (hull_w(x) + 0.01)
        ob.location = (x, y, hull_top(x) + 0.07)
        ob.rotation_euler = (0, 0, 0 if side > 0 else math.pi)
        ob.parent = boat
        return ob
    oar("OarL", 1)
    oar("OarR", -1)
    return boat


# ---------------------------------------------------------------- 渔夫
def build_fisher(boat):
    sx = -0.55
    parts = []
    body_col = []

    # 躯干：下半身背带裤，上身白衫
    torso = uvsphere(sx, 0, 0.66, 0.18, 0.2, 0.25, 12, 8)
    parts.append(torso)
    # 腿
    for side in (1, -1):
        y = side * 0.095
        parts.append(tube([(sx + 0.02, y, 0.48), (sx + 0.26, y, 0.47)], 0.075, 7))
        parts.append(tube([(sx + 0.26, y, 0.47), (sx + 0.3, y, 0.2)], [0.068, 0.06], 7))
        parts.append(merge_parts([box(sx + 0.34, y, 0.17, 0.2, 0.11, 0.08)]))
    # 头
    head = uvsphere(sx + 0.01, 0, 1.03, 0.17, 0.165, 0.16, 12, 8)
    parts.append(head)
    # 帽子
    brim = cylinder(sx + 0.02, 0, 1.115, 1.135, 0.37, 0.35, 18)
    crown = cylinder(sx + 0.02, 0, 1.13, 1.27, 0.175, 0.15, 14)
    band = cylinder(sx + 0.02, 0, 1.13, 1.17, 0.18, 0.178, 14)
    parts += [brim, crown, band]
    # 眼睛与鼻子
    eyes = [uvsphere(sx + 0.16, s * 0.06, 1.03, 0.018, 0.018, 0.024, 6, 4) for s in (1, -1)]
    nose = uvsphere(sx + 0.175, 0, 0.99, 0.022, 0.02, 0.02, 6, 4)
    parts += eyes + [nose]
    # 背带
    for s in (1, -1):
        parts.append(box(sx + 0.13, s * 0.07, 0.78, 0.06, 0.035, 0.2))
    v, f = merge_parts(parts)

    def fisher_color(c, n, i):
        lx = c.x - sx
        if c.z > 1.105:
            if 1.13 < c.z < 1.17 and math.hypot(lx - 0.02, c.y) < 0.19 and abs(n.z) < 0.6:
                return C["band"]
            return C["hat"] if n.z > -0.3 else C["hatDark"]
        if c.z > 0.88:
            if lx > 0.15 and abs(c.y) > 0.03 and c.z > 1.0 and math.hypot(lx - 0.16, abs(c.y) - 0.06) < 0.03:
                return C["eye"]
            return C["skin"]
        if c.z < 0.26 and lx > 0.25:
            return C["boot"]
        if c.z < 0.72:
            return C["blue"] if n.z > -0.5 else C["blueDark"]
        if lx > 0.1 and 0.035 < abs(c.y) < 0.11:
            return C["blue"]
        return C["shirt"]
    fisher = mesh_object("Fisher", v, f, fisher_color)
    set_origin(fisher, (sx, 0, 0.47))

    # 手臂：原点在肩部，向前伸到握竿处
    def arm(name, side):
        sh = Vector((sx + 0.02, side * 0.19, 0.8))
        el = Vector((sx + 0.14, side * 0.2, 0.66))
        hd = Vector((sx + 0.28, side * 0.07, 0.62))
        sleeve = tube([sh, el, hd - (hd - el).normalized() * 0.05], [0.06, 0.055, 0.05], 7)
        hand = uvsphere(hd.x, hd.y, hd.z, 0.045, 0.045, 0.045, 7, 5)
        ob = mesh_object(name, *merge_parts([sleeve, hand]), lambda c, n, i: C["skin"] if (Vector(c) - hd).length < 0.06 else C["shirt"])
        set_origin(ob, sh)
        return ob
    arm_l = arm("ArmL", 1)
    arm_r = arm("ArmR", -1)

    # 鱼竿：原点在握把，沿局部 +X 伸出
    rod_len = 2.5
    rod_parts = [tube([(-0.28, 0, 0), (0.0, 0, 0), (rod_len, 0, 0)], [0.026, 0.022, 0.006], 6)]
    rod_parts.append(cylinder(0.05, -0.05, -0.03, 0.03, 0.045, 0.045, 10))
    rod_parts = [(([(p[0], p[1], p[2]) for p in vv]), ff) for vv, ff in rod_parts]
    rv, rf = merge_parts(rod_parts)
    rod = mesh_object("Rod", rv, rf, lambda c, n, i: C["woodDark"] if c.x < 0.02 else C["metal"] if c.x < 0.12 and c.y < -0.02 else C["reedDark"])
    tip = bpy.data.objects.new("RodTip", None)
    bpy.context.scene.collection.objects.link(tip)
    tip.parent = rod
    tip.location = (rod_len, 0, 0)
    rod.location = (sx + 0.29, 0.0, 0.62)
    # 静止时竿伸向右舷外上方
    rod.rotation_euler = (0, math.radians(-32), math.radians(-72))

    for ob in (fisher, arm_l, arm_r, rod):
        ob.parent = boat
    return fisher


# ---------------------------------------------------------------- 石头、卵石
def build_rocks():
    for k in range(6):
        rnd = random.Random(100 + k)
        bm = ico(1.0, 2)
        sx, sy, sz = rnd.uniform(0.85, 1.25), rnd.uniform(0.8, 1.15), rnd.uniform(0.5, 0.72)
        off = Vector((rnd.random() * 10, rnd.random() * 10, rnd.random() * 10))
        for v in bm.verts:
            p = v.co.copy()
            d = 1 + 0.28 * noise.noise(p * 1.2 + off) + 0.1 * noise.noise(p * 3.1 + off)
            v.co = Vector((p.x * sx * d, p.y * sy * d, p.z * sz * d))
            if v.co.z < -0.15:
                v.co.z = -0.15 + (v.co.z + 0.15) * 0.25
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(6), verts=bm.verts, edges=bm.edges)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        tint = rnd.uniform(-0.04, 0.04)
        base = mixc(C["rock"], C["moss"], rnd.uniform(0, 0.25))

        def rock_color(c, n, i, base=base, tint=tint, rnd=rnd):
            k2 = 0.82 + 0.22 * max(0, n.z) + tint + (hash((i * 7919) % 97) % 9) * 0.006
            col = shade(base, k2)
            if n.z > 0.75 and (i % 5 == 0):
                col = mixc(col, C["moss"], 0.45)
            return col
        ob = bm_object(f"Rock{k}", bm, rock_color)
        ob.location = (k * 3.0, -8, 0)
    for k in range(3):
        rnd = random.Random(300 + k)
        bm = ico(1.0, 1)
        off = Vector((rnd.random() * 9, 0, 0))
        for v in bm.verts:
            d = 1 + 0.22 * noise.noise(v.co * 1.7 + off)
            v.co = Vector((v.co.x * d * 1.1, v.co.y * d * 0.9, v.co.z * d * 0.55))
        base = [hexc("#c9ccc4"), hexc("#d8c8a8"), hexc("#a9a4c0")][k]
        ob = bm_object(f"Pebble{k}", bm, lambda c, n, i, base=base: shade(base, 0.86 + 0.18 * max(0, n.z)))
        ob.location = (k * 1.5, -12, 0)


# ---------------------------------------------------------------- 荷叶、睡莲
def build_lily():
    for k, col in enumerate((C["lily"], C["lily2"])):
        seg = 20
        notch = math.radians(28)
        verts = [(0, 0, 0.015)]
        for j in range(seg + 1):
            a = notch / 2 + (math.tau - notch) * j / seg
            r = 1.0 * (0.97 + 0.03 * math.sin(j * 2.3))
            verts.append((r * math.cos(a), r * math.sin(a), 0.03 + 0.02 * (j % 2)))
        faces = [(0, j + 1, j + 2) for j in range(seg)]
        top = len(verts)
        verts += [(v[0], v[1], v[2] - 0.035) for v in verts]
        faces += [(top, top + j + 2, top + j + 1) for j in range(seg)]
        for j in range(seg):
            faces.append((j + 1, top + j + 1, top + j + 2, j + 2))
        faces.append((0, top, top + 1, 1))
        faces.append((0, seg + 1, top + seg + 1, top))

        def lily_color(c, n, i, col=col):
            r = math.hypot(c.x, c.y)
            if n.z < -0.5:
                return C["lilyDark"]
            return mixc(shade(col, 1.08), shade(col, 0.92), min(1, r)) if i % 3 else shade(col, 0.97)
        ob = mesh_object(f"LilyPad{k}", verts, faces, lily_color)
        ob.location = (k * 3.0, -16, 0)

    # 睡莲花：两圈花瓣 + 花心
    parts = []
    for ring, (n_p, ln, tilt, rot) in enumerate(((9, 0.42, 0.45, 0), (7, 0.32, 0.95, 0.35))):
        for j in range(n_p):
            a = rot + math.tau * j / n_p
            d = Vector((math.cos(a), math.sin(a), 0))
            s = Vector((-d.y, d.x, 0))
            up = Vector((0, 0, 1))
            tipd = (d * math.cos(tilt) + up * math.sin(tilt)).normalized()
            b = Vector((0, 0, 0.04 + ring * 0.02))
            m = b + tipd * ln * 0.5
            t = b + tipd * ln
            parts.append(([b, m + s * 0.1, t, m - s * 0.1, m + up * 0.03 * (1 - ring)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)]))
    parts.append(cylinder(0, 0, 0.04, 0.14, 0.09, 0.07, 10))
    v, f = merge_parts(parts)

    def lotus_color(c, n, i):
        r = math.hypot(c.x, c.y)
        if r < 0.1 and c.z > 0.05:
            return C["yellow"]
        return mixc(C["petal"], C["pink"], min(1, max(0, (r - 0.12) / 0.3 + (c.z - 0.1) * 1.2)))
    ob = mesh_object("Lotus", v, f, lotus_color)
    ob.location = (6, -16, 0)


# ---------------------------------------------------------------- 水草
def build_plants():
    rnd = random.Random(7)
    # 草丛
    parts = []
    for j in range(10):
        a = math.tau * j / 10 + rnd.uniform(-0.2, 0.2)
        h = rnd.uniform(0.6, 1.05)
        lean = rnd.uniform(0.25, 0.6)
        w = rnd.uniform(0.05, 0.08)
        d = Vector((math.cos(a), math.sin(a), 0))
        s = Vector((-d.y, d.x, 0))
        pts = []
        for t in range(4):
            q = t / 3
            pts.append(d * (lean * q * q) * h + Vector((0, 0, h * q)))
        verts = []
        for t, p in enumerate(pts):
            ww = w * (1 - t / 3.2)
            verts += [p + s * ww, p - s * ww]
        verts.append(pts[-1] + d * 0.12 * h + Vector((0, 0, 0.05)))
        faces = [(0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6), (6, 7, 8)]
        parts.append((verts, faces))
    v, f = merge_parts(parts)
    mesh_object("Grass", v, f, lambda c, n, i: mixc(C["grass"], C["grassTip"], min(1, c.z / 0.9)))

    # 折纸般的宽叶水草
    parts = []
    for j in range(7):
        a = math.tau * j / 7 + rnd.uniform(-0.15, 0.15)
        ln = rnd.uniform(0.55, 0.85)
        tilt = rnd.uniform(0.5, 1.05)
        d = Vector((math.cos(a), math.sin(a), 0))
        s = Vector((-d.y, d.x, 0))
        up = Vector((0, 0, 1))
        dirv = (d * math.cos(tilt) + up * math.sin(tilt)).normalized()
        b = Vector((0, 0, 0.02))
        m = b + dirv * ln * 0.45
        t = b + dirv * ln
        crease = m + up * 0.06
        parts.append(([b, m + s * 0.17, t, m - s * 0.17, crease], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)]))
    v, f = merge_parts(parts)
    mesh_object("LeafPlant", v, f, lambda c, n, i: C["leafLight"] if (i % 4) in (0, 1) else C["leaf"])

    # 芦苇桩（截断的苇秆）
    parts = []
    for j in range(5):
        a, r = rnd.uniform(0, math.tau), rnd.uniform(0, 0.22)
        x, y = r * math.cos(a), r * math.sin(a)
        h = rnd.uniform(0.45, 1.1)
        parts.append(cylinder(x, y, 0, h, 0.055, 0.05, 7))
        parts.append(cylinder(x, y, h * 0.55, h * 0.55 + 0.04, 0.062, 0.062, 7))
    v, f = merge_parts(parts)
    mesh_object("Reeds", v, f, lambda c, n, i: C["reedDark"] if (n.z > 0.7 or int(c.z * 25) % 6 == 0) else C["reed"])

    # 紫色珠串水草
    parts = []
    for j in range(6):
        a, r = rnd.uniform(0, math.tau), rnd.uniform(0.02, 0.2)
        x, y = r * math.cos(a), r * math.sin(a)
        h = rnd.uniform(0.35, 0.8)
        parts.append(cylinder(x, y, 0, h, 0.018, 0.012, 5))
        for q in range(3):
            z = h * (0.45 + q * 0.27)
            parts.append(uvsphere(x, y, z, 0.05, 0.05, 0.05, 6, 4))
    v, f = merge_parts(parts)
    mesh_object("Coral", v, f, lambda c, n, i: C["purpleLight"] if n.z > 0.3 else C["purple"])

    # 海星
    verts = [(0, 0, 0.06)]
    for j in range(10):
        a = math.tau * j / 10
        r = 1.0 if j % 2 == 0 else 0.42
        verts.append((r * math.cos(a), r * math.sin(a), 0.0 if j % 2 == 0 else 0.03))
    verts.append((0, 0, -0.01))
    faces = [(0, 1 + j, 1 + (j + 1) % 10) for j in range(10)] + [(11, 1 + (j + 1) % 10, 1 + j) for j in range(10)]
    mesh_object("Starfish", verts, faces, lambda c, n, i: C["star"] if i % 2 else shade(C["star"], 1.08))


# ---------------------------------------------------------------- 鱼
FISH = {
    # id: (体高, 体宽, 背色, 腹色, 鳍色, 花纹, 尾型)
    "qingjiang": (0.17, 0.12, "#7fb6d6", "#e9f3f2", "#a9d4e6", "glow", "fork"),
    "pangpi": (0.26, 0.11, "#8f7fd0", "#f3c9d6", "#e48aa6", "band", "fork"),
    "maisui": (0.18, 0.13, "#9b8a62", "#e8dcc0", "#b9a37a", "dots", "fork"),
    "jiyu": (0.27, 0.15, "#6f7a5e", "#dad6b8", "#8a8a68", "", "fork"),
    "liyu": (0.23, 0.16, "#a8834a", "#ecd49a", "#d36d45", "scales", "fork"),
    "qiaozui": (0.15, 0.11, "#7d9aa3", "#f1f4f2", "#a9b7b9", "", "fork"),
    "luyu": (0.19, 0.13, "#7f908a", "#eef0ea", "#8f9d96", "dots", "notch"),
    "guiyu": (0.24, 0.14, "#9c8448", "#ecdba8", "#a48a52", "blotch", "round"),
    "nianyu": (0.14, 0.2, "#5a4d3e", "#a89a84", "#4f4436", "", "round"),
    "jinli": (0.21, 0.16, "#f6f1e6", "#fffaf0", "#f4e9da", "koi", "flow"),
    "jinse": (0.21, 0.16, "#f0b63e", "#fbe3a2", "#f6cd72", "gold", "flow"),
}


def build_fish():
    for idx, (fid, (bh, bw, back, belly, fin, pattern, tail)) in enumerate(FISH.items()):
        back, belly, fin = hexc(back), hexc(belly), hexc(fin)
        rnd = random.Random(500 + idx)
        n_seg, n_ring = 12, 8
        rings = []
        for s in range(n_seg + 1):
            q = s / n_seg                                   # 0 尾柄 → 1 吻端
            x = -0.32 + q * 0.82
            prof = math.sin(math.pi * (0.07 + 0.88 * q ** 0.8)) ** 0.6
            if q > 0.92:
                prof *= 1 - (q - 0.92) / 0.08 * 0.55
            if fid == "nianyu" and q > 0.6:
                prof = max(prof, 0.75)
            h, w = bh * prof, bw * prof
            ring = []
            for r in range(n_ring):
                a = math.tau * r / n_ring
                ring.append((x, w * math.sin(a) * 0.5, h * math.cos(a) * 0.5))
            rings.append(ring)
        body = loft(rings, True, True)
        # 尾鳍（竖直面略带厚度）
        tl = 0.22 if tail != "flow" else 0.34
        th = bh * (0.7 if tail != "flow" else 1.15)
        if tail == "fork":
            tv = [(-0.3, 0, 0.02), (-0.3 - tl, 0, th), (-0.3 - tl * 0.62, 0, 0), (-0.3 - tl, 0, -th), (-0.3, 0, -0.02)]
        elif tail == "notch":
            tv = [(-0.3, 0, 0.02), (-0.3 - tl, 0, th * 0.85), (-0.3 - tl * 0.85, 0, 0), (-0.3 - tl, 0, -th * 0.85), (-0.3, 0, -0.02)]
        elif tail == "round":
            tv = [(-0.3, 0, 0.02), (-0.3 - tl * 0.8, 0, th * 0.7), (-0.3 - tl, 0, 0), (-0.3 - tl * 0.8, 0, -th * 0.7), (-0.3, 0, -0.02)]
        else:
            tv = [(-0.3, 0, 0.02), (-0.3 - tl, 0.03, th), (-0.3 - tl * 0.55, 0, 0), (-0.3 - tl, -0.03, -th), (-0.3, 0, -0.02)]
        tv2 = [(v[0], v[1] + 0.012, v[2]) for v in tv] + [(v[0], v[1] - 0.012, v[2]) for v in tv]
        tf = [(0, 1, 2), (0, 2, 4), (2, 3, 4), (5, 7, 6), (5, 9, 7), (7, 9, 8)]
        tail_part = (tv2, tf)
        # 背鳍
        dv = [(0.15, 0, bh * 0.48), (-0.05, 0, bh * 0.48 + (0.1 if fid not in ("nianyu",) else 0.03)), (-0.17, 0, bh * 0.36)]
        dv2 = [(v[0], 0.008, v[2]) for v in dv] + [(v[0], -0.008, v[2]) for v in dv]
        dorsal = (dv2, [(0, 1, 2), (3, 5, 4)])
        # 胸鳍（水平，俯视可见）
        pects = []
        for s in (1, -1):
            pv = [(0.24, s * bw * 0.4, -bh * 0.1), (0.12, s * (bw * 0.4 + 0.12), -bh * 0.2), (0.1, s * bw * 0.4, -bh * 0.15)]
            pects.append((pv + [(v[0], v[1], v[2] + 0.01) for v in pv], [(0, 1, 2), (3, 5, 4)]))
        parts = [body, tail_part, dorsal] + pects
        # 须
        if fid in ("nianyu", "liyu", "jinli", "jinse"):
            ln = 0.25 if fid == "nianyu" else 0.06
            for s in (1, -1):
                parts.append(tube([(0.48, s * 0.03, -bh * 0.1), (0.48 + ln * 0.5, s * (0.06 + ln * 0.3), -bh * 0.15), (0.45 + ln * 0.6, s * (0.08 + ln * 0.8), -bh * 0.2)], 0.008, 3))
        v, f = merge_parts(parts)
        body_faces = len(body[1])

        def fish_color(c, n, i, back=back, belly=belly, fin=fin, pattern=pattern, bh=bh, body_faces=body_faces, rnd=rnd):
            if i >= body_faces:
                if pattern == "glow":
                    return hexc("#cfeefa")
                return fin
            top = n.z > -0.15
            col = back if top else belly
            if n.z > -0.15 and n.z < 0.35:
                col = mixc(back, belly, 0.45)
            if c.x > 0.42 and abs(c.y) > 0.015 and c.z > 0 and c.z < bh * 0.3 and abs(c.x - 0.43) < 0.03:
                return hexc("#1d1a18")
            h = (math.sin(c.x * 37.1 + c.y * 91.7) * 43758.5453) % 1.0
            if pattern == "koi" and top and (math.sin(c.x * 9 + 1.3) + math.sin(c.y * 21 + c.x * 5)) > 0.35:
                return hexc("#e0482f")
            if pattern == "gold" and top and h > 0.75:
                return hexc("#fff0b8")
            if pattern == "dots" and top and h > 0.82:
                return hexc("#3b3a35")
            if pattern == "blotch" and (math.sin(c.x * 23) * math.cos(c.z * 40 + c.x * 7)) > 0.45:
                return hexc("#5e4a26")
            if pattern == "band" and top and abs(c.x - 0.02) < 0.06:
                return hexc("#f08bb3")
            if pattern == "scales" and top and h > 0.86:
                return shade(back, 1.15)
            if pattern == "glow" and top and abs(c.x) < 0.25 and abs(n.y) > 0.4:
                return hexc("#64e0f5")
            return col
        ob = mesh_object(f"Fish_{fid}", v, f, fish_color)
        ob.location = (idx * 1.2, -22, 0)


def build_misc():
    # 浮漂
    parts = [uvsphere(0, 0, 0.0, 0.07, 0.07, 0.07, 10, 6), cylinder(0, 0, 0.05, 0.2, 0.012, 0.008, 5), cylinder(0, 0, -0.16, -0.05, 0.01, 0.01, 5)]
    v, f = merge_parts(parts)
    ob = mesh_object("Bobber", v, f, lambda c, n, i: C["red"] if c.z > 0.005 else C["white"])
    ob.location = (0, -26, 0)
    # 旧草鞋
    parts = []
    sole = []
    for k in range(12):
        a = math.tau * k / 12
        sole.append((0.5 * math.cos(a), 0.17 * math.sin(a) * (1.1 if math.cos(a) > 0 else 0.9), 0))
    sole_top = [(x, y, 0.05) for x, y, z in sole]
    sv, sf = loft([sole, sole_top], True, True)
    parts.append((sv, sf))
    parts.append(tube([(-0.15, -0.15, 0.05), (0.05, 0, 0.2), (0.25, 0.15, 0.05)], 0.02, 4))
    parts.append(tube([(-0.32, -0.12, 0.05), (-0.2, 0, 0.15), (-0.08, 0.13, 0.05)], 0.02, 4))
    v, f = merge_parts(parts)
    ob = mesh_object("Sandal", v, f, lambda c, n, i: hexc("#c9a46a") if c.z < 0.06 else hexc("#8f6a3a"))
    ob.location = (2, -26, 0)


def main():
    reset()
    boat = build_boat()
    build_fisher(boat)
    build_rocks()
    build_lily()
    build_plants()
    build_fish()
    build_misc()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        export_vertex_color="ACTIVE",
        export_materials="NONE",
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
    )
    print("exported", OUT, os.path.getsize(OUT) // 1024, "KB")


if __name__ == "__main__":
    main()
