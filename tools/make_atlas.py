"""把 AI 生成的单张素材拼成壁纸用的图集。

用法：
  python tools/make_atlas.py leaves 叶子文件夹/        → web/assets/leaves.png（4×4，每格 256px，叶尖朝右）
  python tools/make_atlas.py koi    锦鲤文件夹/        → web/assets/koi.png（2×4，每格 384×192，鱼头朝右；第 7、8 张是蝌蚪、泥鳅，可省略）
  然后运行 python tools/pack_assets.py

素材要求：
  * PNG 透明底最好；如果是纯色底（白、绿、品红等），脚本会按四角颜色自动抠掉。
  * 文件按名字排序依次放进格子。锦鲤顺序：红白、大正三色、橙黄金、山吹黄金、乌鲤、银鳞小鱼。
  * 白色的主体（红白、大正的白底）请用绿色或品红纯色底生成，别用白底。
  * 脚本会把主体转到水平方向，锦鲤会自动判断头尾统一成头朝右；
    如果个别图判断反了，在文件名里加 "_flip" 即可。
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "assets"


def load_rgba(path):
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im).astype(np.float32) / 255
    if a[..., 3].min() > 0.99:  # 没有透明通道：按四角颜色抠图
        h, w = a.shape[:2]
        k = max(4, min(h, w) // 40)
        corners = np.concatenate([a[:k, :k, :3].reshape(-1, 3), a[:k, -k:, :3].reshape(-1, 3),
                                  a[-k:, :k, :3].reshape(-1, 3), a[-k:, -k:, :3].reshape(-1, 3)])
        bg = np.median(corners, axis=0)
        d = np.linalg.norm(a[..., :3] - bg, axis=-1)
        # 只抠与画面边缘连通的底色，主体内部的同色块（比如白鲤的白身）保留
        from scipy import ndimage
        lab, _ = ndimage.label(d < 0.2)
        edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
        bgmask = np.isin(lab, edge[edge > 0])
        alpha = np.where(bgmask, np.clip((d - 0.08) / 0.12, 0, 1), 1.0)
        alpha = ndimage.gaussian_filter(alpha, 0.7)
        a[..., 3] = alpha
        # 去溢色：绿底 / 蓝底 / 品红底在半透明鱼鳍上留下的色偏
        r, g, b_ = a[..., 0], a[..., 1], a[..., 2]
        if bg[1] > bg[0] + 0.2 and bg[1] > bg[2] + 0.2:
            a[..., 1] = np.minimum(g, np.maximum(r, b_))
        elif bg[2] > bg[0] + 0.2 and bg[2] > bg[1] + 0.2:
            a[..., 2] = np.minimum(b_, np.maximum(r, g))
        elif bg[0] > bg[1] + 0.2 and bg[2] > bg[1] + 0.2:
            spill = np.clip(np.minimum(r, b_) - g, 0, 1)
            a[..., 0] = r - spill
            a[..., 2] = b_ - spill
        # 去掉边缘残留的底色
        a[..., :3] = np.where(alpha[..., None] > 0.01,
                              np.clip((a[..., :3] - bg * (1 - alpha[..., None])) / np.maximum(alpha[..., None], 0.01), 0, 1),
                              a[..., :3])
    return a


def head_on_left(im):
    """锦鲤：尾鳍分叉，中线附近是空的；鱼头圆钝，中线是实的。"""
    a = np.asarray(im.getchannel("A")).astype(np.float32) / 255
    h, w = a.shape
    band = slice(int(h * 0.42), int(h * 0.58) + 1)
    def center_fill(cols):
        sub = a[:, cols]
        return (sub[band] > 0.5).mean() / max(1e-3, (sub > 0.5).mean())
    k = max(2, w // 10)
    return center_fill(slice(0, k)) > center_fill(slice(w - k, w))


def straighten(a, flip, kind):
    """按主体的主轴把它转到水平；锦鲤再自动判断头朝哪边，统一成头朝右。"""
    ys, xs = np.nonzero(a[..., 3] > 0.3)
    if len(xs) < 10:
        raise SystemExit("图里没有找到主体")
    pts = np.stack([xs, ys], 1).astype(np.float32)
    pts -= pts.mean(0)
    _, vecs = np.linalg.eigh(np.cov(pts.T))
    ang = np.degrees(np.arctan2(vecs[1, 1], vecs[0, 1]))
    im = Image.fromarray((a * 255).astype(np.uint8), "RGBA").rotate(ang, resample=Image.BICUBIC, expand=True)
    bbox = im.getchannel("A").point(lambda v: 255 if v > 20 else 0).getbbox()
    im = im.crop(bbox)
    turn = kind == "koi" and head_on_left(im)
    if turn != flip:
        im = im.transpose(Image.FLIP_LEFT_RIGHT)
    return im


def fit(im, cw, ch, x0, x1, margin_y):
    """把主体缩放到格子里 x0..x1 的宽度范围内，垂直居中。"""
    w, h = im.size
    s = min((x1 - x0) * cw / w, (ch * (1 - 2 * margin_y)) / h)
    im = im.resize((max(1, int(w * s)), max(1, int(h * s))), Image.LANCZOS)
    cell = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    cx = int(x1 * cw - im.size[0]) if x1 < 1 else (cw - im.size[0]) // 2
    cell.alpha_composite(im, (max(0, cx), (ch - im.size[1]) // 2))
    return cell


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in ("leaves", "koi"):
        print(__doc__)
        return
    kind, folder = sys.argv[1], Path(sys.argv[2])
    files = sorted([p for p in folder.iterdir() if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp")])
    if kind == "leaves":
        cols, rows, cw, ch = 4, 4, 256, 256
        files = (files * 16)[:16]
    else:
        cols, rows, cw, ch = 2, 4, 384, 192
        if len(files) < 6:
            files = (files * 6)[:6]
        files = files[:8]
    atlas = Image.new("RGBA", (cols * cw, rows * ch), (0, 0, 0, 0))
    if kind == "koi" and len(files) < 8 and (OUT / "koi.png").exists():
        # 第 4 行（蝌蚪、泥鳅）没给图就沿用原来的
        old = Image.open(OUT / "koi.png").convert("RGBA")
        if old.size == atlas.size:
            atlas.paste(old.crop((0, 3 * ch, 2 * cw, 4 * ch)), (0, 3 * ch))
    for i, f in enumerate(files):
        im = straighten(load_rgba(f), "_flip" in f.stem, kind)
        # 叶子居中占满约 88%；锦鲤让鼻尖落在格子 96% 处（与程序里的摆尾中心对齐）
        cell = fit(im, cw, ch, 0.06, 0.94, 0.08) if kind == "leaves" else fit(im, cw, ch, 0.02, 0.96, 0.04)
        atlas.alpha_composite(cell, ((i % cols) * cw, (i // cols) * ch))
        print(f"  [{i}] {f.name}")
    out = Path(sys.argv[3]) if len(sys.argv) > 3 else OUT / ("leaves.png" if kind == "leaves" else "koi.png")
    atlas.save(out)
    print("写入", out, "—— 接着运行 python tools/pack_assets.py")


if __name__ == "__main__":
    main()
