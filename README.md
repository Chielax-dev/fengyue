<div align="center">

<img src="build/icon.png" width="112" alt="一竿风月">

# 一竿风月 · 池塘

**一张可以真钓鱼的动态桌面壁纸**

林间一方浅池：乌篷小舟上的蓑笠翁静静垂钓，锦鲤在石底游，螃蟹横着走，青蛙蹲在睡莲叶上，蜻蜓时不时点一下水。
鼠标划过水面，涟漪一圈套一圈慢慢荡开；点一下水面，渔翁就摇着桨划过去。

[⬇️ 下载](https://github.com/Chielax-dev/fengyue/releases/latest) · [🌐 在线试玩](https://chielax-dev.github.io/fengyue/) · [怎么玩](#怎么玩) · [常见问题](#常见问题)

<img src="docs/demo.webp" width="720" alt="演示：鼠标划水、螃蟹举钳、青蛙跳开、划船">

</div>

## 下载安装

到 **[Releases](https://github.com/Chielax-dev/fengyue/releases/latest)** 下载适合你的那一个：

| 你用的是 | 下载 | 说明 |
| --- | --- | --- |
| **Windows**（推荐） | `Fengyue-Setup-x.y.z.exe` | 安装版。装好后自动铺到桌面图标下面，托盘里有设置 |
| Windows（不想安装） | `Fengyue-Portable-x.y.z.exe` | 便携版，双击就能用 |
| Lively Wallpaper / Wallpaper Engine | `Fengyue-Wallpaper-x.y.z.zip` | 壁纸包，见下方说明 |
| macOS（Apple 芯片 / Intel） | `Fengyue-x.y.z-mac-arm64.dmg` / `-mac-x64.dmg` | 首次打开请看[常见问题](#常见问题) |
| Linux | `Fengyue-x.y.z-linux-x86_64.AppImage` | `chmod +x` 后运行 |

不想装任何东西，也可以直接 **[在浏览器里玩](https://chielax-dev.github.io/fengyue/)**（按 F11 全屏）。

### 用壁纸软件加载

- **Lively Wallpaper**（Windows，免费）：点「+ 添加壁纸」，选 `Fengyue-Wallpaper-x.y.z.zip`，不用解压。想用鼠标划水、点击划船，在 Lively 设置 → 壁纸 → 「壁纸输入」里选 **鼠标**。
- **Wallpaper Engine**：把 zip 解压到 `steamapps/common/wallpaper_engine/projects/myprojects/一竿风月/`，在「已安装」里应用。

## 怎么玩

| 操作 | 会发生什么 |
| --- | --- |
| 鼠标划过水面 | 涟漪一层层荡开，落叶被拨开；慢慢停下，锦鲤会游过来 |
| 鼠标停在螃蟹旁边 | 它转过来冲你举起两只钳子 |
| 点击水面 | 渔翁收竿，摇桨划过去，到了再下竿（会绕开露出水面的石头） |
| 浮漂上冒出橙色「！」 | 有鱼咬钩，**马上点一下**提竿：鱼挂在竿梢，弹出渔获卡，再放回水里。慢了鱼就跑了 |
| 什么都不做 | 渔翁照样等鱼；很久没人动，他会自己换个钓位 |

> **桌面版的点击：** Windows 上直接点桌面空白处就行。macOS / Linux 的桌面收不到点击，请按 **Ctrl + Alt + F**（Mac 上 ⌘ + ⌥ + F）或双击托盘图标，打开「亲自垂钓」全屏窗口，Esc 返回桌面。

<img src="docs/catch.jpg" width="720" alt="渔获卡">

## 池子里有什么

<img src="docs/times.jpg" width="720" alt="清晨、白昼、黄昏、夜晚">

- **光影**：树冠缺口漏下的米白光斑（会被水面折射、跟着涟漪晃）、中央青绿的光晕、水底光纹、一束斜照的天光和光里的浮尘；光线跟着你电脑的时间从清晨走到夜里，夜里船灯和萤火亮起来。
- **水**：GPU 上实时解算的波动方程，每一滴水还会在之后几拍里再轻荡两次，所以涟漪是一圈套一圈往外推的。
- **鱼**：六种锦鲤（红白、大正三色、橙黄金、山吹黄金、乌鲤、银鳞小鱼）、一群小蝌蚪、贴着池底的泥鳅。钓到的鱼都会放生，渔获卡记着每种鱼的最好成绩。
- **小动物**：横着走的河蟹和红钳蟹、受惊向后一弹的小虾、冒泡的乌龟、田螺、会跳会蛙泳的青蛙、水黾、点水的蜻蜓。

<img src="docs/critters.jpg" width="360" alt="小动物图鉴">

## 设置

桌面版在**托盘图标右键菜单**里；Lively / Wallpaper Engine 在各自的「自定义」面板里。

| 项 | 说明 |
| --- | --- |
| 时辰 | 跟随时钟 / 清晨 / 白昼 / 黄昏 / 夜晚 / 昼夜流转（3 分钟一轮的演示） |
| 垂钓 | 咬钩时我来提竿 / 渔翁自己钓 / 不钓鱼 |
| 点击水面划船、久不操作时自己换钓位、渔获卡、时钟 | 开关 |
| 鼠标水波、锦鲤数量、落叶 | 多少、强弱 |
| 画质、帧率 | 觉得卡或者风扇响，就调到「省电」、20 帧 |
| 开机自启、暂停 | 桌面版独有；被全屏或最大化窗口挡住时会自动暂停 |

浏览器里也可以用网址参数：`?time=17.8&fishing=auto&clock=1&quality=high`。

## 常见问题

**Windows 提示「Windows 已保护你的电脑」？**
安装包没有花钱买代码签名证书，所以 SmartScreen 会拦一下。点「更多信息」→「仍要运行」即可。

**macOS 提示「无法打开，因为无法验证开发者」？**
同样是没有签名。在「应用程序」里**右键**点 Fengyue →「打开」→「打开」，以后就能正常双击了。若仍不行，在终端运行 `xattr -dr com.apple.quarantine /Applications/Fengyue.app`。

**桌面版画面没有铺到桌面上 / 盖住了图标？**
托盘菜单里点「重新铺到桌面」。还不行的话，用 Lively Wallpaper 加载壁纸包，效果一样。

**装过 3.0.0 / 3.0.1，升级到新版后出现了两个「一竿风月」？**  
从 3.0.2 起应用 ID 换了，系统会把新版当成另一个程序。在旧版托盘菜单里关掉「开机自启」并退出，再到「设置 → 应用」里卸载旧版（便携版直接删掉旧 exe）即可。

**很卡？**
画质调到「省电」，帧率调到 20；它需要一块支持 WebGL2 的显卡（近十年的电脑基本都行）。

## 自己动手

```bash
git clone https://github.com/Chielax-dev/fengyue.git
cd fengyue
npm install
npm start               # 运行桌面版
npm run preview         # 或者只在浏览器里预览：http://localhost:5173
npm run pack:wallpaper  # 打 Lively / Wallpaper Engine 壁纸包到 dist/
npm run dist:win        # 打 Windows 安装包（dist:mac / dist:linux 同理）
```

`web/` 是壁纸本体，纯静态网页、没有构建步骤，双击 `web/index.html` 就能打开。

| 目录 | 内容 |
| --- | --- |
| `web/js/pond.js` | 渲染与玩法：水波模拟、光照、水面合成、锦鲤、小动物、划船、垂钓 |
| `web/js/boat3d.js` | 程序生成的 3D 乌篷小舟、蓑笠翁、桨、睡莲花、石头、水草、芦苇 |
| `web/js/config.js` | 设置项，以及和 Lively / Wallpaper Engine / 桌面版的对接 |
| `web/assets/` | 素材原图；`npm run assets` 把它们打包进 `web/js/assets.js` |
| `art/` | 生成素材的 Python 脚本：池底、落叶、锦鲤、睡莲叶、小动物、船的俯视影子 |
| `tools/make_atlas.py` | 用 AI 生成的单张图片替换素材：自动抠纯色底、转正、拼成图集 |
| `electron/` | 桌面版：把网页铺到桌面图标之下、转发鼠标、托盘菜单 |
| `.github/workflows/` | 推送 `v*` 标签自动构建三个平台的安装包和壁纸包并发布；`main` 分支自动更新在线试玩页 |

### 换素材

所有图片都在 `web/assets/`，换图不用改代码，换完运行 `npm run assets`。叶子和锦鲤可以每样单独生成一张放进文件夹，再用

```bash
python3 tools/make_atlas.py leaves 我的叶子/
python3 tools/make_atlas.py koi    我的锦鲤/
npm run assets
```

自动拼成图集（白色的鱼请用绿色或品红纯色底生成）。重新生成程序化素材需要 `pip install numpy opencv-python scipy pillow`，然后运行 `art/` 下对应的脚本。

### 发布新版本

改好后把 `package.json` 里的版本号改掉，推到 `main`，然后任选一种：

- 在仓库的 **Actions → 发布 → Run workflow** 点一下（会按版本号自动打 `v<版本号>` 标签）；
- 或者推一个标签：`git tag v3.0.1 && git push origin v3.0.1`。

GitHub Actions 会自动构建 Windows / macOS / Linux 安装包和壁纸包，发到 Releases。

## 许可

[MIT](LICENSE)。画面里的所有素材都由本仓库里的脚本生成，可以随意使用。
