"""落叶与锦鲤精灵图（带透明通道），程序化“厚涂”画法。

输出：
  web/assets/leaves.png  4x4 格，每格 256x256，叶尖朝右
  web/assets/koi.png     2x3 格，每格 384x192，鱼头朝右（着色器里沿身体弯曲）
之后可替换为 AI 生成、排布相同的图集。
"""
import math
import pathlib

import cv2
import numpy as np

OUT = pathlib.Path(__file__).resolve().parent.parent / "web" / "assets"
rng = np.random.default_rng(3)
SS = 3  # 超采样


def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def fill(mask_shape, polys):
    m = np.zeros(mask_shape, np.uint8)
    cv2.fillPoly(m, [np.round(p * 16).astype(np.int32) for p in polys], 255, cv2.LINE_AA, shift=4)
    return m.astype(np.float32) / 255.0


def line(img, pts, color, width, alpha=1.0):
    lay = np.zeros(img.shape[:2], np.float32)
    cv2.polylines(lay, [np.round(np.array(pts) * 16).astype(np.int32)], False, 1.0, max(1, int(width)), cv2.LINE_AA, shift=4)
    a = lay[..., None] * alpha
    img[..., :3] = img[..., :3] * (1 - a) + color * a


# ---------------------------------------------------------------- 落叶（扁平剪影画法，贴近参考图）
# 0-7 暖色（米黄、黄褐、赭、棕），8-11 深绿，12-15 混搭
LEAF_COLORS = [
    "#d8b98a", "#e3c793", "#c9a06d", "#b48553", "#ead6a6", "#d1a964", "#9a7449", "#cdb084",
    "#24493d", "#2d5745", "#1f4039", "#36604a", "#e6d3a3", "#bd8f58", "#d6aa66", "#2a5142",
]


def leaf_shape(kind, n=96):
    """返回极坐标式的叶形（沿叶片轴 t∈[0,1] 的半宽），带不规则起伏与缺口。"""
    ts = np.linspace(0, 1, n)
    if kind == 0:      # 椭圆
        w = np.sin(np.pi * ts) ** 0.7
    elif kind == 1:    # 卵形
        w = np.sin(np.pi * ts) ** 0.55 * (1.2 - 0.55 * ts)
    elif kind == 2:    # 披针
        w = np.sin(np.pi * ts) ** 1.05 * (1.0 - 0.25 * ts)
    elif kind == 3:    # 圆叶
        w = np.sin(np.pi * np.clip(ts * 1.04, 0, 1)) ** 0.42
    else:              # 碎叶：一边缺了一大块
        w = np.sin(np.pi * ts) ** 0.6 * (1.0 - 0.3 * ts)
    return ts, w


def draw_leaf(cell, idx):
    S = cell * SS
    kind = [0, 1, 2, 0, 4, 1, 3, 2][idx % 8] if idx % 7 else 4
    L = S * rng.uniform(0.66, 0.84)
    Wd = L * [0.32, 0.38, 0.2, 0.47, 0.34][kind] * rng.uniform(0.85, 1.12)
    ts, w = leaf_shape(kind)
    bend = rng.uniform(-0.14, 0.14)
    ox, oy = (S - L) / 2, S / 2
    # 叶缘：低频起伏 + 少量锯齿 + 随机缺口
    wob_u = 1 + 0.07 * np.sin(ts * rng.uniform(5, 9) + rng.uniform(0, 6)) + 0.04 * np.sin(ts * 23 + rng.uniform(0, 6))
    wob_l = 1 + 0.07 * np.sin(ts * rng.uniform(5, 9) + rng.uniform(0, 6)) + 0.04 * np.sin(ts * 23 + rng.uniform(0, 6))
    if rng.random() < 0.35:
        teeth = 1 + 0.06 * np.abs(np.sin(ts * rng.uniform(40, 70)))
        wob_u *= teeth
        wob_l *= teeth
    cyl = oy + bend * (ts * L - L / 2) ** 2 / L * 0.7
    xs = ox + ts * L
    upper = np.stack([xs, cyl - w * Wd * wob_u], 1)
    lower = np.stack([xs, cyl + w * Wd * wob_l], 1)
    mid = np.stack([xs, cyl], 1)
    mu = fill((S, S), [np.concatenate([upper, mid[::-1]])])
    ml = fill((S, S), [np.concatenate([lower, mid[::-1]])])
    m = np.clip(mu + ml, 0, 1)
    # 缺口（被虫咬、被撕开）
    bites = (1 if rng.random() < 0.12 else 0) + (1 if kind == 4 else 0)
    for _ in range(bites):
        t = rng.uniform(0.15, 0.9)
        side = rng.choice([-1, 1])
        i = int(t * (len(ts) - 1))
        bx, by = xs[i], cyl[i] + side * w[i] * Wd * rng.uniform(0.7, 1.05)
        rr = Wd * rng.uniform(0.14, 0.32) * (1.8 if kind == 4 else 1)
        hole = np.zeros((S, S), np.float32)
        cv2.ellipse(hole, (int(bx), int(by)), (int(rr * rng.uniform(1.4, 2.4)), int(rr * 0.6)), math.degrees(math.atan2(1, 0.15 * side)) + rng.uniform(-25, 25), 0, 360, 1.0, -1, cv2.LINE_AA)
        m = m * (1 - hole)
        mu = mu * (1 - hole)
        ml = ml * (1 - hole)
    c1 = hexc(LEAF_COLORS[idx])
    c2 = c1 * np.array([0.94, 0.93, 0.92], np.float32)   # 背光的半边只暗一点点，保持扁平
    col = c1 * mu[..., None] + c2 * ml[..., None]
    col = col / np.maximum(m[..., None], 1e-4)
    # 极轻的笔触纹理
    n = cv2.resize(rng.random((S // 24, S // 24)).astype(np.float32), (S, S), interpolation=cv2.INTER_CUBIC)
    col *= (0.96 + 0.08 * n)[..., None]
    img = np.zeros((S, S, 4), np.float32)
    img[..., :3] = col
    img[..., 3] = m
    # 若隐若现的主脉
    if rng.random() < 0.7:
        line(img, [tuple(p) for p in mid[6:-8]], np.clip(c1 * 1.08 + 0.03, 0, 1), 1.6 * SS, 0.35)
    # 叶柄
    if kind != 4 and rng.random() < 0.8:
        st = np.zeros((S, S), np.float32)
        p0 = (int(ox - S * 0.06), int(oy + S * 0.012))
        cv2.line(st, p0, (int(ox + 4), int(cyl[0])), 1.0, int(2.2 * SS), cv2.LINE_AA)
        img[..., :3] = img[..., :3] * (1 - st[..., None]) + c2 * 0.85 * st[..., None]
        img[..., 3] = np.maximum(img[..., 3], st)
    # 卡通描边
    sil = (img[..., 3] > 0.5).astype(np.uint8)
    k = int(2.2 * SS)
    ring = cv2.dilate(sil, np.ones((2 * k + 1, 2 * k + 1), np.uint8)) - sil
    ring = cv2.GaussianBlur(ring.astype(np.float32), (0, 0), 0.8)
    ink = c1 * np.array([0.38, 0.34, 0.32], np.float32)
    img[..., :3] = img[..., :3] * (1 - ring[..., None]) + ink * ring[..., None]
    img[..., 3] = np.maximum(img[..., 3], ring)
    return cv2.resize(img, (cell, cell), interpolation=cv2.INTER_AREA)


cell = 256
atlas = np.zeros((cell * 4, cell * 4, 4), np.float32)
for i in range(16):
    atlas[(i // 4) * cell:(i // 4 + 1) * cell, (i % 4) * cell:(i % 4 + 1) * cell] = draw_leaf(cell, i)


def save_rgba(path, a):
    u8 = (np.clip(a, 0, 1) * 255).astype(np.uint8)
    cv2.imwrite(str(path), cv2.cvtColor(u8, cv2.COLOR_RGBA2BGRA))


OUT.mkdir(parents=True, exist_ok=True)
save_rgba(OUT / "leaves.png", atlas)

# ---------------------------------------------------------------- 锦鲤（俯视，头朝右）
KOI = [
    dict(base="#f4efe6", patch="#e0482f", spots=None, fin="#f7f1ea", name="红白"),
    dict(base="#f2ede4", patch="#d84a2c", spots="#1f1b1a", fin="#f4ece2", name="大正三色"),
    dict(base="#f09a3a", patch="#f7c45a", spots=None, fin="#f6c48a", name="橙黄金"),
    dict(base="#f2cf58", patch="#fff0a8", spots=None, fin="#f7e2a0", name="山吹黄金"),
    dict(base="#2a2a2e", patch="#3d3f46", spots=None, fin="#4c4f58", name="乌鲤"),
    dict(base="#8e9893", patch="#c4ccc6", spots=None, fin="#a9b3ae", name="银鳞小鱼"),
]


_BT = [0.0, 0.07, 0.18, 0.32, 0.46, 0.58, 0.7, 0.8, 0.88, 0.93]
_BV = [0.15, 0.19, 0.38, 0.68, 0.9, 1.0, 0.97, 0.86, 0.72, 0.6]
from scipy.interpolate import PchipInterpolator
_BI = PchipInterpolator(_BT, _BV)


def body_w(t):
    # t: 0 尾柄 → 1 吻端；最宽处在胸鳍之后（约 t=0.58），头部略收，吻端圆钝
    if t > 0.93:
        k = (t - 0.93) / 0.07
        return float(_BI(0.93)) * math.sqrt(max(0.0, 1 - k * k))
    return float(_BI(t))


def ellipse_poly(cx, cy, rx, ry, ang, n=48):
    c, s = math.cos(ang), math.sin(ang)
    return np.array([(cx + rx * math.cos(a) * c - ry * math.sin(a) * s, cy + rx * math.cos(a) * s + ry * math.sin(a) * c)
                     for a in np.linspace(0, math.tau, n, endpoint=False)], np.float32)


def draw_koi(cw, ch, spec, seed):
    r = np.random.default_rng(seed)
    S_w, S_h = cw * SS, ch * SS
    img = np.zeros((S_h, S_w, 4), np.float32)
    cy = S_h / 2
    x_tail, x_nose = S_w * 0.33, S_w * 0.96
    BL = x_nose - x_tail
    BW = BL * 0.118
    top, bot = [], []
    for i in range(61):
        t = i / 60
        x = x_tail + t * BL
        w = body_w(t) * BW
        top.append((x, cy - w))
        bot.append((x, cy + w))
    body = np.array(top + bot[::-1], np.float32)
    base, patch, fin = hexc(spec["base"]), hexc(spec["patch"]), hexc(spec["fin"])
    yy, xx = np.mgrid[0:S_h, 0:S_w].astype(np.float32)

    def fin_shape(polys, alpha, root):
        m = fill((S_h, S_w), polys)
        m = cv2.GaussianBlur(m, (0, 0), 1.4 * SS)
        d = np.sqrt((xx - root[0]) ** 2 + (yy - root[1]) ** 2)
        fade = np.clip(1.2 - d / (BL * 0.6), 0.75, 1)
        ang = np.arctan2(yy - root[1], xx - root[0])
        rays = 0.5 + 0.5 * np.cos(ang * 30)
        a = np.clip(m * 1.4 - 0.2, 0, 1) * min(1.0, alpha * 1.25) * fade * (0.9 + 0.1 * rays)
        c = fin * (0.95 + 0.1 * rays[..., None])
        img[..., :3] = img[..., :3] * (1 - a[..., None]) + c * a[..., None]
        img[..., 3] = img[..., 3] + a * (1 - img[..., 3])

    tl = BL * 0.42
    root = (x_tail + BL * 0.03, cy)
    lobes = [ellipse_poly(x_tail - tl * 0.42, cy - BW * 0.9, tl * 0.56, BW * 0.66, 0.38),
             ellipse_poly(x_tail - tl * 0.42, cy + BW * 0.9, tl * 0.56, BW * 0.66, -0.38),
             ellipse_poly(x_tail - tl * 0.1, cy, tl * 0.26, BW * 0.5, 0)]
    fin_shape(lobes, 0.7, root)
    for sgn in (-1, 1):
        # 胸鳍：圆扇形，紧贴鳃后
        fin_shape([ellipse_poly(x_tail + BL * 0.63, cy + sgn * BW * 1.32, BL * 0.085, BW * 0.62, -sgn * 0.95)], 0.72, (x_tail + BL * 0.7, cy + sgn * BW * 0.85))
        # 腹鳍
        fin_shape([ellipse_poly(x_tail + BL * 0.36, cy + sgn * BW * 0.98, BL * 0.05, BW * 0.3, -sgn * 0.7)], 0.55, (x_tail + BL * 0.4, cy + sgn * BW * 0.65))

    m = fill((S_h, S_w), [body])
    t = np.clip((xx - x_tail) / BL, 0, 1)
    grid = np.linspace(0, 1, 256)
    wl = np.interp(t, grid, np.array([body_w(v) for v in grid], np.float32)) * BW + 1e-3
    side = np.clip(np.abs(yy - cy) / wl, 0, 1)
    col = np.ones((S_h, S_w, 3), np.float32) * base
    # 大块的锦鲤斑纹
    if spec["name"] in ("红白", "大正三色"):
        pm = np.zeros((S_h, S_w), np.float32)
        for (pt, pw, ph_) in ((0.86, 0.09, 0.9), (r.uniform(0.5, 0.62), r.uniform(0.1, 0.15), r.uniform(0.7, 1.1)), (r.uniform(0.25, 0.38), r.uniform(0.07, 0.11), r.uniform(0.6, 1.0))):
            cx_ = x_tail + pt * BL + r.uniform(-0.02, 0.02) * BL
            cv2.ellipse(pm, (int(cx_), int(cy + r.uniform(-0.25, 0.25) * BW)), (int(pw * BL), int(BW * ph_)), r.uniform(-15, 15), 0, 360, 1.0, -1, cv2.LINE_AA)
        wob = cv2.resize(r.random((12, 24)).astype(np.float32), (S_w, S_h), interpolation=cv2.INTER_CUBIC)
        pm = np.clip(cv2.GaussianBlur(pm, (0, 0), 3 * SS) * 1.6 + (wob - 0.5) * 0.7 - 0.35, 0, 1)
        pm = np.clip((pm - 0.3) * 4, 0, 1)
        col = col * (1 - pm[..., None]) + patch * pm[..., None]
    elif spec["name"] in ("橙黄金", "山吹黄金", "银鳞小鱼"):
        sheen = np.exp(-((yy - cy) / (BW * 0.45)) ** 2) * np.clip(t * 1.3, 0, 1)
        col = col * (1 - sheen[..., None] * 0.35) + patch * sheen[..., None] * 0.35
    if spec["spots"]:
        for _ in range(r.integers(3, 6)):
            sx, sy = x_tail + r.uniform(0.2, 0.75) * BL, cy + r.uniform(-0.55, 0.55) * BW
            sp = np.zeros((S_h, S_w), np.float32)
            cv2.ellipse(sp, (int(sx), int(sy)), (int(r.uniform(5, 10) * SS), int(r.uniform(3, 6) * SS)), r.uniform(0, 180), 0, 360, 1.0, -1, cv2.LINE_AA)
            col = col * (1 - sp[..., None]) + hexc(spec["spots"]) * sp[..., None]
    # 细密的鳞片网纹（金属感的品种更明显）
    u_ = (xx - x_tail) / (BW * 0.34)
    v_ = (yy - cy) / (BW * 0.34)
    scl = (np.cos(u_ * 2.4 + v_ * 1.2) * np.cos(u_ * 2.4 - v_ * 1.2))
    scl = np.clip(scl, 0, 1) ** 3 * np.clip((t - 0.12) * 4, 0, 1) * np.clip((0.82 - t) * 6, 0, 1)
    sk = 0.05 if spec["name"] in ("橙黄金", "山吹黄金", "银鳞小鱼", "乌鲤") else 0.0
    col = col * (1 - scl[..., None] * sk) + np.clip(col * 1.35 + 0.05, 0, 1) * scl[..., None] * sk
    # 卡通：两档明暗，硬边
    band = np.clip((side - 0.6) / 0.06, 0, 1)
    col *= (1.0 - 0.2 * band)[..., None]
    # 头部稍暗，轮廓一圈细暗边
    col *= (1 - 0.08 * np.clip((t - 0.82) * 6, 0, 1))[..., None]
    spine = np.clip((0.2 - np.abs((yy - cy + BW * 0.12) / BW)) / 0.04, 0, 1) * np.clip((t - 0.18) * 6, 0, 1) * np.clip((0.86 - t) * 8, 0, 1)
    col = col * (1 - spine[..., None] * 0.35) + np.clip(col * 1.2 + 0.12, 0, 1) * spine[..., None] * 0.35
    for sgn in (-1, 1):
        cv2.circle(col, (int(x_tail + BL * 0.895), int(cy + sgn * BW * 0.5)), int(2.2 * SS), (0.07, 0.06, 0.06), -1, cv2.LINE_AA)
    a = cv2.GaussianBlur(m, (0, 0), 0.9)
    img[..., :3] = img[..., :3] * (1 - a[..., None]) + col * a[..., None]
    img[..., 3] = a + img[..., 3] * (1 - a)
    # 卡通描边：整条鱼（连鳍）外沿一圈深色线
    sil = cv2.morphologyEx((img[..., 3] > 0.06).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    k = int(2.4 * SS)
    ring = cv2.dilate(sil, np.ones((2 * k + 1, 2 * k + 1), np.uint8)) - sil
    ring = cv2.GaussianBlur(ring.astype(np.float32), (0, 0), 0.8)
    ink = hexc("#1a1210") if spec["name"] != "乌鲤" else hexc("#0b0b0e")
    img[..., :3] = img[..., :3] * (1 - ring[..., None]) + ink * ring[..., None]
    img[..., 3] = np.maximum(img[..., 3], ring * 0.85)
    return cv2.resize(img, (cw, ch), interpolation=cv2.INTER_AREA)


def draw_small(cw, ch, kind):
    """第 4 行：蝌蚪、泥鳅（头朝右，鼻尖在 0.96 处，和锦鲤同一套摆尾）。"""
    S_w, S_h = cw * SS, ch * SS
    img = np.zeros((S_h, S_w, 4), np.float32)
    cy = S_h / 2
    yy, xx = np.mgrid[0:S_h, 0:S_w].astype(np.float32)

    def put(m, col, a=1.0):
        a3 = (np.clip(m, 0, 1) * a)[..., None]
        oa = a3 + img[..., 3:] * (1 - a3)
        img[..., :3] = (np.asarray(col) * a3 + img[..., :3] * img[..., 3:] * (1 - a3)) / np.maximum(oa, 1e-5)
        img[..., 3:] = oa
    if kind == "tadpole":
        hx, hr = S_w * 0.8, S_h * 0.26
        # 尾巴：细长、两侧一层半透明的鳍
        t = np.clip((xx - S_w * 0.12) / (hx - S_w * 0.12), 0, 1)
        wid = (0.02 + 0.1 * t ** 0.8) * S_h
        fin = np.clip((wid * 1.9 - np.abs(yy - cy)) / (1.5 * SS), 0, 1) * (xx > S_w * 0.1) * (xx < hx)
        put(fin, hexc("#6b6152"), 0.55)
        tail = np.clip((wid - np.abs(yy - cy)) / (1.2 * SS), 0, 1) * (xx > S_w * 0.12) * (xx < hx)
        put(tail, hexc("#3a332b"))
        head = np.clip((hr - np.hypot((xx - hx) / 1.15, yy - cy)) / (1.2 * SS), 0, 1)
        put(head, hexc("#3a332b"))
        hl = np.clip((hr * 0.45 - np.hypot((xx - hx + hr * 0.3) / 1.1, yy - cy + hr * 0.35)) / (1.5 * SS), 0, 1)
        put(hl, hexc("#5d5446"), 0.9)
        for sgn in (-1, 1):
            cv2.circle(img, (int(hx + hr * 0.55), int(cy + sgn * hr * 0.55)), int(2.6 * SS), (0.85, 0.82, 0.62, 1.0), -1, cv2.LINE_AA)
        ink = hexc("#14110e")
    else:
        x0, x1 = S_w * 0.2, S_w * 0.95
        t = np.clip((xx - x0) / (x1 - x0), 0, 1)
        wid = S_h * 0.085 * np.sin(np.pi * np.clip(t * 0.92 + 0.06, 0, 1)) ** 0.5
        body = np.clip((wid - np.abs(yy - cy)) / (1.2 * SS), 0, 1) * (xx > x0) * (xx < x1)
        # 圆尾鳍、小胸鳍
        tail = np.clip((S_h * 0.065 - np.hypot((xx - x0 + S_h * 0.01) / 1.5, yy - cy)) / (1.2 * SS), 0, 1)
        put(tail, hexc("#7b6a49"), 0.85)
        for sgn in (-1, 1):
            m = np.zeros((S_h, S_w), np.float32)
            cv2.ellipse(m, (int(S_w * 0.78), int(cy + sgn * S_h * 0.09)), (int(S_h * 0.06), int(S_h * 0.03)), sgn * 30, 0, 360, 1.0, -1, cv2.LINE_AA)
            put(m, hexc("#7b6a49"), 0.85)
        col = np.ones((S_h, S_w, 3), np.float32) * hexc("#8f7c55")
        side = np.clip(np.abs(yy - cy) / np.maximum(wid, 1), 0, 1)
        col *= (1 - 0.18 * (side > 0.55))[..., None]
        col = np.where(((yy - cy) < -wid * 0.1)[..., None] & ((yy - cy) > -wid * 0.45)[..., None], np.clip(col * 1.18, 0, 1), col)
        rr = np.random.default_rng(9)
        for _ in range(26):
            sx, sy = rr.uniform(x0 + 0.05 * S_w, x1 - 0.06 * S_w), cy + rr.uniform(-0.6, 0.6) * S_h * 0.08
            cv2.circle(col, (int(sx), int(sy)), int(rr.uniform(1.5, 3) * SS), (0.36, 0.3, 0.2), -1, cv2.LINE_AA)
        img[..., :3] = img[..., :3] * (1 - body[..., None]) + col * body[..., None]
        img[..., 3] = np.maximum(img[..., 3], body)
        for sgn in (-1, 1):
            cv2.line(img, (int(x1 - 2 * SS), int(cy + sgn * 2 * SS)), (int(x1 + 6 * SS), int(cy + sgn * 9 * SS)), (0.45, 0.38, 0.26, 1.0), int(1.4 * SS), cv2.LINE_AA)
            cv2.circle(img, (int(x1 - 9 * SS), int(cy + sgn * 4 * SS)), int(1.8 * SS), (0.08, 0.07, 0.06, 1.0), -1, cv2.LINE_AA)
        ink = hexc("#2b2116")
    sil = (img[..., 3] > 0.45).astype(np.uint8)
    k = int(2.0 * SS)
    ring = cv2.dilate(sil, np.ones((2 * k + 1, 2 * k + 1), np.uint8)) - sil
    ring = cv2.GaussianBlur(ring.astype(np.float32), (0, 0), 0.8)
    img[..., :3] = img[..., :3] * (1 - ring[..., None]) + ink * ring[..., None]
    img[..., 3] = np.maximum(img[..., 3], ring * 0.9)
    return cv2.resize(img, (cw, ch), interpolation=cv2.INTER_AREA)


cw, ch = 384, 192
koi = np.zeros((ch * 4, cw * 2, 4), np.float32)
for i, spec in enumerate(KOI):
    koi[(i // 2) * ch:(i // 2 + 1) * ch, (i % 2) * cw:(i % 2 + 1) * cw] = draw_koi(cw, ch, spec, 40 + i)
koi[ch * 3:ch * 4, 0:cw] = draw_small(cw, ch, "tadpole")
koi[ch * 3:ch * 4, cw:cw * 2] = draw_small(cw, ch, "loach")
save_rgba(OUT / "koi.png", koi)

# 预览（铺在暗绿底上）
def preview(a, path, bg="#1d3b33"):
    b = np.ones(a.shape[:2] + (3,), np.float32) * hexc(bg)
    out = b * (1 - a[..., 3:4]) + a[..., :3] * a[..., 3:4]
    cv2.imwrite(path, cv2.cvtColor((np.clip(out, 0, 1) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR))


preview(atlas, "/tmp/leaves_preview.png")
preview(koi, "/tmp/koi_preview.png")
print("ok")


# ---------------------------------------------------------------- 睡莲叶（卡通，俯视，带缺口与描边）
PAD_COLORS = ["#7cc35e", "#6ab454", "#8fcf6a", "#5ea64f", "#9ad06e", "#74b85a", "#b9c062", "#5f9f58"]


def draw_pad(cell, i):
    S = cell * SS
    r0 = rng.uniform(0.38, 0.45) * S
    cx = cy = S / 2
    notch = rng.uniform(0, math.tau)
    nw = rng.uniform(0.18, 0.3)
    ys, xs = np.mgrid[0:S, 0:S].astype(np.float32)
    ang = np.arctan2(ys - cy, xs - cx)
    rad = np.hypot(xs - cx, ys - cy)
    edge = r0 * (1 + 0.03 * np.sin(ang * 5 + i) + 0.02 * np.sin(ang * 11 + 2 * i))
    da = np.abs((ang - notch + np.pi) % (2 * np.pi) - np.pi)
    inside = (rad < edge) & ~((da < nw * (1 - rad / edge * 0.25)) & (rad > S * 0.02))
    m = cv2.GaussianBlur(inside.astype(np.float32), (0, 0), 0.8 * SS)
    c = hexc(PAD_COLORS[i % len(PAD_COLORS)])
    lit = np.cos(ang - math.atan2(-0.7, -0.55))
    col = np.where((lit > 0.15)[..., None], np.clip(c * 1.1 + 0.03, 0, 1), c * 0.93)
    # 叶缘一圈深一点的边，中心向外的叶脉
    rim = np.clip((rad - edge * 0.86) / (edge * 0.06), 0, 1)
    col = col * (1 - rim[..., None] * 0.18)
    vein = np.zeros((S, S), np.float32)
    for k in range(9):
        a = notch + math.pi + (k - 4) * 0.62
        cv2.line(vein, (int(cx), int(cy)), (int(cx + math.cos(a) * r0 * 0.88), int(cy + math.sin(a) * r0 * 0.88)), 1.0, int(1.6 * SS), cv2.LINE_AA)
    col = col * (1 - vein[..., None] * 0.22) + np.clip(c * 1.3, 0, 1) * vein[..., None] * 0.22
    cv2.circle(col, (int(cx), int(cy)), int(4 * SS), tuple(float(v) for v in np.clip(c * 1.35, 0, 1)), -1, cv2.LINE_AA)
    img = np.zeros((S, S, 4), np.float32)
    img[..., :3] = col
    img[..., 3] = m
    sil = (m > 0.5).astype(np.uint8)
    k = int(2.2 * SS)
    ring = cv2.dilate(sil, np.ones((2 * k + 1, 2 * k + 1), np.uint8)) - sil
    ring = cv2.GaussianBlur(ring.astype(np.float32), (0, 0), 0.8)
    ink = c * np.array([0.32, 0.4, 0.3], np.float32)
    img[..., :3] = img[..., :3] * (1 - ring[..., None]) + ink * ring[..., None]
    img[..., 3] = np.maximum(img[..., 3], ring)
    return cv2.resize(img, (cell, cell), interpolation=cv2.INTER_AREA)


pads = np.zeros((256 * 2, 256 * 4, 4), np.float32)
for i in range(8):
    pads[(i // 4) * 256:(i // 4 + 1) * 256, (i % 4) * 256:(i % 4 + 1) * 256] = draw_pad(256, i)
save_rgba(OUT / "lilies.png", pads)
preview(pads, "/tmp/pads_preview.png")
print("pads ok")
