"""水里的小动物（卡通、俯视、头朝右）：web/assets/critters.png，4×4 格，每格 256px。

  0 河蟹·走A   1 河蟹·走B   2 河蟹·举钳   3 红钳蟹·走A
  4 红钳蟹·走B 5 红钳蟹·举钳 6 小虾·常态   7 小虾·弹尾
  8 乌龟·A    9 乌龟·B    10 青蛙·蹲    11 青蛙·跳/游
  12 蜻蜓·A   13 蜻蜓·B   14 水黾       15 田螺
"""
import math
import pathlib

import cv2
import numpy as np

OUT = pathlib.Path(__file__).resolve().parent.parent / "web" / "assets"
SS = 3
CELL = 256
N = CELL * SS
LD = np.array([-0.55, -0.7], np.float32)   # 光从左上来
LD /= np.linalg.norm(LD)


def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


class Cv:
    def __init__(self):
        self.img = np.zeros((N, N, 4), np.float32)

    @staticmethod
    def P(pts):
        return [np.round(np.asarray(pts, np.float32) * SS * 16).astype(np.int32)]

    def m_poly(self, pts):
        m = np.zeros((N, N), np.uint8)
        cv2.fillPoly(m, self.P(pts), 255, cv2.LINE_AA, shift=4)
        return m.astype(np.float32) / 255

    def m_ell(self, cx, cy, rx, ry, ang=0.0):
        m = np.zeros((N, N), np.uint8)
        cv2.ellipse(m, (int(cx * SS), int(cy * SS)), (max(1, int(rx * SS)), max(1, int(ry * SS))), ang, 0, 360, 255, -1, cv2.LINE_AA)
        return m.astype(np.float32) / 255

    def m_line(self, pts, w):
        m = np.zeros((N, N), np.uint8)
        cv2.polylines(m, self.P(pts), False, 255, max(1, int(w * SS)), cv2.LINE_AA, shift=4)
        return m.astype(np.float32) / 255

    def put(self, m, col, a=1.0):
        a3 = (np.clip(m, 0, 1) * a)[..., None]
        oa = a3 + self.img[..., 3:] * (1 - a3)
        self.img[..., :3] = (np.asarray(col, np.float32) * a3 + self.img[..., :3] * self.img[..., 3:] * (1 - a3)) / np.maximum(oa, 1e-5)
        self.img[..., 3:] = oa

    def toon(self, m, col, shade=0.78, hi=1.18, d=5.0, spot=True):
        """卡通上色：底色 + 右下一道暗带 + 左上一块亮斑。"""
        self.put(m, col)
        dx, dy = int(-LD[0] * d * SS), int(-LD[1] * d * SS)
        sh = np.roll(np.roll(m, -dy, 0), -dx, 1)
        band = np.clip(m - sh, 0, 1)
        self.put(band, np.asarray(col) * shade)
        if spot:
            ys, xs = np.nonzero(m > 0.5)
            if len(xs):
                cx, cy = xs.mean() / SS, ys.mean() / SS
                rx, ry = (xs.max() - xs.min()) / SS / 2, (ys.max() - ys.min()) / SS / 2
                s = self.m_ell(cx + LD[0] * rx * 0.38, cy + LD[1] * ry * 0.38, rx * 0.3, ry * 0.22, math.degrees(math.atan2(LD[1], LD[0])) + 90)
                self.put(s * m, np.clip(np.asarray(col) * hi + 0.05, 0, 1), 0.85)

    def outline(self, ink, w=2.2, th=0.55):
        sil = (self.img[..., 3] > th).astype(np.uint8)
        k = max(1, int(w * SS))
        ring = cv2.dilate(sil, np.ones((2 * k + 1, 2 * k + 1), np.uint8)) - sil
        ring = cv2.GaussianBlur(ring.astype(np.float32), (0, 0), 0.8)
        self.put(ring, ink)

    def done(self):
        return cv2.resize(self.img, (CELL, CELL), interpolation=cv2.INTER_AREA)


C0 = 128.0


# ---------------------------------------------------------------- 蟹：眼朝右，向两侧横着走
def crab(body, lit_claw, frame):
    c = Cv()
    ink = body * 0.32
    legc = body * 0.9
    up = frame == 2
    # 四对步足：从壳的两侧伸出，两段折线
    for s in (-1, 1):
        for i, bx in enumerate((150, 132, 112, 94)):
            sw = 10 if (i % 2 == (frame % 2)) else -10
            if up:
                sw = 0
            p0 = (bx, C0 + s * 42)
            p1 = (bx + 6 + sw * 0.5, C0 + s * 80)
            p2 = (bx - 10 + sw, C0 + s * 104)
            m = c.m_line([p0, p1], 9) + c.m_line([p1, p2], 7)
            c.put(np.clip(m, 0, 1), legc)
    # 一对螯：举钳时张得更开、更大
    for s in (-1, 1):
        if up:
            a0, a1, cl = (168, C0 + s * 34), (182, C0 + s * 74), (196, C0 + s * 92)
            scale = 1.25
        else:
            a0, a1, cl = (166, C0 + s * 30), (188, C0 + s * 46), (206, C0 + s * 48)
            scale = 1.0
        c.put(c.m_line([a0, a1], 11), legc)
        claw = c.m_ell(cl[0], cl[1], 19 * scale, 13 * scale, -s * (35 if up else 12))
        c.toon(claw, lit_claw, d=3, spot=False)
        # 钳口：一道缺口
        tip = (cl[0] + 16 * scale, cl[1] + s * (4 if not up else 10))
        gap = c.m_line([(cl[0] + 2, cl[1] + s * 2), tip], 4.5 * scale)
        c.img[..., 3] *= 1 - gap * 0.95
        c.put(c.m_ell(tip[0] - 2, tip[1] - s * 4, 4, 3), np.clip(lit_claw * 0.5, 0, 1))
    # 头胸甲
    shell = c.m_poly([(102, C0 - 50), (150, C0 - 54), (172, C0 - 34), (176, C0), (172, C0 + 34), (150, C0 + 54), (102, C0 + 50), (86, C0 + 20), (84, C0 - 20)])
    shell = cv2.GaussianBlur(shell, (0, 0), 6 * SS / 3)
    shell = np.clip((shell - 0.45) * 8, 0, 1)
    c.toon(shell, body, d=7)
    # 壳上的沟纹
    for pts in ([(110, C0 - 30), (128, C0 - 10), (150, C0 - 26)], [(110, C0 + 30), (128, C0 + 10), (150, C0 + 26)], [(126, C0 - 10), (126, C0 + 10)]):
        c.put(c.m_line(pts, 2.4) * shell, body * 0.62, 0.8)
    # 眼柄与眼睛
    for s in (-1, 1):
        c.put(c.m_line([(170, C0 + s * 12), (182, C0 + s * 17)], 4), body * 0.7)
        c.put(c.m_ell(184, C0 + s * 18, 5.5, 5.5), hexc("#141414"))
        c.put(c.m_ell(185.5, C0 + s * 16.5, 1.8, 1.8), hexc("#ffffff"))
    c.outline(ink, 2.0)
    return c.done()


# ---------------------------------------------------------------- 小虾：头朝右，半透明
def shrimp(frame):
    c = Cv()
    body = hexc("#e9b994")
    stripe = hexc("#e2794f")
    curl = frame == 1
    # 触须
    for s in (-1, 1):
        pts = [(190, C0 + s * 4), (214, C0 + s * 10), (236, C0 + s * 30), (246, C0 + s * 62), (240, C0 + s * 96)]
        c.put(c.m_line(pts, 1.8), hexc("#a8735a"), 0.9)
        c.put(c.m_line([(186, C0 + s * 6), (212, C0 + s * 22), (222, C0 + s * 36)], 1.4), hexc("#a8735a"), 0.8)
    # 步足（两侧细线）
    for s in (-1, 1):
        for x in (150, 140, 130, 120, 110):
            c.put(c.m_line([(x, C0 + s * 10), (x - 2, C0 + s * 22)], 2.0), body * 0.8, 0.8)
    # 头胸甲 + 额角
    head = c.m_ell(158, C0, 30, 14)
    c.put(c.m_poly([(184, C0 - 3), (204, C0), (184, C0 + 3)]), body * 0.9, 0.9)
    # 腹节：弹尾时缩短、尾扇收到身下
    segs = 5
    xs = np.linspace(128, 70 if not curl else 104, segs)
    ws = np.linspace(13, 7, segs)
    for i in range(segs):
        m = c.m_ell(xs[i], C0, 10 if not curl else 7, ws[i])
        c.put(m, body, 0.88)
        c.put(c.m_line([(xs[i] + (6 if not curl else 4), C0 - ws[i] * 0.9), (xs[i] + (6 if not curl else 4), C0 + ws[i] * 0.9)], 2.4) * m, stripe, 0.9)
    fan_x = 56 if not curl else 96
    for ang in (-28, 0, 28):
        c.put(c.m_ell(fan_x - 2, C0 + ang * 0.25, 12, 5.5, ang), body * 0.95, 0.85)
    c.put(head, body, 0.9)
    c.put(c.m_line([(140, C0), (176, C0)], 3) * head, stripe, 0.8)
    for s in (-1, 1):
        c.put(c.m_ell(180, C0 + s * 9, 4, 4), hexc("#1a1414"))
    c.outline(hexc("#7a4a35"), 1.6, th=0.5)
    return c.done()


# ---------------------------------------------------------------- 乌龟：头朝右
def turtle(frame):
    c = Cv()
    skin = hexc("#8fae68")
    shell_c = hexc("#5e7d47")
    sw = 1 if frame == 0 else -1
    # 四肢
    for s in (-1, 1):
        a = -s * (30 + 22 * sw)
        c.toon(c.m_ell(158, C0 + s * 50, 26, 11, a), skin, d=3, spot=False)
        a2 = s * (35 - 15 * sw)
        c.toon(c.m_ell(82, C0 + s * 42, 16, 9, a2), skin, d=3, spot=False)
    c.toon(c.m_poly([(64, C0 - 6), (44, C0), (64, C0 + 6)]), skin, d=2, spot=False)
    # 头
    c.toon(c.m_ell(194, C0, 18, 14), skin, d=3)
    for s in (-1, 1):
        c.put(c.m_ell(202, C0 + s * 8, 3.2, 3.2), hexc("#151515"))
    # 甲壳 + 盾片
    sh = c.m_ell(120, C0, 62, 50)
    c.toon(sh, shell_c, d=7)
    pts = []
    for k in range(6):
        a = k * math.pi / 3 + math.pi / 6
        pts.append((120 + math.cos(a) * 20, C0 + math.sin(a) * 17))
    hexm = c.m_poly(pts)
    c.put(hexm, np.clip(shell_c * 1.25, 0, 1), 0.9)
    lines = c.m_line(pts + [pts[0]], 2.4)
    for p in pts:
        d = np.array(p) - np.array([120, C0])
        lines = np.maximum(lines, c.m_line([p, tuple(np.array(p) + d * 1.6)], 2.4))
    rim = c.m_ell(120, C0, 62, 50) - c.m_ell(120, C0, 54, 42)
    c.put(np.clip(rim, 0, 1), shell_c * 0.75, 0.9)
    c.put(lines * sh, shell_c * 0.55, 0.9)
    c.outline(hexc("#23301a"), 2.0)
    return c.done()


# ---------------------------------------------------------------- 青蛙：头朝右
def frog(frame):
    c = Cv()
    g = hexc("#4f9a3c")
    dark = hexc("#2c5e26")
    if frame == 0:
        # 蹲着：后腿折在身侧，前腿撑在前面
        for s in (-1, 1):
            c.toon(c.m_ell(104, C0 + s * 34, 30, 13, s * 18), g * 0.92, d=3, spot=False)
            c.toon(c.m_ell(130, C0 + s * 44, 16, 7, -s * 30), g * 0.92, d=2, spot=False)
            for t in (-20, 0, 20):
                c.put(c.m_line([(140, C0 + s * 48), (150 + abs(t) * 0.1, C0 + s * 48 + t * 0.6)], 2.6), g * 0.85)
            c.put(c.m_line([(162, C0 + s * 22), (176, C0 + s * 34)], 6), g * 0.9)
        body = c.m_ell(140, C0, 44, 30)
    else:
        # 跳 / 游：后腿向后蹬直
        for s in (-1, 1):
            c.put(c.m_line([(110, C0 + s * 18), (72, C0 + s * 36), (34, C0 + s * 30)], 10), g * 0.92)
            for t in (-14, 0, 14):
                c.put(c.m_line([(34, C0 + s * 30), (18, C0 + s * 30 + t)], 3), g * 0.85)
            c.put(c.m_line([(166, C0 + s * 20), (186, C0 + s * 30)], 6), g * 0.9)
        body = c.m_ell(140, C0, 48, 24)
    c.toon(body, g, d=6)
    # 背上的深色斑与两道背褶
    for (x, y, r) in ((128, -10, 6), (146, 8, 5), (118, 12, 4.5), (152, -12, 4)):
        c.put(c.m_ell(x, C0 + y, r, r * 0.8) * body, dark, 0.85)
    for s in (-1, 1):
        c.put(c.m_line([(108, C0 + s * 14), (166, C0 + s * 12)], 3.0) * body, hexc("#d8d36a"), 0.9)
    # 鼓起的大眼睛
    for s in (-1, 1):
        c.toon(c.m_ell(172, C0 + s * 15, 9, 9), g, d=2, spot=False)
        c.put(c.m_ell(174, C0 + s * 15, 6, 6), hexc("#f2e6a6"))
        c.put(c.m_ell(175, C0 + s * 15, 3.2, 4.6), hexc("#111111"))
    c.outline(hexc("#13300f"), 2.4)
    return c.done()


# ---------------------------------------------------------------- 蜻蜓：头朝右
def dragonfly(frame):
    c = Cv()
    blue = hexc("#3a9fd6")
    wing_c = hexc("#e8f6ff")
    # 翅膀（半透明，先画）
    a_f, a_h = (10, -16) if frame == 0 else (-8, -30)
    for s in (-1, 1):
        for (x0, ang, L, W) in ((150, a_f, 92, 15), (136, a_h, 88, 16)):
            ang2 = s * (90 - ang)
            rad = math.radians(ang2)
            cx, cy = x0 + math.cos(rad) * L * 0.52, C0 + math.sin(rad) * L * 0.52
            w = c.m_ell(cx, cy, L * 0.52, W, ang2)
            c.put(w, wing_c, 0.42)
            ring = np.clip(w - cv2.erode((w > 0.5).astype(np.uint8), np.ones((5, 5), np.uint8)).astype(np.float32), 0, 1)
            c.put(ring, hexc("#5b6b78"), 0.75)
            c.put(c.m_line([(x0, C0 + s * 3), (x0 + math.cos(rad) * L * 0.95, C0 + math.sin(rad) * L * 0.95)], 1.2), hexc("#5b6b78"), 0.6)
            tip = (x0 + math.cos(rad) * L * 0.86, C0 + math.sin(rad) * L * 0.86)
            c.put(c.m_ell(tip[0], tip[1], 5, 3, ang2), hexc("#2c3640"), 0.9)
    # 腹部（细长，一节一节）
    for i, x in enumerate(np.linspace(128, 36, 9)):
        m = c.m_ell(x, C0, 7, 5.2 - i * 0.2)
        c.put(m, blue if i % 2 == 0 else blue * 0.62)
    c.put(c.m_ell(30, C0, 6, 3.4), hexc("#1d2b36"))
    # 胸部与头、复眼
    c.toon(c.m_ell(148, C0, 18, 12), hexc("#2f7fb0"), d=3)
    c.put(c.m_line([(136, C0 - 7), (160, C0 - 7)], 2.6), hexc("#9ad7f2"), 0.9)
    c.put(c.m_line([(136, C0 + 7), (160, C0 + 7)], 2.6), hexc("#9ad7f2"), 0.9)
    for s in (-1, 1):
        c.toon(c.m_ell(172, C0 + s * 8, 10, 9), hexc("#2a6f9a"), d=2, spot=False)
        c.put(c.m_ell(169, C0 + s * 6, 3, 2.4), hexc("#bfe8ff"), 0.9)
    c.outline(hexc("#13222c"), 1.6, th=0.6)
    return c.done()


# ---------------------------------------------------------------- 水黾：细长身子，六条长腿，脚下的小凹窝
def strider():
    c = Cv()
    leg = hexc("#2e2419")
    feet = []
    for s in (-1, 1):
        for (p0, p1, p2) in (((150, C0 + s * 4), (166, C0 + s * 22), (172, C0 + s * 30)),
                             ((134, C0 + s * 5), (150, C0 + s * 60), (176, C0 + s * 112)),
                             ((124, C0 + s * 5), (100, C0 + s * 52), (58, C0 + s * 92))):
            c.put(c.m_line([p0, p1, p2], 2.6), leg)
            feet.append(p2)
    for f in feet[:]:
        pass
    # 脚下的凹窝（浅色小椭圆，会在池底投下圆影）
    for (x, y) in feet:
        c.put(c.m_ell(x, y, 7, 5), hexc("#e8fff6"), 0.35)
    c.toon(c.m_ell(140, C0, 30, 6.5), hexc("#4a3a28"), d=2, spot=False)
    c.put(c.m_ell(168, C0, 7, 5), hexc("#4a3a28"))
    for s in (-1, 1):
        c.put(c.m_ell(172, C0 + s * 4, 2.2, 2.2), hexc("#0e0e0e"))
    c.outline(hexc("#1a130c"), 1.0, th=0.6)
    return c.done()


# ---------------------------------------------------------------- 田螺：头朝右
def snail():
    c = Cv()
    foot = hexc("#9c9182")
    c.toon(c.m_ell(140, C0, 46, 18), foot, d=3, spot=False)
    for s in (-1, 1):
        c.put(c.m_line([(176, C0 + s * 6), (196, C0 + s * 18)], 3.2), foot * 0.85)
    sh = c.m_ell(122, C0, 34, 32)
    c.toon(sh, hexc("#8a6a46"), d=5)
    pts = []
    for k in range(60):
        t = k / 59
        a = t * math.pi * 4.2
        r = 30 * (1 - t) + 2
        pts.append((122 + math.cos(a) * r, C0 + math.sin(a) * r * 0.95))
    c.put(c.m_line(pts, 3.2) * sh, hexc("#5a4128"), 0.9)
    c.put(c.m_line(pts[10:40], 2.0) * sh, hexc("#c9a678"), 0.6)
    c.outline(hexc("#2f2214"), 1.8)
    return c.done()


cells = [
    crab(hexc("#6f7b40"), hexc("#7f8c4a"), 0), crab(hexc("#6f7b40"), hexc("#7f8c4a"), 1), crab(hexc("#6f7b40"), hexc("#7f8c4a"), 2),
    crab(hexc("#b9533a"), hexc("#e0563c"), 0), crab(hexc("#b9533a"), hexc("#e0563c"), 1), crab(hexc("#b9533a"), hexc("#e0563c"), 2),
    shrimp(0), shrimp(1), turtle(0), turtle(1), frog(0), frog(1), dragonfly(0), dragonfly(1), strider(), snail(),
]
atlas = np.zeros((CELL * 4, CELL * 4, 4), np.float32)
for i, im in enumerate(cells):
    atlas[(i // 4) * CELL:(i // 4 + 1) * CELL, (i % 4) * CELL:(i % 4 + 1) * CELL] = im
u8 = (np.clip(atlas, 0, 1) * 255).astype(np.uint8)
OUT.mkdir(parents=True, exist_ok=True)
cv2.imwrite(str(OUT / "critters.png"), cv2.cvtColor(u8, cv2.COLOR_RGBA2BGRA))
bg = np.ones(atlas.shape[:2] + (3,), np.float32) * hexc("#4f8f7b")
pv = bg * (1 - atlas[..., 3:]) + atlas[..., :3] * atlas[..., 3:]
cv2.imwrite("/tmp/critters_preview.png", cv2.cvtColor((np.clip(pv, 0, 1) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR))
print("critters ok")
