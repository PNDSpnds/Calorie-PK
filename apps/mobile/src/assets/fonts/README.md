# 热量PK 自托管字体（OFL · 离线 · 子集化）

本目录是 App 内置的全部字体，**不依赖任何在线字体服务**（无 Google Fonts / CDN 请求，离线可用、无 FOUT 网络抖动）。
共 **4 个 woff2**，合计 **3.23 MB**（3,384,832 字节），每个文件均 ≤ 1.5 MB。

| 文件 | 字重（CSS） | 大小 | 字形数 | 角色 | 来源（经子集化） |
|---|---|---|---|---|---|
| `LXGWWenKai-Regular.woff2` | 400 | 908 KB（929,868 B） | 4294 | 手写体 Regular：菜名 / 热量数字 / 便签 / 手写英文 | 霞鹜文楷 GB v1.530 Regular |
| `LXGWWenKai-Medium.woff2` | 500–700（600 命中 Medium，兼作 Bold 档） | 911 KB（932,672 B） | 4294 | 手写体 Medium：菜名强调 / 大号热量数字 | 霞鹜文楷 GB v1.530 Medium |
| `NotoSerifSC-Regular.woff2` | 400 | 732 KB（749,628 B） | 4456 | 衬线体 Regular：页面大标题 / 房间标题 / 日期 / 副标题 / 空态标题 | Noto Serif SC 变量字体（钉 `wght=400`） |
| `NotoSerifSC-Bold.woff2` | 500–800（700 命中 Bold） | 755 KB（772,664 B） | 4456 | 衬线体 Bold：页面标题 / 房间标题 / 空态标题 / 品牌字 | Noto Serif SC 变量字体（钉 `wght=700`） |

许可证原文：`LICENSE-LXGWWenKai.txt`（5,173 B）、`LICENSE-NotoSerifSC.txt`（4,350 B），均随字体一同分发（OFL 1.1 要求）。

> **为什么没有 Noto Sans SC（无衬线）？**
> 设计系统把无衬线留给正文，并用**系统字体栈**承载（`theme.css` 的 `--font-sans`：`system-ui, -apple-system, 'PingFang SC', 'HarmonyOS Sans SC', 'Noto Sans SC', 'Microsoft YaHei', 'Segoe UI', sans-serif`）。Android 系统自带思源黑体（Noto Sans CJK），iOS 用 PingFang SC，中文覆盖完整、渲染质量好；把 Noto Sans SC 也打进包会再多 1.5–2.5 MB 而观感提升有限，因此按「只保留 4 个 woff2」的约束**不打包无衬线**，正文/按钮/辅助信息全部走系统无衬线（`--font-sans`）。如后续确实要自托管无衬线，可按下文「扩展」一节用同一套脚本加 2 个文件（`build-fonts.mjs` 增加源字体即可）。
>
> 字体分工以 `apps/mobile/src/theme.css` 与提示词 §11.2 为准：**衬线**＝标题/房间标题/日期/空态；**手写**＝菜名/热量数字/便签；**无衬线**＝正文、按钮、辅助信息（系统栈）。用户昵称、菜名、便签等用户输入文字若超出子集（GB2312 一级之外）会自动回退到系统无衬线，不会豆腐块。

---

## 1. 来源、版本、许可

| 字体 | 上游 | 版本 / 文件 | 下载日期 | 许可 |
|---|---|---|---|---|
| 霞鹜文楷 GB（LXGW WenKai GB） | https://github.com/lxgw/LxgwWenkaiGB （release v1.530） | `LXGWWenKaiGB-Regular.ttf` 26,170,696 B；`LXGWWenKaiGB-Medium.ttf` 26,162,776 B（上游仅 Light / Regular / Medium / Mono，**无 Bold**，故用 Medium 作第二档） | 2026-12-16 | SIL OFL 1.1 + Reserved Font Name + [ADDITIONAL PERMISSION] |
| Noto Serif SC（思源宋体） | https://github.com/google/fonts/tree/main/ofl/notoserifsc | `NotoSerifSC[wght].ttf` 变量字体 25,125,512 B（子集时钉 `wght=400` / `wght=700`） | 2026-12-16 | SIL OFL 1.1 |

**许可要点（已核对原文，两个文件正文都是 SIL OFL 1.1）：**

- 霞鹜文楷 GB：`Copyright 2022-2026 LXGW ... with Reserved Font Name '霞鹜', '霞鶩', '落霞孤鹜', '落霞孤鶩' and 'LXGW'`，并带 **[ADDITIONAL PERMISSION]**：明确允许「为 Web 字体交付而做子集化 / 转换为 WOFF/WOFF2 的修改版本（Modified Versions）」继续使用保留字体名，前提是**不作为可安装桌面字体分发**。本项目只把子集 woff2 随 App 内置（属于 web font 交付、非桌面可安装字体），且未改字体源码，符合该附加许可；许可原文随包附带。
- Noto Serif SC：`Copyright 2012 Google Inc. All Rights Reserved.`，SIL OFL 1.1，无保留字体名。
- OFL 义务已履行：① 许可原文随字体分发（本目录两个 `LICENSE-*.txt`）；② 字体本身不单独售卖；③ 子集 woff2 仍受 OFL 1.1 约束（不得改用其他许可再分发）；④ 未使用保留字体名发布「修改后的字体软件」——内部 family 名保留原名，App 通过 `@font-face` 自定义 `font-family` 别名使用。
- 子集化脚本与源字体在仓库之外（`C:\oc-build\fontwork`），仓库只提交成品 woff2 + 许可 + 构建/校验脚本。

---

## 2. 字符集（4086 字）

由 `scripts/fonts/charset.mjs` 生成，`scripts/fonts/charset-report.json` 记录完整清单与来源：

| 组成 | 数量 | 说明 |
|---|---|---|
| GB2312 一级常用汉字 | **3755 / 3755**（全覆盖） | 遍历 GB2312 一级编码区（`0xB0–0xD7` 行）按 `gb2312` 解码得到，是日常用语/菜名/人名的绝对主体 |
| GB2312 二级汉字 | 77（按需收录） | 只收文案/扫描实际用到的二级字（`--full-gb2312` 可全收 3008 个，体积约 5.6 MB） |
| ASCII 可打印字符 | 95 | `0x20–0x7E`（英文、数字、标点） |
| 中文标点 / 符号 | 139 | `，。、；：？！“”‘’（）《》【】—…·～℃％` 等 + 常见符号（`£¥§©®°±²¶×÷→↑↓★☆♥♡✓` …） |
| 食物 / 人称常用字补充 | 6（其中 6 个不在 GB2312） | `垚 燚 犇 猋 羴 骉`；另内置 200+ 食物/食材/人名常用字字符串（`COMMON_EXTRAS`，如 藜荞莜薏苡、酸奶、鸡胸肉、三明治、猕猴桃、鲈鳕鲳鲫鲤鲑鲅、鑫淼焱垚、怡馨妍琪瑶萱…），其中 38 个已被 GB2312 覆盖 |
| 全仓文案扫描新增 | 42 | 扫描 `热量PK_APP_开发提示词.md`、`apps/mobile/src/**`、`apps/server/src/**`、`packages/**` 的文本文件（当前 88 个）里的全部非 ASCII 字符；只保留属于 GB2312 的汉字 + 标点 + 白名单符号，确保不把生僻/异常字符带进字体 |

- 最终 **期望字符 4086 个**；`\u4e00–\u9fff` 汉字合计 3874（3755 一级 + 77 二级 + 42 扫描/补充）；另有 159 个非 GB2312 的非 ASCII 字符（标点、全角、货币/数学/箭头/星形/心形等），全部收录。
- 扫描覆盖的 App 固定文案来源：`apps/mobile/src/theme.css`、`App.tsx`、`pages/**`、`components/**`、`lib/**`、`state/**`（当前界面源码已存在，扫描后**无新增字**——即现有一级字表 + 提示词已完全覆盖所有界面文案）；提示词 §10/§11/§14 的文案/示例/食物名/测试数据也在内。
- **未收录（可接受回退）**：`☺ ✔ ✕ ✖` 这 4 个装饰性符号（源字体本身无此字形或不在白名单）；若界面用到会回退到系统字体/符号字体，不会豆腐块。其余常用符号（`✓ ★ ☆ ♥ ♡ → ↑ ↓ ↔ …` 等）均已收录。
- 边界：**GB2312 一级之外的生僻字**（如人名/菜名中的二级外汉字）不在子集内，会回退到系统无衬线字体（`font-family` 栈的下一项），不会缺字框。若产品需要「任意人名/菜名都用衬线/手写体」，用 `--full-gb2312` 重建（覆盖 6763 字，约 5.6 MB）或把新增字加入 `--extra-file`。

### 扩展 / 新增文案字

- 界面文案新增后：直接重跑 `node scripts/fonts/build-fonts.mjs`（默认会自动重扫仓库文本，新增字自动进入子集；`apps/mobile/src/copy.ts` 落地后同样会被扫到，无需手工清单）。
- 临时补字：`node scripts/fonts/build-fonts.mjs --extra-file path/to/extra-chars.txt`（文件内所有汉字/标点并入；仍会过滤到 GB2312 + 白名单符号）。
- 收全二级：`node scripts/fonts/build-fonts.mjs --full-gb2312`（等价 `--l2`；约 5.6 MB，验证同样可用 `--full-gb2312`）。

---

## 3. 构建与校验（可重跑）

脚本在 `scripts/fonts/`（详见 `scripts/fonts/README.md`）。前置：Node 22（`C:\oc-build\node-v22.24.0-win-x64` 加入 PATH）、`C:\oc-build\fontwork` 里已 `npm i subset-font opentype.js wawoff2` 且 `src/` 有源字体（首次可 `--download` 自动拉取；镜像顺序 `ghfast.top → ghproxy.net → gh-proxy.com → 直连`）。**仓库内不提交源字体与 node_modules。**

```bash
# 1) 子集化（默认：GB2312 一级 + 食物/人名补充 + 全仓文案扫描）→ 写 assets/fonts/*.woff2 + 两许可 + scripts/fonts/charset-report.json
node scripts/fonts/build-fonts.mjs
#    可选：--full-gb2312（全收二级）｜--extra-file <file>｜--download（先拉源字体）｜--out/--src/--fontwork/--no-report/--report-file

# 2) 校验（wOF2 魔数 + wawoff2 解压 + opentype.js cmap 覆盖检查；--render 额外用 Edge headless 真渲染截图）
node scripts/fonts/verify-fonts.mjs
node scripts/fonts/verify-fonts.mjs --render C:/oc-build/fontwork/font-verify/font-verify.png
```

**校验方法与结果（2026-12-16，默认模式，全部通过）：**

1. **文件合法性**：4 文件均存在、魔数 `wOF2`；经 `wawoff2` 解压回 sfnt（1901/1869/1676/1676 KB）后由 `opentype.js` 解析出 4294 / 4294 / 4456 / 4456 个字形。
2. **字符覆盖（硬性）**：对 4086 个期望字符逐个查 cmap——4 个文件 `missingHard = []`（0 缺字），硬性要求为 ASCII + 所有 GB2312 字符 + 标点；关键文案「热量 / 鸡胸肉沙拉 / 卤牛肉 / 酸奶水果燕麦碗 / 绑定 / 解绑 / 历史 / 房间 / 今日 / 便签 / 减脂 / 热量PK / Good Day! / Keep Going!」全部命中（`missingKey = []`）；仅上文 4 个装饰符号软缺失。结果写入 `scripts/fonts/verify-report.json`。
3. **真渲染（Edge headless，本机 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）**：页面直接以 `@font-face` + 本地 HTTP 加载 4 个 woff2（URL 与 `theme.css` 声明一致），`document.fonts.load/check` 结果 **4/4 PASS**（400/600 LXGW WenKai、400/700 Noto Serif SC，`ALL 4/4 @font-face LOADED`）；截图 `C:\oc-build\fontwork\font-verify\font-verify.png`（1500×5200）目检：衬线标题/房间标题/日期、手写菜名/热量/`Good Day! :)`/`Keep Going!`、食物与姓名补充字、2600 字随机密排、全量非 GB2312 字符与符号、数字 `0123456789 1,240 kcal 180/1500 78%` 均正常，无豆腐块。HTML 源：`C:\oc-build\fontwork\font-verify\font-verify.html`。
4. **局限（如实说明）**：cmap 检查证明「字形存在」，不替代复杂排版 shaping 验证；中文无连字/复杂脚本，实际风险低，故再以 Edge 真渲染目检补足。`opentype.js` 解析时内部 family name 返回 null（不影响使用，`@font-face` 的 `font-family` 为自定义别名）。截图依赖本机 Edge，属可选的额外验证，CI/无浏览器环境可只跑 1+2。

---

## 4. 在 CSS 里使用

`apps/mobile/src/theme.css` 是唯一事实来源（当前声明如下；如改权重范围请同步本表）：

```css
/* 手写体：菜名 / 热量数字 / 便签 */
@font-face { font-family: 'LXGW WenKai'; src: url('./assets/fonts/LXGWWenKai-Regular.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; }
@font-face { font-family: 'LXGW WenKai'; src: url('./assets/fonts/LXGWWenKai-Medium.woff2')  format('woff2'); font-weight: 500 700; font-style: normal; font-display: swap; }
/* 衬线体：页面/房间标题、日期、空态标题 */
@font-face { font-family: 'Noto Serif SC'; src: url('./assets/fonts/NotoSerifSC-Regular.woff2') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; }
@font-face { font-family: 'Noto Serif SC'; src: url('./assets/fonts/NotoSerifSC-Bold.woff2')    format('woff2'); font-weight: 500 800; font-style: normal; font-display: swap; }
```

```css
:root {
  --font-sans: system-ui, -apple-system, 'PingFang SC', 'HarmonyOS Sans SC', 'Noto Sans SC', 'Microsoft YaHei', 'Segoe UI', sans-serif;
  --font-hand: 'LXGW WenKai', 'LXGW WenKai Lite', 'Kaiti SC', 'KaiTi', 'STKaiti', cursive;
  --font-serif: 'Noto Serif SC', 'Songti SC', 'STSong', 'SimSun', 'Times New Roman', serif;
}
/* 用法示例 */
.dish-name { font-family: var(--font-hand); font-weight: 600; }  /* → LXGWWenKai-Medium */
.page-title { font-family: var(--font-serif); font-weight: 700; } /* → NotoSerifSC-Bold */
.body-text { font-family: var(--font-sans); font-weight: 400; }   /* → 系统无衬线（未打包） */
```

**字体族名约定**：`'LXGW WenKai'`（手写体）、`'Noto Serif SC'`（衬线体）；无衬线不打包，走 `--font-sans` 系统栈。在 JS/Canvas 中引用时同样使用这两个族名（浏览器按 `document.fonts` 已注册的 `@font-face` 别名匹配）。

**字重语义**：手写体只有两档，`font-weight: 400` → Regular，`500–700`（含 600/700）→ Medium（上游无真 Bold，Medium 即最粗档）；**不要**在手写体上用 800/900。衬线体 `400` → Regular，`500–800`（含 600/700）→ Bold；`font-weight: 600` 的标题会命中 Bold。正文无衬线字重由系统字体提供。

**离线保证**：全部 `url()` 为相对路径 `./assets/fonts/*.woff2`，由 Vite 打包进 `dist/assets/`（Capacitor `webDir`），无外链；`font-display: swap` + 本地文件加载极快，无在线字体闪烁。

---

## 5. 相关文件

- 构建/校验脚本与说明：`scripts/fonts/`（`build-fonts.mjs`、`charset.mjs`、`verify-fonts.mjs`、`README.md`）
- 报告：`scripts/fonts/charset-report.json`（字符集与来源/规模）、`scripts/fonts/verify-report.json`（校验结果）
- 预览截图（仓库外）：`C:\oc-build\fontwork\font-verify\font-verify.png`
- 源字体、源许可、npm 依赖（仓库外）：`C:\oc-build\fontwork\{src,node_modules}`

## 6. 已知限制

- 仅覆盖 GB2312 一级（3755）+ 77 个二级字 + 扫描/补充字；二级之外的生僻字回退系统字体（不豆腐块，但字形风格会变）。
- 无衬线 Noto Sans SC 未打包（见开头说明）；如需全自托管，可在 `build-fonts.mjs` 加 Noto Sans SC 变量源（`ofl/notosanssc/NotoSansSC[wght].ttf`，约 17.8 MB 源，子集后 2 档约 1.5–2 MB）并同步 `theme.css`。
- 上游霞鹜文楷 GB 无 Bold，Medium 兼作粗档；需要更粗的手写体只能换上游（如其他手写字体）或合成加粗（不推荐）。
- 字体子集以「当前仓库文本」为准；若新增文案含 GB2312 外汉字，请重跑构建（自动扫描）或 `--extra-file`。
