"""池底：程序化“厚涂”风格的石板与卵石（Voronoi 镶嵌 + 倒角光影 + 笔触纹理）。

输出 web/assets/floor.jpg（2560x1440）。之后可直接替换为 AI 生成的同尺寸图片。
"""
import math
import pathlib

import cv2
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

W, H = 2560, 1440
OUT = pathlib.Path(__file__).resolve().parent.parent / "web" / "assets"
rng = np.random.default_rng(11)


def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def fbm(h, w, scale, octaves=4, seed=0):
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        s = max(2, int(scale / (2 ** o)))
        gh, gw = h // s + 3, w // s + 3
        g = r.random((gh, gw)).astype(np.float32)
        out += cv2.resize(g, (gw * s, gh * s), interpolation=cv2.INTER_CUBIC)[:h, :w] * amp
        tot += amp
        amp *= 0.5
    return out / tot


# ---------------------------------------------------------------- 种子点：疏密随噪声变化（大石板与碎卵石交错）
size_field = fbm(H, W, 520, 3, 5)
seeds = []
grid = {}
CELL = 8


def ok(x, y, r):
    gx, gy = int(x // CELL), int(y // CELL)
    rr = int(math.ceil(r * 1.0 / CELL)) + 1
    for i in range(gx - rr, gx + rr + 1):
        for j in range(gy - rr, gy + rr + 1):
            for (px, py, pr) in grid.get((i, j), ()):
                if (px - x) ** 2 + (py - y) ** 2 < (0.82 * (r + pr)) ** 2:
                    return False
    return True


for _ in range(160000):
    x, y = rng.uniform(-60, W + 60), rng.uniform(-60, H + 60)
    sf = size_field[int(np.clip(y, 0, H - 1)), int(np.clip(x, 0, W - 1))]
    r = 13 + 58 * sf ** 1.5 * rng.uniform(0.7, 1.15)
    if ok(x, y, r):
        seeds.append((x, y, r))
        grid.setdefault((int(x // CELL), int(y // CELL)), []).append((x, y, r))
seeds = np.array(seeds, np.float32)
print("seeds", len(seeds))

# 加权 Voronoi（按半径缩放距离）近似：用两次最近邻选出更合适的一个
tree = cKDTree(seeds[:, :2])
yy, xx = np.mgrid[0:H, 0:W]
# 域扭曲：让石头边缘不再是笔直的 Voronoi 折线
wx = (fbm(H, W, 190, 3, 31) - 0.5) * 70
wy = (fbm(H, W, 190, 3, 37) - 0.5) * 70
pts = np.stack([(xx + wx).ravel(), (yy + wy).ravel()], 1).astype(np.float32)
dist, idx = tree.query(pts, k=4, workers=-1)
wd = dist / seeds[idx, 2]
best = idx[np.arange(len(idx)), wd.argmin(1)]
labels = best.reshape(H, W).astype(np.int32) + 1

sand = fbm(H, W, 420, 3, 77)
# ---------------------------------------------------------------- 底色（沙地）
n1 = fbm(H, W, 380, 5, 1)
img = np.zeros((H, W, 3), np.float32)
sed_a, sed_b = hexc("#3f7a68"), hexc("#5a917b")
t = np.clip(n1 * 1.4 - 0.2, 0, 1)[..., None]
img[:] = sed_a * (1 - t) + sed_b * t
img += (fbm(H, W, 5, 2, 3) - 0.5)[..., None] * 0.04

PALETTE = [hexc(c) for c in (
    "#7f9a96", "#8aa39e", "#6f8c88", "#95aca6", "#7a9590", "#a1b5ae", "#678580",
    "#5d7d78", "#86a59a", "#71938a", "#9bb2a8", "#6a8f86", "#58867a", "#8fae9f",
)]
WARM = [hexc("#7d8c66"), hexc("#8a916c")]
L = np.array([-0.5, -0.72, 0.48], np.float32)
L /= np.linalg.norm(L)
crack_col = hexc("#d9efb0")
objs = ndimage.find_objects(labels)


def streaks(h, w, rnd):
    n = rnd.random((h, w)).astype(np.float32)
    ang = rnd.uniform(0, 180)
    k = 9
    ker = np.zeros((k, k), np.float32)
    ker[k // 2, :] = 1.0 / k
    M = cv2.getRotationMatrix2D((k / 2 - 0.5, k / 2 - 0.5), ang, 1.0)
    ker = cv2.warpAffine(ker, M, (k, k))
    ker /= ker.sum() + 1e-6
    return cv2.filter2D(n, -1, ker) - 0.5


for li, sl in enumerate(objs):
    if sl is None:
        continue
    lab = li + 1
    ys, xs = sl
    r = seeds[li, 2]
    pad = int(r * 0.4) + 6
    y0, y1 = max(0, ys.start - pad), min(H, ys.stop + pad)
    x0, x1 = max(0, xs.start - pad), min(W, xs.stop + pad)
    m = (labels[y0:y1, x0:x1] == lab).astype(np.uint8)
    sx_, sy_ = int(np.clip(seeds[li, 0], 0, W - 1)), int(np.clip(seeds[li, 1], 0, H - 1))
    if rng.random() < (0.5 if r < 25 else 0.3) or sand[sy_, sx_] > 0.58:
        continue  # 露出沙地
    seam = int(rng.integers(2, 4 if r < 25 else 6))
    m = cv2.erode(m, np.ones((seam * 2 + 1, seam * 2 + 1), np.uint8))
    if m.sum() < 30:
        continue
    # 卡通鹅卵石：圆润的轮廓
    mf = cv2.GaussianBlur(m.astype(np.float32), (0, 0), max(2.5, r * 0.26))
    mask = (mf > 0.5).astype(np.uint8)
    if mask.sum() < 25:
        continue
    alpha = np.clip((mf - 0.46) * 12, 0, 1)
    d = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
    col = (WARM[rng.integers(2)] if rng.random() < 0.015 else PALETTE[rng.integers(len(PALETTE))]) * rng.uniform(0.9, 1.08)
    out = np.broadcast_to(col, mask.shape + (3,)).copy()
    gy, gx = np.gradient(cv2.GaussianBlur(d, (0, 0), 1.5))
    facing = -(gx * L[0] + gy * L[1])
    bw = max(3.0, r * 0.14)
    inner = np.clip((bw - d) / 1.2, 0, 1)
    hi = inner * np.clip((-facing - 0.15) * 6, 0, 1)
    lo = inner * np.clip((facing - 0.15) * 6, 0, 1)
    lite = np.clip(col * 1.28 + np.array([0.07, 0.09, 0.05], np.float32), 0, 1)
    out = out * (1 - hi[..., None]) + lite * hi[..., None]
    out = out * (1 - lo[..., None] * 0.22)
    # 一小块高光
    if r > 16:
        blob = np.zeros(mask.shape, np.float32)
        cy, cx = seeds[li, 1] - y0, seeds[li, 0] - x0
        cv2.ellipse(blob, (int(cx + L[0] * r * 0.38), int(cy + L[1] * r * 0.38)), (int(r * 0.16), int(r * 0.09)), math.degrees(math.atan2(L[1], L[0])) + 90, 0, 360, 1.0, -1, cv2.LINE_AA)
        blob *= (d > 3)
        out = out * (1 - blob[..., None] * 0.5) + np.clip(lite * 1.12, 0, 1) * blob[..., None] * 0.5
    # 深色描边
    rim = np.clip(1 - d / 1.8, 0, 1)
    out = out * (1 - rim[..., None] * 0.45)
    a = alpha[..., None]
    img[y0:y1, x0:x1] = img[y0:y1, x0:x1] * (1 - a) + np.clip(out, 0, 1) * a

# ---------------------------------------------------------------- 沉底的几片暗叶
def leaf_poly(cx, cy, Lh, wid, ang):
    p = []
    for i in range(24):
        t = i / 23
        p.append(((t - 0.5) * Lh, wid * math.sin(math.pi * t) ** 0.8 * (1 - 0.25 * t)))
    p += [(x, -y) for x, y in reversed(p)]
    c, s = math.cos(ang), math.sin(ang)
    return np.array([(cx + x * c - y * s, cy + x * s + y * c) for x, y in p], np.float32)


lay = np.zeros((H, W), np.float32)
lcol = np.zeros((H, W, 3), np.float32)
for _ in range(90):
    cx, cy = rng.uniform(0, W), rng.uniform(0, H)
    Lh = rng.uniform(30, 70)
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.round(leaf_poly(cx, cy, Lh, Lh * rng.uniform(0.28, 0.4), rng.uniform(0, math.tau)) * 4).astype(np.int32)], 255, cv2.LINE_AA, shift=2)
    a = m > 0
    lay[a] = 0.45
    lcol[a] = [hexc("#183630"), hexc("#1d3d33"), hexc("#2a3f30"), hexc("#4d5a40"), hexc("#14302b")][rng.integers(5)]
img = img * (1 - lay[..., None]) + lcol * lay[..., None]

# ---------------------------------------------------------------- 海星、贝壳、水草丛（卡通）
def outline_fill(mask, col, ink, w=2):
    global img
    m = mask.astype(np.uint8)
    ring = cv2.dilate(m, np.ones((2 * w + 1, 2 * w + 1), np.uint8)) - m
    for mm, c in ((ring, ink), (m, col)):
        a3 = cv2.GaussianBlur(mm.astype(np.float32), (0, 0), 0.7)[..., None]
        img = img * (1 - a3) + c * a3


for _ in range(38):
    cx, cy = rng.uniform(0, W), rng.uniform(0, H)
    R = rng.uniform(11, 20)
    rot = rng.uniform(0, math.tau)
    pts = []
    for k in range(10):
        a = rot + k * math.pi / 5
        rr = R if k % 2 == 0 else R * 0.42
        pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr))
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.round(np.array(pts) * 4).astype(np.int32)], 1, cv2.LINE_AA, shift=2)
    col = [hexc("#e98a5c"), hexc("#f0a576"), hexc("#e47e93"), hexc("#d9a15a")][rng.integers(4)]
    outline_fill(m > 0, col, col * 0.45, 2)
    cv2.circle(img, (int(cx), int(cy)), int(R * 0.18), tuple(float(v) for v in np.clip(col * 1.25, 0, 1)), -1, cv2.LINE_AA)
for _ in range(50):
    cx, cy = rng.uniform(0, W), rng.uniform(0, H)
    R = rng.uniform(6, 11)
    m = np.zeros((H, W), np.uint8)
    cv2.ellipse(m, (int(cx), int(cy)), (int(R), int(R * 0.8)), rng.uniform(0, 180), 0, 360, 1, -1, cv2.LINE_AA)
    col = [hexc("#efe3cf"), hexc("#e9c9b6"), hexc("#c9b8d8")][rng.integers(3)]
    outline_fill(m > 0, col, col * 0.5, 1)
for _ in range(80):
    cx, cy = rng.uniform(0, W), rng.uniform(0, H)
    m = np.zeros((H, W), np.uint8)
    for k in range(rng.integers(4, 8)):
        a = rng.uniform(0, math.tau)
        L = rng.uniform(14, 30)
        p0 = (cx, cy)
        p1 = (cx + math.cos(a) * L * 0.5 + rng.uniform(-3, 3), cy + math.sin(a) * L * 0.5)
        p2 = (cx + math.cos(a) * L, cy + math.sin(a) * L)
        w = rng.uniform(3, 5)
        poly = [p0, (p1[0] - math.sin(a) * w, p1[1] + math.cos(a) * w), p2, (p1[0] + math.sin(a) * w, p1[1] - math.cos(a) * w)]
        cv2.fillPoly(m, [np.round(np.array(poly) * 4).astype(np.int32)], 1, cv2.LINE_AA, shift=2)
    col = [hexc("#2f6e4a"), hexc("#3d7d4f"), hexc("#5b5a8f")][rng.integers(3)]
    outline_fill(m > 0, col, col * 0.5, 1)

# ---------------------------------------------------------------- 收尾：大尺度明暗、柔化
lum = fbm(H, W, 760, 3, 21)[..., None]
img = np.clip(img * (0.9 + 0.2 * lum), 0, 1)
u8 = (img * 255).astype(np.uint8)
u8 = cv2.bilateralFilter(u8, 5, 18, 3)
OUT.mkdir(parents=True, exist_ok=True)
cv2.imwrite(str(OUT / "floor.jpg"), cv2.cvtColor(u8, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
cv2.imwrite("/tmp/floor_preview.png", cv2.cvtColor(cv2.resize(u8, (1280, 720), interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2BGR))
cv2.imwrite("/tmp/floor_crop.png", cv2.cvtColor(u8[500:1100, 900:1700], cv2.COLOR_RGB2BGR))
print("done")
