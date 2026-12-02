"""把 web/assets/ 里的图片打包成 web/js/assets.js（data URI）。
这样直接双击 index.html（file://）、Lively、Wallpaper Engine、Electron 都能把图片交给 WebGL。
替换素材（例如换成 AI 生成的图）后重新运行一次即可。"""
import base64, json, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
A = ROOT / "web" / "assets"
files = {"floor": "floor.jpg", "leaves": "leaves.png", "koi": "koi.png", "boatHull": "boat_hull.png", "boatFisher": "boat_fisher.png", "boatOar": "boat_oar.png", "lilies": "lilies.png", "critters": "critters.png"}
out = {}
for k, f in files.items():
    b = (A / f).read_bytes()
    mime = "image/jpeg" if f.endswith(".jpg") else "image/png"
    out[k] = f"data:{mime};base64," + base64.b64encode(b).decode()
meta = {"boat": json.loads((A / "boat.json").read_text()), "leafGrid": [4, 4], "koiGrid": [2, 4]}
js = "/* 由 tools/pack_assets.py 生成，请勿手改 */\nwindow.POND_ASSETS = " + json.dumps(out) + ";\nwindow.POND_META = " + json.dumps(meta) + ";\n"
(ROOT / "web" / "js" / "assets.js").write_text(js)
print("assets.js", round(len(js) / 1024), "KB")
