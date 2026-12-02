"""小船：俯视的分层手绘（乌篷小舟 + 蓑笠翁 + 双桨），动画在着色器里做。

输出（web/assets/）：
  boat_hull.png    1024×1024  船身、乌篷、船灯、鱼篓、缆绳（船头朝右）
  boat_fisher.png  1024×512   左半：垂钓姿势（手握竿）；右半：划船姿势（手收在蓑衣里）
  boat_oar.png     640×96     一支桨，转轴在 (96, 48)，桨叶朝右
  boat.json        各锚点的像素坐标
画法：扁平色块 + 一道硬边暗部 + 一道亮边 + 深色细描边（光从左上来）。
"""
import json
import math
import pathlib

import cv2
import numpy as np
from scipy.interpolate import PchipInterpolator

OUT = pathlib.Path(__file__).resolve().parent.parent / "web" / "assets"
rng = np.random.default_rng(21)
SS = 2
LIGHT = np.array([-0.55, -0.7], np.float32)
LIGHT /= np.linalg.norm(LIGHT)


def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def poly_mask(shape, polys, blur=0.0):
    m = np.zeros(shape, np.uint8)
    cv2.fillPoly(m, [np.round(np.asarray(p) * 16).astype(np.int32) for p in polys], 255, cv2.LINE_AA, shift=4)
    m = m.astype(np.float32) / 255
    return cv2.GaussianBlur(m, (0, 0), blur) if blur > 0 else m


def over(img, col, a):
    """把颜色 col（标量色或逐像素色）按 a 盖到 RGBA 图上。"""
    a = np.clip(a, 0, 1)[..., None]
    if np.ndim(col) == 1:
        col = np.broadcast_to(col, img[..., :3].shape)
    out_a = a + img[..., 3:] * (1 - a)
    img[..., :3] = (col * a + img[..., :3] * img[..., 3:] * (1 - a)) / np.maximum(out_a, 1e-5)
    img[..., 3:] = out_a


def stroke(shape, pts, width, closed=False):
    m = np.zeros(shape, np.uint8)
    cv2.polylines(m, [np.round(np.asarray(pts) * 16).astype(np.int32)], closed, 255, max(1, int(round(width))), cv2.LINE_AA, shift=4)
    return m.astype(np.float32) / 255


def outline_of(mask, width):
    k = max(1, int(round(width)))
    er = cv2.erode((mask > 0.5).astype(np.uint8), np.ones((2 * k + 1, 2 * k + 1), np.uint8)).astype(np.float32)
    return np.clip(mask - cv2.GaussianBlur(er, (0, 0), 0.6), 0, 1)


def edge_light(mask, width):
    """沿形状边缘：迎光一侧为正、背光一侧为负。"""
    d = cv2.distanceTransform((mask > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
    gy, gx = np.gradient(cv2.GaussianBlur(d, (0, 0), 1.2))
    facing = -(gx * LIGHT[0] + gy * LIGHT[1])
    band = np.clip(1 - d / width, 0, 1) * (mask > 0.5)
    return band * np.clip(-facing * 2.5, 0, 1), band * np.clip(facing * 2.5, 0, 1)


def grain(shape, scale_x, scale_y, seed):
    r = np.random.default_rng(seed)
    g = r.random((max(2, shape[0] // scale_y), max(2, shape[1] // scale_x))).astype(np.float32)
    return cv2.resize(g, (shape[1], shape[0]), interpolation=cv2.INTER_CUBIC)


# ================================================================ 船身
N = 1024 * SS
C = N / 2
BL = 760 * SS            # 船长
BH = 118 * SS            # 半宽
X0 = C - BL / 2          # 船尾
_ht = [0, 0.05, 0.22, 0.42, 0.6, 0.76, 0.88, 0.96, 1.0]
_hw = [0.68, 0.82, 0.96, 1.0, 0.96, 0.8, 0.55, 0.24, 0.0]
HW = PchipInterpolator(_ht, _hw)


def hull_pts(inset=0.0, t0=0.0, t1=1.0, n=160, grow=0.0):
    ts = np.linspace(t0, t1, n)
    w = np.maximum(HW(ts) * BH + grow - inset, 0)
    xs = X0 + ts * BL
    up = np.stack([xs, C - w], 1)
    lo = np.stack([xs, C + w], 1)
    return np.concatenate([up, lo[::-1]])


def tx(t):
    return X0 + t * BL


img = np.zeros((N, N, 4), np.float32)
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)

# --- 船舷（外圈深色木）
outer = poly_mask((N, N), [hull_pts()])
rail_c, rail_hi, rail_lo, ink = hexc("#6e4427"), hexc("#a8733f"), hexc("#43281a"), hexc("#24150c")
over(img, rail_c, outer)

# --- 船舱内（浅色木板，沿船长方向铺）
inner = poly_mask((N, N), [hull_pts(inset=17 * SS, t0=0.025, t1=0.955)])
floor_c = hexc("#c78f55")
planks = np.zeros((N, N, 3), np.float32) + floor_c
pk = 21 * SS
row = np.floor((yy - C) / pk)
tone = 0.93 + 0.1 * np.sin(row * 2.3 + 1.1) ** 2
planks *= tone[..., None]
planks *= (0.95 + 0.1 * grain((N, N), 40 * SS, 2 * SS, 3))[..., None]
seam = np.abs(((yy - C) / pk) - np.round((yy - C) / pk)) * pk < 1.2 * SS
planks[seam] *= 0.72
# 船舱四周的阴影（舷墙挡住的光）+ 左上来光
din = cv2.distanceTransform((inner > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
ao = np.clip(din / (26 * SS), 0, 1)
gy, gx = np.gradient(cv2.GaussianBlur(din, (0, 0), 3))
side = -(gx * LIGHT[0] + gy * LIGHT[1])
shade = np.where(ao < 1, 0.62 + 0.38 * ao, 1.0) * np.where((ao < 1) & (side < 0), 0.88, 1.0)
planks *= shade[..., None]
over(img, planks, inner)

# --- 船舷的亮边 / 暗边 / 描边
hi, lo = edge_light(outer, 6 * SS)
over(img, rail_hi, hi * 0.9)
over(img, rail_lo, lo * 0.8)
rim_in = stroke((N, N), hull_pts(inset=17 * SS, t0=0.025, t1=0.955), 2.2 * SS, closed=True)
over(img, rail_lo * 0.8, rim_in * 0.9)

# --- 横梁（座板）
def thwart(t, width):
    x = tx(t)
    w = HW(t) * BH - 10 * SS
    m = poly_mask((N, N), [[(x - width / 2, C - w), (x + width / 2, C - w), (x + width / 2, C + w), (x - width / 2, C + w)]])
    m *= inner
    sh = np.roll(np.roll(m, 7 * SS, 1), 9 * SS, 0) * inner * (1 - m)
    over(img, hexc("#3c2414"), sh * 0.45)
    c = hexc("#b27a45") * (0.95 + 0.1 * grain((N, N), 3 * SS, 30 * SS, int(t * 100)))[..., None]
    over(img, c, m)
    h, l = edge_light(m, 4 * SS)
    over(img, hexc("#e0aa6c"), h * 0.85)
    over(img, hexc("#6a4325"), l * 0.7)


for t, wd in ((0.075, 34 * SS), (0.585, 30 * SS), (0.8, 26 * SS)):
    thwart(t, wd)

# --- 船头小甲板（横铺）
bow = poly_mask((N, N), [hull_pts(inset=17 * SS, t0=0.86, t1=0.955)]) * inner
bd = np.zeros((N, N, 3), np.float32) + hexc("#b9824d")
bd *= (0.93 + 0.1 * (np.floor((xx - tx(0.86)) / (16 * SS)) % 2))[..., None]
over(img, bd, bow)
over(img, hexc("#6a4325"), stroke((N, N), [(tx(0.86), C - 80 * SS), (tx(0.86), C + 80 * SS)], 2 * SS) * inner * 0.8)

# --- 乌篷：竹编拱篷，横跨两舷
CT0, CT1 = 0.14, 0.45
cv_pts = hull_pts(t0=CT0, t1=CT1, grow=5 * SS, n=80)
canopy = poly_mask((N, N), [cv_pts])
v = np.clip((yy - C) / (HW(np.clip((xx - X0) / BL, 0, 1)) * BH + 5 * SS), -1, 1)
nz = np.sqrt(np.clip(1 - v * v, 0, 1))
LD = np.array([-0.4, -0.55, 0.73], np.float32)
LD /= np.linalg.norm(LD)
lam = v * LD[1] + nz * LD[2]                      # 半圆拱的朗伯光照：靠左上的一侧亮
band = np.where(lam > 0.86, 1.18, np.where(lam > 0.55, 0.86, np.where(lam > 0.2, 0.62, 0.45)))
band = cv2.GaussianBlur(band.astype(np.float32), (0, 0), 1.0 * SS)
base = hexc("#43352b")
# 竹篾编织：沿船长方向的细篾，隔行错开
strip = np.floor((yy - C) / (7 * SS))
wv = np.sin((xx + strip * 9 * SS) / (6 * SS))
weave = 0.9 + 0.16 * (wv > 0) + 0.05 * np.sin(strip * 1.7)
cc = base[None, None, :] * (band * weave)[..., None] * 1.25
cc += hexc("#c79a5e")[None, None] * np.clip(lam - 0.9, 0, 1)[..., None] * 1.2   # 拱顶一道暖色高光
# 竹骨：一道道横拱
rib = np.zeros((N, N), np.float32)
for k in np.linspace(CT0 + 0.02, CT1 - 0.02, 9):
    x = tx(k)
    w = HW(k) * BH + 5 * SS
    pts = [(x + 4 * SS * math.sin(q * math.pi) * 0.6, C - w + q * 2 * w) for q in np.linspace(0, 1, 30)]
    rib = np.maximum(rib, stroke((N, N), pts, 3.2 * SS))
cc = cc * (1 - rib[..., None] * 0.55) + (hexc("#8b7152") * band[..., None]) * rib[..., None] * 0.55
over(img, cc, canopy)
ch, cl = edge_light(canopy, 5 * SS)
over(img, hexc("#9a8063"), ch * 0.7)
# 篷两端的黑洞口（看得见里面的暗处）
for t, s in ((CT0, 1), (CT1, -1)):
    x = tx(t)
    w = HW(t) * BH - 6 * SS
    m = poly_mask((N, N), [[(x - s * 2 * SS, C - w), (x + s * 9 * SS, C - w * 0.8), (x + s * 11 * SS, C), (x + s * 9 * SS, C + w * 0.8), (x - s * 2 * SS, C + w)]])
    over(img, hexc("#15100c"), m * 0.85)
# 篷投在船舱里的阴影（右下方）
csh = np.roll(np.roll(canopy, 10 * SS, 1), 14 * SS, 0) * (1 - canopy) * inner
over(img, hexc("#2a170b"), cv2.GaussianBlur(csh, (0, 0), 3 * SS) * 0.5)

# --- 鱼篓（竹编圆篓）
def basket(cx, cy, r):
    m = np.zeros((N, N), np.float32)
    cv2.circle(m, (int(cx), int(cy)), int(r), 1.0, -1, cv2.LINE_AA)
    sh = np.roll(np.roll(m, 6 * SS, 1), 8 * SS, 0) * (1 - m) * inner
    over(img, hexc("#2a170b"), sh * 0.45)
    ang = np.arctan2(yy - cy, xx - cx)
    rr = np.hypot(xx - cx, yy - cy) / r
    w = 0.85 + 0.2 * (np.sin(ang * 22) * np.sin(rr * 18) > 0)
    lit = 0.85 + 0.25 * np.cos(ang - math.atan2(LIGHT[1], LIGHT[0]))
    c = hexc("#b89a5c")[None, None] * (w * lit)[..., None]
    over(img, c, m)
    hole = np.zeros((N, N), np.float32)
    cv2.circle(hole, (int(cx), int(cy)), int(r * 0.5), 1.0, -1, cv2.LINE_AA)
    over(img, hexc("#3a2a14"), hole * 0.9)
    over(img, hexc("#6d5530"), stroke((N, N), cv2.ellipse2Poly((int(cx), int(cy)), (int(r), int(r)), 0, 0, 360, 6), 2 * SS, True) * 0.8)


basket(tx(0.69), C - 58 * SS, 27 * SS)

# --- 缆绳一圈
rope = np.zeros((N, N), np.float32)
rcx, rcy = tx(0.9), C + 22 * SS
for k in range(4):
    r = (9 + k * 5) * SS
    rope = np.maximum(rope, stroke((N, N), cv2.ellipse2Poly((int(rcx), int(rcy)), (r, int(r * 0.9)), 0, 0, 360, 8), 3.4 * SS, True))
over(img, hexc("#d8c08c"), rope)
over(img, hexc("#8a7448"), stroke((N, N), [(rcx + 24 * SS, rcy), (tx(0.97), C + 3 * SS)], 3 * SS))

# --- 船灯：船头一根短竿挑着纸灯笼
lx, ly = tx(0.935), C - 36 * SS
over(img, hexc("#5b3a20"), stroke((N, N), [(tx(0.88), C - 8 * SS), (lx, ly)], 4 * SS))
lamp = np.zeros((N, N), np.float32)
cv2.circle(lamp, (int(lx), int(ly)), int(17 * SS), 1.0, -1, cv2.LINE_AA)
ang = np.arctan2(yy - ly, xx - lx)
lr = np.hypot(xx - lx, yy - ly) / (17 * SS)
lc = hexc("#e3643a")[None, None] * (0.8 + 0.35 * np.clip(1 - lr, 0, 1))[..., None]
lc = lc * (0.9 + 0.12 * (np.sin(ang * 8) > 0))[..., None]
over(img, lc, lamp)
over(img, hexc("#ffd08a"), np.clip(1 - lr / 0.45, 0, 1) * lamp * 0.9)
over(img, hexc("#3a1d10"), stroke((N, N), cv2.ellipse2Poly((int(lx), int(ly)), (int(17 * SS), int(17 * SS)), 0, 0, 360, 6), 2 * SS, True))
cap = np.zeros((N, N), np.float32)
cv2.circle(cap, (int(lx), int(ly)), int(6 * SS), 1.0, -1, cv2.LINE_AA)
over(img, hexc("#2b1a10"), cap)

# --- 桨架（两舷的铁环）
OAR_T = 0.585
for s in (-1, 1):
    ox, oy = tx(OAR_T), C + s * (HW(OAR_T) * BH - 6 * SS)
    m = np.zeros((N, N), np.float32)
    cv2.circle(m, (int(ox), int(oy)), int(7 * SS), 1.0, -1, cv2.LINE_AA)
    over(img, hexc("#2c2a27"), m)
    over(img, hexc("#8d8a80"), stroke((N, N), cv2.ellipse2Poly((int(ox), int(oy)), (int(5 * SS), int(5 * SS)), 0, 200, 290, 10), 1.6 * SS))

# --- 整体描边
over(img, ink, outline_of(outer, 2.2 * SS))

hull = cv2.resize(img, (1024, 1024), interpolation=cv2.INTER_AREA)


# ================================================================ 渔翁（蓑衣 + 斗笠），两种姿势
def fisher(pose):
    M = 512 * SS
    im = np.zeros((M, M, 4), np.float32)
    cy_, cx_ = M / 2, M / 2
    Y, X = np.mgrid[0:M, 0:M].astype(np.float32)
    # 蓑衣：一圈蓬松的草叶
    ang = np.arctan2(Y - cy_, X - cx_)
    rad = np.hypot((X - cx_) / 1.0, (Y - cy_) / 1.08)
    rough = 90 * SS * (1 + 0.035 * np.sin(ang * 9 + 1.0) + 0.025 * np.sin(ang * 23 + 2.0) + 0.018 * np.sin(ang * 41 + 0.5) + 0.012 * np.sin(ang * 77))
    rough = rough * (1 + 0.07 * np.clip(-np.cos(ang), 0, 1))   # 背后（船尾方向）蓑衣更长
    cape = np.clip((rough - rad) / (1.5 * SS), 0, 1)
    lit = 0.82 + 0.3 * np.cos(ang - math.atan2(LIGHT[1], LIGHT[0]))
    strands = 0.86 + 0.2 * (np.sin(ang * 64 + rad / (7 * SS) + np.sin(ang * 7) * 2) > 0.2)
    cc = hexc("#7f6d42")[None, None] * (lit * strands)[..., None]
    over(im, cc, cape)
    # 斗笠：竹编圆锥，按方位角分出明暗
    R = 76 * SS
    rr = np.hypot(X - cx_, Y - cy_)
    hat = np.clip((R - rr) / (1.2 * SS), 0, 1)
    sh = np.roll(np.roll(hat, 8 * SS, 1), 10 * SS, 0) * (1 - hat)
    over(im, hexc("#2a1e10"), sh * cape * 0.45)
    face = np.cos(ang - math.atan2(LIGHT[1], LIGHT[0]))
    tone = np.where(face > 0.35, 1.08, np.where(face > -0.45, 0.9, 0.7))
    tone = cv2.GaussianBlur(tone.astype(np.float32), (0, 0), 1.0 * SS)
    ring = 0.94 + 0.1 * (np.sin(rr / (4.2 * SS)) > 0.6)
    spoke = 0.95 + 0.08 * (np.sin(ang * 48) > 0.7)
    hc = hexc("#d6b06a")[None, None] * (tone * ring * spoke)[..., None]
    over(im, hc, hat)
    # 帽檐一圈压边、帽顶的小尖
    over(im, hexc("#8a6430"), np.clip(1 - np.abs(rr - (R - 5 * SS)) / (2.2 * SS), 0, 1) * hat * 0.8)
    top = np.clip((9 * SS - rr) / (1.2 * SS), 0, 1)
    over(im, hexc("#9a7038"), top)
    over(im, hexc("#f2d79a"), np.clip((5 * SS - np.hypot(X - cx_ + 3 * SS, Y - cy_ + 3 * SS)) / SS, 0, 1))
    over(im, hexc("#4a3014"), outline_of(hat, 1.8 * SS))
    # 手与竿根（垂钓姿势）：从蓑衣右前方伸出
    if pose == "fish":
        for dx, dy in ((76, 56), (60, 76)):
            arm = stroke((M, M), [(cx_ + 30 * SS, cy_ + 30 * SS), (cx_ + dx * SS * 0.93, cy_ + dy * SS * 0.93)], 20 * SS)
            over(im, hexc("#3d4a57"), arm * (1 - hat))
            over(im, hexc("#252d36"), outline_of(arm, 1.2 * SS) * (1 - hat))
            hand = np.zeros((M, M), np.float32)
            cv2.circle(hand, (int(cx_ + dx * SS), int(cy_ + dy * SS)), int(10 * SS), 1.0, -1, cv2.LINE_AA)
            over(im, hexc("#d9a47a"), hand)
            over(im, hexc("#7b4f34"), outline_of(hand, 1.2 * SS))
    return cv2.resize(im, (512, 512), interpolation=cv2.INTER_AREA)


fisher_fish = fisher("fish")
fisher_row = fisher("row")
fisher_atlas = np.concatenate([fisher_fish, fisher_row], 1)


# ================================================================ 桨
def oar():
    Wd, Hd = 640 * SS, 96 * SS
    im = np.zeros((Hd, Wd, 4), np.float32)
    pv = (96 * SS, Hd / 2)
    shaft = stroke((Hd, Wd), [(pv[0] - 70 * SS, pv[1]), (pv[0] + 250 * SS, pv[1])], 10 * SS)
    over(im, hexc("#b67d45"), shaft)
    over(im, hexc("#e1ab6c"), stroke((Hd, Wd), [(pv[0] - 68 * SS, pv[1] - 3 * SS), (pv[0] + 246 * SS, pv[1] - 3 * SS)], 2.5 * SS) * 0.8)
    bx0, bx1 = pv[0] + 225 * SS, pv[0] + 335 * SS
    blade = poly_mask((Hd, Wd), [[(bx0, pv[1] - 6 * SS), (bx0 + 40 * SS, pv[1] - 22 * SS), (bx1 - 12 * SS, pv[1] - 24 * SS), (bx1, pv[1] - 14 * SS),
                                    (bx1, pv[1] + 14 * SS), (bx1 - 12 * SS, pv[1] + 24 * SS), (bx0 + 40 * SS, pv[1] + 22 * SS), (bx0, pv[1] + 6 * SS)]])
    over(im, hexc("#c28c55"), blade)
    h, l = edge_light(blade, 4 * SS)
    over(im, hexc("#ebbd80"), h * 0.8)
    over(im, hexc("#7a4e2a"), l * 0.7)
    over(im, hexc("#9c6838"), stroke((Hd, Wd), [(bx0 + 10 * SS, pv[1]), (bx1 - 14 * SS, pv[1])], 2.2 * SS) * 0.7)
    m = np.clip(shaft + blade, 0, 1)
    over(im, hexc("#3a2414"), outline_of(m, 1.4 * SS))
    return cv2.resize(im, (640, 96), interpolation=cv2.INTER_AREA)


oar_img = oar()


def save_rgba(path, a):
    u8 = (np.clip(a, 0, 1) * 255).astype(np.uint8)
    cv2.imwrite(str(path), cv2.cvtColor(u8, cv2.COLOR_RGBA2BGRA))


OUT.mkdir(parents=True, exist_ok=True)
save_rgba(OUT / "boat_hull.png", hull)
save_rgba(OUT / "boat_fisher.png", fisher_atlas)
save_rgba(OUT / "boat_oar.png", oar_img)

# ---------------------------------------------------------------- 锚点（船身图的像素坐标，1024 制）
k = 1 / SS
FISH_T = 0.585
meta = {
    "size": 1024,
    "bow": [tx(1.0) * k, C * k],
    "stern": [tx(0.0) * k, C * k],
    "length": BL * k,
    "beam": 2 * BH * k,
    "fisher": [tx(FISH_T) * k + 2, C * k],
    "fisherSize": 512,
    "rodBase": [70, 66],                      # 相对渔翁中心（渔翁图 512 制），手的位置
    "oarlock": [[tx(OAR_T) * k, (C - (HW(OAR_T) * BH - 6 * SS)) * k], [tx(OAR_T) * k, (C + (HW(OAR_T) * BH - 6 * SS)) * k]],
    "oarPivot": [96, 48],
    "oarLen": 335,
    "lantern": [lx * k, ly * k],
    "canopy": [tx((CT0 + CT1) / 2) * k, C * k],
    "hullRing": [[float(tx(t) * k), float((C + s * HW(t) * BH) * k)] for t in (0.05, 0.3, 0.55, 0.8, 0.95) for s in (-1, 1)],
}
(OUT / "boat.json").write_text(json.dumps(meta, indent=1))

# 预览
pv = np.zeros((1024, 1024, 4), np.float32)
pv[..., :3] = hexc("#1d4a42")
pv[..., 3] = 1
over(pv, hull[..., :3], hull[..., 3])
for s, a in ((-1, -math.radians(115)), (1, math.radians(115))):
    olx, oly = meta["oarlock"][0 if s < 0 else 1]
    Mx = cv2.getRotationMatrix2D((96, 48), -math.degrees(a), 1.0)
    Mx[0, 2] += olx - 96
    Mx[1, 2] += oly - 48
    o = cv2.warpAffine(oar_img, Mx, (1024, 1024))
    over(pv, o[..., :3], o[..., 3])
fx, fy = meta["fisher"]
f = np.zeros((1024, 1024, 4), np.float32)
f[int(fy) - 256:int(fy) + 256, int(fx) - 256:int(fx) + 256] = fisher_fish
over(pv, f[..., :3], f[..., 3])
cv2.imwrite("/tmp/boat_preview.png", cv2.cvtColor((pv[..., :3] * 255).astype(np.uint8), cv2.COLOR_RGB2BGR))
print(json.dumps({k2: v for k2, v in meta.items() if k2 != "hullRing"}))
