# scripts/fonts — 自托管字体子集构建 / 校验工具

把上游 OFL 字体（霞鹜文楷 GB、Noto Serif SC）子集化为 **4 个 woff2**，输出到
`apps/mobile/src/assets/fonts/`，并做合法性 + 字形覆盖 + 真实浏览器渲染校验。
产物说明见 `apps/mobile/src/assets/fonts/README.md`。

> 设计原则：**可重跑、可复现、产物进仓库、源字体/依赖不进仓库**。
> 源字体与 npm 依赖放在 `C:\oc-build\fontwork`（可用 `--fontwork` 或环境变量 `FONTWORK_DIR` 改），
> 仓库只留脚本、成品 woff2、OFL 原文与两份报告。

## 文件

| 文件 | 作用 |
|---|---|
| `charset.mjs` | 字符集生成（build / verify 共用）：GB2312 一级/二级、ASCII、标点符号、食物/人名补充、仓库文案扫描、白名单过滤 |
| `build-fonts.mjs` | 构建：下载/检查源字体 → 生成字符集 → `subset-font` 子集化 → 写 4 个 woff2 + 复制许可 + 写 `charset-report.json` |
| `verify-fonts.mjs` | 校验：wOF2 魔数 → `wawoff2` 解压 → `opentype.js` cmap 逐字覆盖检查 → 关键文案 → 写 `verify-report.json`；`--render` 额外用 Edge headless 真渲染截图 |
| `preview-decor.mjs` | （素材验收用，非字体）把 `apps/mobile/src/assets/decor/*.svg` 用 Edge headless 渲染成对照图，验证内联 `<svg>` 与 `<img src="data:…">` 两种用法 |
| `charset-report.json` | 最近一次构建的字符集报告：字符总数、分类计数、扫描文件、来源统计、新增字、完整字符列表、sha256 |
| `verify-report.json` | 最近一次校验报告：逐文件大小/魔数/解压后大小/字形数/缺字/关键文案命中、合计字节、结论 |

## 一次性环境准备（仓库外，不入库）

```powershell
# Node 22（本机）：C:\oc-build\node-v22.24.0-win-x64 加入 PATH；注意用 npm.cmd（PowerShell 执行策略禁止 npm.ps1）
$env:Path = 'C:\oc-build\node-v22.24.0-win-x64;' + $env:Path
New-Item -ItemType Directory -Force C:\oc-build\fontwork\src | Out-Null
cd C:\oc-build\fontwork
npm.cmd init -y
npm.cmd i subset-font opentype.js wawoff2     # subset-font 2.10.0（harfbuzzjs / fontverter / wawoff2）；opentype.js 2.0.2；wawoff2 2.0.1
```

- `subset-font`：纯 JS/WASM（harfbuzzjs），**无需编译**，支持 `variations: { wght: 400 }` 对变量字体实例化（用于 Noto Serif SC 两档），输出 woff2。
- `opentype.js` + `wawoff2`：仅校验用（解压 woff2、读 cmap）。
- 源字体（首次可由 `--download` 自动拉取，也可手动放到 `C:\oc-build\fontwork\src\`）：

| 源文件 | 上游 URL | 大小 |
|---|---|---|
| `LXGWWenKaiGB-Regular.ttf` | `https://github.com/lxgw/LxgwWenkaiGB/releases/download/v1.530/LXGWWenKaiGB-Regular.ttf` | 26,170,696 B |
| `LXGWWenKaiGB-Medium.ttf` | `https://github.com/lxgw/LxgwWenkaiGB/releases/download/v1.530/LXGWWenKaiGB-Medium.ttf` | 26,162,776 B |
| `NotoSerifSC-VF.ttf` | `https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/NotoSerifSC%5Bwght%5D.ttf` | 25,125,512 B |
| `LICENSE-LXGWWenKai.txt` | `https://raw.githubusercontent.com/lxgw/LxgwWenkaiGB/main/OFL.txt` | 5,173 B |
| `LICENSE-NotoSerifSC.txt` | `https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/OFL.txt` | 4,350 B |

- `--download` 拉取顺序：`ghfast.top` → `ghproxy.net` → `gh-proxy.com` → 直连（`MIRRORS`，可自行增删）。2026-12-16 实测：直连 raw.githubusercontent / github.com 不稳；**ghfast.top 对 25MB 大文件最快最稳**，ghproxy.net 对 LXGW release 可用但对 NotoSerifSC 会卡住（已改 ghfast）。许可文件缺失时回退 `src/` 里已有同名文件。
- 本机 Edge（可选，渲染校验用）：`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`（`--edge` 可指定）。

## 构建 `build-fonts.mjs`

在**仓库根目录**执行（脚本用 `import.meta.url` 定位仓库根，不依赖当前目录，但按约定在根目录跑）：

```powershell
node scripts/fonts/build-fonts.mjs                 # 默认：GB2312 一级 + 食物/人名补充 + 全仓文案扫描 ≈ 3.23 MB
node scripts/fonts/build-fonts.mjs --full-gb2312   # 另收 GB2312 二级（共 6763 字）≈ 5.6 MB（当前未采用，备用）
node scripts/fonts/build-fonts.mjs --extra-file extra-chars.txt   # 增量补字：额外文件里的所有汉字/标点（可多次传）
node scripts/fonts/build-fonts.mjs --download      # 源字体缺失时自动下载
```

| 参数 | 说明 |
|---|---|
| `--l1` / `--l1-only` | 默认：只收 GB2312 一级（3755） |
| `--l2` / `--full-gb2312` | 加收 GB2312 二级（3008）；与 `verify-fonts.mjs --full-gb2312` 配对 |
| `--extra-file <path>` | 额外字符文件（UTF-8 文本，文件内所有非 ASCII 字符及 ASCII 可打印字符并入；仍过滤到 GB2312 + 符号白名单） |
| `--download` | 自动下载缺失的源字体/许可 |
| `--out <dir>` | 输出目录，默认 `apps/mobile/src/assets/fonts` |
| `--src <dir>` | 源字体目录，默认 `<fontwork>/src` |
| `--fontwork <dir>` | 工作目录，默认 `C:/oc-build/fontwork`（或 `FONTWORK_DIR`） |
| `--report-file <path>` | 字符集报告路径，默认 `scripts/fonts/charset-report.json` |
| `--no-report` | 不写报告 |

**流程**：① `buildCharset()` 生成有序字符集（ASCII → GB2312 一级 → 二级 → 标点符号 → 补充/扫描新增）→ 报告；② 对 4 个目标分别 `subsetFont(sourceBuffer, text, { targetFormat: 'woff2', variations })`；③ 复制两份 OFL 原文；④ 打印字符统计、GB2312 外字符、扫描来源 Top、各文件大小与耗时、合计。
**幂等**：同一源字体 + 同一字符集 → 相同产物；改文案后重跑即可增量纳入。
**源字体保留**：`src/` 中源字体不写入仓库；`assets/fonts/` 只保留 4 个 woff2 + 2 个 LICENSE + README。

## 字符集 `charset.mjs`

- **GB2312 一级**：`0xB0–0xD7` 行，`0xD7` 行只取到 `0xF9`（`0xD7FA–0xD7FE` 是 GBK 扩展，排除），Node `TextDecoder('gbk')` 解码 → **3755 字**（校验 `gb2312Level1().length === 3755`）。
- **GB2312 二级**：`0xD8–0xF7` 行 → 3008 字（仅 `--full-gb2312` 收录）。
- **ASCII**：`0x20–0x7E` 95 个。
- **`BASE_SYMBOLS`**：中文标点 + 通用符号（139 个，含 `，。、；：？！“”‘’（）《》【】—…·～℃％`、`£¥§©®°±²¶·×÷`、`→↑↓↔−≈≠≤≥`、几何图形、`★☆♥♡✓` 等）。
- **`COMMON_EXTRAS`**：食物/食材/人名常用字串（藜荞莜薏苡、酸奶、鸡胸肉、三明治、猕猴桃、鲈鳕鲳鲫鲤鲑鲅、鑫淼焱垚、怡馨妍琪瑶萱…），过滤后实际新增 6 个（`垚 燚 犇 猋 羴 骉`）。
- **`scanRepoChars()`**：扫描 `热量PK_APP_开发提示词.md` + `apps/mobile`（`src/**` 的 ts/tsx/js/jsx/html/json/css，排除 assets/node_modules/dist/android）+ `apps/server`（src、config、seed 等）+ `packages`（排除 node_modules/dist/coverage）；取全部非 ASCII 字符，只保留 GB2312 汉字 + 白名单符号。当前扫描 88 个文件，新增 42 字（以提示词 §10/§11/§14 文案为主；`apps/mobile/src/pages`、`components`、`theme.css` 全部覆盖且无新增）。
- **过滤**：只允许 GB2312 汉字、ASCII、`BASE_SYMBOLS`、白名单内的非 GB 符号（`£¥§©®°±²¶·×÷‐‑‒–—‘’“”†‡•…‧‰′″‹›※℃™←↑↓↔−≈≠≤≥■□▲△▼▽◆◇○◎●★☆☺♡♥✓✔✕✖、。〈〉《》「」『』【】〔〕〖〗` 等）；emoji / 控制字符 / 变体选择符一律不进子集。
- 默认模式：**4086 字**（一级 3755 + 二级 77 + ASCII 95 + 符号 139 + 补充/扫描 48）。完整清单与 sha256 见 `charset-report.json`。
- 文案来源若新增 GB2312 之外汉字（或想扩充食物/人名表），改 `COMMON_EXTRAS` 或 `--extra-file`、或 `--full-gb2312` 后重建。

## 校验 `verify-fonts.mjs`

```powershell
node scripts/fonts/verify-fonts.mjs                              # 默认一级模式：魔数 + 解压 + 覆盖 + 关键文案
node scripts/fonts/verify-fonts.mjs --render C:/oc-build/fontwork/font-verify/font-verify.png   # 另加 Edge 真渲染截图
node scripts/fonts/verify-fonts.mjs --full-gb2312                # 与 --full-gb2312 构建配对
```

| 参数 | 说明 |
|---|---|
| `--l1` / `--l2` / `--full-gb2312` | 期望字符集模式（默认一级） |
| `--extra-file <path>` | 与构建一致地追加字符 |
| `--render <png>` | 额外渲染：起本地 HTTP 服务挂载真实 woff2 → Edge headless 打开测试页 → 截图；HTML 与 PNG 同目录 |
| `--edge <path>` | 指定浏览器可执行文件（默认自动找 Edge/Chrome） |
| `--out <dir>` / `--fontwork <dir>` / `--report-file <path>` | 同构建脚本 |

**校验原理（如实说明）：**

1. 读前 4 字节必须为 `wOF2`；`wawoff2.decompress()` 解回 SFNT；`opentype.js.parse()` 读 cmap，对期望字符逐个 `charToGlyphIndex()`，为 0 即缺字（`missingHard` / `missingSoft` / `missingKey`）。
2. **硬性**：ASCII + GB2312 字符 + CJK 标点/全角 + 关键文案（`KEY_WORDS`：热量、鸡胸肉沙拉、卤牛肉、酸奶水果燕麦碗、绑定、解绑、历史、房间、今日、便签、减脂、热量PK、Good Day!、Keep Going!）缺一即失败；**软性**：装饰符号（`☺✔✕✖`）缺了只警告。
3. `--render`：测试页直接 `@font-face` 引用与 `theme.css` 相同路径的 woff2，通过本地 HTTP 加载；页面内 `document.fonts.load()` / `document.fonts.check()` 输出每个 face 是否加载（本机结果 `ALL 4/4 @font-face LOADED`），并在标题/手写/符号/补充字/2600 字密排/全量非 GB 字符等区块实际渲染，供人工目检；截图后自动退出。
4. **局限**：① cmap 检查只证明「字形存在」，不验证复杂的 OpenType shaping（中文无连字/复杂脚本，风险低，故补 Edge 真渲染目检）；② `opentype.js` 解析的内部 family name 返回 null（`internalFamily: null`），不影响 `@font-face` 自定义族名使用；③ Edge 截图依赖本机浏览器，无浏览器环境可只跑 1+2。
5. 本机已验证结果（2026-12-16）：4/4 PASS；期望 4086 字全硬性覆盖、关键文案全命中、仅 4 个装饰符号软缺失；文件 908/911/732/755 KB，合计 3.23 MB；截图 `C:\oc-build\fontwork\font-verify\font-verify.png`（1500×5200）。

## 装饰素材预览 `preview-decor.mjs`

```powershell
node scripts/fonts/preview-decor.mjs [--out C:/oc-build/fontwork/decor-preview] [--edge PATH]
```

把 `apps/mobile/src/assets/decor/*.svg` 渲染到三种底色（纸面 `#F6F5F1` / 奶油 `#FAF3E9` / 深色 `#3E423B`），每图同时用**内联 `<svg>`** 与 **`<img src="data:image/svg+xml;base64,…">`** 两种方式渲染，并展示手写英文实际摆放宽度（200/248/300px、220px）和 16–40px 小尺寸。输出 `decor-preview.png`（2800×5720）+ `decor-preview.html`。无 npm 依赖，只需本机 Edge。**注意**：decor SVG 全部使用固定内联配色（不依赖 `currentColor`），所以 `<img>` 和 CSS `mask` 之外的内联用法都能正确着色；若在 CSS 里用 `mask`/`background` 方式则颜色由 CSS 决定，需自行验证。

## 常见问题

| 现象 | 处理 |
|---|---|
| `缺少源字体` | 加 `--download`；或手动把上表源字体放进 `C:\oc-build\fontwork\src\` |
| 下载卡住/失败 | 镜像抖動：`ghfast.top` 优先；ghproxy.net 对 25MB 文件易断；`MIRRORS` 可增删；下载完核对文件大小（上表） |
| `Cannot find module 'subset-font'` | 在 `C:\oc-build\fontwork` 执行 `npm.cmd i subset-font opentype.js wawoff2`；脚本从 `<fontwork>/node_modules` require |
| PowerShell 执行 `npm` 报「禁止运行脚本」 | 用 `npm.cmd`（或 `Set-ExecutionPolicy -Scope Process Bypass`） |
| 中文路径 / 空格 | 脚本只用相对仓库根 + `C:\oc-build\fontwork`，不写临时文件到仓库；若自行改路径注意引号 |
| `--render` 卡住/无截图 | 确认 Edge 路径（`--edge`）；Edge 用户数据目录用独立临时目录，不影响正在运行的浏览器；`--headless=new` 在本机不稳，脚本用 `--headless` |
| 新增文案缺字 | 重跑 `build-fonts.mjs`（自动重扫）；仍缺则 `--extra-file` 或 `--full-gb2312` |
| 只想看字符集不改字体 | 读 `charset-report.json`，或 `node -e "import('./scripts/fonts/charset.mjs').then(m=>console.log(m.buildCharset().text.length))"` |

## 复现步骤（从零）

```powershell
$env:Path = 'C:\oc-build\node-v22.24.0-win-x64;' + $env:Path
cd C:\Users\demo\Desktop\code\双人每日热量减肥app
# 1) 环境：C:\oc-build\fontwork 下 npm i subset-font opentype.js wawoff2
# 2) 拉源字体（25MB 级，镜像见上；也可手动放到 fontwork\src）
# 3) 构建 + 校验 + 真渲染
node scripts/fonts/build-fonts.mjs
node scripts/fonts/verify-fonts.mjs --render C:/oc-build/fontwork/font-verify/font-verify.png
# 4) 产物：apps/mobile/src/assets/fonts/{4 woff2, 2 LICENSE, README.md} + scripts/fonts/{charset,verify}-report.json
```
