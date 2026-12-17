# App 图标（`apps/mobile/src/assets/icon/`）

> 源图：`app-icon-source.webp`（820×820）——**用户指定，不可重新设计**（奶油→蜜桃渐变底 + 鼠尾草绿火焰/叶片轮廓 + 橙色双向箭头）。
> 本目录所有位图/XML 均由 `build-icons.py` 从该源图**程序化生成**，没有手改像素。

## 1. 交付清单

| 文件 | 尺寸 / 模式 | 大小 | 用途 |
|---|---|---|---|
| `app-icon-1024.png` | 1024×1024 RGB(sRGB) | 208.6 KB | 主图标高清版：应用商店 / 文档 / PWA manifest 512/1024 档 |
| `app-icon-512.png` | 512×512 RGB | 91.2 KB | PWA / 启动页 / 关于页 / 分享图 |
| `app-icon-192.png` | 192×192 RGB | 27.8 KB | PWA manifest 192 档 / 通知小图 |
| `logo.png` | 512×512 RGBA（圆角矩形裁切，圆角半径 22.5%，圆角外透明） | 111.4 KB | 登录页品牌 / 加载页 / 空态装饰（可放在任意底色上） |
| `android/mipmap-mdpi/ic_launcher.png` | 48×48 RGB | 3.4 KB | Android legacy 方形图标（mdpi） |
| `android/mipmap-mdpi/ic_launcher_round.png` | 48×48 RGBA（圆形裁剪，圆外透明） | 4.6 KB | Android legacy 圆形图标（mdpi） |
| `android/mipmap-hdpi/ic_launcher.png` / `_round.png` | 72×72 | 6.5 / 8.3 KB | 同上去 hdpi 档 |
| `android/mipmap-xhdpi/ic_launcher.png` / `_round.png` | 96×96 | 10.2 / 12.9 KB | 同上 xhdpi 档 |
| `android/mipmap-xxhdpi/ic_launcher.png` / `_round.png` | 144×144 | 18.7 / 23.1 KB | 同上 xxhdpi 档 |
| `android/mipmap-xxxhdpi/ic_launcher.png` / `_round.png` | 192×192 | 27.8 / 33.9 KB | 同上 xxxhdpi 档 |
| `android/drawable/ic_launcher_foreground.png` | 432×432 RGB | 44.8 KB | **自适应图标前景层**（整图 full-bleed，详见 §2） |
| `android/values/ic_launcher_background.xml` | XML | 0.1 KB | `<color name="ic_launcher_background">#FEF1E1</color>` |
| `android/mipmap-anydpi-v26/ic_launcher.xml` | XML | 0.3 KB | `<adaptive-icon>`：`@color/ic_launcher_background` + `@drawable/ic_launcher_foreground` |
| `android/mipmap-anydpi-v26/ic_launcher_round.xml` | XML | 0.3 KB | 同上（圆形启动器请求走这里；内容与 `ic_launcher.xml` 相同） |
| `build-icons.py` | 脚本 | 14.0 KB | 可重跑生成全部产物 + 预览图（已提交，见 §4） |
| `app-icon-source.webp` | 820×820 WebP | 21.4 KB | 用户给定源图（不改、不覆盖） |

## 2. 生成方式与自适应图标方案

`build-icons.py`（Python 3.12 + Pillow + numpy，无网络依赖）流程：

1. **背景拟合**：对源图暖色背景做 2 阶多项式拟合（残差均值 1.10/255），得到全覆盖的奶油→蜜桃渐变底；在图形处用该拟合值补齐背景。
2. **图形抠取**：按「到背景色的距离」做 alpha ramp（`0.10–0.32`），并从抗锯齿边缘反解混色，得到干净的火焰+箭头图案（bbox `(152, 68)–(647, 720)`，495×652）。已验证 820px 原尺寸下无白边/光晕（`foreground-zoom` 预览）。
3. **各尺寸输出**：`app-icon-*.png` 与 legacy `ic_launcher.png` 由源图直接 LANCZOS 重采样（方形满幅）；`ic_launcher_round.png` 用 4× 超采样圆形遮罩裁切（边缘抗锯齿、圆外 alpha=0）；`logo.png` 用同样方式做 512 圆角矩形（22.5% 圆角）。
4. **自适应前景（`drawable/ic_launcher_foreground.png`，432×432）**：**采用「整图 full-bleed」方案**——用拟合背景铺满 432×432，再把抠出的火焰图案按高度 **260px**（≤ 66dp 安全圆直径 264px，上下各留 2px 呼吸）居中放到画布中心 `(0.5, 0.5)`。这样无论启动器用圆、方、超椭圆还是圆角矩形遮罩，图形都完整落在可见区且背景渐变无接缝；与 legacy 图标观感一致。
   - 备选「透明背景 + 放大前景」方案没有采用：透明前景在多数 Android 12+ 启动器里要做额外主题/单色适配，且渐变底会丢失、与 1024/512 图标不统一；整图方案在已测的 circle / squircle / rounded-square 三种遮罩下均完整（预览见 §5）。
5. **背景色**：取源图中心背景采样 `#FEF1E1`（`values/ic_launcher_background.xml`）。它与自适应前景四角/中心的渐变同源，遮罩边缘不会出现色差。
6. **XML**：`mipmap-anydpi-v26/ic_launcher.xml` / `ic_launcher_round.xml`：
   ```xml
   <adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
       <background android:drawable="@color/ic_launcher_background" />
       <foreground android:drawable="@drawable/ic_launcher_foreground" />
   </adaptive-icon>
   ```

## 3. 复制到 Android 工程（staging → `res/`）

`android/` 目录是 **staging**，结构与 `apps/mobile/android/app/src/main/res/` 一一对应：

| staging（`apps/mobile/src/assets/icon/android/`） | 目标（`apps/mobile/android/app/src/main/res/`） |
|---|---|
| `mipmap-mdpi/ic_launcher.png`、`ic_launcher_round.png` | `mipmap-mdpi/` 同名 |
| `mipmap-hdpi/…`、`mipmap-xhdpi/…`、`mipmap-xxhdpi/…`、`mipmap-xxxhdpi/…` | 各自目录同名 |
| `drawable/ic_launcher_foreground.png` | `drawable/ic_launcher_foreground.png` |
| `values/ic_launcher_background.xml` | `values/ic_launcher_background.xml` |
| `mipmap-anydpi-v26/ic_launcher.xml`、`ic_launcher_round.xml` | `mipmap-anydpi-v26/` 同名（覆盖 Capacitor 模板生成的同名 XML） |

复制命令（仓库根目录执行，二选一）：

```powershell
# PowerShell（推荐 robocopy：合并目录、覆盖同名；退出码 0–7 都算成功）
robocopy "apps\mobile\src\assets\icon\android" "apps\mobile\android\app\src\main\res" /E /NFL /NDL /NJH /NJS
```
```bash
# Git Bash / Linux
cp -r apps/mobile/src/assets/icon/android/. apps/mobile/android/app/src/main/res/
```

注意事项：
- `values/ic_launcher_background.xml` 是独立资源文件；若工程已有 `values/colors.xml`，也可把 `<color name="ic_launcher_background">#FEF1E1</color>` 合并进去，但**不要两处重复定义同名资源**。
- 若工程模板自带 `res/mipmap-anydpi-v26/ic_launcher.xml` / `ic_launcher_round.xml`（Capacitor 默认会生成），复制后以本目录的版本为准（它引用 `@drawable/ic_launcher_foreground` + `@color/ic_launcher_background`）；模板若还带 `mipmap-*/ic_launcher_foreground.png` 旧文件，可保留（未被引用）或删除。
- `android/mipmap-*/ic_launcher*.png` 是 legacy 兜底（Android 7.x 或个别启动器）；Android 8+（API 26+）默认走 `mipmap-anydpi-v26` 自适应图标，`roundIcon` 也指向 `ic_launcher_round`（adaptive XML 已映射）。
- 图标不含透明圆角外的白色/黑色描边；`logo.png` 圆角外透明，适合直接放登录页。

## 4. 重新生成

```powershell
$py = 'C:\Users\demo\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'
& $py 'apps/mobile/src/assets/icon/build-icons.py' --preview 'C:/oc-build/fontwork/icon-preview'
```
- 脚本从 `app-icon-source.webp` 读取源图，输出全部 PNG/XML 到本目录；`--preview DIR` 额外输出 `icon-preview.png`（多尺寸对照 + 圆形/超椭圆/圆角遮罩模拟 + 深色底检查）、`crop-masks.png`、`foreground-zoom.png`。
- 依赖：Pillow + numpy（随 DSH Python 运行时提供），无网络、无 npm 依赖；重复运行结果一致（未用随机数）。
- 源图替换后重跑即可（脚本自适应任意 820×820 同类构图；若构图差异很大，需调整 `BG_MIN`/alpha ramp 常量）。

## 5. 已做校验

- 全部 PNG 由 Pillow 打开核对尺寸/色彩模式/大小（见 §1 清单）；`logo.png`/`ic_launcher_round.png` 为 RGBA、圆角外 alpha=0。
- 自适应遮罩目检（`C:\oc-build\fontwork\icon-preview\icon-preview.png`、`crop-masks.png`、`foreground-zoom.png`）：circle / squircle / rounded-square 三种遮罩下火焰+箭头完整、居中、无裁切；深色底上无白边/光晕；小尺寸 48/72/96 可辨。
- 图标基于用户指定源图生成（无重绘），源图未修改。
