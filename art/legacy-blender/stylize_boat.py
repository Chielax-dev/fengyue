"""把 Cycles 渲染的小船处理得更像厚涂插画：保边平滑 + 轮廓微暗。"""
import pathlib
import cv2
import numpy as np
A = pathlib.Path(__file__).resolve().parent.parent / "web" / "assets"
for n in ("wait", "pull"):
    a = cv2.imread(str(A / f"boat_{n}.png"), cv2.IMREAD_UNCHANGED)
    rgb = a[..., :3]
    sty = cv2.edgePreservingFilter(rgb, flags=1, sigma_s=12, sigma_r=0.25)
    edges = cv2.Canny(cv2.cvtColor(rgb, cv2.COLOR_BGR2GRAY), 40, 110)
    edges = cv2.GaussianBlur(edges.astype(np.float32) / 255, (0, 0), 0.8)
    a[..., :3] = (sty.astype(np.float32) * (1 - edges[..., None] * 0.28)).clip(0, 255).astype(np.uint8)
    cv2.imwrite(str(A / f"boat_{n}.png"), a)
print("stylized")
