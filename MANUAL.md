# 热量PK — 双人每日热量记录与 PK

> 📖 本文件是项目的**详细手册**（原 README，覆盖本地开发、环境变量、AI 配置、部署/内网穿透、排障 FAQ、已知限制等）。想先看项目介绍与界面预览请回到 [README.md](./README.md)。
>
> 🌍 **公开版说明**：本仓库为脱敏公开版——个人域名 / 联系方式 / 测试账号 / 设备信息已替换为占位符；`.env`、`data/`、`artifacts/`、`交付/`、`docs/evidence/device/`、`references/` 与内部打包脚本未随包发布。

两个人每天拍一张/写一句话，记下自己吃了什么；各自看到今天吃了多少大卡，也能在「房间」里和多位饭搭子对比当天热量，互相鼓励坚持下去。

> 设计原则（也是边界）：**只记录、只对比** —— 不给每日热量预算/目标，不做营养评分/健康建议，不把热量和体重目标联动，不判胜负、不排名、不做惩罚玩法。体重目标只是 BMI 22 的参考值，不构成医疗或饮食建议。

- 移动端：React 19（19.2.0）+ Vite 6 + TypeScript + Capacitor 6（Android 优先；浏览器可直接预览/E2E）
- 服务端：Node 22 + Fastify 5 + 内置 `node:sqlite`（SQLite）+ Sharp + 可配置 AI 适配层（Mock / OpenAI 兼容）
- 仓库：pnpm workspace（`apps/mobile`、`apps/server`、`packages/shared`）

规范来源：`热量PK_APP_开发提示词.md`（产品/视觉/验收）；实现契约：`docs/API.md`、`docs/MOBILE_UI_CONTRACT.md`、`docs/DECISIONS.md`、`docs/evidence/`（截图与对比度报告）；交付记录见 [`DELIVERY.md`](./DELIVERY.md)；**干净交付三件套**（`交付/`）为内部交付物，未随公开仓库发布。

> **本机自用（Windows，最省事）**：双击仓库根的 **`启动后端.cmd`** 一键启动后端（首次会进配置向导）；要接真实 AI 时双击 **`配置AI.cmd`** 选服务商、填 API Key 与模型；启动器会打印手机连接方式（USB 自动 `adb reverse` / 同一 Wi-Fi 局域网 IP）。**原生 App 默认服务器地址为 `http://127.0.0.1:13579`**（USB + `adb reverse` 即用）；按用户反馈，App 内已取消服务器地址设置入口，如需公网域名/其他地址请用 `VITE_DEFAULT_SERVER` 在构建时覆盖（见 §9/§7.4）。详见 **§4.0**。

---

## 1. 功能一览

| 页面 / 能力 | 说明 |
| --- | --- |
| 注册 / 登录 | 仅用户名 + 密码（无手机号/验证码/第三方登录）；服务器地址入口已移除（原生默认 `http://127.0.0.1:13579`，见 §9） |
| 首次建档 | 身高、初始体重、昵称、头像（不可跳过）；自动生成体重目标（BMI 22 参考） |
| 主页 | 当天食物卡片（照片卡 / 文字便签卡）**最短列优先**两列瀑布流（文字/体重在左、照片在右，同高取左）；**今日体重卡在卡片流第一张**（含「更新」入口，仅今天显示，点开体重弹层）；**日期标题可点开月历选日**；拍照添加（立刻上传识别）、文字添加（一句话估算）；待同步/失败卡重试；今日记录可查看依据、修正菜名/热量、删除；历史日期只读；FAB 仅今天显示 |
| 日期选择 | 主页/房间顶部日期标题为按钮，点开月历弹层（周一起、翻月、未来日期禁用、今天/选中标记、回到今天）；左右箭头保留；选日即切换，历史日期只读 |
| 房间 | **多饭搭子**：6 位连接码可同时添加多位饭搭子（同码可复用，输入/预览/确认）；已配对后**纵向排列**多张全宽 PK 对比卡（我的热量 vs 对方热量 + 抖音式对比条），点卡片进入**全屏对比详情**（双方今日/当天热量、对比条、两侧食物**两列纵向行**（完整菜名+热量，不再用 4 格+`+N`）、今日空侧「去记录」、解除单个饭搭子）；历史只读对比（按已配对房间过滤）；「添加饭搭子」弹层含我的连接码/复制/刷新与输入区；不轮询，回前台/手动刷新更新。对比条分割点/圆钮按 `自己 ÷ (自己 + 对方)` 偏移（相等或 0:0 居中，无胜负/平局文案） |
| 我的 | 昵称/头像、参考体重目标卡片与进度、体重录入入口；隐私说明、关于、退出登录（不提供服务器地址修改） |
| 体重 | 今日体重录入/更新（每天一条）、当前体重、参考目标与状态、进度条、历史记录入口；历史只读分页，无编辑/删除 |
| 隐私说明 / 关于 | 数据与照片如何存储、AI 处理说明、不采集项、管理员联系方式（`ADMIN_CONTACT`）；版本号 |

页面路由（HashRouter）：`/login`、`/register`、`/onboarding`、`/home`、`/room`、`/me`、`/me/weight`、`/me/weight-history`、`/me/profile`、`/me/settings`、`/me/privacy`、`/me/about`。

交互统一：底部导航仅在三个一级页（主页/房间/我的）由壳层渲染；输入聚焦（键盘弹出）时自动隐藏；页面切换（前进/返回/Tab）、底部弹层、全屏详情、月历开合均有统一轻量转场与退出动画（`transform/opacity`，遵循 `prefers-reduced-motion`）。

## 2. 仓库结构

```text
.
├─ apps/
│  ├─ mobile/                 # React + Vite + Capacitor Android 应用
│  │  ├─ src/pages/           # 12 个页面（auth / home / room / me / weight 等）
│  │  ├─ src/components/      # TopBar、DateBar、TabBar、Sheet、Toast、Avatar、ServerPanel…
│  │  ├─ src/lib/             # api、localStore（本机原图/pending）、image、capture、media、errors…
│  │  ├─ src/styles/          # 各页面样式（tokens 在 src/theme.css）
│  │  ├─ src/assets/          # 图标、头像、装饰、字体（手写/衬线）
│  │  └─ android/             # Capacitor Android 工程（已生成；可在 Android Studio 打开）
│  └─ server/                 # Fastify + node:sqlite 服务端
│     ├─ src/                 # app / routes / services / ai / db / media / lib
│     ├─ migrations/001_init.sql
│     ├─ config/prompts/      # 照片/文字识别提示词（可通过 PROMPT_DIR 覆盖）
│     └─ Dockerfile
├─ packages/shared/           # 目标体重/进度、校验、日期、PK 比例、连接码等共享纯函数（前后端共用）
├─ e2e/                       # Playwright E2E（6 个场景文件 + 辅助脚本；06 为 360×640 视觉规格）
├─ scripts/
│  ├─ start-backend.mjs       # 一键启动器本体（跨平台 Node：配置向导/自动构建/端口复用/防火墙/adb reverse/连接面板）
│  ├─ build-portable.mjs      # 生成便携后端包（自带 Node 22 + 生产依赖 + .env/data → artifacts/deploy/*.zip）
│  ├─ fixtures/               # 6 张示例照片（版权安全的自制图/生成图）+ 构建脚本 + README
│  ├─ backup.sh / restore.sh  # 数据备份/恢复（SQLite 一致性快照 + uploads）
│  ├─ delete-user.mjs         # 管理员删除账号及全部服务端数据（V1 无自助注销）
│  ├─ contrast-check.mjs      # 对比度审计（读取 theme.css tokens，输出 docs/evidence/contrast-report.md）
│  ├─ fonts/ icon/            # 字体子集化、图标生成脚本
├─ docs/                      # API.md、DECISIONS.md、MOBILE_UI_CONTRACT.md、evidence/（截图+对比度报告）
├─ artifacts/apk/             # 构建产物（APK），未随公开仓库发布
├─ references/                # 设计与图标参考原稿（内部参考稿，未随公开仓库发布）
├─ 启动后端.cmd / 配置AI.cmd   # Windows 双击入口：一键启动后端 / 打开 AI 配置向导（调用 scripts/start-backend.mjs）
├─ .env.example               # 服务端配置模板（生产/Docker）；本机 `.env` 由一键启动器自动生成（已 gitignore）
├─ docker-compose.yml         # 单实例部署（Caddy/Nginx 反代 HTTPS 见 §7）
└─ DELIVERY.md                # 实际验证记录、E2E 结果、已知限制
```

## 3. 环境要求

| 用途 | 要求 |
| --- | --- |
| 通用 | Node **22 LTS**（服务端使用内置 `node:sqlite`；不建议 Node 20 以下或非 LTS 新版本）、pnpm 9（`corepack enable` 或 `npm i -g pnpm@9`） |
| 服务端 / 浏览器 E2E | 无需 Docker、无需数据库服务；E2E 默认使用本机 **Microsoft Edge**（`channel: msedge`），无 Edge 时设置 `PLAYWRIGHT_CHANNEL=chromium` |
| 构建 Android APK | JDK 17、Android SDK（Platform 34、Build-Tools 34.0.0、Platform-Tools），`ANDROID_HOME` 指向 SDK；Gradle 8.2.1（wrapper 会自行下载，或使用本机缓存） |

> 本次实际验证环境：Windows 11；Node v22.24.0（系统另有 v26.13.1，因原生模块兼容问题改用 22）、pnpm 9.15.9、JDK 17、Android SDK 34（`C:\oc-build\...`）；**未安装 Docker**，因此 Docker 镜像/Compose 未实测（见 §7 与 DELIVERY）。Windows 上请通过 `pnpm.cmd` 调用（`pnpm.ps1` 可能被执行策略拦截）。

## 4. 本地开发

> 只想让手机 App 连上本机后端：直接看 **§4.0**（双击 `启动后端.cmd`，无需手工复制 `.env` 或敲 pnpm）；下面是完整的开发/热重载模式。

### 4.0 一键启动（Windows，本机自用推荐）

不用手工敲命令：仓库根有两个批处理，双击即可（批处理只是入口，脚本本体是跨平台的 `scripts/start-backend.mjs`；批处理为**纯 ASCII + CRLF**，中文提示全部由 Node 启动器输出——避免 cmd 在 GBK 控制台下解析含中文的 UTF-8 批处理时错位闪退，2026-12-16 已修复并实测双击）：

| 双击 | 作用 |
| --- | --- |
| **`启动后端.cmd`** | 已有有效 `.env` 时直接启动；否则进入**配置向导**（先选 Mock 或真实 AI → 自动写 `.env` → 缺依赖自动装、`dist` 过期自动构建 → 启动并打印连接面板）；若该端口已有本后端在运行会自动复用。也可在终端里追加下方参数 |
| **`配置AI.cmd`** | 随时打开配置菜单（`--setup`）：填真实 AI 服务商 / API Key / 模型，或切回 Mock、改端口与管理员联系方式；保存后立即启动 |

> **想把后端放到另一台 Windows 电脑**（例如跑内网穿透的家里机器，且那台机器不想装 Node/pnpm）：在开发机执行 `node scripts/build-portable.mjs`，把 `artifacts/deploy/reliang-pk-backend-portable.zip` 拷过去解压 → 双击 `启动后端.cmd` 即可（自带 Node 22 + 生产依赖 + `.env` + `data/` 与调试/公网两份 APK，约 62.4 MB；详见 §7.5）。

向导内置 6 个 OpenAI 兼容预设 + 自定义（模型名可改；也可为照片/文字分别指定模型）：

| 预设 | 默认接口地址 | 默认模型 |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1/chat/completions` | `gpt-4o-mini` |
| 通义千问 · 阿里云百炼 | `https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions` | `qwen-vl-plus` |
| 智谱 BigModel | `https://open.bigmodel.cn/api/paas/v4/chat/completions` | `glm-4v-flash` |
| 硅基流动 SiliconFlow | `https://api.siliconflow.cn/v1/chat/completions` | `Qwen/Qwen2.5-VL-72B-Instruct` |
| Kimi · 月之暗面 | `https://api.moonshot.cn/v1/chat/completions` | `kimi-k3.1-pro` |
| OpenRouter | `https://openrouter.ai/api/v1/chat/completions` | `openai/gpt-4o-mini` |

配置写入**仓库根 `.env`**（已 gitignore，含 Key 请勿外传）；本机模式固定 `NODE_ENV=development`，数据在仓库根 `data/`（`app.db`、`uploads/`、`tmp/`）。**AI 只在后端调用**：换服务商/Key/模型只改这里，App 不用重装。

启动成功后会打印**连接面板**。按用户反馈（`docs/FEEDBACK.md` #5），App 内已取消服务器地址入口（登录/注册/设置/断线页均不再显示）：原生构建**默认地址 = `http://127.0.0.1:13579`**（`apps/mobile/src/lib/server.ts`；构建时 `VITE_DEFAULT_SERVER` 可覆盖，见 §9）。连接方式：

- **USB 数据线（已开 USB 调试，推荐本机联调）**：启动器检测到 adb 设备会**自动执行 `adb reverse tcp:<端口> tcp:<端口>`**；App 默认地址 `http://127.0.0.1:13579` 即走这条链路（`.env` 的 `PORT` 保持 13579）。保持数据线连接；重插/换口后重新运行一次启动器即可。
- **同一 Wi-Fi / 公网**：需在构建 App 时指定地址，例如 `VITE_DEFAULT_SERVER=http://<电脑局域网 IP>:13579 pnpm --filter @reliang-pk/mobile build` 或 `VITE_DEFAULT_SERVER=https://pk.example.com`（Lolia 内网穿透，§7.4），再 `cap sync` + 重打 APK。Wi-Fi 直连需放行 Windows 防火墙（交互启动时会询问是否自动添加「仅专用网络」入站规则，需 UAC 授权；若已有同名规则 `ReliangPK-Backend-<端口>` 则自动跳过；也可按面板提示手动添加），且手机/电脑在同一路由器、未开 AP 隔离。
- 好友的手机同样填这个地址注册，房间里互加饭搭子即可开始 PK。

高级参数（等价 `node scripts/start-backend.mjs ...`；批处理会把参数原样透传）：

| 参数 | 作用 |
| --- | --- |
| `--setup` | 强制进入配置菜单 |
| `--mock` | 用 Mock 配置并启动（不调用真实 AI；之后可随时双击 `配置AI.cmd` 切回真实 AI） |
| `--port 13579` | 改端口并写回 `.env` 后启动（App 默认地址固定 `http://127.0.0.1:13579`；改端口后需 `VITE_DEFAULT_SERVER` 重新指定/重建 App；内网穿透/HTTPS 域名时 App 地址不变、只改隧道本地端口，见 §7.4；自动 `adb reverse` 用新端口） |
| `--rebuild` | 强制重新构建服务端 |
| `--no-firewall` / `--no-adb` / `--no-prompt` | 不处理防火墙 / 不自动 adb reverse / 不交互等待（脚本化时用） |
| `--help` | 显示帮助 |

实现细节：自动寻找 Node 22（本机 `C:\oc-build\node-v22.24.0-win-x64`、PATH、常见安装路径；可用 `NODE22_EXE` 指定）；缺依赖时 `pnpm install --frozen-lockfile`；`dist` 过期自动 `pnpm --filter @reliang-pk/server build`；端口被其它程序占用时明确报错。**实测与未验证项见 DELIVERY §9.5**（Mock 启动/复用/真实 AI 配置路径/自动 adb reverse/真机 App 连接已测；防火墙 UAC 自动放行、同 Wi-Fi 跨设备连接、真实 AI 实际识别调用未实测）。

### 4.1 手动开发（3 步跑起来）

```bash
# 1) 安装依赖（仓库根目录）
pnpm install

# 2) 准备服务端配置：复制模板为仓库根 .env，并改为本地开发值
cp .env.example .env
#   最少改这几项（模板默认是 Docker/生产配置）：
#     NODE_ENV=development
#     AI_MOCK=1                      # 本地联调用内置 Mock，不请求外网
#     CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
#   DATABASE_PATH/UPLOAD_DIR/TEMP_DIR 用相对路径时相对“启动进程的工作目录”：
#     `pnpm dev:server` 的 cwd 是 apps/server → 数据落在 apps/server/data/；
#     也可直接写绝对路径。生产/Docker 场景请用绝对路径（见 §7）。

# 3) 分别启动后端与移动端 Web（两个终端）
pnpm dev:server     # http://127.0.0.1:8787  （tsx watch，热重载）
pnpm dev:mobile     # http://127.0.0.1:5173  （Vite dev；/api 代理到 127.0.0.1:8787）
```

浏览器打开 `http://127.0.0.1:5173` 即可注册体验。Web 预览同源（走 Vite 代理，代理目标默认 `http://127.0.0.1:13579`，可用 `VITE_API_PROXY` 覆盖）；原生 App 默认 `http://127.0.0.1:13579`（地址不可在 App 内修改；其他地址构建时用 `VITE_DEFAULT_SERVER` 覆盖，见 §9）。

常用脚本（仓库根）：

| 命令 | 作用 |
| --- | --- |
| `pnpm typecheck` | 全部包 TypeScript 检查 |
| `pnpm test` | 全部单测（shared 19 + server 105 + mobile 95 = 219 用例，不需要网络/Docker） |
| `pnpm build` | 移动端 Vite 构建 + 服务端 tsc 构建 |
| `pnpm start:backend` | 一键启动器（同双击 `启动后端.cmd`；参数见 §4.0） |
| `pnpm test:e2e` | Playwright E2E（**需先 `pnpm --filter @reliang-pk/server build`**；会清空并自启 `.e2e-data/` 后端 8791 与 Vite 5199；本次实测 19 用例约 1.4 分钟，含 `07-local-first` 3 个本地优先用例） |
| `node scripts/contrast-check.mjs` | 对比度审计（结果写入 `docs/evidence/contrast-report.md`） |
| `node scripts/delete-user.mjs <用户名>` | 管理员删除账号及服务端数据（见 §8） |
| `pnpm android:sync` / `pnpm android:apk` | 同步 Capacitor Android 工程 / 构建 debug APK（见 §9） |

### 4.2 运行 E2E

前置：`pnpm install`、`pnpm --filter @reliang-pk/server build`（Playwright 直接运行 `apps/server/dist/index.js`）、本机已装 Edge（或 `PLAYWRIGHT_CHANNEL=chromium` 且已 `npx playwright install chromium`）。

```bash
pnpm test:e2e                       # 全部 6 个 spec + smoke（16 用例；实测约 1.1–1.3 分钟；首次会启动双 webServer）
node node_modules/@playwright/test/cli.js test e2e/06-visual-360.spec.ts --reporter=line   # 只跑 360 视觉规格（约 13s）
```

E2E 说明：
- 专属后端 `127.0.0.1:8791`（Mock AI、独立数据目录 `.e2e-data/`，每次运行前由 `e2e/start-server.mjs` 清空；限流放宽，限流本身由服务端单测覆盖）；Vite `127.0.0.1:5199` 代理 `/api` → 8791。
- 截图写入 `docs/evidence/`（`shot()` 辅助函数），失败 trace/截图写入 `e2e/artifacts/`（已 gitignore）。
- Mock 场景通过文件名 / 请求头触发：`food-label.jpg` → 营养表（薯片 520 大卡）；文件名含 `nofood` → 非食物；`X-Mock-Scenario` 仅 Mock 且非生产有效（详见 `docs/API.md` §8 与 `docs/DECISIONS.md`）。
- 测试时钟/历史构造：360 规格通过直连 `.e2e-data/app.db` 把部分记录/配对日移到昨天（不改产品代码）。
- 多饭搭子场景：`03-pairing-room.spec.ts` 用 5 个临时账号覆盖「同码复用配多人、添加饭搭子、重复配对拦截、按房间解绑、刷新码后旧码失效、对比条偏移/居中、全屏详情」；`06-visual-360` 为 A 建 2 个饭搭子并回拨其中一个房间的 `paired_date` 到昨天，验证 360 **纵向全宽卡**、**详情两列纵向食物行（无 `+N`）**、历史按房间过滤。
- `02-home` 覆盖：日期标题打开月历选日/回到今天、**最短列优先瀑布流**（照片卡之后的文字卡进入另一列，左列紧贴）、**今日体重卡**（流中第一张、保存 77.5 后主页更新、校验错误、取消）；`01-auth`/`05-settings-security` 覆盖服务器入口移除与设置页无服务器行；`helpers.settle()` 等待转场/弹层/详情动画结束（避免把进行中的位移当成布局错误），`expectNoHorizontalScroll` 同时检查真实滚动容器 `.app-shell`。

## 5. 环境变量

完整清单与注释见 [`.env.example`](./.env.example)（复制为 `.env`；`.env` 已被 `.gitignore` 忽略，勿提交）。**本机一键启动器会自动生成/更新仓库根 `.env`**（只写基础/存储/AI/端口等托管项，保留你手写的其它变量；见 §4.0）；Docker/生产部署仍手工复制模板。核心分组：

| 分组 | 变量（示例值） | 说明 |
| --- | --- | --- |
| 基础 | `NODE_ENV=production`、`PORT=8787`、`HOST=0.0.0.0`、`APP_TIMEZONE=Asia/Shanghai`、`APP_VERSION=1.0.0`、`LOG_LEVEL=info`、`ADMIN_CONTACT=` | 所有“今天”的权威时区；管理员联系方式展示在 App 隐私说明（供数据删除申请） |
| 存储 | `DATABASE_PATH`、`UPLOAD_DIR`、`TEMP_DIR`、`PROMPT_DIR` | 生产建议绝对路径；Docker 内固定 `/app/data/...` |
| AI | `AI_MOCK`、`AI_PROVIDER`、`AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL`、`AI_VISION_MODEL`、`AI_TEXT_MODEL`、`AI_TIMEOUT_MS`、`AI_MAX_RETRIES`、`AI_DAILY_LIMIT` 等 | 见 §6 |
| 上传/媒体 | `MAX_UPLOAD_BYTES=8388608`、`MAX_IMAGE_PIXELS=50000000`、`MAX_USER_IMAGES=1000` | 上传工作图 ≤5MB（服务端 8MB 上限兜底），像素上限 50MP |
| 会话/幂等 | `SESSION_TTL_DAYS=30`、`IDEMPOTENCY_TTL_DAYS=7`、`IDEMPOTENCY_TOMBSTONE_DAYS=30` | token 30 天；幂等墓碑 30 天防“删除后重放复活” |
| 配对 | `PAIR_CODE_LENGTH=6`、`PAIR_CODE_TTL_MINUTES=0` | 0 = 码不过期（刷新/绑定/解绑后旧码永久失效） |
| 限流 | `RATE_LIMIT_GLOBAL_PER_MIN=300`、`LOGIN_FAILS=10`、`REGISTER=5`、`PAIR_PREVIEW=20`、`PAIR_CONFIRM=10`、`PAIR_REFRESH=10`、`PHOTO=20`、`TEXT=60`、`MEDIA=600` | 0 = 关闭；单实例内存计数 |
| CORS / 代理 | `CORS_ORIGINS`、`TRUST_PROXY=false` | 原生 WebView 来源 `https://localhost` 与 `capacitor://localhost`；仅可信反代后设 `TRUST_PROXY=true` |

移动端构建期变量（可选）：`VITE_APP_VERSION`（关于/设置页显示版本，缺省 1.0.0）、`VITE_API_PROXY`（Vite 代理目标）。

## 6. AI 识别配置

AI 只在**服务端**调用：App 不接触供应商、模型或密钥，换模型/供应商只需改 `.env` 并重启服务端，**无需重新安装 App**。

- **最省事（推荐）**：双击 **`配置AI.cmd`**（或 `启动后端.cmd --setup`）→ 选服务商预设 → 填 API Key / 模型 → 保存即自动重启；预设与字段见 §4.0。下面是手工改 `.env` 时的完整口径。
- **Mock（默认开发/测试/演示）**：`NODE_ENV=development` 且 `AI_MOCK=1`（或不配置真实 AI）时使用内置 Mock，不发外网请求。固定映射见 `docs/API.md` §8 / `docs/DECISIONS.md`：
  - 照片：文件名含 `label` → `薯片 520 大卡`（`营养表`）；含 `nofood` → 422 `FOOD_NOT_RECOGNIZED`；其它 → `一碗牛肉面 520 大卡`（`AI 估算`）
  - 文字：`一碗牛肉面` → 520；含 `鸡蛋`+`牛奶` → 280；`薯片` → 368；`沙拉` → 180；`饺子` → 300；`水`/`零卡` → 0；非食物/无意义短语 → 422。其它一句描述按 350 估算。**Mock 仅用于联调，不代表真实识别效果。**
- **真实 AI（OpenAI 兼容 chat/completions 接口）**：`NODE_ENV=production`、`AI_MOCK=0` 时启动会校验并 fail-fast 列出缺失项：
  ```dotenv
  AI_MOCK=0
  AI_PROVIDER=openai-compatible
  AI_BASE_URL=https://api.example.com/v1/chat/completions   # 必须是完整 chat/completions 地址
  AI_API_KEY=sk-...
  AI_MODEL=your-vision-model            # 默认模型
  AI_VISION_MODEL=                      # 可选：照片识别单独指定；留空回退 AI_MODEL
  AI_TEXT_MODEL=                        # 可选：文字识别单独指定；留空回退 AI_MODEL
  AI_JSON_MODE=1                        # 要求 JSON 对象；供应商不支持时自动降级重试一次
  ```
- **隐私告知**：选择真实 AI 即表示部署者会把用户拍摄的食物照片（工作图，长边 ≤2048、已去 EXIF 的压缩 JPEG，**非本机原图**）与文字描述发送给你配置的服务商用于识别；App「隐私说明」页已如实说明，部署者需自行确认服务商的数据使用条款。
- **失败与降级**：超时/网络/5xx/响应非法按 `AI_MAX_RETRIES` 重试（`FOOD_NOT_RECOGNIZED` 不重试）；错误不泄露供应商/密钥细节；AI 未配置（非生产）时 `/api/health` 显示 `unconfigured`，识别请求返回 503 `AI_UNAVAILABLE`。失败不落库、不写 0 记录、不留媒体残留；客户端保留 pending 可用同一 `client_request_id` 重试。
- 每日 AI 上限：`AI_DAILY_LIMIT=20`（照片+文字合计）、`AI_DAILY_PHOTO_LIMIT=100`、`AI_DAILY_TEXT_LIMIT=200`（0 = 不限；按 `APP_TIMEZONE` 自然日）。

## 7. 部署（自建服务器）

服务端是单进程 Fastify + SQLite 文件，**默认端口 8787（可改任意空闲端口，如 13579）**，一个实例即可服务两人（也支持多对）。数据只有 `data/app.db` 与 `data/uploads/` 两处，备份/迁移简单。原图**不存服务器**：服务器只保存压缩展示图（长边 ≤960）与缩略图（长边 ≤320），由媒体接口鉴权访问。**没有公网 IP、后端要放到家里 Windows 电脑**：直接看 §7.5 便携包（自带 Node，解压双击即启动），再按 §7.4 用内网穿透映射成 HTTPS 域名。

### 7.1 Docker Compose（推荐）

```bash
cp .env.example .env         # 编辑：AI 配置、ADMIN_CONTACT、CORS_ORIGINS、端口等
docker compose up -d --build
docker compose ps && docker compose logs -f
curl http://127.0.0.1:8787/api/health
```

- 构建上下文是**仓库根**（`apps/server/Dockerfile` 需要根 lockfile 与 workspace 配置）；镜像基于 `node:22-bookworm-slim` + pnpm 9。数据卷 `./data:/app/data`（`app.db`、`uploads/`、`tmp/`），容器重启/升级后数据保留。
- 端口映射为 `${PORT:-8787}:${PORT:-8787}`，与 `.env` 中 `PORT` 保持一致；`docker compose` 会自动读取仓库根 `.env` 做变量替换，并作为 `env_file` 注入容器。
- **未验证声明**：本次交付环境没有安装 Docker，`docker compose build/up` 与容器 healthcheck **未实际执行**（相关文件已按规范编写并做静态走查；`pnpm --filter @reliang-pk/server deploy --prod` 的产物布局已在本地验证）。首次部署请以 §7.2 裸机步骤对照，并检查 `docker compose config` 与健康检查；如遇问题优先用裸机方式上线。

### 7.2 裸机（Node 22）

```bash
# 1) 准备代码与依赖（服务器需 Node 22；构建可在一台机器上完成后拷贝 dist，或服务器上直接装 pnpm）
pnpm install --frozen-lockfile
pnpm --filter @reliang-pk/server build          # 产出 apps/server/dist

# 2) 配置：复制 .env.example 为 .env（仓库根），按生产值修改（建议全部绝对路径）：
#    NODE_ENV=production
#    AI_MOCK=0 / AI_BASE_URL / AI_API_KEY / AI_MODEL ...
#    DATABASE_PATH=/opt/reliang-pk/data/app.db
#    UPLOAD_DIR=/opt/reliang-pk/data/uploads
#    TEMP_DIR=/opt/reliang-pk/data/tmp
#    PROMPT_DIR=/opt/reliang-pk/apps/server/config/prompts
#    APP_TIMEZONE=Asia/Shanghai；CORS_ORIGINS 至少保留 https://localhost,capacitor://localhost（原生 App）
#    ADMIN_CONTACT=your-contact（展示在 App 隐私说明，供用户申请删除数据）

# 3) 启动（任选其一）
cd apps/server && node --disable-warning=ExperimentalWarning dist/index.js
# 或 systemd 服务（WorkingDirectory=.../apps/server，ExecStart 同上，EnvironmentFile 可指向仓库根 .env 的绝对路径）
```

- `apps/server/.env` 或仓库根 `.env` 均可被自动加载（依次尝试 cwd、cwd/apps/server、上级、上上级）；进程环境变量优先。
- **systemd 示例**（`/etc/systemd/system/reliang-pk.service`）：
  ```ini
  [Unit]
  Description=Reliang PK server
  After=network.target
  [Service]
  WorkingDirectory=/opt/reliang-pk/apps/server
  EnvironmentFile=/opt/reliang-pk/.env
  ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning dist/index.js
  Restart=always
  User=reliang
  [Install]
  WantedBy=multi-user.target
  ```
- **HTTPS 与反向代理**：Android 生产环境推荐 HTTPS。用 Caddy/Nginx 终止 TLS（如 `pk.example.com` → `127.0.0.1:13579`），仅暴露 80/443，防火墙关闭 13579 公网入口；反代后设 `TRUST_PROXY=true`、`CORS_ORIGINS` 保留 WebView 来源（反代不改 Origin）。Caddy 示例：
  ```caddyfile
  pk.example.com {
      reverse_proxy 127.0.0.1:13579
  }
  ```
- **检查**：`curl http://127.0.0.1:13579/api/health` 应返回 `{ok,name,version,today,timezone,server_time,ai,admin_contact}`（不泄露供应商/密钥/base URL）。
- **改端口**：改 `.env` 的 `PORT` 并重启（Docker 同步改映射）。App 原生默认地址固定为 `http://127.0.0.1:13579`（USB + `adb reverse`）；改端口后需用 `VITE_DEFAULT_SERVER` 重新构建/指定 App 地址（见 §9）；内网穿透/HTTPS 域名场景 App 地址不变，只改隧道「本地地址」端口（见 §7.4）。**App 内不再提供服务器地址修改/切换入口**（用户反馈 #5）：切换服务器只需换用对应 `VITE_DEFAULT_SERVER` 构建的 App；旧版本存下的 `rp.server` 会被忽略，恒用构建默认值。

### 7.3 备份 / 恢复 / 升级 / 清理

```bash
scripts/backup.sh                               # 备份 data/app.db（一致性快照）+ uploads/ → backups/backup-<时间戳>/
DATA_DIR=/opt/reliang-pk/data BACKUP_DIR=/opt/reliang-pk/backups KEEP_LAST=7 scripts/backup.sh
scripts/restore.sh backups/backup-20261216-104500  # 建议先停服；当前数据自动改名留档；恢复后做完整性校验
```

- 备份内容：SQLite 数据库一致性快照（优先 `sqlite3 .backup`，否则 Node 22 `VACUUM INTO`，都不可用才退回复制并警告）+ `uploads/` 图片；不含 `temp/`、`.env`/密钥、用户手机上的本地原图（服务器本就没有原图，无法从备份恢复原图）。
- 恢复：把当前 `data/app.db`、`data/uploads` 改名为 `*.before-restore-<时间>` 留档后替换；校验 `PRAGMA integrity_check`；提示回滚方式。
- 升级：备份 → 拉新代码 → `pnpm install --frozen-lockfile && pnpm --filter @reliang-pk/server build` → 重启（Docker：`docker compose up -d --build`）。迁移文件按 `migrations/` 顺序幂等执行；回滚 = 恢复上一版代码 + 用升级前备份恢复数据。
- 清理：服务端启动时及运行期定时清理 `temp/`、过期幂等键/墓碑、过期会话、孤儿媒体与过期配对码（幂等可重入）；也可手动清理 `data/tmp/`。备份目录按 `KEEP_LAST` 或人工轮转。
- 日志：Fastify 默认日志脱敏（不打印 token/密码/图片/base64/密钥/完整原文）；`LOG_LEVEL=info` 可按需调低。

### 7.4 内网穿透（无公网 IP，以 Lolia FRP 为例）

服务器在家庭宽带/内网、**没有公网 IP** 时，可用托管 FRP（如 **Lolia FRP**，`dash.lolia.link`）把后端映射成 **HTTPS 域名**；App 构建时用 **`VITE_DEFAULT_SERVER`** 把默认地址设成这个域名（如 `https://pk.example.com`），**不需要知道服务器 IP，也不必为 App 单独申请域名**（App 内已无地址设置入口）。下文端口以 `<端口>` 表示（示例 `13579`；服务端默认 `8787`，本项目 `.env` 用 `13579`）。

1. **后端先监听本机端口**：`.env` 设 `PORT=<端口>`、`HOST=0.0.0.0`（Docker 则映射 `<端口>:<端口>`）；先在本机验证 `curl http://127.0.0.1:<端口>/api/health` 返回 `{ok:true,...}`。**同一台 Windows 电脑没有装 Node/pnpm** → 直接用 §7.5 便携包（解压双击 `启动后端.cmd`，默认端口已配 13579）。
2. **域名白名单（前提：创建隧道时能选到该域名）**：Lolia 控制台「映射 → 域名白名单」添加域名本身（如 `example.com`，不要带 `http://` 与结尾 `/`；一级域名验证通过后子域可用）。展开「已添加域名」里的待验证项，按面板给出的**记录名称**（形如 `lolia_sjhmve7j`，以面板显示为准）与**记录值**在根域名下加一条 TXT 记录，再点「验证」直到状态「已生效」（Lolia 要求 24 小时内完成；验证记录名/值是面板为该域名专属生成的，不是 `_dnsauth`）。未生效的域名在创建隧道时选不到。`example.com` 未备案 → 只能选海外/香港节点（大陆节点要求域名已备案）。
3. **创建隧道（关键：高级配置里打开 `Auto TLS`）**：「映射 → 隧道管理 → 创建隧道」：隧道名称 `热量PK`、类型 **HTTPS**、节点选 **中国香港-5** 或 **日本-1**；**本地地址填 `127.0.0.1:<端口>`**（后端与穿透客户端同机）或 `<服务器内网 IP>:<端口>`（异机）；远程地址/域名填 `pk.example.com`。创建后进入隧道详情 →「配置信息 → 编辑 → **高级配置**」→ 打开 **`Auto TLS`** → 确认保存。Lolia 文档说明：开启 AutoTLS 后由**本地 frpc** 的 `https2http` 终止 TLS 并通过 TLS-ALPN-01 自动申请/续期证书（缓存在运行目录 `.autotls-cache/`）；**未开启 AutoTLS 的 HTTPS 隧道会把 TLS 原样透传到本地服务**——本地是明文 HTTP 时就会 TLS 握手失败。用 LoliaFrp 图形客户端启动时 frpc 需为新版（0.71.x 可用），开启后要**重启隧道**让 frpc 拉取新配置。
4. **DNS**：在域名 DNS 服务商处为 `pk` 添加 **CNAME** → 隧道详情里的节点域名（与已有 `www` / `chat` 隧道同样方式：直接照抄它们的 CNAME 目标即可），等待生效。
5. **启动隧道**：在家里/服务器那台机器启动 Lolia 客户端（CLI/GUI）或原版 frpc，使新隧道状态变为「在线」。
6. **验证**：手机**用流量**（关闭 Wi-Fi）打开 `https://pk.example.com/api/health` 应返回 `{ok:true,...}`；然后用 `VITE_DEFAULT_SERVER=https://pk.example.com pnpm --filter @reliang-pk/mobile build` 重新构建 → `cap sync android` → 重打 APK 并安装（§9），打开 App 即直连该域名注册/登录（本仓库默认 APK 连 `http://127.0.0.1:13579`，走 USB + `adb reverse`）。
7. **配置要点**：Lolia/FRP 是 HTTP 反向代理 → 生产 `.env` 设 `TRUST_PROXY=true`（限流按真实访客 IP）；`CORS_ORIGINS` 保留 `https://localhost,capacitor://localhost` 即可；`ADMIN_CONTACT` 填联系方式（隐私说明展示，可留空）。公网流量只走「手机 ↔ 后端」（照片压缩后 ≤5MB、缩略图几十 KB）；**AI 识别由后端直连 AI 服务商，不经过隧道**。拍照识别最长约 110 秒，若节点/隧道偶发超时，可先重试或缩短 AI 超时配置。
8. **改端口**：只需改 ① `.env` 的 `PORT`、② 隧道「本地地址」里的端口；**App 的 `https://` 地址不变**（公网走 443）。局域网/USB 直连（`http://<IP>:<端口>`）则需在构建 App 时把 `VITE_DEFAULT_SERVER` 写成带端口的地址（USB 场景保持 `13579` + `adb reverse` 最省事）。
9. **稳定性与排错**：Lolia 为公益/公测节点（捐赠节点维护，无 SLA）；备份恢复按 §7.3。排错顺序：本机 `curl http://127.0.0.1:<端口>/api/health` → 隧道是否「在线」→ 详情里 **Auto TLS 是否已开启** → DNS 解析/CNAME 是否生效 → 手机流量访问 `/api/health` → App 是否用该域名构建（`VITE_DEFAULT_SERVER`）并能打开。常见对应：选不到域名=白名单未生效；TLS 握手失败（Node `ERR_SSL_WRONG_VERSION_NUMBER`、curl `SEC_E_INVALID_TOKEN`）=**HTTPS 隧道未开 Auto TLS**（TLS 被原样透传到本地明文 HTTP 服务），或隧道类型/节点/域名不匹配；解析失败=CNAME 未生效/未传播；502=隧道离线、本地地址填错或后端没启动；`404 未绑定域名`=节点或域名不匹配（CNAME 节点与隧道节点不一致）；隧道日志 `ERRO connect to local service [127.0.0.1:<端口>] failed`=公网请求进来时本地 `<端口>` 没有服务（后端没启动，或隧道「本地地址」填错——应为 `127.0.0.1:13579`；该行可能被窗口宽度遮住，拉宽控制台看全端口）。

> 官方文档：[创建和配置隧道](https://docs.lolia.link/tutorials/dashboard/create-tunnel) · [域名白名单](https://docs.lolia.link/tutorials/dashboard/domain-whitelist) · [DNS 配置](https://docs.lolia.link/tutorials/web/dns-config) · [网页应用快速入门](https://docs.lolia.link/tutorials/web/quick-start)。

### 7.5 便携包部署（Windows 家庭电脑，自带 Node，推荐配合 §7.4 使用）

目标：**把后端放到跑内网穿透客户端的那台 Windows 电脑上**（例如家里常开的电脑），不需要在那台机器安装 Node/pnpm，也不需要拷贝仓库源码。典型链路：`手机 App → https://pk.example.com（Lolia HTTPS 隧道）→ 家里电脑 127.0.0.1:13579`。

1. **构建**（在开发机仓库根）：
   ```bash
   node scripts/build-portable.mjs
   # 产物：artifacts/deploy/reliang-pk-backend-portable/ 与 artifacts/deploy/reliang-pk-backend-portable.zip
   ```
   脚本会：`pnpm deploy --prod --config.node-linker=hoisted` 生成**扁平依赖**（不用 pnpm 符号链接/junction，整包可自由拷贝）→ 复制 `node/node.exe`（Node 22）→ 复制 `scripts/start-backend.mjs`、`启动后端.cmd`、`配置AI.cmd` → 复制 `artifacts/apk/` 下的**全部 APK**（调试版 `reliang-pk-1.0.0-debug.apk` + 公网版 `reliang-pk-1.0.0-public.apk`）→ 复制 `.env`（含当前端口与 AI 配置）与 `data/`（`app.db` + `uploads/`，即现有账号/记录/图片；`--no-data` 可排除）→ 生成 `使用说明.txt` → 打包 zip（`tar.exe`，约 62.4 MB）。
2. **拷贝**：把 zip 拷到目标电脑，解压到任意目录（桌面/D 盘均可；**不要**放到 `C:\Program Files` 等需要管理员权限的目录）。
3. **启动**：双击 `启动后端.cmd`。首次会询问 Windows 防火墙放行（专用网络）→ 点「允许访问/Y」；启动器自动使用随包 `node\node.exe`、跳过 pnpm/构建，并在面板打印本机/局域网/USB 地址与 AI 状态。之后保持窗口开着（关闭窗口 = 停止后端；想开机自启可把 `启动后端.cmd` 的快捷方式放进「启动」文件夹或任务计划程序）。
4. **验证**：本机 `curl http://127.0.0.1:<端口>/api/health` → `{"ok":true,...,"ai":"configured"}`；再按 §7.4 第 6 步用手机**流量**验证 `https://pk.example.com/api/health`。手机上安装**随包的 `reliang-pk-1.0.0-public.apk`**（已按 `VITE_DEFAULT_SERVER=https://pk.example.com` 构建，直接连公网域名，无需任何设置）；`reliang-pk-1.0.0-debug.apk` 只连 `http://127.0.0.1:13579`，用于 USB + `adb reverse` 调试。若域名变更，按 §9 的「换默认服务器地址」重建并重新构建便携包。
5. **改配置 / 换 AI**：目标机器上双击 `配置AI.cmd`（AI 服务商/Key/模型/端口/管理员联系方式）；改端口后同步改 Lolia 隧道「本地地址」端口（App 的 `https://` 域名不变）。`.env` 含 API Key，**不要把解压目录或 zip 发给别人**。
6. **与开发仓库的关系**：便携包自带 `node/node.exe` 与 `apps/server/node_modules`、没有根 `node_modules`；启动器检测到该布局（`isPortableBundle`）会跳过依赖安装与构建，不会改写 `data/`；数据与配置都在解压目录内，升级时备份 `data/` 后整体替换目录即可。

> 关键坑（已处理）：`fs.cpSync` 在 Windows 目标路径含中文时会静默不拷贝，构建脚本改用自定义 `copyTree`；pnpm 默认 symlink 布局去引用后 `sharp` 缺 `detect-libc`，故用 `--config.node-linker=hoisted`。详见 `docs/DECISIONS.md` §F、`docs/evidence/portable-deploy-check.md`、DELIVERY §9.6。

### 7.6 首次上线检查清单

1. `curl /api/health` 200 且 `ai` 状态符合预期（Mock 或 configured）。
2. 在浏览器/真机注册两个账号 → 建档 → 拍照/文字添加 → 配对 → 房间看到双方数据 → 解绑。
3. 重启服务/容器后数据、会话、媒体仍在。
4. 备份一次 → 停止服务 → 恢复到新目录/回滚演练 → 数据一致。
5. 用真实 AI 时确认照片/文字识别可用、错误无密钥泄露；换模型只改 `.env` 重启。

## 8. 隐私、数据与安全

- **收集的数据**：用户名、密码哈希（argon2）、昵称、头像键、身高、初始体重（及每日体重）、食物记录（名称/热量/依据/原文/图片）、配对关系、会话与幂等状态。不采集手机号、邮箱、性别、年龄、位置、通讯录；不做广告/统计 SDK；APK 不含任何 AI 密钥。
- **本地 vs 服务器**：原始照片仅保存在**用户手机 App 私有目录**（Web 预览为内存），不会上传；服务端只保存压缩展示图与缩略图；AI 只收到压缩工作图/文字（若部署者配置真实 AI）。
- **伴侣最小可见**：伴侣只能看到昵称、头像、食物名称/热量/缩略图、当日总量/条数；**看不到**体重、目标、身高、用户名、`basis`、`raw_text`、展示图（`display` 请求一律 404）；解绑后旧共享历史与对方媒体立即失效；所有媒体接口鉴权（URL 不带 token）。
- **越权与安全基线**：所有资源以当前登录用户过滤（他人资源统一 404，不泄露存在性）；参数化 SQL；React 默认转义 + 服务端校验；上传校验类型/尺寸/像素/EXIF 剥离；登录/配对/上传限流；CORS 白名单；错误不返回堆栈/SQL；`/api/health` 不泄露供应商/密钥。测试覆盖见 `DELIVERY.md`。
- **数据删除**：V1 **不提供账号自助注销**（规范要求）。用户可在 App「隐私说明」看到管理员联系方式（`ADMIN_CONTACT`），联系部署者后由部署者执行：
  ```bash
  scripts/backup.sh                                    # 先备份（可选）
  node scripts/delete-user.mjs <用户名> --yes          # 删除账号 + 会话/体重/食物/图片/幂等键/配对房间（含共享历史）
  # 数据目录不在默认位置时：加 --data <数据目录> 或 --db <数据库> --uploads <图片目录>
  ```
  脚本会把对方自动恢复为未配对（对方自己的数据保留），删除服务端图片文件；旧备份中的该用户数据与用户手机上的本地原图需另行处理（会提示）。**请勿手工在运行中的库上随意 DELETE**；脚本已用 E2E 数据副本验证过（见 DELIVERY）。
- **服务器地址与明文**：按用户要求，App 内已移除服务器地址设置（登录/注册/设置/断线页均无入口），原生构建默认连接 `http://127.0.0.1:13579`（USB + `adb reverse` 或同机）——这是 `http://` 明文，仅适合家庭/本机自用；Android 清单保留 `usesCleartextTraffic` 以支持自用调试/局域网；**公网部署请使用 HTTPS**（推荐 Caddy/Nginx 反代或 Lolia 隧道），并用 `VITE_DEFAULT_SERVER=https://…` 构建 App；release 发布时可在 `android/app/src/main/AndroidManifest.xml` 关闭明文（`android:usesCleartextTraffic="false"`）。`allowBackup="false"`，本机数据不进入系统自动备份。
- **演示账号**：仓库与默认数据库中**不预置**演示账号；E2E 每次运行会清空 `.e2e-data/` 并创建临时账号，无需清理。若你手动部署后想清理测试数据，可用 `scripts/delete-user.mjs` 或停服后删除 `data/`（会丢失全部数据，谨慎）。

## 9. Android 构建与安装

已生成并提交 `apps/mobile/android/`（Capacitor 6，`appId: com.reliangpk.app`、`appName: 热量PK`、版本 `1.0.0`/versionCode 2、minSdk 22 / targetSdk 34、竖屏、`INTERNET`+`CAMERA`、`allowBackup="false"`、`usesCleartextTraffic="true"`、自适应图标与启动图）。**已构建产物（两个 APK，均为 v1.0.0 本地优先版，17:10 构建；APK 与 `交付/` 为构建/交付产物，未随公开仓库发布）**：

- `artifacts/apk/reliang-pk-1.0.0-debug.apk`（10,407,741 bytes ≈ 9.93 MiB，默认服务器 `http://127.0.0.1:13579`；含 9 条反馈改造 + 本地优先缓存/同步/离线可用；`sha256 = 44E3ACDFED2528D1497D8FA7C621733E3BB9CCB74C59F5DA2B29B7E7E57FD988`；同源码重复构建时 APK 内 zip 时间戳会使哈希变化，以文件实际哈希为准；`apksigner`/`aapt2` 校验通过（v1/v2）；**最终版 APK 因真机锁屏未能重新安装**——此前 15:32 构建的 debug APK 已真机四轮验证，见 DELIVERY §9.7）。
- `artifacts/apk/reliang-pk-1.0.0-public.apk`（10,558,542 bytes ≈ 10.07 MiB，**默认服务器 `https://pk.example.com`**，用 `VITE_DEFAULT_SERVER=https://pk.example.com` 构建，给家居机 + Lolia 公网隧道场景直接安装；`sha256 = FC7841EBE8678F0D2C501D31446F1143D9C050B0266A595BD3125A2D7D965E29`）。

两个 APK 均已随便携包分发（§7.5，`artifacts/deploy/.../artifacts/apk/`）。

> 说明：以下 `交付/`、`artifacts/` 路径与哈希为内部交付物记录，未随公开仓库发布。

**干净交付三件套（`交付/`，v1.0.0，均不含真实用户数据 / API Key）**：由内部打包脚本生成（`交付说明.md` 为详细说明）。

| 文件 | 用途 | 大小 | sha256 |
| --- | --- | --- | --- |
| `交付/reliang-pk-backend-portable-v1.0.0-clean.zip` | 干净后端部署包（Windows 便携版：自带 Node 22 + 服务端 + 启动器；`data/` 为空、无 API Key、默认 Mock，双击 `配置AI.cmd` 填 Key 后真实 AI；已解压实测 Mock 启动 + `/api/health` 200 + 自动新建空库） | 46,738,623 B ≈ 44.6 MB | `3cd7ffd23ffadec98784ee7c7e7c32e4029392603a259ce19dc9c773387f9143` |
| `交付/reliang-pk-1.0.0-public.apk` | 公网版 APK（默认 `https://pk.example.com`；与 `artifacts/apk/reliang-pk-1.0.0-public.apk` 同一文件） | 10,558,542 B ≈ 10.07 MB | `fc7841ebe8678f0d2c501d31446f1143d9c050b0266a595bd3125a2d7d965e29` |
| `交付/reliang-pkv1.0.0-源码.zip` | 去敏源码包（280 文件：apps/packages/scripts/e2e/工程、文档与 README 配图；含 `README.md` 展示页、`MANUAL.md` 手册、`docs/readme/` 14 张配图、`e2e/07-local-first.spec.ts`；**已移除** `.env`/密钥、`data/`、`artifacts/`、`docs/evidence/`、`DELIVERY.md`、`docs/FEEDBACK.md`、构建产物与 APK；个人域名/局域网 IP/联系方式/设备序列号已替换为占位符） | 7,343,806 B ≈ 7.0 MB | `fd5bb593e8ffb41857715daf0a05bcd4065e8dbb8a61496193f26d788b2a5601` |
| `交付/reliang-pkv1.0.0-公开版.zip` | **可公开的脱敏仓库快照**（324 文件：README/MANUAL/公开文档 + 源码 + 测试 + 390·360 演示截图 + README 配图；排除 `.env`/`data/`/`artifacts/`/`交付/`/真机截图（`docs/evidence/device/`）/内部参考稿/内部打包脚本；个人域名、IP、联系方式、测试账号、设备序列号替换为占位符） | 约 9 MB（324 文件） | 见 `交付/公开版说明.md`（打包后生成） |

> `artifacts/deploy/reliang-pk-backend-portable.zip` 是**本机自用版**（内含真实 `.env` API Key 与 `data/` 用户数据），请勿外传；对外部署/分享请用上表 `交付/` 里的干净包。
>
> **公开版快照**由 `node scripts/build-public.mjs` 生成，内容/排除项/脱敏/发布建议见 `交付/公开版说明.md`；它面向「可直接推 GitHub 的完整仓库」：与 ③ 去敏源码包的区别是公开版**保留** README/MANUAL/DELIVERY/FEEDBACK/docs/evidence（42 张演示截图 + 报告）/docs/readme/提示词规范，仅排除真机截图、内部参考稿、内部打包脚本与一切真实数据/密钥（文字已去敏）。

> **换默认服务器地址**：`VITE_DEFAULT_SERVER=https://pk.example.com pnpm --filter @reliang-pk/mobile build` → `pnpm --filter @reliang-pk/mobile exec cap sync android` → 重新 `assembleDebug`（随包的 `reliang-pk-1.0.0-public.apk` 即按此构建；`build-portable.mjs` 会把 `artifacts/apk/` 下所有 APK 一并打进便携包）。不设该变量时，原生构建默认 `http://127.0.0.1:13579`（USB + `adb reverse` 场景）。App 内不提供地址修改入口。

```bash
# 0) 环境（Windows 示例；Linux/macOS 同理）
#    JAVA_HOME 指向 JDK 17；ANDROID_HOME 指向 Android SDK（Platform 34 / Build-Tools 34.0.0 / Platform-Tools）
#    PATH 前置 Node 22 与 pnpm、以及 %ANDROID_HOME%\platform-tools（adb）
# 1) 构建并同步 Web 资源到 Android 工程
pnpm --filter @reliang-pk/mobile build
pnpm --filter @reliang-pk/mobile exec cap sync android
# 2) 构建 debug APK
cd apps/mobile/android
gradlew.bat assembleDebug          # Windows；Linux/macOS: ./gradlew assembleDebug
# 产物：apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
# 安装到真机（开启 USB 调试）：
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

`pnpm android:sync` = build + cap sync；`pnpm android:apk` = 上述两步 + `gradlew.bat assembleDebug`（Windows 脚本）。

本机构建备注（实际遇到的问题与处理，详见 DELIVERY）：
- **中文路径**：工作区路径含中文，Gradle 会报非 ASCII 路径错误。已在 `apps/mobile/android/gradle.properties` 追加 `android.overridePathCheck=true` 后构建成功；若你移动仓库后仍报错，可改用英文短路径。
- **Gradle 下载**：本机 `gradlew.bat` 下载 Gradle 8.2.1 分发包时被网络阻断/超时；改用本机已有缓存（`~/.gradle/wrapper/dists/.../gradle-8.2.1/bin/gradle.bat`）等价执行 `assembleDebug` 成功。正常网络下 `gradlew.bat` 会自动下载，无需此步骤。
- **签名**：当前只产出 **debug APK**（使用 Android 默认 debug 签名，可安装自用，**不可用于上架**）。发布版请在 `apps/mobile/android/app/build.gradle` 配 release signing（keystore 与 `key.properties` 已被 `.gitignore` 忽略、不要入库），并把 `android:usesCleartextTraffic` 改为 `false` 或使用构建变体控制；不要把 keystore/密码打进仓库或 APK。
- **真机实测已完成（五轮，vivo V2509A / Android 16）**：第一轮（10:26–10:38）跑通「登录→注册→建档→文字/拍照添加（系统相机）→详情修正/删除→房间配对·刷新·解绑·重配对→我的/体重/历史/资料/设置/隐私/关于→退出重登」，修复 2 处外观缺陷（登录输入框图标压占位符、360dp 房间两侧合计重叠）；第二轮（11:05–11:11，多饭搭子 + 抖音式对比条）复验同码添加乙/丙、PK 条圆钮几何、全屏详情、添加饭搭子弹层、按房间解绑，并修复「新账号首次进房间误报『配对已解除』」；第三轮（11:36–11:39，**一键启动器链路**）：`启动后端.cmd` 自动构建→启动→打印面板，USB 自动 `adb reverse` 后真机注册/建档/文字添加（苹果 350、牛肉面 520）→ 房间未配对页正常；**第四轮（15:10–15:25，9 条反馈改造验收）**：新 APK 安装 → `adb reverse tcp:13579` → App 用默认地址 `http://127.0.0.1:13579` 自动登录 `demo` 并显示真实记录（火爆鱿鱼味香菇脆 142、鸡蛋 75、板面 580）→ 主页（今日体重卡 80.0 kg + 更新、最短列瀑布流、照片卡在右）→ 月历选日 12-15 与回到今天 → 房间 2 张**纵向全宽** PK 卡（797:170 圆钮偏右、797:1205 圆钮偏左，4 位数不重叠）→ 全屏详情**两列纵向食物行**（左 3 行右 2 行，完整菜名，无 `+N`）→ 今日体重弹层保存 79.8→80.0 复原 → 文字弹层弹键盘（`html.keyboard-open`、底栏隐藏、输入/按钮均在键盘上方）→ **状态栏/导航栏浅纸色 + 深色图标**；期间修复「体重卡『更新』对比度 4.46 → `sage-700` 6.87」，新增对比度项（文本 35/非文本 10）与 6 张真机整屏截图（`docs/evidence/device/30–35`）。**第五轮（17:14–17:17，本地优先 v1.0.0 验收）**：`adb install -r` 新 debug APK（versionCode 2）→ `demo_buddy` 登录 → 主页 58.0 kg + 鸡蛋 75 + 苹果 95、本地缓存键 `rp.data.http___127.0.0.1_13579_<uid>` → 房间 170:797 卡、详情中 demo 的照片食物以 `blob:` 缩略图（180×320）显示 → **停开发机后端 + force-stop 重启：主页/房间直接读缓存、无连接失败页** → 重启后端后刷新重新同步 → 随后手机装回 `交付/reliang-pk-1.0.0-public.apk`（停在登录页）。截图 `docs/evidence/device/36–40`。详见 DELIVERY §9.4/§9.5/§9.7/§9.8 与 `device/` **40 张**截图。仍**未测**：Android 模拟器、iOS、200%/1.3× 大字体、TalkBack、相机权限拒绝/存储满/杀进程恢复；局域网/公网域名跨设备链路未在真机自测（公网 `/api/health` 已由开发机实测 200）；动画流畅度为人工观察，未做帧率/掉帧量化。
- **服务器地址**：App 内**不再提供**服务器地址设置/测试/切换（登录/注册/设置/断线页均无；`SessionContext.readStoredServer()` 恒返回构建默认值，旧 `rp.server` 被忽略）。原生构建默认 `http://127.0.0.1:13579`（本机 USB 调联：`启动后端.cmd` 自动 `adb reverse` 即用）；要连局域网/公网请用 `VITE_DEFAULT_SERVER=…` 重新构建 APK（见上文「换默认服务器地址」与 §7.4）。**本机自用最省事**：用 §4.0 一键启动器 + USB 数据线，打开 App 即连。

## 10. 常见问题（排障）

| 现象 | 处理 |
| --- | --- |
| `pnpm` 在 PowerShell 报执行策略错误 | 用 `pnpm.cmd ...` 或改用 cmd/Git Bash |
| 服务端启动即退出并列出缺失变量 | `NODE_ENV=production` 且 `AI_MOCK=0` 时必须有 `AI_BASE_URL/AI_API_KEY/AI_MODEL`；本地开发请设 `NODE_ENV=development` + `AI_MOCK=1`，或补齐真实 AI 配置 |
| 登录页一直「连接失败」 | 先 `curl http://127.0.0.1:13579/api/health`（或服务器实际地址）；App 默认连 `http://127.0.0.1:13579`，需 `adb reverse tcp:13579 tcp:13579`（`启动后端.cmd` 检测到 adb 设备会自动执行）或改用对应 `VITE_DEFAULT_SERVER` 构建的 APK；真机与服务器需同一局域网或公网可达；防火墙放行端口（或 HTTPS 443）；`CORS_ORIGINS` 是否包含所用来源（浏览器直连后端时需加 `http://localhost:5173`；走 Vite 代理/原生 WebView 见模板默认） |
| 照片识别总是 422 / 结果固定 | 检查 `AI_MOCK`：Mock 模式按文件名/固定映射返回，不代表真实识别；真实识别请设 `AI_MOCK=0` 并核对 `AI_BASE_URL` 是完整 `chat/completions` 地址与模型支持图片输入 |
| E2E 报找不到浏览器 / `msedge` | 安装 Microsoft Edge，或 `PLAYWRIGHT_CHANNEL=chromium` 并 `npx playwright install chromium`；E2E 需先 `pnpm --filter @reliang-pk/server build` |
| E2E 端口占用 | 8791/5199 被占用时先关闭占用进程（`reuseExistingServer: false` 会直接失败） |
| 上传一张图失败并提示过大/格式 | 原图 ≤15MB、工作图 ≤5MB、像素 ≤50MP、仅 JPEG/PNG/WebP；重拍或换图 |
| App 里找不到服务器地址设置 / 旧版本存的地址还生效吗 | 按用户反馈（#5）App 内已移除地址入口；登录/注册/设置/断线页都不再显示。原生构建默认 `http://127.0.0.1:13579`（USB + `adb reverse`）；要连局域网/公网/其他端口，用 `VITE_DEFAULT_SERVER=…` 重新构建 APK（§9/§7.4）。旧版本存在本地的 `rp.server` 会被忽略（`readStoredServer()` 恒用默认值），无需手动清理；换服务器 = 换用对应构建的 App，登录状态按服务器各自保存 |
| 双击 `启动后端.cmd` 提示没有找到 Node.js | 安装 Node 22 LTS，或设环境变量 `NODE22_EXE` 指向 `node.exe`；脚本优先尝试 `C:\oc-build\node-v22.24.0-win-x64\node.exe` 与本机常见安装路径 |
| 双击 `配置AI.cmd` / `启动后端.cmd` 窗口闪一下就消失 | 旧版批处理含中文，在默认 GBK 控制台下会被 cmd 错位解析（报 `'dp0启动后端.cmd"…' is not recognized`）导致 9009 闪退；现已改为**纯 ASCII 批处理 + CRLF**，中文提示由 Node 启动器输出，实测双击不再闪退。若仍异常：在仓库根打开 cmd 手动执行 `node scripts\start-backend.mjs --setup` 看具体报错（不要双击 `.mjs` 本身）；并确认 Node 22 可用 |
| 启动器提示端口已被占用 | 关掉占用程序/旧窗口，或换端口：`启动后端.cmd --port 13579`（写回 `.env`）；**App 默认地址固定 `13579`**，换端口后需用 `VITE_DEFAULT_SERVER` 重新构建 App（USB + `adb reverse` 用 `127.0.0.1:<新端口>`；**内网穿透/HTTPS 域名时 App 地址不变**，只把隧道「本地地址」改成新端口，见 §7.4）；若占用者就是本后端，启动器会自动复用并打印面板 |
| 手机连不上本机后端（同一 Wi-Fi） | 确认手机与电脑在同一路由器且未开 AP 隔离；Windows 防火墙放行端口（交互启动时会询问自动添加规则；手动命令见面板）；**App 默认只连 `127.0.0.1:13579`**（手机自己的回环），Wi-Fi 场景需用 `VITE_DEFAULT_SERVER=http://<电脑局域网 IP>:13579` 重新构建 APK |
| USB 连接/重插后 App 连不上 | 用 `启动后端.cmd` 启动（检测到 adb 设备会自动 `adb reverse tcp:13579 tcp:13579`）；数据线断开/重插或换 USB 口后重跑一次（或手动 `adb reverse tcp:13579 tcp:13579`）；`adb devices` 应显示 `device`；App 默认地址即 `http://127.0.0.1:13579`，无需在 App 内填写 |
| 换了端口后 App 连不上 | App 原生默认固定 `http://127.0.0.1:13579`；`.env` 改端口后需用 `VITE_DEFAULT_SERVER=http://127.0.0.1:<新端口>` 重新构建 App，或改回 `13579`（`启动后端.cmd --port 13579`）并重跑启动器（重新 `adb reverse`）；Docker 同步端口映射；**Lolia 等内网穿透/HTTPS 域名场景 App 地址不变**（用域名构建的 APK），改隧道「本地地址」端口即可（§7.4） |
| 真实 AI 报 502/超时/401/模型不支持图片 | 核对 Key 有效、`AI_BASE_URL` 是完整 `chat/completions` 地址、模型支持图片输入（预先用 `配置AI.cmd` 切的预设一般无需改地址）；可先双击 `配置AI.cmd` 切回 Mock 验证 App 链路；错误详情见启动器终端（不泄露 Key） |
| 备份脚本提示 WARNING | 缺少 `sqlite3` CLI 且 `node:sqlite` 不可用（Node < 22）时退回文件复制，建议停服后备份；生产请用 Node 22 |
| 想把后端放到另一台电脑（家里机器/跑内网穿透的机器），但没装 Node | 用便携包：`node scripts/build-portable.mjs` → 把 `artifacts/deploy/reliang-pk-backend-portable.zip` 拷过去解压 → 双击 `启动后端.cmd`（自带 Node 22，无需安装任何东西；详见 §7.5） |
| 家里电脑启动后手机流量打不开 `https://pk.example.com`（502 / 证书错误 / 超时） | 按顺序排查：① 家里电脑本机 `curl http://127.0.0.1:13579/api/health` 是否 200；② Lolia 控制台隧道「热量PK」是否「在线」，本地地址是否为 `127.0.0.1:13579`（与 `.env` 的 `PORT` 一致）；③ 隧道详情「编辑 → 高级配置」里 **`Auto TLS` 是否已开启**（未开启时 HTTPS 隧道会把 TLS 透传到本地 HTTP 后端，表现为 TLS 握手失败）；④ DNS：`pk` 的 CNAME 是否指向隧道详情里的节点域名；⑤ 手机**用流量**访问 `https://pk.example.com/api/health`；⑥ App 是否用 `VITE_DEFAULT_SERVER=https://pk.example.com` 构建（本仓库默认 APK 只连 `127.0.0.1:13579`，公网用 `reliang-pk-1.0.0-public.apk`）。502=隧道离线/本地地址错/后端没开；TLS 握手失败/证书错误=未开 Auto TLS、隧道类型不是 HTTPS 或 AutoTLS 证书尚未申请完成（重启隧道后等 10–30 秒，看 frpc 日志） |
| 改了端口（如 8787→13579）后哪些地方要跟着改 | 本机/局域网直连：`.env` 的 `PORT` + 防火墙/`adb reverse`（`启动后端.cmd --port 13579` 会自动处理）；App 侧用 `VITE_DEFAULT_SERVER=http://127.0.0.1:<端口>` 重建（或保持 13579）；Lolia/HTTPS 域名：`.env` 的 `PORT` + 隧道「本地地址」端口，**App 仍用 `https://pk.example.com` 构建不用改**；便携包：改 `.env` 或双击 `配置AI.cmd` 改端口后重启，并同步改隧道本地端口 |
| Gradle 报中文路径 | 见 §9（`android.overridePathCheck=true` 或英文短路径） |
| `https://pk.example.com` 在 TLS 握手阶段就失败（不是 502/404；Node 报 `ERR_SSL_WRONG_VERSION_NUMBER`、curl 报 `SEC_E_INVALID_TOKEN`），`www`/`chat` 却正常 | 按 Lolia 官方文档：**未开启 AutoTLS 的 HTTPS 隧道会把 TLS 原样透传到本地服务**；本地是明文 HTTP（本项目 Fastify）时，TLS ClientHello 会被交给 Fastify 并回明文 400 → 客户端报握手/版本错误（`ERR_SSL_PROTOCOL_ERROR` 同源场景）。处理：① 打开 Lolia 控制台 `dash.lolia.link` → 隧道管理 → `热量PK` → 详情「编辑」→ **高级配置 → 打开 `Auto TLS` → 确认保存**；② 在 LoliaFrp 里把「热量PK」**停止→启动**（frpc 启动时拉新配置；日志应出现 autotls/证书申请相关行，客户端运行目录会生成 `.autotls-cache`）；③ 等 10–30 秒后用**手机流量**访问 `https://pk.example.com/api/health` 应返回 `{ok:true,...}`；④ 通了就装 `reliang-pk-1.0.0-public.apk`。同时核对隧道：类型 HTTPS、节点=日本-1（与 `pk` 的 CNAME `jp-1.node.example.com` 一致）、本地 `127.0.0.1:13579`、远端 `pk.example.com`；**无需改 DNS**（`pk` 的 CNAME 已正确指向节点）。域名白名单按一级域名 `example.com` 添加/验证即可（验证 TXT 记录名称以面板显示为准，形如 `lolia_…`，不是 `_dnsauth`；已生效的域名才能建隧道）。若日志有 `ERRO connect to local service [127.0.0.1:<端口>] failed`：把控制台拉宽看端口，必须 `13579` 且当时后端已启动（15:52 的报错早于后端 15:54 启动属正常） |

## 11. 文档索引与已知限制

- [`docs/API.md`](./docs/API.md)：服务端接口契约（认证、错误码、幂等、媒体、AI Mock、限流、数据模型）。
- [`docs/DECISIONS.md`](./docs/DECISIONS.md)：关键决策与取舍（技术栈、AI 配置、Mock 映射、图片三层、多饭搭子 + 抖音式对比条、壳层底栏/月历/最短列瀑布流/今日体重卡/服务器默认值/转场动画、来源第二行、Android 构建等）。
- [`docs/MOBILE_UI_CONTRACT.md`](./docs/MOBILE_UI_CONTRACT.md)：移动端页面与 testid/文案契约（Home / Room / Me / Auth）。
- [`docs/FEEDBACK.md`](./docs/FEEDBACK.md)：用户测试反馈逐条处理与验证（9 条 UI 反馈 + 6 条本地优先/交付反馈）。
- [`docs/evidence/`](./docs/evidence/)：390 截图 32 张 + 360 截图 10 张（共 42 张）、对比度报告 `contrast-report.md`、便携包/真实 AI 联调记录 `portable-deploy-check.md`（真机截图 `device/` 40 张含真实数据，未随公开仓库发布；自用便携包含真实数据，亦未随包发布）。
- [`DELIVERY.md`](./DELIVERY.md)：实际执行的命令/结果、E2E-01–17 映射、安全自查、未验证项与阻塞、验收清单。
- **交付物**：干净交付三件套（后端部署 zip / 公网 APK / 去敏源码 zip）与 `交付说明.md` 为内部交付物，未随公开仓库发布（记录见 `DELIVERY.md` §0/§9.8）。

**已知限制（如实声明）**：
1. **Docker 未实测**（环境无 Docker）；裸机部署路径在本机验证（服务端构建、启动、健康检查、备份/恢复、删除账号）。
2. **真机已测（四轮），模拟器/iOS/无障碍未测**：已在 vivo V2509A / Android 16 真机完成主流程冒烟、多饭搭子与对比条复验、一键启动器连接链路、以及 9 条反馈改造验收（月历/瀑布流/体重卡/纵向卡/详情纵向行/默认地址/浅色状态栏/键盘隐藏/保存）并修复 3 处外观缺陷 + 1 处对比度问题 + 1 处账号状态误报（DELIVERY §9.4/§9.5/§9.7）；Android 模拟器、iOS、200%/1.3× 系统大字体、TalkBack 读屏、相机权限拒绝/存储满/杀进程恢复仍未实测；动画流畅度仅人工观察，未量化帧率。
3. **真实 AI 已小样本联调（2026-12-16，用户本机 DeepSeek 配置）**：用户用 `配置AI.cmd` 配好真实 AI 后在 App 实测成功——营养表照片识别 → `火爆鱿鱼味香菇脆` 142 大卡（`nutrition_label`，依据：每份 30 克 595kJ≈142 大卡）、文字识别 → `鸡蛋` 75 大卡、`板面` 580 大卡；agent 复测文本 `一碗牛肉面` → 201（0.6s，真实返回 `牛肉面` 520 大卡 + 依据）与照片 `food-salad.jpg` → 201（1.4s，`鸡胸肉蔬菜沙拉` 340 大卡 + 真实依据），`/api/health` 显示 `ai:"configured"`（DELIVERY §0/§9.1/§9.6、`docs/evidence/portable-deploy-check.md`）。Mock 全链路与错误路径已由单测/E2E 覆盖；真实供应商的错误路径（401/超时/限流）与识别质量只做了少量样本抽验、未系统评估；首次接入请按 §6 核对。
4. **V1 范围**：无账号自助注销/找回密码/手机号登录/推送/轮询/多设备并发精细处理（单实例 SQLite、WAL + busy_timeout）；详情只允许修正菜名与总热量（标「手动修正」，保留原依据），不提供重量/份量/营养表手工录入。
5. **手写字体**：`LXGW WenKai` 子集（覆盖常用字 + 页面文案），生僻字/emoji 回退系统字体；见 `docs/DECISIONS.md`。
6. **E2E 依赖本机 Edge**（Playwright channel），未下载 Chromium；无 Edge 环境请切换 channel。
7. **一键启动器/便携包未实测项**：Windows 防火墙自动放行（弹 UAC，本次用 `--no-firewall` 跳过；真实双击时本机已存在同名规则）；同一 Wi-Fi 跨设备连接（真机走 USB `adb reverse`）；真实 AI 实际识别调用已由用户在本机 App 实测通过并经 agent 在便携实例复测文字/照片（见上条与 DELIVERY §9.5/§9.6）；便携包已在本机按「解压→启动→健康检查→真实 AI 文字/照片→数据→清理」实测，**尚未**在用户家庭电脑 + Lolia 公网隧道上实测（待用户按 §7.5/§7.4 部署）。用法与实测见 §4.0/§7.5 与 DELIVERY §9.5/§9.6。
