# 热量PK · 双人每日热量记录与 PK

<p align="center">
  <img src="docs/readme/hero.jpg" alt="热量PK — 两个人，一起吃出更好的自己" width="96%" />
</p>

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React-19.2-61DAFB?logo=react&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-6.4-646CFF?logo=vite&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white" />
  <img alt="Capacitor" src="https://img.shields.io/badge/Capacitor-6-119EFF?logo=capacitor&logoColor=white" />
  <img alt="Fastify" src="https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white" />
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white" />
</p>
<p align="center">
  <img alt="Tests" src="https://img.shields.io/badge/tests-219%20passed-5f7a58" />
  <img alt="E2E" src="https://img.shields.io/badge/E2E-19%20passed-5f7a58" />
  <img alt="AI" src="https://img.shields.io/badge/AI-Mock%20%7C%20OpenAI--compatible-orange" />
  <img alt="Platform" src="https://img.shields.io/badge/Android-10%2B%20%C2%B7%20Web-5f7a58" />
  <img alt="Local first" src="https://img.shields.io/badge/local--first-offline%20ready-5f7a58" />
</p>

<p align="center">
  <b>两个人，一起吃出更好的自己。</b><br/>
  拍一张、写一句，AI 估出这一餐的热量；和饭搭子每天比一比今日摄入，互相鼓励、好好吃饭。
</p>

---

## 🥗 这是什么

**热量PK** 是一个「双人 / 多人饭搭子」的每日热量记录与对比 App：**Android App（React + Capacitor）+ 可自建后端（Node/Fastify/SQLite）+ 可替换 AI 识别**。

它只做两件事：**帮你把今天吃了什么记清楚**，以及**和饭搭子比一比今天各自摄入了多少**。没有卡路里预算、没有打分排名、没有惩罚排行榜，也不提供任何医疗建议；体重目标只是按 BMI 22 粗略估算的参考值，帮你观察趋势。

- 📱 **Android 优先**：Capacitor 6 打包，本地优先缓存，弱网/断网也能用；同一套代码可在桌面浏览器直接预览。
- 🤝 **饭搭子 PK**：输入 6 位连接码互加饭搭子，可同时与多人 PK；每对饭搭子各有一张对比卡。
- 📊 **抖音直播 PK 式对比条**：中间分割点/圆钮按两边今日摄入量偏移——吃得多的人那一侧更长，相同才居中，一眼看出今天谁吃得更多。
- 🤖 **AI 识别可替换**：拍菜单/营养表/餐盘或写一句描述，AI 给出热量与依据；默认 Mock 便于联调；真实 AI 由后端配置（DeepSeek/通义/智谱/硅基流动/Kimi/OpenRouter/自定义 OpenAI 兼容接口），换供应商/模型只改后端，**不需要重新发版 App**。
- 🏠 **自托管**：账号、食物、体重、照片都在你自己的服务器上；数据只落本机 `data/`；公网访问走 HTTPS 内网穿透即可（如 Lolia FRP + Auto TLS）。

> 📖 需要完整操作/部署/排错手册？见 **[MANUAL.md](MANUAL.md)**（旧版详细 README 已迁移过去）。内部验收记录见 [DELIVERY.md](DELIVERY.md)。
>
> 🌍 **公开版说明**：本仓库为脱敏公开版——个人域名 / 联系方式 / 测试账号 / 设备信息已替换为占位符；`.env`、`data/`、`artifacts/`、`交付/`、`docs/evidence/device/`、`references/` 与内部打包脚本未随包发布（README 配图在 `docs/readme/`，`docs/evidence/` 保留 390/360 演示截图与审计记录）。

---

## 📸 界面预览

> 以下截图均由 E2E 演示账号（Mock AI）自动生成，**不含真实用户数据**；更多见 `docs/evidence/`。

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/readme/home.png" alt="主页瀑布流" width="220" /><br/><sub><b>主页</b> · 最短列瀑布流卡片 + 今日体重卡 + 月历选日</sub></td>
    <td align="center" width="25%"><img src="docs/readme/photo.png" alt="拍照识别" width="220" /><br/><sub><b>拍照识别</b> · 拍营养表/餐盘，AI 估热量并标注来源</sub></td>
    <td align="center" width="25%"><img src="docs/readme/room-pairing.png" alt="房间未配对" width="220" /><br/><sub><b>找到饭搭子</b> · 6 位连接码，可复制/分享/刷新</sub></td>
    <td align="center" width="25%"><img src="docs/readme/room-pk.png" alt="房间多饭搭子" width="220" /><br/><sub><b>房间 · 今日 PK</b> · 多饭搭子纵向对比卡 + 抖音式对比条</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/readme/room-detail.png" alt="全屏 PK 详情" width="220" /><br/><sub><b>PK 详情</b> · 左我右 TA，两列纵向美食清单</sub></td>
    <td align="center"><img src="docs/readme/room-history.png" alt="历史 PK" width="220" /><br/><sub><b>历史回顾</b> · 月历/翻页回看那天的 PK</sub></td>
    <td align="center"><img src="docs/readme/weight.png" alt="体重目标" width="220" /><br/><sub><b>体重目标</b> · BMI 22 参考目标、趋势与历史</sub></td>
    <td align="center"><img src="docs/readme/me.png" alt="我的" width="220" /><br/><sub><b>我的</b> · 体重目标、体重记录、资料与设置</sub></td>
  </tr>
</table>

**小屏适配**（360×640 实测，全部无横向滚动/溢出）：

<p align="center">
  <img src="docs/readme/360-home.png" alt="主页 360" width="170" />
  &nbsp;
  <img src="docs/readme/360-room.png" alt="房间 360" width="170" />
  &nbsp;
  <img src="docs/readme/360-detail.png" alt="详情 360" width="170" />
  &nbsp;
  <img src="docs/readme/360-me.png" alt="我的 360" width="170" />
</p>

---

## ✨ 功能特性

### 记录与识别

| 能力 | 说明 |
| --- | --- |
| 🍚 拍照识别 | 拍餐盘、菜单或营养成分表；后端 AI 实测可区分「按营养表计算」与「按份量估算」，非食物会被拒绝并提示重拍；原图只留在本机，上传的压缩图/缩略图在服务器 |
| ✍️ 文字添加 | 一句「一碗牛肉面」即可；AI 给出热量、识别依据与原始描述；网络失败可在弹层内原样重试（同一请求幂等，不重复记账） |
| 🛠️ 修正与删除 | 详情可改名称/热量（来源变为「手动修正」，原始识别依据保留）；删除需二次确认 |
| 🧾 记录详情 | 食物名、热量、来源（AI 估算/营养表/手动修正）、识别依据、原始描述、记录时间 |
| 📅 月历与历史 | 主页顶部标题点开月历选日（未来不可选）；历史日期只读，可一键回到今天；房间同样可翻看历史 PK |

### 双人 / 多饭搭子 PK

| 能力 | 说明 |
| --- | --- |
| 🤝 连接码配对 | 6 位连接码可复用（不消耗）；一人一码，可随时刷新；对方输入你的码 → 预览确认 → 配对成功 |
| 👥 多饭搭子 | 一人可同时与多人配对；房间页纵向列出每位饭搭子的今日 PK 卡；`+ 添加饭搭子` 继续加人 |
| 🎚️ 抖音式对比条 | 圆钮 = 两段分界点：`share = 我 / (我 + 对方)`；我更多偏右、对方更多偏左、相同（含 0:0）居中；纯视觉刻度不是占比条（两端颜色各代表一方） |
| 🔍 全屏对比详情 | 点任一对比卡进入全屏：大号合计、对比条、左右两列纵向美食清单（我 / TA），带对方食物缩略图；可刷新或解除该房间配对 |
| 🕰️ 历史 PK | 翻到过去日期只显示当天已配对的饭搭子，标「已配对 · 历史PK」，无今日操作入口 |
| 🧹 解除配对 | 任意一方可按房间解除；解除后只剩「未配对」与可复用连接码；对方刷新后变为未配对（不删除各自记录） |

### 我的 / 体重 / 设置

| 能力 | 说明 |
| --- | --- |
| ⚖️ 体重目标 | 按身高与 BMI 22 估算参考目标；显示初始体重、当前体重、目标体重、还差多少、进度条与「仅供参考」声明 |
| 📈 体重记录 | 每日一条（同日再存即更新）；主页卡片可直接更新今日体重；体重页与「查看全部」分页加载更早记录（每页 14 条） |
| 👤 个人信息 | 昵称、8 个手绘风头像、身高（改身高会按初始体重重算目标，初始体重不变） |
| ⚙️ 设置 | 仅保留隐私说明、关于、退出登录（退出前二次确认）。**App 内没有服务器地址设置**：连接地址在构建 APK 时写死 |
| 🔐 隐私说明 / 关于 | 数据去向、AI 识别说明、本地优先与离线行为、非医疗建议声明 |

### 本地优先（v1.0.0）

| 能力 | 说明 |
| --- | --- |
| ⚡ 秒开 | 主页/房间/我的/体重/历史/资料先渲染本地缓存，再后台同步；后端不可达时直接进 App，不弹「连接失败」页 |
| 📦 数据归属 | **自有数据全在本机**：主页食物、体重、目标、资料、自己的照片（原生原图+压缩图）、最近体重记录；**PK 页只拉对方数据 + 对方缩略图**（`GET /api/pk` 不含 `me`，`GET /api/sync` 不带房间数据） |
| ✍️ 乐观更新 | 添加/修正/删除/记体重/改资料先改本地 UI，再后台提交；慢网下操作立即生效 |
| 🔁 断网重放 | 失败操作进 pending 队列；联网 / 回到前台自动重放；服务端永久拒绝时回滚本地并 toast 说明；连接码、配对、解绑等强一致操作保持在线校验 |
| 🌐 旧后端兼容 | 若后端没有 `/api/sync`、`/api/pk`（旧版），App 自动回退到旧接口，仍可正常使用（只是没有聚合与本地优先收益） |
| 🖼️ 图片缓存 | 自己的图优先本地原图；对方图只取缩略图（≤320px）并持久缓存到原生文件，不重复下载大图 |

---

## ⚡ 本地优先：快、还能离线

```
本机（App / 浏览器）                          服务器（自建）
┌────────────────────────────┐            ┌──────────────────────────┐
│ 页面                        │            │ Fastify REST API         │
│  ▼ 先渲染                   │            │  /api/sync  我的数据聚合  │
│ 本地缓存 rp.data.<server>_  │◄───同步───►│  /api/pk    仅对方数据    │
│ <userId>（localStorage）    │            │  /api/foods* /weights    │
│  ▼ 操作                     │            │  /api/room   /pairing/*  │
│ 乐观更新 + pending 队列      │───重放───►│  /api/media/:id          │
│  ▼                          │            └───────────┬──────────────┘
│ 图片缓存（自己的原图/对方缩略图）│                       │
└────────────────────────────┘                  SQLite + uploads/ + AI
```

- **主页**：只请求 `GET /api/sync`（不请求 `/api/pk`、`/api/foods`）；房间：只请求 `GET /api/pk` + `GET /api/sync`（不请求 `/api/foods`、`/api/room`）。
- **公共 PK 数据只含对方**：`/api/pk` 的房间对象只有 `other`（昵称/头像/合计/食物列表），不含 `me`/`me_total`；本地 PK 缓存同样只存对方数据。
- **媒体**：服务端响应 `Cache-Control: private, max-age=31536000, immutable`（404/401 为 `no-store`）；App 侧再叠一层持久文件缓存。
- 详见 [docs/DECISIONS.md](docs/DECISIONS.md) §I 与 [docs/MOBILE_UI_CONTRACT.md](docs/MOBILE_UI_CONTRACT.md) §4.3。

---

## 🧱 技术栈与架构

| 层 | 技术 |
| --- | --- |
| 移动端 | React 19.2 · Vite 6 · TypeScript 5.7 · React Router 6（HashRouter）· Capacitor 6（Android 工程已生成）· 手写 CSS 设计系统（无 UI 框架） |
| 后端 | Node 22（ESM）· Fastify 5 · `node:sqlite`（WAL，内置迁移 001/002）· Zod 校验 · Sharp 图片压缩 · 自定义 AI 适配层（Mock / OpenAI 兼容） |
| 共享 | `packages/shared`：日期/校验/体重目标/PK 占比等纯函数与 DTO 类型（前后端同源） |
| 测试 | Vitest（219 单测）+ Playwright（19 E2E，Edge channel，真实 HTTP + Mock AI） |
| 构建/交付 | pnpm workspace 9 · Gradle 8（debug APK）· 便携后端包（自带 `node.exe`）· 去敏源码包 |

```mermaid
flowchart TB
  subgraph Client["📱 apps/mobile · React 19 + Vite + TS + Capacitor 6"]
    Pages["12 个页面（HashRouter）"] --> Lib["lib: localData · localSync · api · media · pk · capture"]
  end
  subgraph Server["🖥️ apps/server · Node 22 + Fastify 5 + SQLite + Sharp"]
    Routes["REST 路由"] --> Services["services: 认证 · 食物 · 体重 · 配对 · 同步 · PK · 媒体"]
    Services --> DB[("SQLite WAL<br/>001_init / 002_multi_buddy")]
    Services --> AI["AI 适配层<br/>Mock / OpenAI-compatible（文本+视觉）"]
    Services --> Files[("uploads/<br/>原图 · 缩略图 · 展示图")]
  end
  Shared["📦 packages/shared · 纯 TS 领域逻辑与类型"]
  Client <-->|"REST /api + Bearer Token"| Server
  Client --- Shared
  Server --- Shared
```

**主要接口**（完整契约见 [docs/API.md](docs/API.md)）：

| 分组 | 接口 |
| --- | --- |
| 健康 | `GET /api/health` |
| 账号 | `POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/logout` · `GET/PATCH /api/me` · `POST /api/me/onboarding` |
| 体重 | `GET /api/weight-goal` · `GET/POST /api/weights` |
| 食物 | `GET /api/foods?date=` · `POST /api/foods/text` · `POST /api/foods/photo` · `PATCH/DELETE /api/foods/:id` |
| 同步 / PK | `GET /api/sync?date=`（我的数据聚合）· `GET /api/pk?date=`（仅对方数据）· `GET /api/room`（旧接口/兼容） |
| 配对 | `POST /api/pairing/preview` · `POST /api/pairing/confirm` · `POST /api/pairing/refresh-code` · `DELETE /api/pairing/:roomId` |
| 媒体 | `GET /api/media/:imageId?variant=thumb\|display` |

---

## 🚀 快速开始

**环境要求**：Node **22.x**（实测 22.24.0；Node 26 与 `node:sqlite` 等不兼容，不建议）· pnpm **9.15.9**；E2E 需本机 Edge 浏览器；打 APK 需 JDK 17 + Android SDK Platform 34（`ANDROID_HOME` + `local.properties`）。

### 方式 A：Windows 一键后端（推荐只想先把 App 跑起来）

仓库根目录自带两个双击脚本（纯 ASCII 批处理，稳定不闪退）：

1. **`配置AI.cmd`**（可选）——向导式配置真实 AI：选服务商（DeepSeek / 通义 / 智谱 / 硅基流动 / Kimi / OpenRouter / 自定义 OpenAI 兼容）→ 粘贴 API Key → 写入 `.env`。不配置则默认 **Mock 模拟识别**，可先跑通全流程。
2. **`启动后端.cmd`** ——自动找 Node 22/自带 `node.exe` → 读 `.env` → 端口冲突检测 → 自动放行 Windows 防火墙（仅专用网络）→ 检测到 USB 调好的安卓机时自动 `adb reverse` → 健康检查 → 打印连接面板（本机/局域网/USB 地址、默认地址说明）。

默认 `http://127.0.0.1:13579`（`.env` 的 `PORT` 可改；公网版 APK 用这个端口，见下）。也可命令行：`pnpm start:backend` 或 `node scripts/start-backend.mjs --port 13579 --mock`。

### 方式 B：源码开发

```powershell
pnpm install
copy .env.example .env        # macOS/Linux: cp .env.example .env
pnpm dev:server               # 后端 tsx watch（默认 13579，读根 .env）
pnpm dev:mobile               # Vite 预览（5173；/api 代理到 127.0.0.1:13579，可用 VITE_API_PROXY 改）
```

手机真机联调（Android，USB 调试）：`adb reverse tcp:13579 tcp:13579`，然后装 debug APK 或 `pnpm --filter @reliang-pk/mobile android:sync` 后用 Android Studio 运行；App 默认连 `http://127.0.0.1:13579`。

### 方式 C：构建与 APK

```powershell
pnpm typecheck
pnpm test                     # 219 单测（shared 19 + server 105 + mobile 95）
pnpm build                    # mobile dist + server dist

# 调试版 APK（默认服务器 http://127.0.0.1:13579；USB + adb reverse 或同一 Wi-Fi 需改址）
pnpm --filter @reliang-pk/mobile exec cap sync android
cd apps\mobile\android; .\gradlew.bat assembleDebug

# 公网版 APK（默认服务器写死为你的公网域名；换域名必须重打）
$env:VITE_DEFAULT_SERVER='https://pk.example.com'
pnpm --filter @reliang-pk/mobile build
pnpm --filter @reliang-pk/mobile exec cap sync android
cd apps\mobile\android; .\gradlew.bat assembleDebug
```

> 构建产物在 `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`。debug 签名与本机 `~/.android/debug.keystore` 绑定：同一台电脑重打可覆盖安装；换电脑/换签名需先卸载旧版。

### 方式 D：跑测试

```powershell
pnpm test                                   # 219 单测，约 10s，无需网络
pnpm --filter @reliang-pk/server build      # E2E 前置（webServer 跑 dist/index.js）
pnpm test:e2e                               # 19 个 Playwright 用例，约 1.4 分钟
node scripts/contrast-check.mjs             # WCAG 对比度审计 → docs/evidence/contrast-report.md
```

E2E 使用独立数据目录 `.e2e-data/`、后端 8791、Vite 5199、Mock AI；不会碰你的 `data/`。若 8791/5199 被占用会直接报错，先关掉占用进程。

---

## 📦 部署与公网访问

### 发布包（内部交付物，未随公开仓库发布）

项目另产出过发布物：**干净后端便携包**（Windows、自带 Node 22、无 API Key、`data/` 为空）、**公网版 APK**（默认 `https://pk.example.com`；换域名用 `VITE_DEFAULT_SERVER` 重打）、**去敏源码包**，以及当前这个**公开版仓库快照**（本仓库即为其内容：README + MANUAL + 公开文档 + 源码 + 测试 + 390/360 演示截图 + README 配图）；用法与哈希记录在 `DELIVERY.md` 与 `MANUAL.md` §9（`交付/` 目录本身未纳入公开仓库）。公开仓库可直接按上方「快速开始」从源码运行、测试与构建。

### 公网访问（HTTPS 内网穿透）

后端跑在家里/办公室的 Windows 电脑上，App 通过公网 HTTPS 域名访问：

1. 部署机解压干净后端包 → `配置AI.cmd` 填 AI Key（可不填，先用 Mock）→ `启动后端.cmd`，确认 `http://127.0.0.1:13579/api/health` 返回 `ok:true`。
2. 用内网穿透把本机 `127.0.0.1:13579` 以 **HTTPS** 暴露到你的域名（例如 Lolia FRP：新建 `HTTPS` 隧道，本地 `127.0.0.1:13579`，远程 `pk.example.com`，节点选可用节点，域名加入并验证白名单）。
3. **务必在隧道「高级配置」里打开 `Auto TLS`** 并重启隧道（首次申请证书约几十秒）。未开 AutoTLS 的 HTTPS 隧道会把 TLS 原样透传给本机明文 HTTP 后端，客户端会报 TLS 握手错误/`ERR_SSL_WRONG_VERSION_NUMBER`。日志出现「证书已就绪」后，用**手机流量**访问 `https://pk.example.com/api/health` 验证。
4. `.env` 保持 `TRUST_PROXY=true`（在穿透/反代后取真实客户端 IP 与限流）；App 端用公网版 APK 即可。

> 换域名/换端口：改 `.env` 的 `PORT` 与隧道本地地址；公网版 APK 需用 `VITE_DEFAULT_SERVER=https://<新域名>` 重新构建。家庭宽带无公网 IP 时，内网穿透或把后端放到云服务器（Linux/Docker 见下）均可。

### Linux / Docker 部署

- `apps/server/Dockerfile` + 根目录 `docker-compose.yml`：`docker compose up -d --build`，把 `data/` 与 `uploads/` 挂载为卷，按 `.env` 配 AI 与端口；健康检查 `GET /api/health`。
- 裸机（Node 22 + pnpm）：`pnpm install --prod` 后 `pnpm --filter @reliang-pk/server build && pnpm --filter @reliang-pk/server start`；由 systemd/PM2 托管，前面接 Nginx/Caddy 反代 HTTPS 并 `TRUST_PROXY=true`。
- 详细步骤、防火墙、备份恢复、删账号见 [MANUAL.md](MANUAL.md) §7–§8。代码中已实测裸机部署与健康检查；**Docker 未在本机实测**（开发机无 Docker），首次使用请先 `docker compose config` 检查。

### 备份与删账号

- 备份 = 打包部署机 `data/app.db`（SQLite 库，WAL 模式下可同时拷 `-wal`/`-shm` 或用 `.backup`）与 `data/uploads/`；迁移到新机器把两者拷过去即可。
- 删除某账号及服务端数据：`node scripts/delete-user.mjs --username <用户名>`（会级联清理食物、体重、配对房间、上传图片）；脚本在源码包/便携包根目录。

---

## ✅ 测试与质量

| 项目 | 结果（v1.0.0，2026-12-16 复跑） |
| --- | --- |
| 类型检查 | ✅ `pnpm typecheck` 三包通过 |
| 单元/集成测试 | ✅ **219 passed**：shared 19 · server 105（含 `/api/sync`、`/api/pk`、幂等、多饭搭子、媒体权限、安全边界）· mobile 95（`localData` 22、`localSync` 16、`localStore`、`pk`、`errors`、`date`、`server`） |
| E2E（Playwright/Edge，Mock AI，真实 HTTP） | ✅ **19 passed（约 1.4 分钟）**：`01-auth` 4 · `02-home` 4 · `03-pairing-room` 2 · `04-me-weight` 2 · `05-settings-security` 2 · `06-visual-360` 1 · `07-local-first` 3 · `smoke` 1 |
| 本地优先 E2E（`07-local-first`） | ✅ 断网/后端不可达时缓存秒开且无连接失败页；请求审计（主页仅 `/api/sync`；房间仅 `/api/pk`+`/api/sync`；`/api/pk` 无 `me`；本地 PK 缓存只含对方）；慢网乐观修正（PATCH 延迟 1.6s 下卡片立即更新并最终落库、刷新保留） |
| 视觉规格 | ✅ 390×844 与 360×640 两档无横向滚动/无溢出；360 下连接码 6 格一行、对比卡纵向全宽、详情两列纵向行、底栏 360 铺满、PK 条几何按占比偏移（误差 ≤1.6px） |
| 对比度（WCAG 2.1） | ✅ **35 组文本最低 4.57:1**（AA 4.5 要求）· **10 组非文本 UI 最低 3.03:1**（3:1 要求）→ `docs/evidence/contrast-report.md` |
| 真机 | ✅ vivo V2509A（Android 16，1080×2344，密度 480 → CSS 360×723）五轮实测：APK 安装运行、注册登录建档、文字+真实 AI 拍照识别、饭搭子配对/多饭搭子/详情/解绑/历史、月历、体重卡、键盘避让（底栏隐藏）、浅色状态栏、本地优先秒开与**断网重开**（停掉后端后重开 App 仍显示缓存主页/房间） |
| 截图证据 | 44 张（390×844 与 360×640，`docs/evidence/`）；另有 40 张真机整屏（含真实数据）未随公开仓库发布 |

**真机环境备注**：设备为 vivo V2509A（Android 16 / API 36）；APK 为 debug 签名。已知未覆盖项见下节。

---

## 📁 仓库结构

```
热量PK/
├─ apps/
│  ├─ mobile/                 React 19 + Vite + TS + Capacitor 6
│  │  ├─ src/pages/           登录/注册/建档/主页/房间/我的/体重/体重历史/资料/设置/隐私/关于
│  │  ├─ src/components/      DateBar · CalendarSheet · Sheet · Toast · TabBar · PkBar · Avatar · Icons …
│  │  ├─ src/lib/             localData · localSync · api · media · localStore · pk · capture · image · errors …
│  │  ├─ src/styles/ + theme.css   设计 tokens 与页面样式（无 UI 框架）
│  │  ├─ src/assets/          图标、8 个头像、手绘装饰 SVG、字体（LXGW WenKai / Noto Serif SC，附 OFL 许可）
│  │  └─ android/             Capacitor Android 工程（debug 构建）
│  └─ server/                 Node 22 + Fastify 5 + node:sqlite + Sharp + AI 适配层
│     ├─ src/routes/          auth · me · weights · foods · room · pairing · sync · media · health
│     ├─ src/services/        认证、食物/幂等、体重目标、配对/多房间、PK、同步、媒体
│     ├─ src/ai/              Mock 与 OpenAI-compatible 适配（文本/视觉）
│     ├─ src/db/migrations/   001_init.sql · 002_multi_buddy.sql
│     └─ tests/               Vitest（9 文件 105 用例）
├─ packages/shared/           日期/校验/体重目标/PK 占比等纯函数与类型
├─ e2e/                       Playwright：01-auth · 02-home · 03-pairing-room · 04-me-weight · 05-settings-security · 06-visual-360 · 07-local-first · smoke
├─ scripts/                   start-backend（一键后端/配置向导）· build-portable · contrast-check · delete-user · backup/restore · fixtures
├─ docs/                      API.md · DECISIONS.md · MOBILE_UI_CONTRACT.md · FEEDBACK.md · readme/（配图）· evidence/（截图与审计报告）
├─ 启动后端.cmd · 配置AI.cmd   Windows 一键启动与 AI 配置向导
├─ MANUAL.md                  详细手册（运行/部署/AI 配置/E2E/APK/安全/备份/FAQ）
└─ DELIVERY.md                内部验收记录（需求矩阵、偏差、未验证项）
```

---

## 📚 文档索引

| 文档 | 内容 |
| --- | --- |
| [README.md](README.md) | 你正在看的项目展示页（功能、截图、快速开始、部署概览） |
| [MANUAL.md](MANUAL.md) | **详细手册**：运行、部署（Docker/裸机/便携包/内网穿透）、AI 配置、E2E、APK 构建、安全、备份与删除账号、FAQ |
| [docs/API.md](docs/API.md) | 移动端 ↔ 后端唯一契约（`/api/sync`、`/api/pk` 含本地优先与兼容回退） |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 关键取舍与理由（多饭搭子、PK 占比、本地优先 §I、向量与版本等） |
| [docs/MOBILE_UI_CONTRACT.md](docs/MOBILE_UI_CONTRACT.md) | 页面结构、testid、文案与本地优先行为契约 |
| [docs/FEEDBACK.md](docs/FEEDBACK.md) | 用户测试反馈 1–15 条：处理结果与验证方式 |
| [DELIVERY.md](DELIVERY.md) | 内部验收记录：需求矩阵、实际命令结果、E2E 映射、已知偏差与未验证项 |
| `docs/evidence/` | 390/360 演示截图、对比度报告、便携包验证记录（真机截图未随公开仓库发布） |

---

## ⚠️ 已知限制与声明

- **Android 优先，但未上架**：以 debug 签名 APK 交付（APK 为构建产物，未随公开仓库发布，可由源码自行构建）；iOS 未做；Web 端可预览/调试（无 PWA 离线壳，离线能力在原生 App 内完整体验）。
- **公网连通依赖你的穿透/服务器**：内置公网版 APK 默认 `https://pk.example.com`，仅在该域名指向你的后端时可用；自建请按「部署与公网访问」改域名重打。公网链路的实际速度取决于穿透节点 RTT 与后端所在网络；本地优先已把「自有数据读取」与「首页/房间打开」从网络往返中移出，但跨网络首次拉取对方数据仍需一次 RTT。
- **AI 是估算**：Mock 模式是固定映射（用于联调/演示）；真实效果取决于你选的服务商与模型、照片清晰度与描述完整度。所有热量均为估算值，**不构成医疗或营养建议**；体重目标按 BMI 22 估算，仅作参考。
- **本地缓存与多设备**：本地优先按「账号 + 服务器地址」隔离缓存；当前是「单设备本地缓存 + 服务端权威同步」，**不支持同一账号多设备同时离线编辑的冲突合并**（以后写覆盖为准，pending 重放按时间顺序）；退出登录会保留本地数据、清除待同步队列与内存图片缓存（重新登录同账号可继续使用）。切换/清空浏览器站点数据或卸载 App 会清掉本地缓存（服务端数据仍在）。
- **旧后端兼容降级**：后端缺少 `/api/sync`、`/api/pk` 时自动回退旧接口，此时没有聚合/本地优先收益，但功能可用；建议部署机升级到 v1.0.0 后端（见 MANUAL §7.4）。
- **未实测/未覆盖项**（如实标注）：Docker 实机（开发机无 Docker，仅静态检查与 compose 文件）、除 Lolia AutoTLS 之外的穿透/反代厂商实装、真机 200% 字体缩放/Android 1.3× 大字体与 TalkBack 读屏、独立渗透测试、iOS、长时间弱网压测与多端并发冲突场景。
- **许可**：仓库当前未附带 `LICENSE` 文件；如需公开/商用请先补充许可。字体 LXGW WenKai 与 Noto Serif SC 采用 SIL Open Font License 1.1（许可文本见 `apps/mobile/src/assets/fonts/`）；应用图标、头像与手绘装饰为项目自制 SVG。

---

## 🙏 致谢

- [LXGW WenKai / 霞鹜文楷](https://github.com/lxgw/LxgwWenKai) 与 [Noto Serif SC](https://fonts.google.com/noto/specimen/Noto+Serif+SC) 提供手写/衬线中文字体（SIL OFL 1.1）。
- React、Vite、Capacitor、Fastify、Sharp、Playwright、Vitest 等开源项目。
- 以及每一位愿意认真吃饭、好好记录的你 🍚
