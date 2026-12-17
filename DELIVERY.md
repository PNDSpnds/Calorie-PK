# 交付验证记录 — 热量PK v1.0.0

- 交付日期：2026-12-16（Asia/Shanghai）
- 交付版本：v1.0.0（移动端 `1.0.0` / versionCode 2；服务端 `1.0.0`，`APP_VERSION=1.0.0`；共享包 `1.0.0`）
- 实现：DeepSeek Harness 编码 agent。首轮主体由 lead 独立完成（原计划的后端/移动端子 agent 曾因 `ACCOUNT_QUOTA; HTTP status: 402` 全部失败，未产出代码，见 §9）；**10:40 用户追加「多饭搭子 + 抖音式对比条」需求**后，由 lead 拆解契约/测试/验收并集成，子 agent `backend-multi`（服务端多房间/配对/媒体/测试）与 `mobile-room-multi`（`PkBar`/`RoomPage`/`room.css`/单测）并行实现（子 agent 额度已恢复）；**15:00–15:25 用户 9 条测试反馈 UI 改造轮**（m04173「以第一性原理去改」）：lead 实现壳层底栏/月历/最短列瀑布流/今日体重卡/服务器默认值/状态栏/转场动画、重写 E2E 并更新文档/APK，子 agent `teammate-room` 并行重写房间页（仅 `RoomPage.tsx` + `room.css`：纵向全宽卡 + 详情两列纵向行）
- 验收人 / 验收日期：**（待用户/评审填写）**
- 原则：本文件只记录**实际执行过**的命令与结果；未验证项逐条列在 §9，不把“计划/应该”写成“已完成”。
- 📦 **公开版说明**：本仓库为脱敏公开版——个人域名 / 联系方式 / 测试账号 / 设备序列号已替换为占位符；`.env`、`data/`、`artifacts/`、`交付/`、`docs/evidence/device/`、`references/` 与内部打包脚本（`build-deliverables.mjs` / `build-readme-assets.mjs` / `build-public.mjs`）未随包发布；文中涉及的「交付/」「artifacts/」「docs/evidence/device/」路径、大小与哈希为原交付记录。

---

## 0. 交付状态一览

| 维度 | 结果 |
| --- | --- |
| 单元/集成测试 | ✅ `pnpm test` → **219 passed**（shared 19 + server 105 + mobile 95；本地优先轮新增 server 6（`local-first.test.ts`：`/api/sync`、`/api/pk`）+ mobile 38（`localData` 22、`localSync` 16）） |
| 类型检查 | ✅ `pnpm typecheck` → 3 个 workspace 包全部通过 |
| 构建 | ✅ `pnpm build` → 移动端 Vite 构建 + 服务端 `tsc` 构建通过 |
| E2E（Playwright） | ✅ **19 passed（全量约 1.4 分钟；本地优先 E2E 补测 18:33 复跑）**：7 个业务 spec + smoke；含 360×640 视觉规格与 `07-local-first`（3 用例：断网秒开/请求审计+本地 PK 缓存/慢网乐观修正；旧后端 404 回退由 `localSync` 单测覆盖）；分项见 §4 | 
| 视觉/对比度 | ✅ 对比度报告 **35 项文本（最低 4.57:1）+ 10 项非文本（最低 3.03:1）+ 2 项参考**全部通过（UI 改造轮新增月历选中/今天、体重卡「更新」与图标、卡片边框；体重卡「更新」原 4.46 → 改 `sage-700` 后 6.87）；390/360 截图 **42 张**（390 32 张 + 360 10 张）+ `contrast-report.md` + **真机整屏截图 40 张**（`docs/evidence/device/`，新增 `36–40` 本地优先/离线实测）+ 便携包/真实 AI 联调记录 `portable-deploy-check.md`；`docs/evidence/` 共 **84** 文件 |
| Android APK | ✅ 两个 APK（**v1.0.0 本地优先版，17:10 构建**）通过 `apksigner`/`aapt2` 复核：**调试版** `artifacts/apk/reliang-pk-1.0.0-debug.apk`（**10,407,741 bytes ≈ 9.93 MiB**，默认 `http://127.0.0.1:13579`，`sha256 44E3ACDFED2528D1497D8FA7C621733E3BB9CCB74C59F5DA2B29B7E7E57FD988`）；**公网版** `artifacts/apk/reliang-pk-1.0.0-public.apk`（10,558,542 bytes ≈ 10.07 MiB，默认 `https://pk.example.com`，`sha256 FC7841EBE8678F0D2C501D31446F1143D9C050B0266A595BD3125A2D7D965E29`）；调试版**已在真机安装并完成第五轮本地优先/离线实测**（§9.8），随后手机装回公网版 v1.0.0；公网版截至交付**未在真机 + 公网链路实测**（留待用户） |
| 真机实测（USB 调试） | ✅ 五轮实测（vivo V2509A / Android 16）：第一轮登录/注册/建档/主页文字+拍照（系统相机）/详情修正删除/房间配对·刷新·解绑·重配对/我的·体重·历史·资料·设置·隐私·关于/退出重登/本地原图/键盘；第二轮多饭搭子同码添加与解绑；第三轮一键启动器 + 自动 `adb reverse`；第四轮 9 条反馈改造（月历/瀑布流/纵向卡/详情纵向行/体重卡/底栏隐藏/浅色状态栏，§9.7）；第五轮（17:14–17:17，本地优先 v1.0.0）：`demo_buddy` 登录 → 主页 58.0 kg + 鸡蛋/苹果（本地数据 `rp.data.http___127.0.0.1_13579_<uid>`）→ 房间 170:797 卡 + demo 照片以 blob 缩略图显示 → **停后端后 force-stop 重启：主页/房间直接读缓存、无 `connection-error`** → 重启后端刷新重新同步 → 手机装回公网版（§9.8） |
| 用户 9 条测试反馈（UI 改造轮） | ✅ 全部完成并验证：月历选日、最短列瀑布流、底栏不随键盘上移、主页今日体重卡、登录页取消服务器设置（含注册/设置/断线页；默认 `127.0.0.1:13579`，`VITE_DEFAULT_SERVER` 可覆盖）、房间纵向卡、详情两列纵向行（去 `+N`）、Android 浅色状态栏、页面/弹层/详情/tab 转场动画；逐条处理与验证见 `docs/FEEDBACK.md`，实现/验证见 §9.7 与 MANUAL §4/§9 |
| 一键后端启动器 | ✅ `scripts/start-backend.mjs` + 根 `启动后端.cmd` / `配置AI.cmd` 实测：Mock 首启（自动生成 `.env`、自动构建、健康检查 200、面板打印）、已有服务复用、真实 AI 配置路径、真机 USB 自动 `adb reverse` + App 连接成功；用户随后用 `配置AI.cmd` 配好真实 DeepSeek 并在 App 实测（见「真实 AI」行与 §9.5 末尾） |
| 便携部署包（家里 Windows 机，无 Node） | ✅ `artifacts/deploy/reliang-pk-backend-portable.zip`（**62.4 MB / 65,458,388 B**，`sha256 2FF05FCB54FBBA1F593C5D0A80414FE0468FD3E055945E761E78F8376F6B029E`；17:12 重建 v1.0.0：自带 Node 22 + hoisted 生产依赖 + `.env` + `data/`（3 用户/10 食物/2 房间）+ 两个 v1.0.0 APK；**含真实 API Key 与用户数据，仅本机自用勿外传**）；首版 13:33、15:33 版均已在本机解压启动并跑通真实 AI（§9.6）；用户已在家里电脑跑起该包并接通 Lolia 隧道（16:13 `https://pk.example.com/api/health` 200，Auto TLS 自动证书）；**家居机目前仍是 15:33 旧后端（不含 `/api/sync`、`/api/pk`，App 会自动回退兼容旧接口）**——升级方法：解压 `交付/reliang-pk-backend-portable-v1.0.0-clean.zip`，把旧目录的 `data/` 拷进新目录，双击 `启动后端.cmd` 按提示补 AI Key 即可 |
| 干净交付三件套（`交付/`） | ✅ 由 `node scripts/build-deliverables.mjs` 生成（`交付/交付说明.md`）：① `reliang-pk-backend-portable-v1.0.0-clean.zip`（**46,738,623 B ≈ 44.6 MB**，`sha256 3cd7ffd2…387f9143`；无 `.env` 真实 Key、无用户数据、`data/` 为空、默认 Mock；已解压实测：Mock 启动 `/api/health` 200 + 自动建空库）；② `reliang-pk-1.0.0-public.apk`（10,558,542 B，`sha256 fc7841eb…2d7d965e29`，默认 `https://pk.example.com`）；③ `reliang-pkv1.0.0-源码.zip`（**7,343,806 B ≈ 7.0 MB / 280 文件**，`sha256 fd5bb593…2b2a5601`；含新 `README.md` 展示页、`MANUAL.md` 详细手册、`docs/readme/` 14 张配图、`e2e/07-local-first.spec.ts`；无 `.env`/密钥/`data/`/`artifacts/`/`docs/evidence/`/`DELIVERY.md`/`docs/FEEDBACK.md`/APK/日志，个人域名/IP/联系方式/设备序列号已替换为占位符，残留扫描 0）；④ **公开版快照** `reliang-pkv1.0.0-公开版.zip`（**≈ 9.1 MB / 324 文件**；大小/哈希以 `交付/公开版说明.md` 为准；可直接公开的脱敏仓库快照：含 README/MANUAL/DELIVERY/FEEDBACK/API/DECISIONS/CONTRACT/docs/readme 14 图/docs/evidence 44 文件/提示词/源码/e2e/公开 scripts；排除 `.env`/`data/`/`artifacts/`/`交付/`/`docs/evidence/device/`（真机 40 张）/`references/`/内部打包脚本；残留扫描 0；说明见 `交付/公开版说明.md`） |
| 裸机部署 | ✅ 本机验证：构建产物启动、`/api/health` 200、`pnpm deploy --prod` 产物可独立启动、备份/恢复/删账号演练通过；**便携包**（hoisted 依赖 + 自带 Node）解压双击即可启动（§9.6） |
| Docker | ⚠️ **未实测**（环境无 Docker）；`Dockerfile` / `docker-compose.yml` 已按规范编写并静态走查 |
| 真实 AI | ✅ **已联调（用户本机 DeepSeek 配置，2026-12-16）**：用户通过 `配置AI.cmd` 配好真实 AI（`.env`：`AI_MOCK=0`、`AI_BASE_URL=https://api.deepseek.com`、`AI_MODEL=deepseek-flash`）并在 App 实测：营养表照片识别 → `火爆鱿鱼味香菇脆` 142 大卡 `nutrition_label`（依据：每份30克 595kJ≈142大卡）、文字识别 → `鸡蛋` 75 大卡、`板面` 580 大卡（真实 AI 返回，见 `data/app.db`）；agent 复测 `POST /api/foods/text`「一碗牛肉面」→ 201（0.6s，真实返回 `牛肉面` 520 大卡 + 依据）与 `POST /api/foods/photo`（`food-salad.jpg`）→ 201（1.4s，`鸡胸肉蔬菜沙拉` 340 大卡 + 真实依据，§9.6），`/api/health` `ai:"configured"`（端口 13579）。真实供应商错误路径（401/超时/限流）与质量系统评估未做；自动化 E2E 仍只跑 Mock |
| 本地优先（A 方案 + 本地缓存） | ✅ 数据归属：本机存全部自有数据（主页食物/体重/目标/资料/自己的照片/最近体重记录），**房间页只拉对方数据 + 对方缩略图**（`GET /api/pk` 不含 `me`；`GET /api/sync` 不带房间数据）；离线/弱网可用（缓存秒开、乐观更新 + pending 重放 + 永久失败回滚 + 旧后端 404 自动回退）；单测 +38、E2E +3（`07-local-first`：断网秒开/请求审计/慢网乐观修正；旧后端 404 回退由 `localSync` 单测覆盖）全通过；真机离线实测通过（§9.8）；后端 105 测试 / `docs/API.md` 已更新 |
| 已知 P0/P1 缺陷 | 无已知 P0/P1；真机五轮共发现并修复 3 处外观/对比度缺陷（登录输入框图标压占位符、360 房间合计重叠、PK 条非文本对比度、体重卡「更新」4.46→6.87）与 1 处账号状态误报（`wasPaired` 按账号隔离）；UI 改造轮修正 2 处 E2E 断言缺陷（转场 `translateY`、滚动容器误取 `window`）；本地优先轮另修 1 处体重记录「查看全部」无法加载更早记录（改为 `loadOlderWeights` 分页）与若干测试代码问题（见 §9.8）；P2/限制见 §9 |

---

## 1. 验证环境（实际使用）

| 项 | 值 |
| --- | --- |
| OS | Windows 11 |
| Node | **v22.24.0**（`C:\oc-build\node-v22.24.0-win-x64`；系统自带 v26.13.1 未使用） |
| pnpm | 9.15.9（通过 `pnpm.cmd` 调用；`pnpm.ps1` 被执行策略拦截） |
| 前端依赖 | React **19.2.0**、react-dom 19.2.0、react-router-dom 6.30.6、Vite 6.4.6、@vitejs/plugin-react 4.7.0、@types/react 19.3.4（初始实现用 React 18.3.1；10:06 按目标/规范升级到 React 19 并全量复验，见 §2 与 §9.3） |
| JDK | 17（`C:\oc-build\jdk-17`） |
| Android SDK | `C:\oc-build\android-sdk`：Platform **android-34**、Build-Tools **34.0.0**、Platform-Tools（adb） |
| Gradle | 8.2.1（本机缓存；`gradlew.bat` 下载分发包被网络阻断，改用同版本本地 Gradle） |
| 设备 / 模拟器 | **vivo V2509A**（设备号 `DEVICE-SERIAL`，Android 16 / API 36，1080×2344，density 480 → CSS 视口约 360×723），USB 调试 + `adb`；通过 WebView 远程调试（CDP，`adb forward tcp:9222`）驱动验证；四轮真机测试：10:26–10:38（首版 + 2 处外观修复）、11:05–11:11（多饭搭子 + 抖音式对比条）、11:36–11:39（一键启动器链路）、15:10–15:25（9 条反馈 UI 改造验收，§9.7；后三轮使用仓库真实 `.env`/`data/`，第四轮只在真机做了体重 79.8→80.0 复原，未新增测试食物/账号）；**无模拟器 / 无 iOS** |
| 便携包验证 | 将 `artifacts/deploy/reliang-pk-backend-portable.zip` 解压到 `%TEMP%\pk-portable-run\`（临时目录，已删除）后启动验证；本机 13579 空闲；真实 AI 走用户 DeepSeek 配置（DeepSeek key 含在仓库根 `.env`，勿外泄） |
| Docker | **无**（未做 `docker compose build/up`） |
| E2E 浏览器 | 本机 Microsoft Edge（Playwright `channel: msedge`）；视口 390×844 与 360×640 |
| AI | 仓库根 `.env` 为**用户本机真实 DeepSeek 配置**（`AI_MOCK=0`、`AI_BASE_URL=https://api.deepseek.com`、`AI_MODEL=deepseek-flash`、`PORT=13579`；`/api/health` `ai:"configured"`）；自动化 E2E 仍以 `AI_MOCK=1` 独立运行（8791/5199 临时库） |
| 时区 | Asia/Shanghai；工作区为中文路径 `C:\Users\demo\Desktop\code\双人每日热量减肥app` |
| 网络 | npm registry / GitHub 可访问；`services.gradle.org` 分发包下载不可用；pip/PyPI 不可用（未使用 Python 依赖） |

---

## 2. 实际执行的命令与结果

> 仓库根目录执行；时间均为 2026-12-16 本地（+08:00）。

| 时间 | 命令 | 结果 |
| --- | --- | --- |
| 18:58 前后 | **公开版快照轮**（用户 m06138「ok打包一份公开版吧」）：新增 `scripts/build-public.mjs`（收集 324 文件 → 对 README/MANUAL/DELIVERY/FEEDBACK/DECISIONS 中指向未随包发布内容的锚点改写/加注 → 文本去敏（域名/IP/手机号/节点域名/测试账号/设备序列号/用户名 `demo`→`demo`）→ 残留扫描 0 → README/MANUAL 链接自检 → `tar.exe -a -c` 打包 → `交付/公开版说明.md`）→ 解压核对（324 文件；`docs/readme` 14、`docs/evidence` 44；`docs/evidence/device`/`references`/`交付`/`artifacts`/`data`/`node_modules` 均不存在；195 个文本文件去敏扫描 0 命中；README/MANUAL 本地链接全部有效） | ✅ `交付/reliang-pkv1.0.0-公开版.zip`（≈ 9.1 MB / 324 文件；大小/哈希见 `交付/公开版说明.md`）；公开版说明写入 `交付/公开版说明.md`；README/MANUAL/交付说明/DELIVERY 已补公开版条目与哈希 |
| 18:05–18:16 | **README 改版轮**（用户 m05905）：`node scripts/build-readme-assets.mjs`（13 张 390/360 截图 → `docs/readme/` + Playwright/Edge 渲染 `hero.jpg` 2560×1320）→ 旧 README 迁 `MANUAL.md`（顶部加回链）→ 全仓手册引用 `README→MANUAL` → 补写 `e2e/07-local-first.spec.ts`（3 用例）→ `playwright test e2e` 全量 → 计数更正（200→219、17→19）→ 新 `README.md` 写盘 → `scripts/build-deliverables.mjs` 改源码包名为 `reliang-pkv1.0.0-源码.zip` + 纳入 `MANUAL.md`/`docs/readme` → 重建 `交付/` → 旧哈希替换与清理 | ✅ `docs/readme/` 14 文件（hero 363 KB + 13 截图）；`e2e/07-local-first.spec.ts` 3 passed (14.1s)；全量 E2E **19 passed (1.4m)**；`交付/`：干净后端 46,738,623 B `sha256 3cd7ffd2…387f9143`、公网 APK 10,558,542 B `sha256 fc7841eb…2d7d965e29`、源码 `reliang-pkv1.0.0-源码.zip` 7,343,806 B/280 文件 `sha256 fd5bb593…2b2a5601`、去敏扫描 0 残留；源码 zip 实测含 MANUAL/README/docs/readme/`07-local-first`；README 链接/图片路径核对通过 |
| 17:14–17:17 | 真机第五轮（本地优先 v1.0.0）：`adb install -r artifacts/apk/reliang-pk-1.0.0-debug.apk` → WebView CDP 登录 `demo_buddy` → 停开发机后端 → force-stop 重启 App → 重启后端刷新 → 装回公网版 `交付/reliang-pk-1.0.0-public.apk` | ✅ 安装 `Success`（versionCode 2 / lastUpdate 17:14:55）；主页 58.0 kg + 鸡蛋 75 + 苹果 95；本地存储 `rp.data.http___127.0.0.1_13579_08c57767…`（`today/user/goal/weights/days/pk/pending/syncedAt`）；房间 1 卡 170:797（`pk[today].rooms[0].other=demo`）、详情 `和demo的 PK` 含 demo 的照片食物以 `blob:` 缩略图（180×320）显示；**停后端（`/api/health` → DOWN）→ `am force-stop` + 重启 → 直接进主页（缓存 58.0/鸡蛋/苹果，无 `connection-error`）→ 房间读本地缓存（170:797）**；重启后端（launcher pid 33328，health 200）→ `home-refresh` 后 `syncedAt` 更新（1797412608285→1797412609731）；随后 `adb install -r 交付/reliang-pk-1.0.0-public.apk` → `Success`（versionCode 2，lastUpdate 17:17:20，停在登录页；token 属开发机库/公网库不同属正常）；截图 `docs/evidence/device/36–40` |
| 17:05–17:14 | 本地优先收尾：`pnpm typecheck` / `pnpm test` / E2E 全量 / 文档同步 / `pnpm build` + 双 APK 重建 + 便携包重建 + `交付/` 三件套 + 验证 | ✅ typecheck 三包通过；`pnpm test` **219 passed**（shared 19 + server 105 + mobile 95）；E2E **19 passed（1.4 分钟；07-local-first 补测后）**；`pnpm build` 通过（mobile `index-ITRJihTL.js` 423.03 kB、CSS 67.69 kB）；APK：debug **10,407,741 B**（`sha256 44E3ACDF…7FD988`）、public **10,558,542 B**（`sha256 FC7841EB…5E29`）；便携包 **65,458,388 B**（`sha256 2FF05FCB…6B029E`）；`交付/` 三件套见 §0；干净 zip 解压实测 Mock 启动通过、源码 zip 262 文件去敏扫描 0；`MANUAL/DELIVERY/API/CONTRACT/DECISIONS/FEEDBACK` 同步 |
| 15:28–15:34 | 文档收尾（MANUAL/DELIVERY/FEEDBACK/CONTRACT/DECISIONS 全量同步）+ 公网版 APK + 调试 APK 重建 + 便携包重建 + 清理 | ✅ 文档同步完成；`VITE_DEFAULT_SERVER=https://pk.example.com` 构建 `index-uZtCCS4C.css` 67.69 kB + `index-BDSlvxmm.js` 405.26 kB（含域名）→ `artifacts/apk/reliang-pk-1.0.0-public.apk` **10,713,061 bytes**（`sha256 705AE19DBD8B3BF19F75480AA054AD67B4349D312BB9873B749B2CB5F2BE7470`）；默认重建 `index-B8PXLNRs.js` 405.24 kB（含 `127.0.0.1:13579`、不含域名）→ `reliang-pk-1.0.0-debug.apk` **10,713,050 bytes**（`sha256 6C1ACF5F475B339EC5523A3EF71C66302289DCA8D586E2441838ADDE4C487A24`），`adb install -r` → `Success`；`build-portable.mjs` 修复 `USAGE_TXT` 模板内反引号导致的 `SyntaxError` 后重建：目录 **138.6 MB**、zip **65,442,408 B（62.4 MB）** `sha256 31AAA13AAC23380BD280864BAB850C5901FF4028237229EB40F51F40A10F9639`（`artifacts/apk/` 含 2 个 APK，`使用说明.txt` 已写公网版用法）；`data/` 只读校验 `PRAGMA integrity_check=ok`（users 3：demo/demo_buddy/demo_buddy2；foods 10；活跃 rooms 2；构建时后端仍在运行，`app.db-wal` 1,211,312 B 随包复制）；清理 `%TEMP%\reliang-test`、`.e2e-data/`、`e2e/artifacts/`、Vite 预览 5173 job、`adb forward tcp:9222`（保留 13579 后端 + `adb reverse tcp:13579` 供继续真机测试）；`docs/evidence/` 44 根文件 + 35 真机 = 79 |
| 15:24–15:25 | 最终 APK：`pnpm --filter @reliang-pk/mobile build` → `cap sync android` → `gradle.bat assembleDebug` → 复制 `artifacts/apk/reliang-pk-1.0.0-debug.apk` → `adb install -r` → 重启 App | ✅ 构建 761ms：`index-uZtCCS4C.css` 67.69 kB（gzip 11.83）、`index-B8PXLNRs.js` 405.24 kB（gzip 124.51）；`cap sync android` OK；`BUILD SUCCESSFUL in 6s`；`app-debug.apk` **10,713,050 bytes**，`sha256 D2C6864E965F6149601DC8FC6F7896F9F3151D1AEFDF0E1049F56E714D916A92`（15:32 同源码重建为 `6C1ACF5F…`，见上行；以最终文件为准）；`adb install -r` → `Success`；重启后自动登录 `demo`，主页显示今日体重卡 80.0 kg（「更新」已为 `sage-700` 深绿）+ 3 条真实记录（鸡蛋 75、板面 580、火爆鱿鱼味香菇脆 142） |
| 15:22–15:23 | 对比度：`scripts/contrast-check.mjs` 新增 5 组配对（月历选中日白字/sage-600、今天/sage-600、体重卡「更新」、体重卡图标、卡片边框）并重跑 | ✅ 文本 **35** 项最低 4.57:1；非文本 **10** 项最低 3.03:1；参考 2 项；发现体重卡「更新」原 `tab-selected-text`(#5c7755) 对 `sage-50` 仅 **4.46** → 改 `sage-700` 后 **6.87** 通过（月历选中 4.76、今天 4.60） |
| 15:13–15:22 | 真机第四轮（首版新 APK 10,568,817 bytes 已装）：锁屏期间用 WebView CDP 验证；解锁后 `adb shell screencap` 整屏截图 30–35 | ✅ 锁屏时 `isKeyguardShowing=true`（`locksettings` 有安全锁，adb 无法解锁）仍可经 CDP 验证：月历选 12-15 / 回到今天；房间 2 卡（x=16 w=328，y=190.5/398.2，`room-buddy-list` scrollWidth=clientWidth=328）；详情 `room-detail` 360×723.3、左列 3 行 `.room-food.room-food--row`（x=30 w=140）/右列 2 行、无 `+N`/无旧 grid；体重弹层保存 79.8 → 主页/接口 79.8 → 改回 80.0 复原；聚焦输入 `html.keyboard-open`、底栏 `display:none`；点 textarea（物理 540,1611）后 `innerH=440`、textarea top 162.6/submit top 314.7 可见。解锁后整屏截图：状态栏/导航栏浅纸色 `#F6F5F1` + 深色图标、月历、纵向卡、详情纵向行、体重弹层（数字键盘 + 取消/保存可见 + 底栏隐藏）、文字弹层键盘（`docs/evidence/device/30–35`） |
| 15:10–15:13 | 新 APK 构建与安装（9 条反馈改造后首版）+ `adb reverse tcp:13579` + 启 App | ✅ `cap sync`；`assembleDebug` 首次失败：`colors.xml:7:41 The string "--" is not permitted within comments`（注释里写 `--paper`）→ 改为 `paper` 后 `BUILD SUCCESSFUL`；`app-debug.apk` **10,568,817 bytes**（sha256 `1943E3F7615BFF1A94A9EB2D65C6C914B70575D7764B60FB0CB1FDFF5D608872`）→ 复制为 `artifacts/apk/reliang-pk-1.0.0-debug.apk`；`adb install -r` → `Success`；启动后**无需任何设置**自动登录 `demo`（默认 `http://127.0.0.1:13579` + `adb reverse` 生效）；`docs/evidence/device/30–35` 记录最终视觉（30 为最终 APK 复核图） |
| 15:03–15:11 | E2E 收尾：`02-home`/`06-visual-360` 修正断言后复跑；全量 E2E | ✅ 全量 **16 passed（1.2 分钟）**；`02+06` 5 passed（30.5s）；`06` 13.0s；修复 3 处断言/布局测试缺陷：① 360 码格 y 差 2.57px 实为 tab 转场 `route-in-tab` 的 `translateY(8px)→0`（200ms）期间取值 → `helpers.settle()` 等动画结束再量；② 24d 截图未滚到底 → 滚动容器是 `.app-shell`（`overflow-y:auto`）而非 `window`，新增 `scrollTopOf/scrollToBottom`；③ 体重页 360 横向溢出 376 实为转场 `translateX` 瞬时值 → `expectNoHorizontalScroll` 也先 `settle()` 并把 `.app-shell` 纳入检查 |
| 14:55–15:03 | 实现 9 条反馈（lead：壳层/月历/瀑布流/体重卡/服务器默认值/状态栏/转场；`teammate-room`：`RoomPage.tsx`+`room.css` 纵向卡+详情纵向行）→ `pnpm typecheck` / `pnpm test` / `pnpm build` / `pnpm --filter @reliang-pk/mobile build` | ✅ typecheck 3 包含 2 处错误已修（`RoomPage.tsx` 未使用 `useToast` import、`HomePage.tsx` 体重草稿类型）；`pnpm test` **175 passed**（shared 19 + server 99 + mobile 57）；`pnpm build` 通过；mobile 构建 `index-uZtCCS4C.css` 67.69 kB、`index-B8PXLNRs.js` 405.24 kB |
| 13:27 | 便携实例真实 AI 端到端（端口 13579，解压副本；用户 DeepSeek 配置）：`POST /api/auth/register` → `POST /api/onboarding` → `POST /api/foods/text`「一碗牛肉面」→ `POST /api/foods/photo`（`scripts/fixtures/food-salad.jpg`） | ✅ 注册 201/建档 200；文字 **201（0.61s）**：`牛肉面` 520 大卡、`source_label:"AI 估算"`、`result_type:"ai_estimate"`、真实 `basis`（面条/牛肉/汤/调味约520大卡，非 Mock 固定句）；照片 **201（1.4s）**：`鸡胸肉蔬菜沙拉` 340 大卡、`image_id` 有值、真实依据（鸡胸肉~100g、生菜/黄瓜、圣女果/玉米、油醋汁）；`total_calories:860`、`food_count:2`；`AI_BASE_URL=https://api.deepseek.com` 自动补 `/chat/completions` 生效 |
| 13:19–13:33 | 便携部署包：`node scripts/build-portable.mjs`（`pnpm deploy --prod --config.node-linker=hoisted` + 自带 `node/node.exe` + `.env` + `data/` + zip）→ 解压到 `%TEMP%\pk-portable-run` → `启动后端.cmd --no-prompt --no-firewall --no-adb` 启动 | ✅ 产物 `artifacts/deploy/reliang-pk-backend-portable/`（127 MB）与 `.zip`（56,091,190 B，`sha256 CCD0970EC390B13DAF264ADD8369A86C5243766520048C04BD21E2CFAFDAEDD7`）；解压后 0 链接；启动器走 `%~dp0node\node.exe`、跳过 pnpm/构建；`/api/health` 200 `ai:"configured"`、面板打印真实 AI（`deepseek-flash`、`sk-…1c7b`）/数据目录/LAN/USB/APK；测试后停服、临时目录清理、仓库 `data/` 未污染（仅 `demo`：3 食物/1 图） |
| 13:18–13:19 | 启动器便携模式改造：`scripts/start-backend.mjs`（`isPortableBundle`、`node/node.exe` 探测、便携跳过 install/build、`runPnpm` 引号修复）+ 两个 `.cmd` 增 `%~dp0node\node.exe` 探测（重写为纯 ASCII CRLF） | ✅ `node --check` 通过；便携布局在临时目录模拟启动验证（补丁与实测见 §9.6）；`启动后端.cmd` 1279 B / `配置AI.cmd` 1473 B（CRLF、非 ASCII 0） |
| 13:15 | 仓库根 `.env` 追加 `TRUST_PROXY=true`（Lolia 反代口径；`MANAGED_KEYS` 不含该键，启动器保留） | ✅ 写入后 `/api/health` 仍 200（`ai:"configured"`）；Lolia/FRP 反代下限流按真实访客 IP |
| 11:40 | 空配置默认 Mock 启动（删除 `.env`/`data/` 后 `启动后端.cmd --mock --no-prompt --no-firewall --no-adb`，不带 `--port`） | ✅ 生成干净 `.env`（`NODE_ENV=development`、`PORT=8787`、`AI_MOCK=1`、`AI_*` 为空、`data/` 相对路径）；`/api/health` 200 `ai:"mock"`；`data/` 自动创建（`app.db`/`uploads`/`tmp`）；随后停服并删除 `data/`，保留干净 `.env` |
| 11:36–11:39 | 一键启动器全路径实测（`scripts/start-backend.mjs` + `启动后端.cmd`/`配置AI.cmd`） | ✅ T1 Mock 首启（端口 8795，自动 `.env`/构建/`data/`/健康检查 200、面板 LAN+USB 地址）；T2 已有服务复用（不重复启动并打印面板）；T4 真实 AI 配置路径（`--setup` 管道输入 → `.env` `AI_MOCK=0`/`AI_BASE_URL`/`AI_API_KEY`/`AI_MODEL=gpt-4o-mini`/`PORT=8796`，`/api/health` `ai:"configured"`；假 Key，未发起真实请求）；T5 真机第三轮（见下条/§9.5） |
| 11:36–11:39 | 真机第三轮：`启动后端.cmd --mock --no-prompt --no-firewall --port 8787` → 自动检测 adb 设备并 `adb reverse tcp:8787 tcp:8787` → 真机 App 连接 | ✅ 面板打印 USB 地址 `http://127.0.0.1:8787`；真机 App「服务器设置→测试连接」=「连接正常 · 热量PK v1.0.0 / 服务器日期 2026-12-16」→ 注册 `dev_a_1142` / 建档（170/80/设备小甲/star）/ 文字添加（苹果 350、牛肉面 520）/ 房间未配对页（码 `MTNF9V`）正常；`adb logcat` 无应用/Chromium JS 错误；截图 `docs/evidence/device/27–29`；测试 `data/` 与临时目录已清理 |
| 11:05–11:11 | 真机第二轮（最终 APK：多饭搭子 + 抖音式对比条 + `wasPaired` 账号隔离） | ✅ 全流程通过（详见 §9.4 第二轮）：注册/文字添加 苹果 350 + 牛肉面 520 → 新账号进房间无「配对已解除」误报（修复生效）→ 同码 `B3Y98K` 添加乙/丙 → 2 张横排卡（`data-share 0.7131` 圆钮偏右、`0.5000` 居中；圆钮圆心误差 **0.00px**）→ 全屏详情（和设备小乙的 PK；870/350；圆钮 0.00px；我的食物 苹果/牛肉面，对方 苹果）→ 添加饭搭子 sheet（我的连接码 B3Y98K、复制/刷新/输入/关闭）→ 解除乙（取消保留 → 确认 toast「已解除配对」、详情关闭、剩 1 卡 870:870 居中）；API 侧 B `paired:false`、C 仍配对；`adb logcat` 无应用/Chromium JS 错误；截图 `docs/evidence/device/22–26` |
| 11:09 | 重建最终 APK + `apksigner`/`aapt2` 复核 + 安装 | ✅ BUILD SUCCESSFUL；`app-debug.apk` **10,437,236 bytes** → `artifacts/apk/reliang-pk-1.0.0-debug.apk`；`sha256 0E1251342230CE872E9E8A5DDB59268DFD7D006203F695F8227F44E0B2674DA7`；`Verifies`（v1/v2 true，1 signer debug key）；包名/版本/SDK/权限/标签不变；`adb install -r` → `Success`；安装后仍保持登录且 2 条食物保留 |
| 11:08 | 修复 `wasPaired` 账号隔离（`RoomPage.tsx`）→ `pnpm typecheck` + mobile build + 全量 E2E | ✅ typecheck 通过；`index-DlAG_b0p.js` 404.28 kB（gzip 124.18）；全量 E2E **15 passed (40.7s)**；真机复验无「配对已解除」误报（§9.4） |
| 11:04 | 全量 E2E（PK 条加深配色后） | ✅ **15 passed (39.8s)**；截图重新产出（390/360 共 40 张 + `contrast-report.md`） |
| 11:03 | `node scripts/contrast-check.mjs` + `pnpm --filter @reliang-pk/mobile build`（PK 条加深配色） | ✅ 文本 31 项最低 4.57:1；非文本 9 项最低 3.03:1（`pk-me-from 3.04`、`pk-me-to 3.93`、`pk-other-from 3.03`、`pk-other-to 3.61` 对 `track`）；全部通过；`index-ldCsc3X-.css` 61.83 kB（gzip 11.96）、`index-DD0iRu0x.js` 404.16 kB（gzip 124.17） |
| 10:57–11:02 | 重写 `e2e/03-pairing-room.spec.ts`（多饭搭子 + 对比条几何）与 `e2e/06-visual-360.spec.ts`（2 饭搭子横排/全屏详情/历史按房间）+ 全量 E2E | ✅ `03` 2 passed（16.5s）；`06` 1 passed（8.2s）；全量 **15 passed (40.1s)**；新增/更新截图 12–19b、24/24b/24c/25/25b/26 |
| 10:45–10:55 | 子 agent 并行实现多饭搭子：`backend-multi`（`migrations/002_multi_buddy.sql`、pairing/room-data/routes/media/types/errors、`tests/multi-buddy.test.ts` +11、旧测试更新）与 `mobile-room-multi`（`components/PkBar.tsx`、`lib/pk.ts`、`RoomPage.tsx` 重写、`room.css`、`pk.test.ts` +9）；lead 同步 `docs/API.md` §3.5/错误码、`docs/MOBILE_UI_CONTRACT.md` §4.2、`docs/DECISIONS.md` 与 `e2e/05` | ✅ 子 agent 自测：server 8 files / 99 tests、mobile 6 files / 57 tests；合并后 lead 复跑 `pnpm typecheck`（3 包通过）、`pnpm test` **175 passed**（shared 19 + server 99 + mobile 57）、`pnpm build` 通过（`index-Bq3xztS6.css` 61.76 kB、`index-CzTcfHGk.js` 404.16 kB） |
| 10:38 | 真机复核（重装修复版后）：退出→登录页；重新登录→房间（4 位数合计） | ✅ 登录输入 `padding-left=40px`、密码 `padding-right=48px` 生效，占位符不再被图标叠压；房间 `1408 大卡`（x 89–174.7）vs `560 大卡`（x 196.8–271），间距 **22.1px 无重叠**；密码框回车直接提交登录；登录页键盘弹出时可滚动（`.app-shell` `scrollTop=174` 后登录按钮 246–294 可达）；文字添加弹层在键盘弹出（视口 440px）时输入框/估算按钮/取消均可见 |
| 10:36 | `pnpm exec cap sync android` + Gradle `assembleDebug`（修复两处缺陷后重建） | ✅ BUILD SUCCESSFUL（1s，186 tasks: 23 executed）；`app-debug.apk` **10,434,585 bytes** → 覆盖 `artifacts/apk/reliang-pk-1.0.0-debug.apk`；`sha256 C6627B3BAFDAC7EF4DC7D9185D1B6F34D9F509B4843B97B2D95AE66DE40C30BB`；`adb install -r` → `Success` |
| 10:33–10:35 | 缺陷修复（`main.tsx` CSS 顺序；`room.css` 合计排版）+ `pnpm --filter @reliang-pk/mobile typecheck/build` + 全量 E2E | ✅ typecheck/build 通过（`index-BchIAG7N.css` 56.44 kB、`index-Dflypxlm.js` 397.05 kB）；全量 E2E **15 passed (34.5s)**；截图复核 `01-login-390`、`24b-room-paired-foods-360` 修复生效 |
| 10:26–10:34 | 真机主流程（vivo V2509A / Android 16 / 1080×2344 / density 480；`adb reverse` + WebView CDP 驱动） | ✅ 全流程通过（详见 §9.4）；发现 2 处外观缺陷（登录输入框图标压占位符、360 房间合计重叠）；`adb logcat` 无应用/Chromium JS 错误，临时后端日志无 4xx/5xx |
| 10:06 | `pnpm --filter @reliang-pk/mobile add react@^19.2.0 react-dom@^19.2.0` + `add -D @types/react@^19 @types/react-dom@^19` | ✅ 安装 React 19.2.0 / react-dom 19.2.0 / @types/react 19.3.4；react-router-dom 6.30.6 保持不变（peer `react >=16.8`）；锁文件同步更新 |
| 10:06 | `pnpm typecheck` + `pnpm --filter @reliang-pk/mobile test` + `pnpm build`（React 19） | ✅ 三包 typecheck 通过；mobile 4 files / 48 tests passed；`vite build` 106 模块，`index-*.js` 397.05 kB gzip 122.18 kB、`index-*.css` 56.38 kB（React 19 后体积增大属预期）；server `tsc` 通过 |
| 10:07 | `pnpm exec cap sync android` + Gradle `assembleDebug`（本地 Gradle 8.2.1，`android.overridePathCheck=true` 已在 `gradle.properties`） | ✅ BUILD SUCCESSFUL（6s，23 tasks executed）；`app-debug.apk` 10,519,641 bytes → `artifacts/apk/reliang-pk-1.0.0-debug.apk`；APK 内 `assets/public/assets/index-BJyMuood.js` 397,053 bytes 与 React 19 构建产物一致 |
| 10:07 | `node node_modules/@playwright/test/cli.js test --reporter=line`（React 19 全量复跑） | ✅ **15 passed (32.8s)**；截图重新产出（`docs/evidence/`） |
| 10:07 | `apksigner verify --verbose artifacts/apk/reliang-pk-1.0.0-debug.apk` + `aapt2 dump badging` 复核 | ✅ `Verifies`；v1（JAR）true、v2 true；1 signer（Android debug key）；包名/版本/SDK/权限/标签/启动 Activity 与升级前一致；`size=10519641`、`sha256 BD4396C47A8FE12072D78305198D2EB09839EEDEEDEF14934C704664D714D8E9` |
| 10:08 | `pnpm test`（React 19 升级后全量复跑） | ✅ **155 passed**：shared 1 file / 19 tests、server 7 files / 88 tests、mobile 4 files / 48 tests（与升级前一致） |
| 10:04 | `node node_modules/@playwright/test/cli.js test --reporter=line` | ✅ **15 passed (31.5s)**（React 18 时）；日志已随 `.tmp/` 清理（结果见 §4） |
| 10:03 | `pnpm --filter @reliang-pk/shared test` | ✅ 1 file / 19 tests passed |
| 10:02 | `aapt2 dump badging artifacts/apk/...` | ✅ `package: com.reliangpk.app`、`versionCode=1`、`versionName=1.0.0`、`minSdk=22`、`targetSdk=34`、`compileSdk=34`；`INTERNET`、`CAMERA`（另有 AndroidX 自动生成的应用内权限 `com.reliangpk.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`，非系统敏感权限）；`application-label:'热量PK'`；`launchable-activity: com.reliangpk.app.MainActivity` |
| 10:02 | `pnpm --filter @reliang-pk/server deploy --prod .tmp/deploy-test` 后启动 `node dist/index.js`（`PROMPT_DIR` 指到 `config/prompts`，端口 8793）并 `GET /api/health` | ✅ `{"ok":true,"name":"热量PK","version":"1.0.0","today":"2026-12-16","timezone":"Asia/Shanghai","server_time":"2026-12-16T02:02:47.716Z","ai":"mock","admin_contact":""}`（生产依赖布局可独立启动；验证后临时目录已清理） |
| 10:02 | `apksigner verify --verbose artifacts/apk/reliang-pk-1.0.0-debug.apk` | ✅ `Verifies`；v1（JAR）true、v2 true；1 signer（Android debug key）（React 18 版；10:07 已对重建版复核） |
| 10:01 | `pnpm test` | ✅ **155 passed**：`@reliang-pk/shared` 1 file / 19 tests；`@reliang-pk/server` 7 files / 88 tests（auth 17、weights 11、calc 11、smoke 1、foods-photo 17、foods-idempotency 12、foods-text 19；耗时约 5.2s）；`@reliang-pk/mobile` 4 files / 48 tests（date 10、errors 11、localStore 10、server 17） |
| 10:01 | `pnpm typecheck` | ✅ shared / server / mobile 全部 `tsc --noEmit` 通过 |
| 10:01 | `pnpm build` | ✅ mobile：`vite build` 通过（React 18 时：104 模块，`index-*.js` 346.13 kB gzip 107.57 kB、`index-*.css` 56.38 kB、字体 4 个 woff2）；server：`tsc -p tsconfig.json` 通过 |
| 10:00 | `scripts/delete-user.mjs`（对 `.e2e-data` 副本 `.tmp/del-test/` 执行） | ✅ 删除用户 `a360_mxphf9x01`（1 房间、5 食物）：users 1→0 仅剩对方；`rooms`/`room_members`/`pk_days` 归零；对方 2 条食物保留；对方 `retired_codes` 保留；大小写不敏感命中（`A360_MXPHF9X01`）；不存在用户→ `[delete-user] 错误：找不到用户：…`，exit 1；临时目录已清理 |
| 09:59 | `node node_modules/@playwright/test/cli.js test e2e/06-visual-360.spec.ts --reporter=line` | ✅ 1 passed (6.6s)；产出 `docs/evidence/20–26` 360/390 截图 |
| 09:53 | `node scripts/contrast-check.mjs` | ✅ 文本配对 31 项、非文本 UI 7 项全部通过 → `docs/evidence/contrast-report.md` |
| 09:50 | 备份/恢复演练（临时数据目录 `.tmp/br-test/`，`scripts/backup.sh` → `scripts/restore.sh`） | ✅ 生成 `app.db` 一致性快照（本机无 `sqlite3` CLI，走 Node 22 `VACUUM INTO` 分支）+ `uploads/` + `MANIFEST`；恢复后 `PRAGMA integrity_check` 通过、记录与媒体文件可读；临时目录已清理 |
| 09:40 | Gradle `assembleDebug`（`JAVA_HOME`/`ANDROID_HOME` 指向上述 JDK/SDK；`android.overridePathCheck=true`） | ✅ BUILD SUCCESSFUL（React 18 首次构建）；`app-debug.apk` 9.90 MB → 复制为 `artifacts/apk/reliang-pk-1.0.0-debug.apk`（已于 10:07 被 React 19 重建版覆盖）；日志已清理 |
| 09:12 | 真实浏览器 390 流程手工冒烟（E2E 前） | ✅ 注册→建档→文字添加→拍照添加（营养表/普通餐）→待同步失败/重试→90 大卡成功→配对→双人 PK 全部通过 |

未执行/未验证的命令与项：`docker compose config/build/up`、`pnpm audit`、HTTPS 反代与 systemd 实装、公网 Lolia 隧道实测（16:13 后 `/api/health` 已验证 200；App 端到端待用户自测）、200% 缩放/Android 1.3× 与真实读屏（真机安装与主流程已补测，见 §9.4；无模拟器/iOS）。真实 AI 已做文字+照片端到端（§9.6），错误路径与质量评估未做。

---

## 3. 自动化测试覆盖摘要

- **服务端（Vitest，Fastify inject + 临时 SQLite，不请求外网）**：`apps/server/tests/{auth,weights,calc,smoke,foods-photo,foods-idempotency,foods-text,multi-buddy}.test.ts`，共 99 用例。覆盖：注册/登录/登出/401/密码策略/统一错误文案/用户名大小写与保留词；体重目标（BMI 22 参考）与进度公式（80/70/63.6→61% 等）、每日一条 upsert、历史分页、改身高重算；拍照/文字识别（Mock）、营养表/估算来源、超时/非法响应/非食物错误映射、失败无残留与无 0 卡、幂等状态机（重放/不同图/跨类型/不同文字/processing/删除后墓碑/`409`/`404 IDEMPOTENCY_GONE`）、AI 每日上限 429；**多饭搭子**（同码复用配多人/重复配对 409 新文案/预览不再因单房间阻断/`GET /room` 多房间形状含 `my_code`/按 `roomId` 解绑并返回 `remaining_rooms`/跨房间 PK 日与历史只读/多房间下伴侣缩略图可见与他房 display 404/唯一索引 `idx_rooms_active_pair` 防同对重复/`DELETE` 非法 roomId 400 与不存在/非成员/已解绑 409）；配对（预览/确认/自配/旧码/并发/刷新码/限流）；房间未配对/已配对/日期边界/历史/解绑；媒体权限（本人 display/thumb、伴侣仅 thumb、display 404、解绑即失效、第三方/未登录拒绝）；日期注入时钟（未来 409、带 date 写 400、跨午夜按服务端受理日、历史只读 `PAST_READ_ONLY`）；IDOR 矩阵、SQLi/XSS 串、非法/超大/超像素/伪图片、路径穿越、日志脱敏配置、CORS 白名单、`/health` 形状与 `server_time`。
- **共享纯函数（shared 19）**：目标体重/差值/进度/状态文案、PK 份额 `pkShare`（含等量/0 大卡/双方 0；未记录不计分母、不判胜负）、日期时区工具、校验、头像/连接码等。
- **移动端（Vitest，57）**：`errors`（错误文案映射/网络/超时/配对限流/`isErrorCode` 原型 bug 修复回归；新 `ALREADY_PAIRED`/`NOT_PAIRED`/`CODE_INVALID` 文案）、`server`（服务器地址规范化/默认值/显示名/测试连接；`DEV_NATIVE_PLACEHOLDER` 断言已更新为 `http://127.0.0.1:13579`）、`localStore`（本机原图与 pending：保存/读取/更新/提升/清理/过期/账号隔离/幂等路径）、`date`、**`pk`（9：`pkShare` 0:0/0:10/10:0/等量→0.5、边界/负数/NaN 安全、偏移方向与范围）**。UI 改造轮未新增单测（月历/瀑布流/体重卡由 E2E 与真机覆盖）。
- **E2E（Playwright，16 用例）**：见 §4；`e2e/start-server.mjs` 每次清空 `.e2e-data/` 并以 `AI_MOCK=1` 启动独立服务端（8791）+ Vite（5199），完全可重复。UI 改造轮：`helpers.settle()` 统一等转场/弹层动画结束再测量；`expectNoHorizontalScroll` 同时检查 `.app-shell`；`02-home` 新增 m04144 用例。

---

## 4. E2E-01–E2E-16 实际结果与证据

> UI 改造轮整体结果：**16 passed（当时全量 1.2 分钟；15:11 复跑）**（`e2e/01–06` + `smoke.spec.ts`：`01-auth` 4、`02-home` 4、`03-pairing-room` 2、`04-me-weight` 2、`05-settings-security` 2、`06-visual-360` 1、`smoke` 1）；本地优先轮补 `07-local-first` 3 用例后全量 **19 passed（1.4 分钟）**。截图在 `docs/evidence/`。状态说明：✅ 已自动化验证；⚠️ 部分验证/有未验证子项（详见 §9）。

| 场景 | 覆盖方式（spec / 单测） | 结果 | 证据 |
| --- | --- | --- | --- |
| E2E-01 注册/登录/首次资料 | `01-auth.spec.ts`（4 用例：注册校验→注册→建档校验→建档→刷新保持→退出→错密码→正确登录；重复用户名；未登录重定向；登录切换账号）+ `auth.test.ts` | ✅ | `01-login-390.png`（已含输入框图标 + 占位文字修复）；E2E 通过 |
| E2E-02 体重目标与每日体重 | `04-me-weight.spec.ts`（2 用例：170/80 建档→目标 63.6、记录/更新 78.0→77.5、历史 7 条与全量、改身高 165 重算目标/进度、昵称头像；体重与热量/PK 互不混入）+ `weights`/`calc` 单测 | ✅ | `04-weight.png`、`04-weight-history.png`、`04-me.png`、`04-profile.png`、`22-me-360.png`、`23-weight-360.png`；E2E 通过 |
| E2E-03 拍照识别：营养表 | `02-home.spec.ts` 测试 2（`X-Mock-Scenario: label` → 薯片 520 `营养表`；核对卡片/详情 basis/无总热量/无营养表字段/来源） | ⚠️ E2E 用 Mock；**真实 AI 已在本机真机链路实测**（DeepSeek：营养表照片 → `火爆鱿鱼味香菇脆 142 大卡 · 营养表`，见 §2 13:15、§9.5；便携包内亦实测通过）。按 §10.4/§15.1 首页不展示「今日总量」，总量在房间页/接口验证（见 §8 偏差 1） | `08-home-photo-label-390.png`、`05-home-detail-390.png`、`device/30-device-home-masonry-weight.png`（真实记录） |
| E2E-04 拍照识别：无营养表估算 | `02-home.spec.ts` 测试 2（普通餐食 → 一碗牛肉面 520 `AI 估算`） | ⚠️ E2E 用 Mock；真实 AI 已实测（鸡蛋/板面等文字识别，见 §9.5） | `09-home-photo-two-390.png` |
| E2E-05 文字录入 | `02-home.spec.ts` 测试 1（一碗牛肉面 520、便签卡、详情 raw_text/basis、不出现图片占位）；空/纯空格/超 100 字由 `foods-text.test.ts` + 前端禁用/`maxLength` 覆盖 | ✅ | `04-home-text-card-390.png`、`05-home-detail-390.png` |
| E2E-06 失败/重试/幂等/取消 | `02-home.spec.ts` 测试 3（断网 → 弹层内重试同一请求 → 成功仅 1 条；非食物不写假记录；照片不识别 → 改用文字）+ 服务端 `foods-idempotency`/`foods-photo`/`foods-text`（重放/不同图/跨类型/不同文字/processing/墓碑/删除后重放/超时/非法响应/429）+ 移动端 `localStore` 单测 | ⚠️ 已自动化覆盖主路径；**未在真机杀进程恢复、未在 E2E 中切换 Mock 超时/非法响应**（由服务端注入假 AI 的单测覆盖） | `10-home-pending-failed-390.png`、`11-home-after-retry-390.png` |
| E2E-07 今日修改/删除、历史只读 | `02-home.spec.ts` 测试 1（修正→`手动修正`、总热量重算、删除→回空态、历史只读详情）+ 服务端（`PAST_READ_ONLY`、带 date 400、未来 404、删除后媒体/原图清理） | ✅ | `06-home-edited-390.png`、`07-home-history-empty-390.png`、`26-room-history-390.png` |
| E2E-08 日期切换、未来、跨午夜 | `02-home`（月历选日 12-15 → 标题/空态/回到今天；未来日期禁用：今天之后的 `calendar-day-*` 均 disabled；`date-prev`/`date-next` 与 `calendar-prev`/`calendar-next` 一致）、`06-visual-360`（日期范围取所有活跃房间最早 `paired_date`；A-B 房间回拨到昨天后，历史日只出现 A-B 卡、A-C 不出现，历史详情「当天热量」）；跨午夜受理日由服务端注入时钟单测覆盖 | ✅ UI（含月历）与注入时钟单测通过；⚠️ **未用真实时钟跨午夜跑 E2E**；客户端跨午夜自动切日提示未 E2E 验证 | `07-home-history-empty-390.png`、`25-room-history-360.png`、`25b-room-history-detail-360.png`、`26-room-history-390.png` |
| E2E-09 配对：自己的码、输入、预览、确认 | `03-pairing-room.spec.ts` 测试 1（多饭搭子：错码/自己码拦截 → B 用 A 码预览/确认 → C 复用同码配 A → A 刷新见 2 卡 → B 用「添加饭搭子」再配 E → 重复配 A 被 409 文案拦截 → 解除 B 剩 C → E 刷新码后旧码失效、用新码配 F）+ 服务端 `multi-buddy` 用例（同码复用/重复配对/自配/旧码/并发/限流） | ✅ | `13-room-unpaired-390.png`、`14-room-preview-390.png`、`15-room-paired-a-390.png`、`16-room-paired-b-390.png`、`16b-room-paired-c-390.png` |
| E2E-10 PK 状态与抖音式对比条 | `03-pairing-room` 测试 1（对比条几何：520:180→0.7429 圆钮偏右、180:520→0.2571 偏左、520:520→0.5 居中、180:350→0.3396、0:350→0.0 最左、350:0→1.0 最右；分割点/两段交界与圆钮圆心一致）、测试 2（0:0→0.5 居中、当前侧「未记录」仅出现在自己 0 条侧、0 大卡≠未记录、CTA）、`05-settings-security` 测试 2（多房间下伴侣缩略图/display 404/历史只读/解绑后旧媒体 404）、`06-visual-360`（360 两张纵向全宽卡纵向堆叠、无横向滚动；全屏详情两列纵向食物行（左 5 行）、无 `+N`、两列并排）、`calc`/`pk` 单测 | ✅ | `15-room-paired-a-390.png`、`16-room-paired-b-390.png`、`16b-room-paired-c-390.png`、`18-room-empty-pk-390.png`、`19-room-extreme-e-390.png`、`19b-room-extreme-f-390.png`、`24-room-paired-360.png`、`24b-room-paired-360.png`、`24c-room-detail-360.png`、`24d-room-paired-list-360.png` |
| E2E-11 历史、解绑与重新配对 | `03-pairing-room` 测试 1（按房间解绑 B 后 A 仅剩 C；B 侧刷新后仅剩 E；`room-unpair-dialog` 取消/确认；解绑后旧媒体 404）、`05-settings-security` 测试 2（解绑后旧码 `CODE_INVALID`、旧共享 404、`GET /room` 未配对 200 不泄露旧房间）、`06` 历史按房间只读 | ✅ | `15b-room-detail-390.png`、`17-room-paired-a-after-unpair-390.png`、`24b`/`25`/`25b`/`26` 截图 |
| E2E-12 媒体与伴侣最小可见 | `05-settings-security` 测试 2（A display/thumb 可读；B 仅 thumb、display 404；room DTO 无 `basis`/`raw_text`/体重/目标/username；未配对/第三方/解绑后 404；Bearer 不放 URL）+ 服务端媒体鉴权用例 | ✅ | `05-settings-security.spec.ts` 通过；服务端 `auth`/`foods` 用例 |
| E2E-13 本机数据/离线/换机/默认服务器 | `05` 测试 1（设置页仅隐私/关于/退出登录：`settings-server-row`、`login-server-btn`、`reg-server-btn` 均不存在；预置旧 `rp.server` 被忽略——设置/健康/请求仍用默认 `http://127.0.0.1:13579`；隐私与关于页；退出登录确认）+ `02` 断网重试 + 移动端 `localStore`/`server`/`errors` 单测（原图与 pending 账号隔离、登出清 pending 保留原图）+ `server.test.ts`（默认地址 13579/`VITE_DEFAULT_SERVER` 覆盖/规范化） | ⚠️ 部分：**未真机验证杀进程恢复、相机权限拒绝、存储满、换机重装、完整离线模式**；`VITE_DEFAULT_SERVER` 构建覆盖仅在 Web 构建侧验证（原生 `defaultServer()` 同源逻辑由单测覆盖） | `05-settings-security.spec.ts` 通过；移动端单测 57 通过 |
| E2E-14 认证、越权与安全 | `05-settings-security` 测试 2（未登录/伪造 token 401、IDOR 404、媒体访问控制、日期边界、SQLi/XSS 注入串、解绑/登出失效、`/health` 文本无 `api_key`/`base_url`、多房间下他人媒体/display 404）+ 服务端 `auth`/`multi-buddy` 等用例（参数化 SQL、上传校验、限流、错误信封）+ 代码审查（pino redact、无 `dangerouslySetInnerHTML`、APK 无密钥） | ⚠️ 自动化覆盖主要基线；**未做独立渗透测试**；CORS 非法 Origin 未单独抓包断言（配置为精确白名单）；`pnpm audit` 未运行 | `05-settings-security.spec.ts` 通过；服务端 99 用例 |
| E2E-15 部署/备份/升级/AI 切换 | 本机：构建产物启动 + `/api/health`；`pnpm deploy --prod` 产物独立启动 + health；备份/恢复演练；删账号脚本演练（已适配多房间）；Mock 全链路 E2E；**真实 DeepSeek 文字/照片识别**（本机 + 便携包 zip 解压后独立运行）；**便携部署包**（`reliang-pk-backend-portable.zip` 53.5MB，解压/双击即用，`使用说明.txt`）；APK 构建+签名校验；真机四轮安装运行（含一键启动器链路）。**未验证**：Docker 构建/容器 health、HTTPS/systemd/Caddy 实装、升级回滚实装 | ⚠️ 部分（见上） | §2 命令结果；`MANUAL.md` §7/§9；`DELIVERY.md` §9；`docs/evidence/portable-deploy-check.md` |
| E2E-16 视觉/响应式/无障碍 | `02-home` 测试 4（m04144：今日体重卡为卡流第一张 + 弹层更新；瀑布流照片偏右、文字/体重同列；月历选日/回到今天/未来禁用；聚焦输入时底栏隐藏）+ `05` 测试 1（登录/注册/设置无服务器地址入口）+ `06-visual-360.spec.ts`（360×640：6 格码同行且每格 ≥44dp、**2 张纵向全宽卡纵向堆叠无横滚**、无文档级横向滚动、**全屏详情两列纵向食物行、无 `+N`、两列并排**、卡片合计不重叠、历史日仅出现已配对房间、无占位/斜杠/JS 错误、截图 20–26 + 24b/24c/24d）；390 截图 01–19b + 26；`contrast-report.md`（35 文本 + 10 非文本 + 2 参考）；§11.8 逐项见 §6 | ⚠️ 360/390 自动化与对比度通过；**200% 缩放/Android 1.3× 大字体、真实读屏未实测**；真机安全区/浅色状态栏/返回键/键盘隐藏底栏/转场动画已在真机第四轮验证（§9.7） | `docs/evidence/` 截图 + `contrast-report.md` + `device/30–35` |

---

## 5. R1–R54 勾验表

> 状态：✅ 已实现并有自动化/实测证据；⚠️ 已实现但存在未验证子项（Docker、真实 AI 错误路径、真机部分场景等，详见 §9）。证据位置：`apps/mobile/src/pages/*`、`apps/server/src/*`、`apps/server/tests/*`、`e2e/*.spec.ts`、`docs/evidence/*`。
>
> **真实 AI 联调更新（2026-12-16 13:10）**：用户本机 DeepSeek 配置已实测——营养表照片识别（→ `火爆鱿鱼味香菇脆` 142 大卡 `nutrition_label`，含依据）、文字识别（`鸡蛋` 75、`板面` 580）均由用户 App 真实调用成功；agent 复核文本 `一碗牛肉面` → 201（0.6s，`牛肉面` 520 大卡 + 依据）；`/api/health` 为 `ai:"configured"`。因此下方 E2E-03/04 及 R30–R38、R40–R44 中「真实 AI 未联调」的 ⚠️ 原因已解除；自动化 E2E 仍只跑 Mock，真实供应商错误路径与质量系统评估未做。

| # | 需求（简述） | 实现 / 证据 | 状态 |
| --- | --- | --- | --- |
| R1 | 饭搭子（可多位）绑定后每天按双方总热量 PK | §10.5 房间页适配用户追加需求：同码可复用、可同时与多人配对；`GET /api/room` 多房间；`e2e/03`（多饭搭子全流程）、`05`、`06`；仅对比不判胜负 | ✅ |
| R2 | 只需拍照或文字录入，不填重量/分量 | 主页 FAB→操作表仅「拍照添加/文字添加」；无重量/份量/营养表输入（`HomePage.tsx`、`home.css`） | ✅ |
| R3 | 简约、干净、不拥挤 | 视觉体系+截图 390/360；§11.8 勾验见 §6 | ✅ |
| R4 | 账号密码注册/登录 | `LoginPage`/`RegisterPage`；`/auth/*`；`01-auth`；无手机号入口 | ✅ |
| R5 | 手机号登录仅预留 | 无 UI/接口/字段；记入 MANUAL 后续建议 | ✅ |
| R6 | 新用户填身高体重等基础信息 | `OnboardingPage`（不可跳过）；`OnboardingGate`；`01-auth` | ✅ |
| R7 | 身高在设置/个人信息修改 | `ProfilePage` `/me/profile`；`PATCH /api/me`；`04-me-weight`、`weights` 单测 | ✅ |
| R8 | 每天可录一次体重 | `WeightPage`；`PUT /api/weights/today` upsert；`weights` 单测（11）；`04` 测试 | ✅ |
| R9 | 按身高体重算目标/合适体重 | `packages/shared` + 服务端 `calc.ts`（BMI 22.0×m²）；`calc`+`weights` 单测（含 80/70/63.6→61%） | ✅ |
| R10 | 一条进度条展示距目标 | `WeightPage` `.me-progress`；对比度报告 | ✅ |
| R11 | 超重/需增重两状态 | `weight-status` 文案 over/under/reached；`04` 测试 + 单测 | ✅ |
| R12 | 体重页不联动热量 PK | 接口不互算、页面无热量/PK；`04` 测试 2（互不混入）；`05` 测试 2 | ✅ |
| R13 | 固定三标签：主页/房间/我的 | `TabBar`（`tab-home/tab-room/tab-me`）；无第四 tab | ✅ |
| R14 | 主页食物便签画布，名称可改 | `HomePage` 两列瀑布流 + 修正；`02-home` | ✅ |
| R15 | 房间：饭搭子连接与多人 PK | `RoomPage` 未配对/已配对两态触达（已配对 = 纵向全宽多张 PK 对比卡 + 全屏对比详情（两列纵向食物行）+ 添加饭搭子弹层）；`03`、`06`；`multi-buddy` 单测（11） | ✅ |
| R16 | 我的：资料、体重记录、设置 | `MePage`/`WeightPage`/`ProfilePage`/`SettingsPage` 等；`04`、`05` | ✅ |
| R17 | 大面积留白、无边际画布 | `home.css` 间距/留白、低对比装饰；截图 20/02/03 | ✅ |
| R18 | 食物以照片卡/便签散落 | 两列错落 + 由食谱 id 哈希决定的 −3°~+3° 旋转；`home.css`、`HomePage`；`02`/`06` | ✅ |
| R19 | 卡片：名称/热量/很小来源 | 手写菜名 + 第二行 `热量 · 来源`（来源 10sp、三态颜色、仅一次）；`home.css`；截图 04/08/09 | ✅ |
| R20 | 顶部可切日期 | `DateBar`（`date-prev/date-title/date-next/date-today`）；`02`、`06` | ✅ |
| R21 | 每天独立保存、可切看 | `GET /foods?date=`；`food_entries.date`；`02`、`06`；`foods-*` 单测 | ✅ |
| R22 | 拍照添加 + 文字添加两入口 | FAB→`add-sheet`（`add-photo`/`add-text`/`add-cancel`），无相册入口；`02` | ✅ |
| R23 | 未配对输入 6 位码绑定 | `RoomPage` 6 格输入（`room-code-cell-0..5`/`room-next`/预览/确认）；`03`；`auth` 单测 | ✅ |
| R24 | 已配对显示当日多人热量 PK | 已配对页横向排列每位饭搭子的 PK 对比卡（`room-buddy-list`/`room-buddy-card`，可横滑）；点卡进入全屏对比详情；`03`、`06`；截图 15/16/16b/24/24c | ✅ |
| R25 | 展示双方当天摄入总量 | 卡：`room-card-me-total`/`room-card-other-total`；详情：`room-me-total`/`room-other-total`；未记录≠0；`03/05/06` | ✅ |
| R26 | 横向 PK 进度条对比（用户追加：抖音式分割点） | `PkBar`：分割点/圆钮位置 = `自己 ÷ (自己 + 对方)`（`pkShare`，等量或 0:0 居中；自己多→偏右，自己少→偏左）；绿段=自己、暖棕段=对方，交界于圆钮圆心；无胜负/平局文案；`pk` 单测（9）+ `03` 几何断言（0.00px 误差）；对比度 4 项 3.03–3.93:1 | ✅ |
| R27 | 每天自动形成新 PK | 每个房间按日 `pk_days` upsert / `GET /room?date=` 动态派生；多房间各自独立；`05` 测试 2、`multi-buddy` 单测 | ✅ |
| R28 | 房间顶部可选日期看历史 PK | 日期范围 `[所有活跃房间最早 paired_date, today]`；历史日仅出现 `paired_date ≤ date` 的房间卡；`before_pairing` 空态；`06`、`05` 测试 2；截图 25/25b/26 | ✅ |
| R29 | 拍照即记录，不填重量/分量/营养 | 拍照完成即上传识别（`HomePage` `runPhoto`，无中间确认页）；`02` | ✅ |
| R30 | 营养表优先识别 | 提示词 `food-photo.zh.md` + `ai/parse.ts` + Mock label 场景；`foods-photo` 单测；**真实 AI 未联调** | ⚠️ |
| R31 | 同时识别名称/包装信息 | 提示词与输出 schema（`food_name`/`basis`）；解析校验单测；真实 AI 未联调 | ⚠️ |
| R32 | 营养表/名称/图片交叉匹配 | 提示词规则 + 解析校验；真实 AI 未联调 | ⚠️ |
| R33 | 优先标签数据并换算食用量 | 提示词（kJ/4.184、整包/每份）；`basis` 展示；真实 AI 未联调 | ⚠️ |
| R34 | 卡片小字「营养表」 | `.source--label`；`02` 测试 2；截图 08 | ✅ |
| R35 | 无标签：识别种类与食材 | 提示词 `food-photo.zh.md`；Mock `ai_estimate` 场景；真实 AI 未联调 | ⚠️ |
| R36 | 用碗盘筷子参照估分量 | 提示词要求写入 `basis`；真实 AI 未联调 | ⚠️ |
| R37 | 结合热量密度估算 | 提示词要求；Mock 返回 520 一碗牛肉面；真实 AI 未联调 | ⚠️ |
| R38 | 估算值标「AI 估算」 | `.source--ai`；`02`、`06`；截图 09/24b | ✅ |
| R39 | 文字简单录入，后端 AI 估算 | `POST /api/foods/text`；`02` 测试 1；`foods-text` 单测（19） | ✅ |
| R40 | 自有服务器运行后端并开端口 | 裸机：本机启动 + health 200 + `deploy --prod` 产物启动；`MANUAL` §7；**Docker 未实测**、防火墙未实配 | ⚠️ |
| R41 | App 通过 API 连服务器 | 可配置服务器地址 + 测试连接（`ServerPanel`/`server.ts`）；`05` 测试 1（真实 `/health`）；真机连局域网未测 | ⚠️ |
| R42 | 图片先传后端再调视觉 AI | `POST /api/foods/photo` 服务端调用适配层；App 无密钥（源码核查）；Mock 链路通过 | ⚠️ |
| R43 | AI 地址/密钥/模型/提示词后端配置 | `.env`（`AI_BASE_URL/AI_API_KEY/AI_MODEL/AI_VISION_MODEL/AI_TEXT_MODEL`）+ `config/prompts/*.md`；`config.ts` 校验/fail-fast；单测/配置审查 | ✅ |
| R44 | 更换 AI 只改后端不重发 App | 服务端适配器 + `.env` + 提示词文件；App 无 AI 配置；`MANUAL` §6；真实切换未联调 | ⚠️ |
| R45 | AI 返回名称/热量/依据/结果类型 | 统一输出四字段 + 失败形状；`ai/parse.ts`；`foods-*` 单测 | ✅ |
| R46 | 服务端存账号/绑定/日总量/文字/体重/日期/房间 PK | `migrations/001_init.sql` + `002_multi_buddy.sql`（移除单房间索引 `idx_room_members_one_active`，新增同对唯一索引 `idx_rooms_active_pair`）：users/sessions/pairing_codes/retired_codes/rooms/room_members/food_entries/weights/images/idempotency_keys/daily_totals/pk_days；`server` 单测（99）与 E2E | ✅ |
| R47 | 手机本地保存原始食物照片 | `localStore.ts`（native Filesystem+Preferences；web 内存）+ `image.ts` 原图/工作图；`localStore` 单测 10；E2E 拍照链路；真机验证拍照后详情从 `_capacitor_file_` 读取本机原图（自然尺寸 2296×4080）；**杀进程重启后的原图持久化未逐项实测** | ⚠️ |
| R48 | 服务端保存缩略/压缩图供房间/历史 | `media/image.ts` display(≤960)/thumb(≤320)；`server` 单测（uploads 仅 display/thumb）；`E2E-12` | ✅ |
| R49 | 原图不长期存服务器 | 原图不上传（仅本机）；`foods-photo` 单测断言无原图/无公开目录；清理任务（tmp/孤儿/幂等/会话）实现于 `appContext.cleanup()`；`smoke`/`foods` 单测 | ✅ |
| R50 | 不做复杂营养方案 | 无宏量/营养评分/食谱/建议；全站文案与接口核查；`05` 测试 2 无营养字段 | ✅ |
| R51 | 不做热量目标推荐 | 无每日预算/目标/缺口/低热量警示；`HomePage` 无总热量；`Me/Weight` 无热度；视觉/文案核查 | ✅ |
| R52 | 不把 PK 与体重联动 | 接口不互算；`04` 测试 2、`05` 测试 2；房间 DTO 无体重/目标 | ✅ |
| R53 | 不让用户手填重量/分量/营养表 | 仅详情可修正菜名/总热量（标 `手动修正`，保留原 basis/resultType）；无克重/份量/营养表输入；`02` | ✅ |
| R54 | 第一版不做手机号登录 | 无手机号/验证码/第三方/找回密码入口与字段；`01` 测试；`auth` 单测 | ✅ |

> R30–R38、R40–R44 标记 ⚠️ 的唯一原因是：**真实 AI 供应商未联调**、**Docker/HTTPS 未实测**；对应代码路径、Mock 行为与单测/E2E 均已完成。用户 10:40 追加需求（多饭搭子、抖音式对比条、全屏对比详情）对应更新 R1/R15/R24/R25/R26/R27/R28/R46；取舍记录见 `docs/DECISIONS.md` §D。

---

## 6. 视觉验收 §11.8 勾验（20 项）

| # | 项 | 结果 | 说明 / 证据 |
| --- | --- | --- | --- |
| 1 | 暖米白纸感、低饱和鼠尾草绿、留白；无高饱和/深色/玻璃拟态/电竞感 | ✅ | `theme.css` tokens；截图 20/21/22/23/24b；对比度报告 |
| 2 | 主页：日期栏、三 Tab、FAB、照片/文字卡；无总热量/目标/进度环/相册；少量低对比装饰；**今日体重卡（卡流第一张）+ 最短列瀑布流 + 月历选日**（m04144） | ✅ | `HomePage.tsx`、`home.css`；截图 02/03/03b/03c/04/20；`02-home` 测试 4；真机 `device/30` |
| 3 | 卡片第一行手写菜名 + 第二行 `热量 · 来源`；来源 10sp 三态颜色正确、仅一次；无第三行 | ✅ | `home.css` `.food-card__name/.food-card__line/.source*`；截图 04/08/09/24b |
| 4 | 两列错落、旋转 −3°~+3°、不重叠/不裁切、重进位置稳定、长菜名省略、白边/圆角/软阴影 | ✅ | 旋转由食物 id 哈希确定；`02`/`06` 断言布局与截图；`home.css` 省略规则 |
| 5 | 主页空态（今天/历史）、FAB 显隐、历史只读、日期切换、未来不可达、回到今天 | ✅ | `02-home`（空态→历史空态→返回今天；月历选日/回到今天/未来禁用）；截图 02/03/07；未来箭头与未来日期均不可达 |
| 6 | 房间未配对仅「自己的码+输入+预览」；已配对仅「日期栏+**纵向全宽 PK 对比卡**（可多位饭搭子）+ 添加饭搭子+页脚」；点卡进入全屏详情（详情内含两列纵向食物行与解除该饭搭子）；两态不共存；参考图同屏拼接不照抄 | ✅ | `RoomPage.tsx` 两态分支 + `room-detail` 全屏层；`03`/`06` 断言；截图 13/14/15/16/16b/24/24a/24b/24c/24d；真机 `device/32`/`33` |
| 7 | 连接码：输入 6 格同行、360 宽每格 ≥44dp、gap 4–6；自己的码紧凑一行，可复制/刷新；粘贴/大写；预览确认不自动提交；360×640 键盘弹出 `下一步` 可达、无横向滚动 | ✅（真机键盘已测） | `06-visual-360`（6 格同行/≥44dp/无横向滚动）；`03` 预览确认；`room.css` 紧凑连接码行；真机第四轮文字弹层键盘弹出（`innerH=440`，输入/提交按钮可见、底栏隐藏） |
| 8 | PK 卡对齐、左=当前用户右=对方、**抖音式对比条**（分割点/圆钮按 `自己 ÷ (自己+对方)` 偏移，等量/0:0 居中；自己多→偏右、自己少→偏左；绿段=自己、暖棕段=对方，两段交界=圆钮圆心）、双方 0/未记录条空、0 大卡有记录不显示未记录、无赢/输/平局/奖杯/积分/彩带 | ✅ | `pk` 单测（9）+ `03` 几何断言（`data-share` 与圆钮圆心误差 ≤1.6px，实测浏览器/真机 0.00px）；`05` 测试 2；`03`/`06`；截图 15/16/16b/18/19/19b/24/24c；无胜负元素（代码审查） |
| 9 | 食物区两列、**每侧纵向行（缩略图 + 菜名 + 热量，全名不截断）**、0 条侧虚线「还没记录」；历史页无「今日」与 CTA、标题用昵称 | ✅ | `RoomFoodSide`（两列纵向行 `.room-foods__list > .room-food.room-food--row`，位于**全屏详情**内；按用户 m04144-7 取消 4 格限制与 `+N`）；`06-visual-360` 断言 5 行全显示、无 `+N`；截图 18/24b/24c/24d/25/25b/26 |
| 10 | 不出现连接码卡与 PK 卡拼接；配对成功过渡；解绑确认文案完整；解绑单个饭搭子后：仍有其他饭搭子则移除该卡留在列表，无则回未配对并生成新码；刷新码在「添加饭搭子」弹层内 | ✅ | 两态互斥 + 全屏详情；`03` 解绑确认/取消/刷新码/旧码失效/重新配对；截图 17/19b/21/24/25；过渡使用既有 180–220ms 淡入（未逐帧测量） |
| 11 | 字体分工：手写仅主页菜名/第二行等；衬线房间标题/日期/页面标题；无衬线大数字/按钮/表单/来源/码/Tab；手写未用于禁用位置；子集/回退/许可记录；无在线字体闪烁 | ✅ | `theme.css` `.font-hand/.font-serif`；各页核对；`docs/DECISIONS.md`（字体子集/Medium 作 600）；字体本地打包（`assets/fonts`） |
| 12 | 登录/注册/建档/体重/我的/详情/修正/弹层布局成立；体重页仅一条进度条与三态、无热量/PK 联动 | ✅ | 截图 01、04-*、05-*、22/23；`04` 测试 2 |
| 13 | 按钮态清晰、触控 ≥44dp、输入 label/错误、对比度实测 ≥4.5:1、PK/进度填充 ≥3:1、小字不糊、360 不溢出不遮挡（纵向卡全宽、无横滑）、主页日期（无衬线+圆底）与房间日期（衬线+裸箭头）区分、底部导航圆角/选中态/我的头像环、**浅色状态栏/导航栏** | ✅ | `contrast-report.md`：文本 **35** 项最低 4.57:1；非文本 **10** 项最低 3.03:1（PK 条 4 项：3.04/3.93/3.03/3.61；体重卡「更新」原 4.46→改 `sage-700` 后 6.87），全通过；`06` 360 尺寸断言；截图 20/21/24/24b/24c/24d；真机 `device/30–35`（状态栏/导航栏浅纸色+深色图标） |
| 14 | 空/加载/错误/断网/识别中/失败/预览/解绑/刷新码等状态均有视觉，无白屏/裸 JSON/系统 alert；无参考图水印/假状态栏/假数据 | ✅ | `StateView`/`Toast`/`Sheet`；截图 10/11/13/14/18；`02` 断网与失败；无 `alert`（代码审查） |
| 15 | 对照 `references/visual-analysis.md` §9 与本节逐条勾选；偏差记录 | ✅ | 已对照；有意偏差见 §8 |
| 16 | **360×640 实测**：6 格同行 ≥44dp；已配对 2 张**纵向全宽卡**（纵向堆叠、无横向滚动、卡宽 ≤ 视口）；全屏详情内**两列纵向食物行**（5 行全显示、无 `+N`、左右两列并排）；PK 卡/合计不溢出；`下一步` 键盘弹出可达；页面可滚动不裁切 | ✅（真机键盘已测） | `06-visual-360.spec.ts` **1 passed**（20–26 + 24b/24c/24d 截图；断言 `room-code-cell` 同行/宽 ≥44、`room-buddy-card` 全宽且纵向堆叠（y 递增）、`room-buddy-list` 无横向滚动、`room-foods` 两列并排且 5 行 `.room-food--row`、无 `.room-food--more`/旧 grid、合计与卡不重叠、`settle()` 后测量）；键盘弹出见真机第四轮（§9.7） |
| 17 | 对比度矩阵：来源 10sp/`--ink-3`/未选 Tab/错误/房间渐变副标题/页脚/选中 Tab 标签/月历选中与今天/体重卡「更新」 ≥4.5:1；PK 条/进度/图标/卡片边框 ≥3:1；`--ink-4` 未用于关键信息 | ✅ | `docs/evidence/contrast-report.md`（**35** 文本 + **10** 非文本 + 2 参考全通过；PK 条改用加深的 `--pk-me-from/to`、`--pk-other-from/to`；月历选中 4.76、今天 4.60；体重卡「更新」`sage-700` 6.87；`--ink-4` 仅参考项） |
| 18 | 字号/长文本：200%/Android 1.3× 下不裁切；长昵称/长菜名/emoji；`0`/未记录/`0/0` CTA | ⚠️ | 长菜名省略/长昵称/`0`/未记录/`0/0` 已由代码与用例覆盖；**200% 缩放与 Android 1.3× 未实测**（布局使用弹性/相对单位，风险低但未验证） |
| 19 | 只读/弹层/无障碍：历史只读、来源三态与依据保留、预览卡高度、焦点陷阱与回焦、网络失败保留输入、6 格码为一个控件、`aria-live`、PK 条文本替代、月历日期 `aria-pressed`/`aria-current`/禁用态、减少动效 | ⚠️ | 代码：`aria-live` 5 处、`role=dialog`、`overlay.ts` 弹层栈+Esc+背景滚动锁定、`prefers-reduced-motion` 覆盖转场/弹层/房间详情/骨架/Toast、6 格码组合控件/`aria-label`、月历网格 `role=grid`/`gridcell` + 按钮 `aria-pressed`/`aria-current="date"`、`+N` 已随纵向行移除；**未用真实读屏软件做无障碍实测**；真机键盘弹出已验证 |
| 20 | 证据：390 与 360 关键状态截图；真机截图；有意偏差记录 | ✅ | `docs/evidence/` 共 **79** 文件：390 截图 **32** 张（01–19b、26、04-me/profile/weight/weight-history、05-about/home-detail/privacy/settings、03b/03c）；360 截图 **10** 张（20–25、24b/24c/24d、25b、22/23）；`contrast-report.md`；`portable-deploy-check.md`；真机整屏截图 **35** 张（`device/`）；偏差见 §8 |

---

## 7. 安全自查结果

| 项 | 结果 | 证据 / 说明 |
| --- | --- | --- |
| 密码存储与策略 | ✅ | Argon2id（参数见 `apps/server/src/config.ts`/MANUAL 说明）；长度与字符校验；统一登录错误文案；`auth.test.ts`（17） |
| 会话令牌 | ✅ | 32 字节 CSPRNG、DB 仅存 SHA-256 哈希、30 天、登出撤销、仅 `Authorization: Bearer`；`auth.test.ts` + `01-auth`（退出后 token 失效） |
| 服务器地址固定化 | ✅ | App 内取消服务器地址设置与切换（登录/注册/设置/断线页均无入口），原生默认 `http://127.0.0.1:13579`、`VITE_DEFAULT_SERVER` 构建时覆盖；旧 `rp.server` 被 `readStoredServer()` 忽略 → 无被篡改/误连旧地址的入口；`ServerPanel.tsx` 已删除；`05` 测试 1 断言无入口且忽略旧值 |
| 越权 / IDOR | ✅ | A 访问 B 的 food/weight/media/pair → 404；按 `roomId` 解绑仅限调用方参与的活跃房间（不存在/非成员/已解绑统一 409 `NOT_PAIRED` 防枚举）；`05-settings-security` 测试 2 + `auth`/`multi-buddy` 单测 |
| 伴侣最小可见 | ✅ | room DTO 与响应不含 username/basis/raw_text/体重/目标/display；多房间下对方仅能看与其活跃配对（且 `food.date ≥ paired_date`）的缩略图，display/他房/解绑后 404；`05` 测试 2（昵称≠用户名场景）+ `multi-buddy` 单测 |
| 配对安全 | ✅ | CSPRNG 6 位码；**同码可复用**（不消费，便于添加多位饭搭子；预览只返回昵称/头像，仍限流）；同对重复配对 409 `ALREADY_PAIRED`（新文案）；`BEFORE_PAIRING`/`CODE_SELF`/`CODE_INVALID` 400、`NOT_PAIRED` 409；同对唯一索引 `idx_rooms_active_pair` 防并发重复绑定；刷新码后旧码 `CODE_INVALID`；按房间解绑确认；`DELETE /api/pairing/:roomId` 非法 UUID→400、非活跃→409；`auth`/`multi-buddy` 单测 + `03`/`05` |
| 注入 / XSS | ✅ | 参数化 SQL；React 默认转义、无 `dangerouslySetInnerHTML`（grep 0）；`05` 测试 2 注入串（`' OR 1=1`、`<img onerror>`、`<script>`） |
| 上传校验 | ✅ | magic bytes/可解码、大小、像素上限、EXIF 剥离、随机文件名；`foods-photo` 单测（非法/超大/超像素/伪图/SVG/路径穿越） |
| 限流与配额 | ✅（部分覆盖） | 登录失败/注册/配对/拍照/文字/媒体限流 + AI 每日上限实现于服务端；`auth`/`foods-idempotency` 单测覆盖 429 路径；E2E 环境有意放宽限流（由单测覆盖）；未逐项在 E2E 触发每个 429 |
| CORS / 安全头 | ✅（配置）/ ⚠️（未单独断言） | 精确白名单 `CORS_ORIGINS`（默认含 WebView 来源与 Vite dev；不使用 `*`）、允许头含 `Authorization`/`X-Mock-Scenario`/`X-Request-Id`、`Cache-Control: no-store`、`nosniff`；未用非法 Origin 做抓包断言 |
| 日志脱敏 | ✅（配置 + 抽查） | pino `redact`：`req.headers.authorization`、`req.headers.cookie`、`res.headers["set-cookie"]`、`authorization` → `[redacted]`；不记录密码/图片/base64/请求体/完整原文/AI key；本次运行 `LOG_LEVEL=warn` 人工抽查无敏感串；无自动化捕获断言 |
| `/api/health` | ✅ | 仅 `{ok,name,version,today,timezone,server_time,ai,admin_contact}`；实测无 `api_key`/`base_url`；`05` 测试 2 断言；`smoke` 单测 |
| 错误响应 | ✅ | 统一错误信封 + `request_id`；无堆栈/SQL/供应商详情；`errors.ts` + 单测/E2E 断言错误形状 |
| APK 密钥与配置 | ✅ | 源码无硬编码 AI key/服务器密钥；Vite 仅暴露 `VITE_*` 构建变量；APK 不打包 `.env`（构建产物核查）；`allowBackup="false"`；`usesCleartextTraffic="true"`（自用/局域网，MANUAL §8 醒目警示）；debug 签名（不可上架） |
| 仓库卫生 | ✅ | `.gitignore` 覆盖 `.env`/`.env.*`（保留 `.env.example`）、`data/`、`uploads/`、`backups/`、`.e2e-data/`、`e2e/artifacts/`、`*.db`、`*.keystore`、`*.apk`、`*.log`、`.tmp/`；`git status` 仅源码/文档/脚本（无 `.env`/数据/密钥）；仓库根 `.env` 为本机真实 DeepSeek 配置（含用户 key），被 `.gitignore` 忽略、不随源码/APK 分发；`data/` 与 `.tmp-*`/`.e2e-data`/`e2e/artifacts` 已清理（§13） |
| 依赖审计 | ⚠️ | 锁文件 `pnpm-lock.yaml` 已提交；**未运行 `pnpm audit`**（未验证项） |
| 传输 / HTTPS | ⚠️ | App 默认 `http://127.0.0.1:13579` 仅本机/USB（`adb reverse`）；公网需 HTTPS 域名：Lolia FRP 方案（`https://pk.example.com` → 本机 13579，`TRUST_PROXY=true`）写入 MANUAL §7.5，**穿透链路未实测（待家里机跑后端后验证）**；Caddy/Nginx 反代示例在 MANUAL §7.4；普通 APK 无 `http://` 登录页明文提示（默认地址为本机）；`TRUST_PROXY=false` 默认 |
| Docker 镜像 | ⚠️ | `apps/server/Dockerfile`（非 root、healthcheck、多阶段、pnpm deploy）与 `docker-compose.yml` 已写；**未实测构建/运行** |

---

## 8. 有意偏差与设计说明（对照参考图 / 规范优先级）

1. **来源小字在第二行**：卡片第二行为 `520 大卡 · AI 估算`（来源 10sp），不按参考图省略；规范 R19/§10.4 要求来源只出现一次；这是与参考图最明显的差异。
2. **房间两态互斥 + 多饭搭子纵向卡 + 全屏对比详情**（用户 10:40 追加需求 + 15:00 反馈 m04144-6/7 调整为纵向）：参考图同屏出现「已配对 PK 卡 + 输入连接码卡」，实现仍从未配对/已配对互斥；已配对页为**纵向排列的多张全宽 PK 对比卡**（每张一位饭搭子，纵向堆叠、无横向滚动；卡上展示我的/对方今日热量、对比条、点击提示），点卡进入**全屏对比详情**（标题「和{nickname}的 PK」+ 日期、今日/当天热量合计、对比条、**两列纵向食物行**（每行 44dp 缩略图/首字 + 完整菜名 + 热量，左右两列保持中间分割线；取消原 4 格与 `+N`）、今日空侧「去记录」、解除该饭搭子）；「添加饭搭子」入口在已配对页（打开 sheet 含我的连接码/复制/刷新 + 输入 6 格码/预览/确认）。参考图视为情绪板/拼接示意。
3. **PK 对比条（用户 10:40 追加：抖音式分割点）与不判胜负**：按用户要求，对比条分割点/圆钮位置 = `自己 ÷ (自己 + 对方)`（`pkShare`；等量或 0:0 居中；自己多→偏右、自己少→偏左；极端值圆钮贴到轨道端点）；左段绿=自己、右段暖棕=对方，两段交界与圆钮圆心重合（实测误差 0.00px）；未记录显示「未记录」≠ 0 大卡、未记录不计入分母；0 大卡记录为已记录；双方 0/0 显示居中 + 房间空态 CTA；无胜者/平局/积分/排行文案。原「规则 A 等分/比例条」废弃；配色加深（`--pk-me-from/to #748c6b/#5f7a58`、`--pk-other-from/to #b07a45/#9c7040`）使填充对轨道非文本对比度 ≥3:1。
4. **自己的连接码紧凑一行**（可复制/刷新/分享），输入 6 格才用大格（§10.5.4/§11.5）；参考图的第二排大格仅用于输入。
5. **底部导航**：固定三 tab「主页/房间/我的」，按 §11.6（圆角纸片底、选中态不只靠颜色、我的用头像环），未照抄参考图顺序/样式。
6. **不照抄参考图**：不预置参考图示例食物/假数据/假状态栏/水印；头像为自制 8 个 SVG；装饰为自制线描 SVG；示例照片为版权安全的自制/生成图（`scripts/fixtures/`），Mock 映射如实写在 MANUAL 与 `scripts/fixtures/README.md`，不把 Mock 结果伪装成真实识别。
7. **房间食物区（位于全屏详情内）：两列纵向行，取消 4 格与 `+N`**（用户 m04144-7）：每侧为纵向列表 `.room-foods__list > .room-food.room-food--row`（44dp 缩略图/首字格 + 菜名 + 热量两行；菜名完整显示不省略，长名换行），左右两列以中间分割线并排（`repeat(2, minmax(0, 1fr))`）；不再出现 `+N` 折叠。360 下详情内容可纵向滚动（截图 24b/24c/24d），390 下同样适用（截图 15/16）。
8. **首页不展示「今日总量」**：按 §10.4/§15.1（首页不显示总热量/PK/目标）；总量只在房间页展示。规范 E2E-03 步骤提到「查看当天总热量」，以房间页/接口为准（见 `05` 测试 2、`03`/`06`）。
9. **空态**：主页今天「今天还没有记录 / 拍一张，或写一句，让今天有迹可循」（FAB 已可见，不加按钮）；历史「这一天没有记录 / 回到今天」；房间 0/0「还没记录」+ 单按钮「去主页拍一张」。
10. **文字便签卡/照片卡**：照片卡 4:3 图片 + 手写菜名 + `热量 · 来源`；文字卡同构无图、暖底便签，不显示 `raw_text`；`raw_text` 仅在详情。
11. **字体**：`LXGW WenKai` 子集（Regular + Medium，Medium 映射 600 因为无真 Bold，4086 字覆盖页面文案）、`Noto Serif SC` 400/700、正文系统 sans；本地打包（无在线字体/无闪烁）；生僻字/emoji 回退系统字体。许可与来源见 `docs/DECISIONS.md`。
12. **Android**：`appId = com.reliangpk.app`（规范示例 `com.shuangren.jianfei` 为可改示例）；`allowBackup=false`；`usesCleartextTraffic=true` 以支持局域网/自用 HTTP，MANUAL 醒目警示、公网请 HTTPS；仅 `INTERNET`+`CAMERA`；debug 签名；未做 release 签名。
13. **账号删除**：V1 无自助注销（§15.2）；提供管理员脚本 `scripts/delete-user.mjs` + `ADMIN_CONTACT` 展示于隐私说明（MANUAL §8）。
14. **E2E 运行口径**：独立 `.e2e-data/` 与 8791/5199 端口、`AI_MOCK=1`、放宽限流；`06-visual-360` 通过直连 `.e2e-data/app.db` 构造历史（不改产品代码、不造假 UI）：A 建 B、C 两位饭搭子，A/B 各 5 条/1 条食物，把 A-B 房间与 A 的 5 条回拨到昨天，验证 360 纵向多卡、全屏详情两列纵向行（5 行）、历史按房间过滤；`03-pairing-room` 用 5 个临时账号（甲/乙/丙/戊/己）+ 1 个 0 记录账号（空态）覆盖同码复用与对比条几何；`02-home` 新增 m04144 用例（今日体重卡/瀑布流/月历/键盘隐藏底栏）；`05-settings-security` 改为断言设置页无服务器入口、旧 `rp.server` 被忽略；`helpers.settle()` 在截图与测量前等转场/弹层/详情/骨架动画结束；`expectNoHorizontalScroll` 同时检查 `document`/`body`/`.app-shell`。`e2e/smoke.spec.ts` 为最简冒烟保留。
15. **Mock 映射**：照片按文件名 `label`/`nofood`/默认，文字按关键词（详见 MANUAL §6 与 `docs/API.md` §8）；E2E 用 `X-Mock-Scenario` 请求头；仅 Mock 且非生产生效。
16. **多饭搭子（用户追加需求，原规范为单饭搭子）**：同码可复用（不消费），每人可同时与多人配对；`GET /api/room` 已配对形状 `{paired, today, date, read_only, me, rooms:[{id, paired_date, paired_at, updated_at, other}], my_code, my_code_updated_at, updated_at}`；`DELETE /api/pairing/:roomId` 按房间解绑并返回 `{room_id, today, remaining_rooms}`；原整段解绑 `DELETE /api/pairing` 移除；重复配对 409 `ALREADY_PAIRED` 新文案「你们已经是饭搭子了，无需重复配对」；`PARTNER_ALREADY_PAIRED` 移除；状态码保持 `BEFORE_PAIRING/CODE_SELF/CODE_INVALID` 400、`NOT_PAIRED` 409、`DELETE` 非法 UUID 400 `VALIDATION_ERROR`；`rooms.id` 沿用 TEXT UUID（新增迁移 `002_multi_buddy.sql`）。详见 `docs/API.md` §3.5、`docs/MOBILE_UI_CONTRACT.md` §4.2、`docs/DECISIONS.md` §D。
17. **PK 条配色加深**：原浅绿/浅橙填充对轨道 `#ece9e3` 仅 1.16–2.73:1，不满足 §11.8「PK 填充 ≥3:1」；改为深绿/暖棕（4 项 3.03–3.93:1），保留绿=自己、暖棕=对方语义。
18. **已配对页的「添加饭搭子」sheet 同时展示我的连接码**（参考图仅在未配对卡显示码）：多饭搭子场景下已配对页仍需把码发给新饭搭子；复制/刷新/分享 在 sheet 内；已配对页不展示未配对卡。
19. **旧单房间 UI 元素移除**：`room-vs`（旧 PK 卡内 VS 元素）、`room-history-note`、列表上的 `room-pk-card`/`room-me-foods` 等改为位于全屏详情 `room-detail` 内；列表卡使用 `room-buddy-card`/`room-card-me-total`/`room-card-other-total`/`room-card-bar`；详情食物由 `.room-foods__grid`/`.room-food--more`（4 格+`+N`）改为 `.room-foods__list`/`.room-food--row`。`docs/MOBILE_UI_CONTRACT.md` §4.2 与 E2E 已同步。
20. **底部导航移入 App 壳层**（用户 m04144-3）：`TabBar` 由 `App.tsx` 统一渲染，仅在 `/home`、`/room`、`/me` 三个根路由显示；子页（体重/资料/设置/隐私/关于/历史）不显示底栏；弹层/房间全屏详情打开时由既有 `overlay` 栈隐藏底栏；键盘打开（`focusin` 到输入类元素时给 `<html>` 加 `keyboard-open`，`focusout`/切页时移除）时隐藏底栏，避免底栏被键盘顶起或悬在键盘上方。各页不再自行渲染 `<TabBar/>`。
21. **月历选日**（用户 m04144-1）：`DateBar` 标题改为按钮（`aria-haspopup="dialog"`），打开 `CalendarSheet`（新组件，无第三方日历库）：周一起始、月份切换（`calendar-prev`/`calendar-next`，到边界禁用）、`calendar-day-<ISO>`（未来日期与早于下限的日期禁用；今天 `aria-current="date"`；选中 `aria-pressed`）、`calendar-today`「回到今天」；主页下限 `2020-01-01`，房间下限 `minPairedDate`；主页与房间共用；选择后关闭并切换日期（相同日期不重复加载）。
22. **最短列瀑布流**（用户 m04144-2）：`HomePage` 两列分配改为 `distributeColumns`——按估算高度把每张卡放进当前更矮的一列（照片卡≈190、文字卡≈96、体重卡≈88，含列间距；仅估算用于分列，实际高度由 CSS 决定）；平局时文字/体重→左、照片→右；新卡不会都堆在右侧。两列等宽（gap 14），卡片仍保留旋转与偏移但列内 `margin-top` 自适应，避免出现大洞或重叠。原「奇偶索引分列」废弃。
23. **主页今日体重卡**（用户 m04144-4）：仅当所选日期为「今天」时显示，位于卡流第一张（`home-weight-card`/`home-weight-value`/`home-weight-edit`；与其它卡同属瀑布流）；点「更新」打开体重弹层（`weight-sheet`/`weight-input`/`weight-save`/`weight-cancel`/`weight-error`，复用 `WeightPage` 同一校验与 `POST /weights` 今日 upsert；同一天再次保存更新今天）；成功后刷新卡片并 toast「已记录今日体重/已更新今日体重」。「我的」页与体重页本轮未改（用户要求先只做主页入口）。
24. **服务器地址固定为默认值、移除 App 内地址设置**（用户 m04144-5 + m04173）：原生 `defaultServer()` 返回 `http://127.0.0.1:13579`（`VITE_DEFAULT_SERVER` 构建时覆盖）；`SessionContext.readStoredServer()` 恒返回默认值（忽略旧 `rp.server`）；登录页、注册页、设置页移除服务器设置/测试连接/切换确认入口；断线页移除「修改服务器地址」；删除 `components/ServerPanel.tsx`（`lib/health.ts` 暂保留未调用）；`vite.config.ts` 代理默认改为 `http://127.0.0.1:13579`；`apps/mobile/src/lib/server.test.ts` 的占位符断言更新。**影响**：普通 APK 只连 `http://127.0.0.1:13579`（USB + `adb reverse` 或同机可达）；要连公网域名需按 MANUAL §9 用 `VITE_DEFAULT_SERVER=https://pk.example.com` 重新构建 APK。`docs/API.md` 未变（纯客户端行为）。
25. **Android 浅色状态栏/导航栏**（用户 m04144-8）：`android/app/src/main/res/values/colors.xml` 新增 `paper #F6F5F1`、`paper_warm #F7F0E7`；`styles.xml` 对 `AppTheme.NoActionBar` 设置 `android:windowLightStatusBar=true`、`android:statusBarColor=@color/paper`、`android:navigationBarColor=@color/paper`、`android:windowLightNavigationBar=true`（启动主题 `AppTheme.NoActionBarLaunch` 同步浅色状态栏）。注意 `colors.xml` 注释中不能出现 `--`（AAPT 报错 `The string "--" is not permitted within comments`），已改为普通文字。
26. **转场/弹层/详情动画与键盘联动**（用户 m04144-9 + m04167）：路由转场用 CSS keyframes + keyed `.route-view`（`tab` 180ms 淡入；`push` 220ms 右入；`pop` 220ms 左入；`replace` 200ms 淡入；`App` 按 `useNavigationType` 与 `location.state` 标记切换类名）；`Sheet` 关闭时先进入 `closing` 状态播放遮罩淡出 + 面板下滑 180ms 再卸载（`sheet-backdrop--closing`/`sheet-panel--closing`）；房间全屏详情关闭走 `room-detail--closing` 180ms 滑下+渐隐；底栏在键盘打开/弹层/详情打开时隐藏；`prefers-reduced-motion: reduce` 下全部动画/过渡压到 0.001ms。未引入动画库，全部为 CSS 过渡/关键帧。
27. **登录输入框图标/占位符修复**：`main.tsx` 中 `theme.css`/`app.css` 先于 `App` 导入 → 页面级 CSS（`auth.css` `.auth-input`）可覆盖同优先级主题类（`.input` 的 `padding`），图标与占位文字不再重叠（真机第一轮发现）。

---

## 9. 未验证项、已知限制与阻塞

### 9.1 环境/条件阻塞（无法在本机验证）

| 项 | 原因 | 已做 / 用户补齐方式 |
| --- | --- | --- |
| Docker 构建 / 容器运行 / healthcheck | 本机**无 Docker** | 已写 `apps/server/Dockerfile`、`.dockerignore`、`docker-compose.yml` 并静态走查；`pnpm deploy --prod` 产物布局已本机实测可启动。用户可执行 `docker compose config && docker compose up -d --build` 后 `curl /api/health`；如遇 Dockerfile 问题，MANUAL §7.2 裸机步骤可直接上线 |
| APK 真机安装与主流程冒烟 | **已补测四轮**（用户开启 USB 调试） | ✅ 已在 vivo V2509A / Android 16 真机完成主流程、2 处外观缺陷修复复核、多饭搭子 + 抖音式对比条 + 全屏详情验证（§9.4 两轮）、一键启动器 `启动后端.cmd` + 自动 `adb reverse` 连接链路（§9.5 第三轮）以及 9 条反馈 UI 改造全量验收（§9.7 第四轮：月历/瀑布流/体重卡/纵向卡/详情纵向行/键盘隐藏底栏/浅色状态栏/默认 127.0.0.1:13579 自动登录）；**未做**：Android 模拟器、iOS、相机权限拒绝/存储满/杀进程 pending 恢复、局域网跨设备连接（四轮均经 `adb reverse` 127.0.0.1） |
| 真实 AI 供应商识别质量 | 已做小样本联调（用户 DeepSeek 配置）；未做系统质量评估 | ✅ 2026-12-16 用户 App 真实调用：照片营养表 → `火爆鱿鱼味香菇脆` 142 大卡 `nutrition_label`（依据：595kJ/份 ÷4.184），文字 → `鸡蛋` 75、`板面` 580；agent 复测文本 `一碗牛肉面` → 201（0.6s，`牛肉面` 520 大卡 + 真实依据）与照片 `food-salad.jpg` → 201（1.4s，`鸡胸肉蔬菜沙拉` 340 大卡 + 真实依据，§9.6）；`/api/health` `ai:"configured"`（13579）；真机第四轮（15:10–15:25）用同一真实库验证 3 条记录正常展示（§9.7）。Mock 全链路 + 错误映射单测已覆盖；**未做**：真实供应商 401/超时/限流/畸形响应路径、照片识别质量与 `basis` 的系统评估（仅少量样本）；换供应商仍只改 `apps/server/src/ai/openai.ts` + `.env` |
| HTTPS / Caddy / systemd / 防火墙 | 未实装公网服务器 | MANUAL §7 给出 systemd、Caddy 示例与检查清单；未在真实域名演练 |
| 内网穿透（Lolia FRP 等托管 FRP）公网部署 | 已备好便携包并实测；**用户家居机已运行便携包**（15:54 面板健康检查通过、`AI=configured`、端口 13579、数据在包内 `data/app.db`）；**公网 `https://pk.example.com` 已打通（16:13）**：用户在 Lolia 控制台为「热量PK」开启 Auto TLS 并重启隧道后，frpc 证书申请成功（TLS-ALPN-01），开发机实测 `https://pk.example.com/api/health` **200**（`ok:true`、`name:热量PK`、`version:1.0.0`、`today:2026-12-16`、`ai:configured`）；此前 TLS 握手失败根因即「隧道未开启 AutoTLS」（未开时 HTTPS 隧道把 TLS 原样透传到本地明文 HTTP 后端；「域名白名单/`_dnsauth.pk`」假设已证伪，见 §9.6 2026-12-16 16:00 排查），非 App/后端问题（用户已有 LoliaFrp 0.71.4，跑在家居 Windows 电脑；Lolia 隧道「热量PK」本地 `127.0.0.1:13579` 已建、`pk` 的 CNAME 已指向 `jp-1.node.example.com`；8787 被占用 → 本地端口 13579） | MANUAL §7.4/§7.5 给出完整步骤（§7.4 第 2/3/9 步与 §10 FAQ 已按 Lolia 官方文档改为「高级配置打开 Auto TLS」要点）；后端便携包已构建并在本机解压实测（§9.6）；AutoTLS 已开启并生效（16:13）；用户自行安装 `reliang-pk-1.0.0-public.apk`（默认 `https://pk.example.com`）用手机流量做 App 端到端自测（开发机 `adb install -r` 被 vivo 安装确认拦截「User rejected permissions」，未强行安装）；域名白名单按一级域名 `example.com` 验证即可（验证 TXT 记录名以面板显示为准，形如 `lolia_…`，不是 `_dnsauth`）；App 已无地址设置入口（§8 #24），公网用该 APK（`VITE_DEFAULT_SERVER=https://pk.example.com`） |
| 便携包在家庭 Windows 机（非本机）实测 | 家居机不在开发环境、本机无法访问 | 已在本机以「解压 zip → 启动器自选随包 Node → 跳过 pnpm/构建 → health 200 `configured` → 真实 AI 文字+照片 → 数据/清理」完整实测（§9.6）；仍待用户在家居机实操（拷贝/解压/双击/防火墙允许/隧道在线） |
| 200% 缩放 / Android 1.3× 大字体 | 缺少真机/系统字号环境 | 代码使用弹性布局与省略规则；未做放大后的逐屏实测；真机第四轮已验证键盘弹出、底栏隐藏、转场动画与浅色状态栏（§9.7） |
| 读屏（TalkBack/VoiceOver） | 无读屏实测 | 代码含 `aria-live`、`role=dialog`、焦点管理、`prefers-reduced-motion`、6 格码组合控件、月历 `role=grid`/`aria-pressed`/`aria-current`；未做真实读屏实测。**真机键盘弹出已补测**：文字添加弹层（视口 440px，输入/估算/取消可见、底栏隐藏）、体重弹层（数字键盘、取消/保存可见）、登录页可滚动到提交按钮（§9.4 第一轮、§9.7 第四轮）；6 格码「下一步」键盘弹出仍未实测（含「添加饭搭子」sheet 内输入） |
| `pnpm audit` | 未执行 | 锁文件已提交；建议部署前执行 |

### 9.2 已知 P2 / 限制（不影响主流程）

1. **360 房间详情纵向行与滚动**（UI 改造后）：详情内食物改为两列纵向行（菜名完整、热量单独一行），360 下 5 条记录时详情内容高度约 700px 略超视口（截图 24b/24c），需纵向滚动查看页脚；左右两列条数不等时以较长列为准（无独立滚动列）。属布局取舍（P2）；如需一屏看全可缩小缩略图/行高（未改）。
2. **Web 预览（非原生）本机原图存内存**：刷新后原图丢失，仍可显示服务器压缩图；原生 Android 使用 Filesystem 持久化（`localStore.ts`）。Web 仅用于预览/E2E，未做 IndexedDB 持久化。
3. **E2E 依赖本机 Edge（channel msedge）**：无 Edge 环境需 `PLAYWRIGHT_CHANNEL=chromium` 并安装 Chromium；E2E 固定占用 8791/5199 端口，需先构建服务端（MANUAL §4.2）。
4. **便携包体积与敏感内容**：zip 62.4 MB / 解压 138.6 MB（自带 Node 22 `node.exe` 占 87 MB、含调试版+公网版 APK 与 3 位用户数据）；包内 `.env` 含用户 API Key、`data/` 含用户真实数据与图片，请勿公开分享或上传网盘；换机器后可用 `配置AI.cmd` 重填 Key。
5. **真实 AI 仅小样本验证**：Mock 固定映射不代表真实 AI 效果；真实供应商输出质量与 `basis` 文案仅以少量真实记录（1 照片 + 2 文字，另加 agent 复测 1 文字 + 1 照片）抽验，未系统评估；真实供应商错误路径（401/超时/限流/畸形响应）未在真机/真实调用中覆盖（单测覆盖的是适配层逻辑）。
6. **单实例限制**：内存限流（重启重置）、SQLite 单写者；不支持多实例/水平扩展；无推送/轮询（按规范回前台/手动刷新）。
7. **无自助注销/找回密码/手机号/多端**：按 §15 范围；删账号走管理员脚本 `scripts/delete-user.mjs`。
8. **手写体/衬线子集**：生僻字、emoji 回退系统字体（外观略不一致，属预期）。
9. **Android debug 签名**：不可上架；release 需 keystore（不入库）与按需关闭明文（MANUAL §9）。
10. **自动构建/部署脚本未做**：CI、GitHub Actions 未配置；本地可复现命令见 §2 与 MANUAL。
11. **`.tmp` 与临时脚本**：已清理（见 §13）；`references/` 下的参考稿（`requirements-audit.md`、`visual-analysis.md`、`backend-spec.md`、参考图、图标原稿）保留为背景材料，**不与规范/API.md 争契约**（MANUAL 已注明）。
12. **多饭搭子规模与并发**：已验证同码复用、重复配对拦截、按房间解绑与多房间历史；未做大量饭搭子/多人同时配对压测（单实例 SQLite 限制不变，多人并发写由事务与唯一索引兜底）。
13. **房间纵向卡与详情滚动**（UI 改造后）：已配对页在 360 下为纵向全宽卡（2 位饭搭子时第二张在首屏下方，需纵向滚动；不再横滑）；全屏详情两列纵向食物行、360 下较长时滚动（截图 24/24d/24b/24c；真机 `device/32`/`33`）。
14. **转场动画未量化帧率**：全部用 CSS transition/keyframes（tab 180ms、push/pop 220ms、Sheet 进出 ~200ms、详情退出 180ms），真机视感顺滑；未做 FPS/掉帧测量，后续可在低端机验证。
15. **底部导航在键盘打开时隐藏**（而非随键盘上移/压缩）：按用户「底部导航栏不应跟随键盘」的反馈选择隐藏（`html.keyboard-open`）；弹层/详情打开时也隐藏；若希望键盘弹出时保留底栏可见，可改为仅隐藏悬浮 FAB/底栏 `position: fixed` 保持（当前未保留）。
16. **「我的」页与关于页未改**：用户 m04144-4 明确「先只做主页更新体重入口」，`我的`/体重页/关于页保持原样（设置页仅移除服务器地址行）；关于页文案未替换为账户信息。
17. **月历数据下限**：主页最早可选 `2020-01-01`（无更早数据可看）；房间以 `minPairedDate` 为下限；未来日期禁用；「回到今天」在已是今天时禁用。
18. **旧 `rp.server` 兼容**：`readStoredServer()` 忽略旧值但不清除；`lib/health.ts` 保留但不再被调用；`ServerPanel.tsx` 删除。

### 9.3 过程记录

- 原计划：teammate-backend、teammate-mobile-auth、teammate-mobile-room、teammate-mobile-me 并行实现，lead 负责基础层+Home；但 4 个子 agent 均因 `ACCOUNT_QUOTA; HTTP status: 402` 失败且无产出，全部实现由 lead 独立完成（assets 子任务在额度耗尽前完成并已验收）。
- 修复过的问题（均有回归用例）：`isErrorCode` 原型链误判；体重进度 `diffKg` 精度（80/70/63.6→61%，shared+server 两侧 `round1`）；`SessionContext.switchServer` 曾错误清空本地原图→改为仅清 pending；`RoomPage` 解绑 toast 文案区分；Room 食物区 3 缩略图 + `+N` → 4 缩略图 + `+N`；360 视觉断言与实现对齐。
- **React 18.3.1 → 19.2.0 升级**（10:06–10:07）：目标要求 React 19（规范 §6.1「React 19（或当前稳定版）」）；升级 `react`/`react-dom`/`@types/react`/`@types/react-dom` 后，`pnpm typecheck`、mobile 48 单测、`pnpm build`、全量 E2E 15 用例（32.8s）全部通过，并重新 `cap sync` + Gradle 重建 APK（10.03 MiB）与复核签名；react-router-dom 6.30.6 保持兼容（peer `react >=16.8`）。
- **真机实测发现并修复 2 处外观缺陷**（10:33–10:38，详见 §9.4）：登录/注册输入框前置图标压占位符（`main.tsx` 样式引入顺序导致 `.input` 覆盖 `.auth-input` 的左右 padding；改为先引入 `theme.css`/`app.css` 再引入 `App`）；360dp 房间两侧合计重叠（`room.css` 调整合计字号/间距/昵称胶囊宽度，真机 4 位数 1408 vs 560 间距 22.1px、自动化 1698 vs 630 均无重叠）。修复后 typecheck/build/E2E 15 passed（34.5s）、重建 APK 10,434,585 bytes 并重装复核。
- **用户追加需求：多饭搭子 + 抖音式对比条 + 全屏对比详情**（10:40 提出）：lead 更新 `docs/API.md` §3.5/错误码/媒体访问、`docs/MOBILE_UI_CONTRACT.md` §4.2、`docs/DECISIONS.md` §D，并重写 `e2e/03`/`06`、更新 `e2e/05`；`backend-multi` 实现服务端（`002_multi_buddy.sql` 移除单房间索引并加同对唯一索引、`pairing.ts`/`room-data.ts`/`routes`/`media.ts`、`tests/multi-buddy.test.ts` +11、`delete-user.mjs` 多房间、旧测试适配），`mobile-room-multi` 实现 `components/PkBar.tsx`、`lib/pk.ts`、`RoomPage.tsx`（未配对面板 / 横排 `room-buddy-card` / `room-detail` 全屏层 / `room-add-sheet`）、`room.css`、`pk.test.ts` +9；lead 合并后复跑 typecheck/175 单测/build 并完整走查。
- **多饭搭子轮修复与取舍**：`wasPaired` 新账号误报「配对已解除」（全局键 `rp.room.wasPaired` 跨账号残留 → 改为 `rp.room.wasPaired.<userId>`）；PK 条非文本对比度不足（浅绿/浅橙对轨道 1.16–2.73:1 → 加深填充 4 项 3.03–3.93:1，更新 `theme.css`/`room.css`/`contrast-check.mjs` 并重跑）；`docs/API.md` 示例数字 room id 改为 UUID 字符串；`delete-user.mjs` 适配多房间；旧「单房间」证据截图 `17-room-repaired-390.png` 移除避免与多饭搭子 UI 混淆。
- **用户 9 条测试反馈 UI 改造轮**（15:00–15:25，m04144/m04160/m04167/m04173；逐条见 `docs/FEEDBACK.md`）：`docs/FEEDBACK.md` 建 9 条；lead 与子 agent `teammate-room` 并行（文件互不重叠：子 agent 仅 `apps/mobile/src/pages/RoomPage.tsx` + `apps/mobile/src/styles/room.css`；lead 其余）；新增 `components/CalendarSheet.tsx`，重写 `components/DateBar.tsx`、`components/Sheet.tsx`（退出动画）、`App.tsx`（底栏壳层 + 转场 + 键盘）、`HomePage.tsx`（最短列瀑布流 + 今日体重卡 + 体重弹层 + 移除底栏）、`theme.css`/`home.css`/`room.css`、`styles.xml`/`colors.xml`；服务器改为默认 `http://127.0.0.1:13579` 并删除 `ServerPanel.tsx`、登录/注册/设置/断线页的服务器入口（`lib/server.ts`、`SessionContext.tsx`、`LoginPage.tsx`、`RegisterPage.tsx`、`SettingsPage.tsx`、`BootScreens.tsx`、`MePage.tsx`、`vite.config.ts`、`lib/server.test.ts`）；`scripts/start-backend.mjs` 面板文案同步；`e2e/helpers.ts` 新增 `settle()`，重写 `02-home` 测试 4、`05-settings-security` 测试 1、`06-visual-360` 断言，`03` 保持；新增证据 03b/03c/24b/24d 与真机 30–35，删除过期 `05-settings-server-test.png`。
- **UI 改造轮修复的根因/测试缺陷**：登录输入框图标压占位（`main.tsx` 导入顺序，第一轮已修）；360 码格 y 差 2.57px 实为 tab 转场 `translateY(8px)→0` 期间取值（`helpers.settle()` 等动画结束）；E2E 滚动到底误用 `window.scrollTo`（实际滚动容器 `.app-shell`，改 `scrollTopOf/scrollToBottom`）；360 横向溢出 376 为转场 `translateX` 瞬时值（`expectNoHorizontalScroll` 先 `settle()` 并检查 `.app-shell`）；体重卡「更新」对比度 4.46 → `sage-700` 后 6.87；`colors.xml` 注释含 `--` 被 AAPT 拒绝（改普通文字）；typecheck 2 处未用导入/类型错误。

### 9.4 真机实测记录（USB 调试，2026-12-16 10:26–10:38 与 11:05–11:11 两轮；第三轮见 §9.5，第四轮见 §9.7）

- **设备 / 通道**：vivo V2509A（`DEVICE-SERIAL`，Android 16 / API 36，1080×2344，density 480 → CSS 约 360×723）；App `com.reliangpk.app` 1.0.0 debug APK，`adb install -r` → `Success`；`adb reverse tcp:8787 tcp:8787` → 本机临时后端（Mock，`127.0.0.1:8787`，数据在 `%TEMP%\reliang-device`，已清理）；WebView 远程调试（`adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>` + CDP 脚本）读取 DOM/testid 并驱动交互；系统相机与软键盘由 `adb shell input` 操作。
- **结论**：**主流程全部通过**；发现并修复 2 处外观缺陷（下）；第一轮截图 `docs/evidence/device/01–21`；第二轮（最终 APK，多饭搭子）见下，截图 `22–26`。
- **已验流程**：
  1. 冷启动 → 登录页；「服务器设置」面板：填 `http://127.0.0.1:8787` →「测试连接」返回「连接正常 · 热量PK v1.0.0 / 服务器日期 2026-12-16」→ 保存提示「服务器地址已保存，请登录」。
  2. 注册 `dev_a` → 自动进入建档 → 身高 170 / 体重 80 / 昵称 设备小甲 / 头像 peach → 主页空态。
  3. 文字添加「苹果」→ 350 大卡 `AI 估算`；拍照添加（授予 CAMERA → 系统相机拍照 → 返回 App「正在拍照…」→ 成功）→「一碗牛肉面 520 大卡 `AI 估算`」，卡片显示**真实拍摄照片**（`03-device-home-photo-card.png`）。
  4. 房间未配对（连接码 `RT354D`、复制/刷新）→ PC 侧 API 建 B（`dev_b_1027`，165/60/设备小乙/sun，文本「鸡蛋和牛奶」→ 280）并用连接码配对 → 真机房间已配对：870 vs 280、双方食物、更新于 10:30。
  5. 我的（80.0→63.6 kg、超重 16.4 kg）→ 体重页更新今日体重 79.5 → 超重 15.9 / 3% / toast「已更新今日体重」→ 体重历史（`12月16日 · 79.5 kg`、`没有更早的记录了`）→ 个人资料改头像 star、身高 171 → 目标 64.3 / 超重 15.2，头像同步到我的与房间 → 设置 / 隐私说明 / 关于。
  6. 退出登录（确认弹层 → 回登录页，`rp.token` 清空、服务器地址保留）→ 重新登录 → 数据保留；房间「解除配对」（确认 → 新连接码 `9ZHD89`、toast「已解除配对」）→ 复制连接码（toast「已复制连接码」）→ B 用新码重配 → 真机切回房间已配对 → 手动刷新「更新于 10:33」。
  7. 主页详情：拍照卡 → 详情弹层显示**本机原图**（`https://localhost/_capacitor_file_/...`，natural 2296×4080，Capacitor Filesystem 持久化链路可用）；文字卡修正为「青苹果 360 大卡 · 手动修正」，详情保留原识别依据与「原始描述 苹果」；删除记录（确认 → toast「已删除」）→ 卡片移除。
  8. 键盘/滚动：文字添加弹层在软键盘弹出（视口 440px，`adjustResize`）时输入框、提示、估算按钮、取消均可见（`19-device-text-sheet-keyboard.png`）；登录页键盘弹出时可滚动（`.app-shell` `overflow-y:auto`）到登录按钮，密码框回车可直接提交登录（`20-device-login-keyboard-scrolled.png`）。
  9. 日志：`adb logcat` 无应用/Chromium JS 错误（仅无关系统组件噪声）；临时后端日志无 4xx/5xx，AI 调用全为 mock 成功。
- **真机发现并修复的缺陷**：
  - **缺陷 1（360dp 房间合计重叠）**：两侧「NNN 大卡」在 360dp 下重叠（`room-me-total` 右缘 182.8 vs `room-other-total` 左缘 177.2，重叠 5.6px；4 位数更严重）。修复：`apps/mobile/src/styles/room.css` 合计字号 `clamp(19px, 5.4vw, 23px)`→`clamp(17px, 4.9vw, 22px)`（≤340px 再降 15px）、头像列间距 7→5、昵称胶囊 max-width 58→54/padding 2px 8px→2px 6px、两侧 gap 4→2。修复后真机 4 位数：`1408 大卡`（x 89–174.7）与 `560 大卡`（x 196.8–271），间距 22.1px 无重叠；360 自动化截图「1698 大卡 / 630 大卡」无重叠。
  - **缺陷 2（登录/注册输入框图标压占位符）**：真机登录页占位符首字被前置图标叠压（旧版 `docs/evidence/01-login-390.png` 同样存在）。根因：`apps/mobile/src/main.tsx` 先 `import App` 再 `import './theme.css'`，产物中页面 CSS（`auth.css`）先于 `theme.css`，`.input{padding:12px 16px}` 以同优先级覆盖 `.auth-input{padding-left:40px}`（密码框 `padding-right:48px` 同样失效）。修复：`main.tsx` 改为先引入 `theme.css`/`app.css` 再引入 `App`（已核对产物顺序：`.auth-input` 位序晚于 `.input::placeholder`）；修复后真机 `padding-left=40px`、`padding-right=48px` 生效，占位符与图标不再重叠（`01-device-login-fixed.png`）。
  - 两处修复后：typecheck/build 通过、全量 E2E **15 passed（34.5s）**、重建 APK（10,434,585 bytes）并重装真机复核。
- **第二轮真机实测（11:05–11:11，最终 APK：多饭搭子 + 抖音式对比条 + `wasPaired` 修复）**：
  - 设备/通道同上；APK `10,437,236 bytes`（`sha256 0E125134…B2674DA7`）`adb install -r` → `Success`；`adb reverse tcp:8787 tcp:8787` + 临时后端（`%TEMP%\reliang-device\data`，已清理）；WebView CDP 驱动。
  - 流程：启动（旧 token 因临时库更换失效 → `/login`「登录已失效，请重新登录」）→ UI 注册 `dev_a_1107` / 170 / 80 / 设备小甲 / star → 空态 → 文字添加「苹果」350、「牛肉面」520 → 房间未配对（码 `B3Y98K`，**无**「配对已解除」误报）→ PC 侧 `api.mjs` 建乙（设备小乙，苹果 350）、丙（设备小丙，苹果+牛肉面 870）：同码配对乙得 `409 ALREADY_PAIRED`（文案「你们已经是饭搭子了，无需重复配对」）、丙 `201` → 真机回前台自动刷新 → **2 张横排卡**：① 设备小甲 870 vs 设备小乙 350（`data-share 0.7131`，圆钮偏右）；② 设备小甲 870 vs 设备小丙 870（`data-share 0.5000`，居中）；第二张露边；圆钮圆心对轨道占比位置误差 **0.00px**（偏右卡 +52.76px、等量卡 0.00px）→ 点第 1 卡进**全屏详情** `room-detail`（360×723.33，标题「和设备小乙的 PK」+「12月16日」，870/350，今日热量，我的食物 苹果 350 / 牛肉面 520，对方 苹果 350，圆钮圆心误差 0.00px，+52.85px）→ 关闭 →「添加饭搭子」sheet（`room-add-sheet`：我的连接码 B3Y98K、复制/刷新、6 格输入、下一步禁用、「关闭」生效）→ 点卡 →「解除配对」弹层（取消保留；确认 → toast「已解除配对」、详情关闭、剩 1 卡 870:870 居中）→ `api status`：B `paired:false`、C 仍与 A 配对。
  - 日志：`adb logcat` 无应用/Chromium JS 错误；临时后端无 4xx/5xx（除预期的 409 重复配对）。
  - 截图：`docs/evidence/device/22–26`（多卡横排 / 全屏详情 / 添加饭搭子 sheet / 解除后 / 解除确认弹层）。
- **仍未在真机验证**：相机权限拒绝/存储满/杀进程 pending 恢复（E2E/单测覆盖代码路径）、200% 缩放与 Android 1.3× 系统大字体、TalkBack 读屏、6 格码键盘弹出（含添加饭搭子 sheet）、Android 模拟器、iOS、真实 AI 供应商、局域网跨设备连接（三轮均经 `adb reverse` 127.0.0.1）。

### 9.5 一键后端启动器与真机连接实测（2026-12-16 11:33–11:40，用户追加需求 m03350）

- **新增交付物**：`scripts/start-backend.mjs`（跨平台 Node 一键启动器本体）；根目录 `启动后端.cmd`（双击启动/首次进配置向导）与 `配置AI.cmd`（配置菜单）；根 `package.json` 增 `start:backend`；`.env.example` 头注、`MANUAL.md` §4.0/§5/§6/§9/§10/§11、`docs/DECISIONS.md` §E 同步。批处理为**纯 ASCII、CRLF 行尾**（11:45 修复：含中文的 UTF-8 批处理在默认 GBK 控制台下会被 cmd 错位解析，`call "%~dp0启动后端.cmd"` 被截断而 9009 闪退；现改为纯 ASCII 批处理、中文提示全部由 Node 输出）；`.env` 由启动器自动生成并保留手写变量。
- **配置向导**：6 个 OpenAI 兼容预设（OpenAI / 通义千问·阿里云百炼 / 智谱 BigModel / 硅基流动 / Kimi / OpenRouter）+ 自定义；可改接口地址、API Key、模型、照片/文字分设模型、端口、管理员联系方式；API Key 终端仅脱敏显示（`sk-…cdef`）；支持 `--setup/--mock/--port/--rebuild/--no-prompt/--no-firewall/--no-adb/--help`。
- **实测结果**：
  1. **Mock 首启**（`启动后端.cmd --mock --no-prompt --no-firewall --no-adb --port 8795`）：首次因预检脚本写错依赖名报 `无法加载服务端依赖 argon2`（服务端实际用 `@node-rs/argon2`）→ 修正为 `sharp` + `@node-rs/argon2` + `node:sqlite` 版本判断；复跑成功：生成 `.env`、`data/{app.db,uploads,tmp}`、`/api/health` 200 `ai:"mock"`、面板打印局域网 `http://192.168.1.100:8795` 与 USB 提示。
  2. **已有服务复用**：对已运行端口再次运行 → 「检测到端口 8795 上已有热量PK后端在运行…直接复用」+ 面板，不重复启动。
  3. **真实 AI 配置路径**（`--setup`，非交互管道输入 2→1→默认地址→`sk-test-…`→默认模型→默认→1）：`.env` 写入 `AI_MOCK=0`、`AI_BASE_URL=https://api.openai.com/v1/chat/completions`、`AI_API_KEY`（24 字符）、`AI_MODEL=gpt-4o-mini`、`PORT=8796`；`/api/health` 200 `ai:"configured"`；面板「真实 AI：OpenAI · 模型 gpt-4o-mini · Key sk-…cdef」。**使用假 Key，未发起任何真实 AI 请求**。（首次管道输入暴露 readline 丢行问题 → 改为非 TTY 时一次性读入行队列后正常。）
  4. **空配置默认 Mock**：删除 `.env`/`data/` 后 `启动后端.cmd --mock --no-prompt --no-firewall --no-adb` → 生成干净 `.env`（`PORT=8787`、`AI_MOCK=1`、`AI_*` 空）+ `/api/health` 200 `ai:"mock"`；该 `.env` 已保留在仓库根供双击即用，`data/` 已删除。
  5. **真机连接（第三轮）**：`启动后端.cmd --mock --no-prompt --no-firewall --port 8787` 检测到 `DEVICE-SERIAL` 设备并自动 `adb reverse tcp:8787 tcp:8787`（`adb reverse --list` = `UsbFfs tcp:8787 tcp:8787`）；面板给出 USB 地址 `http://127.0.0.1:8787`；真机 App（已装最终 APK，服务地址 `http://127.0.0.1:8787`）冷启动 → 登录页 →「服务器设置 → 测试连接」显示「连接正常 · 热量PK v1.0.0 / 服务器日期 2026-12-16」→ 注册 `dev_a_1142` → 建档 170/80/设备小甲/star → 文字添加「苹果」350、「牛肉面」520（Mock AI 估算）→ 房间未配对页（连接码 `MTNF9V`）正常；截图 `docs/evidence/device/27-device-launcher-home.png`、`28-device-launcher-room.png`、`29-device-launcher-server-test.png`。
  6. **安全/清理**：真实 AI 测试 Key 为假值且已从 `.env` 清除；测试 `data/`、`%TEMP%\reliang-device`、临时日志、`adb reverse/forward` 均已清理；测试用服务进程已停止（仅保留干净 Mock `.env`）。
  7. **「配置AI.cmd 闪退」修复与复测（11:45–11:55，用户反馈 m03597「配置AI点开闪一下就没了」）**：根因 = 含中文的 UTF-8 批处理在默认 CP936 控制台下 `chcp 65001` 后解析错位，`call "%~dp0启动后端.cmd"` 被截成 `dp0启动后端.cmd"` → `9009`，而 `配置AI.cmd` 无 `pause` → 窗口瞬间关闭（最小实验复现：中文 `rem` 加在 `call` 前即触发）。修复：两个批处理改纯 ASCII（`启动后端.cmd` 1192 bytes / `配置AI.cmd` 1386 bytes，均 CRLF、非 ASCII 字节 0），`配置AI.cmd` 不再 `call` 中文文件名、直接执行 `node scripts\start-backend.mjs --setup`；中文提示全部由 Node 输出（`chcp 65001` 保留）；窗口标题由启动器设 `热量PK 后端`。复测：新控制台 `启动后端.cmd --help`、`配置AI.cmd --help` 均 exit 0 且中文正常；真实双击（`Start-Process` 走 ShellExecute 等价）`配置AI.cmd` 打开控制台并显示「配置菜单」等待输入、不再闪退；真实双击 `启动后端.cmd` 启动成功（防火墙规则 `ReliangPK-Backend-8787` 已存在→跳过询问、`/api/health` 200 `ai:"mock"`、自动 `adb reverse tcp:8787 tcp:8787`、面板与「等待回车」正常）；测试后已停服并删除 `data/`，保留干净 Mock `.env`。
- **未验证项（如实声明）**：Windows 防火墙规则自动添加（弹出 UAC 管理员授权；本次用 `--no-firewall` 跳过，仅验证手动命令输出与面板提示；复测时本机已存在同名规则 `ReliangPK-Backend-8787`，故跳过询问路径已实测）；同一 Wi-Fi 下真机→电脑局域网连接（真机走 USB `adb reverse`；局域网地址仅面板打印验证）；真实 AI 的实际识别调用（用户已在本机 App 实测通过；agent 另在便携实例复测文字/照片，见 §9.6）；“物理双击”批处理与真实交互终端：11:45 修复后已用 `Start-Process`（ShellExecute 等价双击）实测 `配置AI.cmd` 打开菜单等待输入、`启动后端.cmd` 启动成功；向导逐项手输以管道输入 + 真实 TTY 菜单等待两种方式验证（未逐一实测全部 6 个预设的真实请求）。
- **注（15:26 起）**：UI 改造轮已移除 App 内服务器地址设置，USB 链路改为默认 `http://127.0.0.1:13579` + `adb reverse`；`启动后端.cmd` 面板文案同步为「App 内置默认地址 / 无地址设置 / 公网用 `VITE_DEFAULT_SERVER` 重建」；本轮 `.env` 已为真实 DeepSeek 配置（§9.6/§9.7）。

### 9.6 便携部署包与真实 AI 端到端实测（2026-12-16 13:18–13:33，用户追加需求 m03884「我这边ok了你继续说下一步怎么搞」）

- **背景**：用户的 `LoliaFrp` 客户端与站点跑在**家里的 Windows 电脑**（不在本机；本机是 `office.example.com` 公共 Wi-Fi `192.168.1.100/24`，家居机不可达）。Lolia 隧道「热量PK」本地地址 `127.0.0.1:13579` 指向家居机，而家居机此前没有后端 → 公网 `https://pk.example.com` 握手失败（`curl` 失败、frpc 日志 `proxy.go:275` 报错）。方案：把后端做成**自带 Node 的便携包**，拷到家居机解压双击即用。
- **新增/修改**：`scripts/build-portable.mjs`（新增，构建 `artifacts/deploy/reliang-pk-backend-portable/` 与 `.zip`）；`scripts/start-backend.mjs` 便携模式（`findNode22` 增 `ROOT/node/node.exe`、`isPortableBundle()` 跳过 pnpm install/build、`ensureBuild` 便携分支、`runPnpm` Windows 引号修复）；`启动后端.cmd`/`配置AI.cmd` 增 `%~dp0node\node.exe` 探测（纯 ASCII、CRLF）；`.env` 增 `TRUST_PROXY=true`；MANUAL §4.0/§7（新增 §7.5 便携包、原 7.5 → 7.6）/§10/§11、`docs/DECISIONS.md` §F、`docs/evidence/portable-deploy-check.md`。
- **便携包内容**（15:33 重建版：138.6 MB 解压 / **62.4 MB zip（65,442,408 B）**；`sha256 31AAA13AAC23380BD280864BAB850C5901FF4028237229EB40F51F40A10F9639`；首版 13:33 为 127 MB / 53.5 MB / `CCD0970E…`，重建原因：补入公网版 APK 与 9 条反馈改造后的调试版、更新 `使用说明.txt` 与启动器新面板、数据含 `demo_buddy`/`demo_buddy2`）：`apps/server`（`dist` + hoisted `node_modules` 50 包 + `config` + `migrations` + `package.json`；剔除 `src/tests/tsconfig/vitest/.env.example/Dockerfile/.pnpm`）、`node/node.exe`（87,428,936 B）、`scripts/start-backend.mjs`、两个 `.cmd`、`.env`（`HOST=0.0.0.0`、`PORT=13579`、`AI_MOCK=0`、`AI_BASE_URL=https://api.deepseek.com`、`AI_MODEL=deepseek-flash`、`TRUST_PROXY=true`、`ADMIN_CONTACT`；含真实 Key，勿外传）、`data/`（`app.db` 192,512 B + `app.db-wal` 1,211,312 B + `uploads/`；users：`demo`/`demo_buddy`/`demo_buddy2`，`food_entries` 10 条，活跃 rooms 2；构建时后端仍在运行，WAL 随包复制，只读打开 `PRAGMA integrity_check=ok`；**请整包目录一起拷贝，勿只拷 `app.db`**）、`artifacts/apk/reliang-pk-1.0.0-debug.apk` + `artifacts/apk/reliang-pk-1.0.0-public.apk`、`使用说明.txt`（已写公网版用法）；0 个符号链接/junction。
- **构建期两个 Windows 坑**：① `pnpm deploy --prod` 默认 symlink 布局整体拷贝后 `sharp` 缺 `detect-libc` → 改 `--config.node-linker=hoisted`（扁平真实目录；`require('sharp')`+`@node-rs/argon2`+sharp 编码实测通过）；② `fs.cpSync` 目标路径含中文时静默不拷贝（本仓库路径含中文）→ 改用 `copyTree`（`mkdirSync/readdirSync/copyFileSync`）；另 `spawnSync(pnpm.cmd)`/`cmd.exe` 需 `windowsVerbatimArguments:true` + 外层引号。
- **解压实测**：zip 解压到 `%TEMP%\pk-portable-run\reliang-pk-backend-portable` 后，以 `cmd /d /c "cd /d <解压目录> && 启动后端.cmd --no-prompt --no-firewall --no-adb"` 启动 → 自动选 `%~dp0node\node.exe`、跳过 pnpm/构建 → `/api/health` 200：`{"ok":true,"name":"热量PK","version":"1.0.0","today":"2026-12-16","timezone":"Asia/Shanghai","server_time":"2026-12-16T05:25:59.256Z","ai":"configured","admin_contact":"your-contact"}`；面板「真实 AI：自定义服务商 · 模型 deepseek-flash · Key sk-…1c7b」、数据目录在包内、局域网 `http://192.168.1.100:13579`、USB 提示、APK 路径；node 服务 pid 44132 监听 13579。
- **真实 AI 端到端（便携实例 13579，用户 DeepSeek 配置）**：`POST /api/auth/register`（临时账号 `ai_check_13579`）→ 201；`POST /api/onboarding` → 200；`POST /api/foods/text` `{text:"一碗牛肉面"}` → **201，0.61s**：`牛肉面` 520 大卡、真实 `basis`（面条/牛肉/汤/调味约520大卡，非 Mock 固定句）；`POST /api/foods/photo`（`food-salad.jpg`，98,895 B）→ **201，1.4s**：`鸡胸肉蔬菜沙拉` 340 大卡、真实识别依据、`image_id` 有值，`total_calories:860`、`food_count:2`。`AI_BASE_URL` 只填 `https://api.deepseek.com` 自动补 `/chat/completions`（`resolveChatCompletionsUrl`）。
- **收尾**：测试实例已停止（13579 无监听）、`%TEMP%\pk-portable-run`、`pk-deploy-test`、`pk-deploy-dbg`、`pk-deploy-hoisted`、`dbg-bundle`、`cp-test`、`cp-src-1` 等临时目录已删除；仓库 `data/app.db` 复核仅 `demo`（3 食物/1 图片/0 活跃房间），测试账号只在临时解压副本内、未进入仓库与便携包。
- **家居机部署与公网链路排查（15:54–16:05，用户反馈 m05129/m05148）**：用户已在**家居电脑**运行便携包（桌面 `reliang-pk-backend-portable`：端口 13579、数据在包内 `data/app.db`、防火墙规则 `ReliangPK-Backend-13579` 已放行、`/api/health` 200 `ai=configured`），但手机公网版提示无法连接。开发机实测（16:00）：`pk.example.com` CNAME→`jp-1.node.example.com`→`82.22.26.33`（与 `www` 同节点，ping 通）；`https://www.example.com/` 200、`https://chat.example.com/` 200；**`https://pk.example.com/api/health` 在 TLS 握手即失败**（Node `ERR_SSL_WRONG_VERSION_NUMBER`、curl schannel `SEC_E_INVALID_TOKEN`；向 443 发明文 HTTP 无响应；80 端口对 pk/www/chat 一律 404「未绑定域名」）。LoliaFrp GUI 日志：热量PK 隧道 `成功启动隧道`、节点=日本-1、`您可通过 https://pk.example.com`，但多次 `ERRO proxy.go:275 connect to local service [127.0.0.1:…] failed`（端口被面板宽度遮住；15:52 的报错早于 15:54 启动后端）。**首次结论（16:04，已更正）**：怀疑域名未进白名单、缺 `_dnsauth.pk` TXT。**16:09 读 Lolia 官方文档后更正**：① 白名单验证的是**域名本身**（用户的一级域名 `example.com` 已生效，故创建隧道时能选中 `pk.example.com`）；Lolia 白名单的 TXT 记录名是面板为该域名生成的形如 `lolia_xxxxxxxx` 的值，不是 `_dnsauth`（用户 DNS 已有 `_dnsauth`/`_dnsauth.chat` 与本问题无关）。② Lolia [TLS 排错文档](https://docs.lolia.link/troubleshooting/web/browser-error/tls) 原文：「未开启 AutoTLS 的 HTTPS 隧道会把 TLS 原样透传到本地服务，证书由本地服务提供，节点不替换证书」；[AutoTLS 文档](https://docs.lolia.link/tutorials/advanced/autotls)：AutoTLS 由**本地 frpc** 的 `https2http` 终止 TLS 并通过 TLS-ALPN-01 向 Let's Encrypt 申请证书（缓存在运行目录 `.autotls-cache/`），需在网页面板隧道详情「编辑 → 高级配置」打开 `Auto TLS` 并重启隧道。**根因：热量PK 隧道（13:14 由 LoliaFrp GUI 新建）未开启 AutoTLS** → 节点按 SNI 把 TLS ClientHello 透传到家居机 `127.0.0.1:13579` 的明文 Fastify → Fastify 回明文 HTTP 400 → 客户端表现为 `ERR_SSL_WRONG_VERSION_NUMBER`/`SEC_E_INVALID_TOKEN`；`www`/`ai博客日本`/`chat` 等旧隧道已开 AutoTLS 所以正常。**修复步骤**：Lolia 控制台 `dash.lolia.link` → 隧道管理 → 热量PK → 详情「编辑」→ 高级配置 → 打开 `Auto TLS` → 确认保存 → LoliaFrp 里「停止→启动」→ 等 10–30 秒（日志应出现 autotls/证书申请行）→ 手机流量访问 `https://pk.example.com/api/health` → 装 `reliang-pk-1.0.0-public.apk`；**无需改 DNS 或白名单**（`pk` 的 CNAME→`jp-1.node.example.com` 与隧道一致）。文档 MANUAL §7.4/§10 FAQ 已按此更正。**打通（16:13–16:14）**：用户按此在网页面板开启 Auto TLS 并重启隧道；LoliaFrp 日志：`已启用 autoTLS，管理域名=[pk.example.com]，缓存目录=./.autotls-cache`、`开始预申请域名 [pk.example.com] 证书，申请方式=TLS-ALPN-01`、`域名 [pk.example.com] 证书已就绪`；开发机实测 `https://pk.example.com/api/health` → **200** `{"ok":true,"name":"热量PK","version":"1.0.0","today":"2026-12-16","timezone":"Asia/Shanghai","server_time":"2026-12-16T08:13:33.275Z","ai":"configured","admin_contact":"your-contact"}`（2.3s）→ 公网链路打通；public APK 交由用户自行安装测试。
- **未验证项（如实声明）**：把包放到**家居电脑**后的公网 Lolia 实测（家居机便携后端与隧道已就绪：端口 13579、隧道在线、本地 `127.0.0.1:13579`；公网 `/api/health` 已验证 200（16:13）；待用户自行安装 `reliang-pk-1.0.0-public.apk` 用手机流量做 App 端到端验证（开发机 `adb install -r` 被 vivo 安装确认拦截「User rejected permissions」，未强行安装）；App 已无地址设置入口）；便携包在其它 Windows 版本/无管理员权限机器上的表现；开机自启脚本未提供（仅文档说明用「启动」文件夹/任务计划程序）。

### 9.7 用户 9 条反馈 UI 改造与真机第四轮（2026-12-16 14:52–15:25，m04144/m04160/m04167/m04173）

- **需求（`docs/FEEDBACK.md` 1–9）**：① 顶部日期可点开月历选日；② 流式卡片：图片拉长时两张文字卡应拼在左侧（最短列瀑布流）；③ 底部导航不随键盘上移；④ 主页加「更新体重」入口（混在卡片流第一个；我的/体重页暂保持）；⑤ 取消登录页服务器设置；⑥ 饭搭子 PK 卡改纵向；⑦ 详情食物保持中间分割线两列、纵向排列占满（不挤 4 格）；⑧ Android 状态栏灰未适配；⑨ 页面/弹层/标签切换动画流畅。用户 m04173 明确：动画只要流畅；详情两列纵向即可；月历可以；体重入口卡流默认第一；「服务器地址一起取消，端口改为 13579，实际的服务器用内网穿透所以地址就是 127.0.0.1:13579」；「以第一性原理去改，有问题找到根源解决」。
- **实现**：lead 与 `teammate-room` 并行（后者只改 `RoomPage.tsx` + `room.css`）。新增 `components/CalendarSheet.tsx`；重写 `DateBar.tsx`（标题按钮 + 月历）、`Sheet.tsx`（closing 退出动画）、`App.tsx`（底栏壳层仅 /home /room /me、键盘 `keyboard-open` 隐藏底栏、keyed `.route-view` 转场）、`HomePage.tsx`（`distributeColumns` 最短列 + 今日体重卡/体重弹层 + 移除底栏）、`home.css`/`theme.css`/`room.css`、`styles.xml`/`colors.xml`（浅色状态栏/导航栏）；服务器默认 `http://127.0.0.1:13579`、`readStoredServer()` 忽略 `rp.server`、删除 `ServerPanel.tsx` 及登录/注册/设置/断线页的服务器入口（`lib/server.ts`、`SessionContext.tsx`、`LoginPage.tsx`、`RegisterPage.tsx`、`SettingsPage.tsx`、`BootScreens.tsx`、`MePage.tsx`、`vite.config.ts`、`server.test.ts`）；`start-backend.mjs` 面板文案；`docs/FEEDBACK.md` 9 条全部记录并勾选；`docs/MOBILE_UI_CONTRACT.md` §1/§2/§4.1/§4.2/§4.3/§4.4 同步。
- **验证**：`pnpm typecheck` 三包通过（修 2 处错误）；`pnpm test` **175 passed**（shared 19 + server 99 + mobile 57）；`pnpm build` 通过；`pnpm --filter @reliang-pk/mobile build` → `index-uZtCCS4C.css` 67.69 kB、`index-B8PXLNRs.js` 405.24 kB；对比度 35 文本（min 4.57）+ 10 非文本（min 3.03）+ 2 参考全通过；E2E **16 passed**（`01-auth` 4、`02-home` 4、`03-pairing-room` 2、`04-me-weight` 2、`05-settings-security` 2、`06-visual-360` 1、`smoke` 1；分项 `02+06` 5 passed 30.5s、`06` 13.0s）；APK 重建 **10,713,050 bytes**（15:24 首建 `D2C6864E…`；15:32 同源码重建 `6C1ACF5F…`，以最终文件为准），`adb install -r` 成功；另构建公网版 **10,713,061 bytes**（`705AE19D…`，默认 `https://pk.example.com`）。
- **真机第四轮（15:10–15:25；vivo V2509A，360×723，APK 默认连 `http://127.0.0.1:13579` + `adb reverse`）**：启动后**无需任何设置自动登录 `demo`**（旧 `rp.server` 已忽略、默认地址生效）→ 主页：日期 2026年12月16日 星期三（今天标记）、今日体重卡 80.0 kg + 更新、最短列瀑布流（左：体重卡/鸡蛋 75/板面 580；右：照片卡 火爆鱿鱼味香菇脆 142）、底栏；月历：点日期 → 「选择日期」2026年12月（31 天、今天高亮、未来 17–31 禁用 15 天、`回到今天`）；选 12-15 → sheet 关闭、标题 2026年12月15日 星期二、无今日标记、空态「这一天没有记录…回到今天」；点回到今天 → 恢复 12-16 与记录；房间：2 张纵向全宽卡（卡 x=16 w=328、y=190.5/398.2、h=195.7；卡1 797:170 圆钮偏右、卡2 797:1205 圆钮偏左；`room-buddy-list` scrollWidth=clientWidth=328 无横滚；添加饭搭子在卡下方 y=610、底栏 y=659.3）；点卡 → 全屏详情 360×723.3：标题「和饭搭子小满的 PK」/12月16日、797/170、左列 3 行 `.room-food.room-food--row`（火爆鱿鱼味香菇脆 142、鸡蛋 75、板面 580，全名不截断、x=30 w=140）、右列 2 行（苹果 95、鸡蛋 75）、无 `+N`/无旧 grid、两列并排；关闭正常；体重弹层：预填 80.0，改 79.8 保存 → 主页 79.8 kg + toast「已更新今日体重」（真实 `POST /weights`），再改回 80.0 → 主页 80.0 kg（数据复原）；文字弹层：点输入框弹出系统键盘 → `html.keyboard-open`、底栏 `display:none`、视口 440px，输入框 top 162.6/估算按钮 top 314.7 可见；弹层/详情/底栏隐藏均正常；状态栏/导航栏浅纸色 `#F6F5F1` + 深色图标；整屏截图 `docs/evidence/device/30–35`。锁屏期间（`isKeyguardShowing=true`，有安全锁）仍通过 WebView CDP 完成了月历/房间/详情/体重/键盘逻辑验证，解锁后补整屏截图。
- **仍待/未验证**：动画帧率量化（仅目视顺滑）；6 格码「下一步」键盘弹出；200%/1.3× 字体；读屏；**公网 App 端到端**（公网 `https://pk.example.com/api/health` 已实测 200（16:13，开启 AutoTLS 后）；公网版 APK 已随便携包与 `artifacts/apk` 提供，待用户装到手机用流量自测）；其余见 §9.1–§9.2。

### 9.8 本地优先（A 方案）+ v1.0.0 交付轮（17:00–17:17）

- **需求与方案（用户 m05319/m05340/m05342）**：选 A（客户端/后端优化）+ **本地优先**——大部分数据保存在用户本地，仅在 PK 页面拉对方数据，对方图片只做缩略图；版本号改 `v1.0.0`；产出 `交付/` 三件套（可部署后端 zip、公网 APK、去敏源码 zip，均不带用户数据）。实现要点：新增 `lib/localData.ts`（本地缓存 `rp.data.<server>_<userId>`：`today/user/goal/weights/weightsHasMore/weightsSyncedAt/days/pk/pending/syncedAt`；`days[date]` 存本机食物、`pk[date]` 存最近一次 PK 快照；乐观更新 + `pending` 变更队列）、`lib/localSync.ts`（`flushPendingOps` 重放/回滚、`syncOwn`、`syncPk`、`loadOlderWeights`、旧后端 404 自动回退 `legacySync/legacyPk`）；服务端新增 `GET /api/sync`（本机数据聚合，不含房间）与 `GET /api/pk`（仅对方数据 + `my_code`/配对元信息，不含 `me`），媒体长缓存 `Cache-Control: private, max-age=31536000, immutable`；`media.ts` 持久缓存（原生 `rp/<scope>/media`）且对方只取 `thumb`；`Home/Room/Me/Weight/WeightHistory/Profile` 六页改为本地优先（Onboarding 保持网络提交）；`SessionContext` 支持离线启动（`offlineBoot`，有缓存不弹连接失败页）、`s.user = local.user ?? user`、登出保留本地数据只清 pending 与媒体缓存。
- **测试与构建**：`pnpm typecheck` 三包通过；`pnpm test` **219 passed**（shared 19、server 105（新增 `local-first.test.ts` 6）、mobile 95（新增 `localData` 22、`localSync` 16））；E2E **19 passed（1.4 分钟）**，新增 `e2e/07-local-first.spec.ts`（3 用例：断网秒开（后端不可达时用本地缓存进入主页/房间且不出现连接失败页）、请求审计（主页只请求 `/api/sync` 不请求 `/api/pk`/`/api/foods`；房间只请求 `/api/pk`+`/api/sync` 不请求 `/api/foods`/`/api/room`；`/api/pk` 响应无 `me`/`me_total` 且不含「我」的食物；本地 PK 缓存只含对方数据）、慢网乐观修正（PATCH 延迟 1.6s 时卡片立即更新为 333，最终落库且刷新后保留）；旧后端 `/api/sync*`/`/api/pk*` 404 回退由 `localSync.test.ts` 单测覆盖）；`pnpm build` 通过；`apps/mobile` 构建 `index-ITRJihTL.js` 423.03 kB（gzip 130.15）+ `index-ITRJihTL.css` 67.69 kB；Gradle `assembleDebug` 成功（versionCode 2 / versionName 1.0.0）。
- **APK / 便携包 / 交付物**：debug APK 10,407,741 B（`sha256 44E3ACDF…7FD988`，默认 `127.0.0.1:13579`）；public APK 10,558,542 B（`sha256 FC7841EB…5E29`，`VITE_DEFAULT_SERVER=https://pk.example.com`）；便携包 138.2 MB / zip 65,458,388 B（`sha256 2FF05FCB…6B029E`，17:12 重建，含真实 `.env`/`data/` 仅自用）；`交付/` 三件套见 §0；干净后端 zip 解压到 `%TEMP%\rp-deliverables-verify` 实测：无 `.env` 真实 key、`data/` 仅 MANUAL，`node scripts/start-backend.mjs --mock --port 13601 --no-prompt --no-firewall --no-adb` → `/api/health` 200 `ai:"mock"`/`admin_contact:""` 并自动建空库；源码 zip 280 文件、无禁止文件、个人数据残留 0。
- **真机第五轮（17:14–17:17）**：debug APK `adb install -r` 成功（versionCode 2）；`demo_buddy` 登录后主页 58.0 kg + 鸡蛋 75 + 苹果 95；房间 1 卡 170:797、详情 `和demo的 PK` 中 demo 的照片食物以 `blob:` 缩略图（180×320）显示；**停后端 → force-stop 重启：主页/房间均读本地缓存、无 `connection-error`**；重启后端后刷新 `syncedAt` 更新；随后装回 `交付/reliang-pk-1.0.0-public.apk`（versionCode 2）。截图 `docs/evidence/device/36–40`。
- **README 改版与配图（18:05–18:16，用户 m05905）**：新增 `scripts/build-readme-assets.mjs`（复制 13 张演示数据截图到 `docs/readme/`，用 Playwright/Edge + 项目字体/图标/装饰 SVG 渲染 `hero.jpg` 2560×1320：品牌标题、手写体标语、5 个卖点 chips、两部倾斜手机实拍与「今日 PK」胶囊/VS 徽章；配图均来自 E2E 模拟账号，不含真实用户数据）；旧 README 迁为 `MANUAL.md`（顶部加回链，全仓手册引用 `README→MANUAL` 同步，`build-deliverables.mjs` 源码包 INCLUDE 增加 `MANUAL.md`、`docs/readme`，输出名改为 `reliang-pkv1.0.0-源码.zip` 与用户重命名一致）；新 `README.md` 为展示型首页（hero、徽章、定位、10 张界面预览 + 4 张 360 小屏、功能特性、本地优先数据流、技术栈/mermaid 架构、快速开始/一键启动、交付三件套与公网部署、测试与质量、仓库结构、文档索引、已知限制/声明、致谢），数字与实测对齐（219 单测 / 19 E2E）；`docs/FEEDBACK.md`、`DELIVERY.md`、`MANUAL.md` 计数更正；`e2e/07-local-first.spec.ts` 补写并实跑（断网秒开、请求审计+本地 PK 缓存只含对方、慢网乐观修正）；`交付/` 三件套重建（哈希见 §0/§2）。
- **仍待/未验证**：家居机（家里电脑）后端仍是 15:33 旧版（无 `/api/sync`、`/api/pk`，App 自动回退兼容）——需用 `交付/reliang-pk-backend-portable-v1.0.0-clean.zip` 升级并保留旧 `data/`；公网版 APK 在真机 + 公网链路下的本地优先体验（离线秒开/同步）待用户自测；多端同时改同一记录/离线冲突仅做了「本地乐观 + 刷新以服务端为准」，无逐字段冲突合并；慢网/弱网仅 Playwright 延迟模拟 + 真机停服模拟；其余见 §9.1–§9.2。

---

## 10. 真实 AI / 服务器 / 运维配置入口

- **本机一键启动器**：双击 `启动后端.cmd`（配置向导 + 启动 + 连接面板；`--setup/--mock/--port/--rebuild/--no-prompt/--no-firewall/--no-adb/--help`）与 `配置AI.cmd`（AI 配置菜单）；USB 自动 `adb reverse`；**App 已无服务器地址设置**，内置默认 `http://127.0.0.1:13579`（USB 直连）；同一 Wi-Fi / 公网需用 `VITE_DEFAULT_SERVER` 重建 APK；`.env` 自动写入仓库根；预设/用法见 MANUAL §4.0，实测与未验证项见 §9.5。
- **便携部署（家里 Windows 机 / 无公网 IP，推荐配合 Lolia 等内网穿透）**：开发机执行 `node scripts/build-portable.mjs` → `artifacts/deploy/reliang-pk-backend-portable.zip`（自带 Node 22 + 生产依赖 + `.env` + `data/` + APK）；目标机器解压后双击 `启动后端.cmd`（自动跳过 pnpm/构建，首次防火墙点允许），再按 MANUAL §7.4 建/确认 HTTPS 隧道；公网访问的 APK 按 MANUAL §9 用 `VITE_DEFAULT_SERVER=https://pk.example.com` 重新构建（USB 测试用默认 APK）；实测见 §9.6、`docs/evidence/portable-deploy-check.md`。
- 真实 AI：`MANUAL.md` §6（`.env`：`NODE_ENV=production`、`AI_MOCK=0`、`AI_BASE_URL`（完整 `…/chat/completions`）、`AI_API_KEY`、`AI_MODEL`（可选 `AI_VISION_MODEL`/`AI_TEXT_MODEL`）、`AI_JSON_MODE`、超时/重试/每日上限；提示词 `apps/server/config/prompts/`）。换供应商/模型仅改后端 `.env` 并重启，不重发 App。
- 服务器地址：App 内无地址设置入口；原生默认 `http://127.0.0.1:13579`（可构建时用 `VITE_DEFAULT_SERVER` 覆盖，如 `https://pk.example.com`）；旧 `rp.server` 忽略；USB 用 `adb reverse tcp:13579 tcp:13579`，同一 Wi-Fi / 公网需重建 APK。
- 部署：`MANUAL.md` §7（Docker Compose 与裸机 systemd、Caddy HTTPS 示例、Lolia FRP 示例、默认端口 13579、防火墙、备份/恢复/升级/清理）。
- 删除账号/数据：`node scripts/delete-user.mjs <用户名> --yes`（MANUAL §8；先 `scripts/backup.sh` 留档；会提示手机本地原图与旧备份需另行处理）。

## 11. 演示账号与测试数据

- **不提供预置演示账号**（仓库/默认数据库无任何账号；E2E 每次运行清空 `.e2e-data/` 并创建临时账号）。E2E 数据目录 `.e2e-data/` 与临时 `.tmp/` 已清理。仓库根 `.env` 现为**用户本机真实配置**（`PORT=13579`、`HOST=0.0.0.0`、`AI_MOCK=0`、`AI_BASE_URL=https://api.deepseek.com`、`AI_MODEL=deepseek-flash`、`TRUST_PROXY=true`、`ADMIN_CONTACT`；含用户 API Key，已 gitignore，**请勿提交/外传**；换机器用 `配置AI.cmd` 重填即可）；`data/` 为用户真实使用数据（`demo` 账号、3 条真实 AI 记录 + 1 张服务器图片，已 gitignore）；另按用户要求（m04144）为真机 PK 验证创建了 **`demo_buddy`（饭搭子小满，连接码 KZLTAW）**、**`demo_buddy2`（饭搭子阿栗，连接码 WRP78Q）** 两个账号（密码 `PkBuddy2026`），均与 `demo` 今日活跃配对（房间 `e1f41dd1…`/`11e6d4e0…`，数据在 `data/app.db`）；如不再需要可用 `scripts/delete-user.mjs <用户名>` 清理（对方保留自己数据与食物记录）。便携包 `artifacts/deploy/reliang-pk-backend-portable/` 及其 `.zip` 内含同一份 `.env` 与 `data/` 副本（含上述账号与 API Key），请勿公开分享。
- 若你部署后自行创建测试账号，可用 `scripts/delete-user.mjs` 清理，或停服后删除 `data/`（会丢全部数据）。

## 12. 复现步骤（干净环境）

```bash
# 1) 依赖与环境：Node 22、pnpm 9（或 corepack enable）、JDK17 + Android SDK 34（仅 APK 构建需要）
pnpm install --frozen-lockfile
# 2) 单测 + 类型检查 + 构建
pnpm test && pnpm typecheck && pnpm build
# 3) 对比度报告（可选）
node scripts/contrast-check.mjs
# 4) E2E（需先构建服务端；本机 Edge；无 Edge 设 PLAYWRIGHT_CHANNEL=chromium）
pnpm test:e2e
# 4.5) 便携部署包（可选，给没装 Node 的 Windows 机器；MANUAL §7.5）
node scripts/build-portable.mjs   # → artifacts/deploy/reliang-pk-backend-portable.zip
# 4.6) 干净交付三件套（可选；生成 交付/：干净后端 zip + 公网 APK + 去敏源码 zip）
node scripts/build-deliverables.mjs
# 5) APK（如需重新构建）
pnpm android:sync && pnpm android:apk
# 6) 本机一键后端（Windows，推荐）：双击 启动后端.cmd（或 pnpm start:backend）；配真实 AI 双击 配置AI.cmd（MANUAL §4.0）
#    手工开发：cp .env.example .env 后按 MANUAL §4.1 改本地值，pnpm dev:server
```

预期结果：与 §2 一致（219 tests / 19 E2E passed / build 通过 / APK 产出；一键启动器见 §9.5；本地优先与交付物见 §9.8）。若端口 8791/5199 被占用或未构建服务端，E2E 会直接失败（MANUAL §4.2/§10）。9 条 UI 反馈与本地优先条目逐条对照见 `docs/FEEDBACK.md`。

## 13. 清理确认

- 已删除：`.tmp/`（第一轮 `br-test`/`del-test`/`deploy-test`/`deploy-run`、`android-build.log`、`e2e-*.log` 等；多饭搭子轮 `.tmp/contract-42.md`、`.tmp/contrast-calc.mjs`、`.tmp/splice-contract.mjs`、`.tmp/e2e-03/06/all-multi*.log`）、根目录 `.tmp-contract.md`、`.tmp-server-test.log`、`.tmp-server-test2.log`、`e2e/artifacts/`、`.e2e-data/`；React 19 升级验证后的临时备份与日志 `.tmp-upgrade/`、`.tmp-build.log`、`.tmp-e2e-react19.log` 亦已删除；两轮真机测试的临时目录 `%TEMP%\reliang-device`（临时 DB、token、CDP/API 脚本、原始截图）、`.tmp/e2e-fixes.log`、`.e2e-data/`、`e2e/artifacts/` 已删除；一键启动器实测产生的仓库根临时 `data/`、含假 Key 的临时 `.env`、`%TEMP%` 下启动器临时输出已删除；`配置AI.cmd` 闪退修复复测的临时目录 `%TEMP%\launcher-fix-test` 与测试 `data/`（11:52 停服后）已删除；便携包构建/实测的临时目录 `%TEMP%\pk-portable-run`、`pk-deploy-test`、`pk-deploy-dbg`、`pk-deploy-hoisted`、`dbg-bundle`、`cp-test`、`cp-src-1`、`reliang-pk-portable-*`、`launcher-*.txt` 与 13579 测试实例（pid 44132）均已清理/停止；**UI 改造轮（15:2x–15:34）**：`%TEMP%\reliang-test`（CDP 脚本/原始截图/临时脚本）、`.e2e-data/`、`e2e/artifacts/` 已删除，Vite 预览 5173 job 与 `adb forward tcp:9222` 已停止/移除（**保留** 13579 后端与 `adb reverse tcp:13579` 供用户继续真机测试）；`git status` 全部为未跟踪源码/文档/脚本/参考稿（仓库尚无提交）。
- 保留：`docs/evidence/`（390/360 截图 **42 张**（390 32 + 360 10）+ `contrast-report.md` + `device/` **40 张**真机截图（新增 `36–40` 本地优先/离线实测）+ `portable-deploy-check.md` 便携包/真实 AI 联调记录；共 **84** 文件；已移除过期 `05-settings-server-test.png` 与旧单房间 UI 的 `17-room-repaired-390.png`）、`artifacts/apk/reliang-pk-1.0.0-debug.apk`（v1.0.0 本地优先版；默认 `127.0.0.1:13579`；`sha256 44E3ACDF…7FD988`）、`artifacts/apk/reliang-pk-1.0.0-public.apk`（公网版：默认 `https://pk.example.com`；`sha256 FC7841EB…5E29`）、`artifacts/deploy/reliang-pk-backend-portable/` 与 `reliang-pk-backend-portable.zip`（自用便携包；138.2 MB / 62.4 MB，`sha256 2FF05FCB…6B029E`；**含 `.env` 与 `data/` 副本（含 API Key 与用户数据）及两个 APK，请勿公开分享**）、**`交付/`（干净三件套 + `交付说明.md`；不含真实 Key/用户数据，可直接分发/部署）**、`references/`（背景材料，非契约）、`scripts/`（`start-backend.mjs` 一键启动器、`build-portable.mjs` 便携包构建、`build-deliverables.mjs` 干净交付构建、fixtures/字体/图标/备份恢复/删账号/对比度脚本）、根 `启动后端.cmd` / `配置AI.cmd`、仓库根 `.env`（**用户本机实际配置**：`PORT=13579`（避开 8787 占用）、`AI_MOCK=0`、真实 DeepSeek 配置、`TRUST_PROXY=true`；含用户 API Key，已 gitignore，**请勿提交/外传**；换机器用 `配置AI.cmd` 重新配置即可）、`data/`（**用户真实使用数据**：账号 `demo`（3 条真实 AI 食物记录 + 1 张服务器图片）+ `demo_buddy`/`demo_buddy2` 两位饭搭子与 2 个活跃房间（10 条食物）；非测试数据，已保留；gitignored）。
- 真机状态：手机已装回 **公网版 v1.0.0**（`交付/reliang-pk-1.0.0-public.apk`，versionCode 2，默认 `https://pk.example.com`，停在登录页）；`demo_buddy` 的本地缓存（开发机 scope）仍在 App 私有存储；本地原图位于 App 私有目录，卸载即清除。
- 仓库根无 keystore；`.env` 为用户本机真实配置（端口 13579 + AI 配置 + `TRUST_PROXY=true`，含 API Key，已 gitignore，仅本机使用，未进入交付物/文档）；`data/` 为用户真实使用数据（`demo` 账号 3 条记录 + 1 图片；`demo_buddy`/`demo_buddy2` 为按用户要求创建的 PK 验证账号，均与 `demo` 活跃配对；联调用测试账号 `ai_check_*`/`ai_chk_*` 已删除，便携实例的 `ai_check_13579` 仅在临时副本的临时 DB 中；`data/` 不含测试数据）；本轮测试产生的临时校验脚本/目录已清理（`%TEMP%\reliang-test`、`%TEMP%\rp-deliverables-verify`、`%TEMP%\rp-src-verify`、`%TEMP%\rp-clean-backend-verify`、`.e2e-data/`、`e2e/artifacts/`）；`%TEMP%\reliang-test` 清理前保留的 CDP 脚本已删除（按 MANUAL/§9.7 可重写）；13579 后端当前仍在运行（用户真实配置，供联调），`adb reverse tcp:13579` 与 `adb forward tcp:9222` 已按需保留/移除；`git status` 仅源码/文档/脚本/参考稿（`交付/` 已加入 `.gitignore`；见 §2/§7）。
- **公开版快照轮（18:58 前后）**：新增 `scripts/build-public.mjs`、`交付/reliang-pkv1.0.0-公开版.zip`（324 文件 / ≈ 9.1 MB；大小/哈希见 `交付/公开版说明.md`）、`交付/公开版说明.md`；`scripts/build-deliverables.mjs` 的源码包排除表加入 `build-public.mjs` 并在交付说明模板追加公开版段；解压核对临时目录 `%TEMP%\rp-public-verify` 已删除；其余交付物、证据与 13579 后端运行状态不变。
- **README 改版轮（18:05–18:16）清理与保留**：`docs/readme/`（hero.jpg + 13 张配图，随 README 引用并纳入源码包）；`MANUAL.md`（详细手册）；`scripts/build-readme-assets.mjs`；`e2e/07-local-first.spec.ts`（3 用例，全量 E2E 19 passed）；`.gitignore` 增加 `artifacts/`；`交付/` 三件套重建（干净后端 46,738,623 B `3cd7ffd2…387f9143`、公网 APK 不变 10,558,542 B `fc7841eb…2d7d965e29`、源码 `reliang-pkv1.0.0-源码.zip` 7,343,806 B/280 文件 `fd5bb593…2b2a5601`）；已清理 `.e2e-data/`、`e2e/artifacts/`、`artifacts/logs/`（后端 13579 日志改由临时目录承载）与 `%TEMP%` 验证目录；证据保留 root 44（42 截图 + `contrast-report.md` + `portable-deploy-check.md`）+ `device/` 40（`30–35` UI 新截图、`36–40` 本地优先/离线）= 84；13579 开发机后端保持运行、`adb reverse tcp:13579` 保留；`git status` 全为未跟踪源码/文档/脚本/参考稿/`docs/readme`。

---

**验收签署**：验收人：________________　日期：____________　结论：□ 通过　□ 有条件通过（附条件）　□ 不通过
