# 决策记录（DECISIONS）

> 记录契约外需要取舍的决策、默认口径与理由。用户确认口径（m00062）：C1 默认、C2 后端 `.env` 配置 AI 服务商/Key 且允许照片外发、C3 对、C4 可以、C5 对、C6 按规划执行。

## C1 — 技术栈与交付形态（用户选“默认”）
- **移动端**：React 19 + Vite 6 + TypeScript + Capacitor 6（Android），Node 22 构建；不用 React Native/Flutter，理由：用户要 Android APK、项目要求 React+TS、Capacitor 可直接打包 Web App 且本机已有 Android SDK 34 / Gradle 8.2.1 / AGP 8.2.1 缓存，离线构建最稳。
- **后端**：Node 22 + Fastify 5 + SQLite（Node 22 内置 `node:sqlite`）+ Sharp + zod + pino + Argon2id；单进程自建，直接运行在数据卷上，Docker 可选。
- **Monorepo**：pnpm workspace：`apps/server`、`apps/mobile`、`docs/`、`scripts/`。根 `package.json` 提供统一脚本。

## C2 — AI 接入与隐私（用户要求）
- 默认 `AI_MOCK=1`：Mock 提供方，不发起任何外网请求，确保无 Key 也能完整联调/测试。
- 真实服务商：仅通过**后端 `.env`** 配置 `AI_BASE_URL`（chat completions 完整 URL）、`AI_API_KEY`、`AI_MODEL`，支持任何 OpenAI 兼容服务商；Android 端不保存任何 AI Key。
- 用户允许把食物照片发送给所配置的服务商；**拒绝其他内容外发**：不上传原图永久保存（只保留处理后展示图与缩略图），日志不记图片字节/提示词/Key。隐私说明页与 MANUAL 明确列出“照片会发送给配置的 AI 服务商”。
- 不伪造真实 AI 结果：没有用户 Key 时交付中仅验证 Mock；真实模式用可注入 provider 的单测 + 本地 stub HTTP 验证适配器，并在文档中注明需用户自行配置 Key。

## C3 — PK 只对比、不判胜负
- 房间页只展示双方今日总热量与食物；不做胜负/输赢/排名/惩罚；文案避免“赢了/输了/输了的人”。PK 字样仅作氛围（“今日PK”）。

## C4 — 目标体重算法
- 目标体重 = `round1(22 × 身高m²)`（BMI 22 中位健康值），用户可改（PATCH/引导时直接给目标体重，不强制公式）；`current_bmi = round1(当前体重 / 身高m²)`；`target_bmi = round1(目标体重 / 身高m²)`。不因“目标高于当前”拒绝（仅范围 20–300）。

## C5 — 其余口径
- **今天**：服务端按 `APP_TIMEZONE`（默认 `Asia/Shanghai`）计算 `today`，客户端只显示服务端 `today`（登录后/首页/房间/历史均以服务端为准）；客户端本地日期仅用于日期条/表单默认值，最终由服务端校验。不改系统时区/时间也可测试，服务端可通过注入时钟测试。
- **食物历史只读**：`PATCH/DELETE /api/foods/:id` 对非今天记录 → `409 PAST_READ_ONLY`；不提供历史补录；文字/图片录入只能落今天。
- **体重历史可补录**：`POST /api/weights` 可写任意 `date <= today`，同日期 upsert。
- **连接码**：6 位，字符集 `ABCDEFGHJKMNPQRSTUVWXYZ23456789`（去 I/L/O/0/1），服务端生成、唯一；输入 trim + 大写、非集内字符 → `INVALID_CODE`（不用格式错误区分防枚举）。**（2026-12-16 多饭搭子改造后）码不再一次消费、可被多人 confirm；只有刷新后旧码立即失效——详见 D 节。**
- **解绑即断（按房间）**：`DELETE /api/pairing/:roomId` 只断该房间双方可见性（该房间的共享历史/媒体权限即断）；其他饭搭子房间不受影响；各自历史食物与体重仍保留；解绑后可重新配对。旧全局 `DELETE /api/pairing` 已由按房间解绑取代——详见 D 节。
- **幂等**：`(user_id, client_request_id)` 状态机 `processing→succeeded|failed`，见 `docs/API.md` §7；重放成功返回 200 当前食物 DTO、不重复调 AI；失败记录冲突，客户端换新 UUID。
- **AI 失败**：绝不落 0 卡记录；图片/食物落库在同一事务；工作图失败即清理；图片文件按孤儿清理（默认保留 24h 后清理）。
- **引导**：注册后先引导（身高/当前体重/目标体重）再进主界面；引导可重复提交（幂等 upsert 今天体重）。
- **头像**：8 个内置预设 SVG 头像（`leaf/sun/cloud/peach/sprout/moon/star/berry`），随 App 打包；服务端只存 `avatar_key`；用户选择即生效；不提供上传/拍照头像（V1）。
- **体重范围**：保存 20–300kg、1 位小数；输入框允许连续输入“6”“65”“65.”“65.5”，范围/格式错误内联提示（不丢输入）。
- **视觉**：参考图仅作气质参考（暖米白背景 `#FEFCF7`、鼠尾草绿手势笔触、奶油描边卡片、手写感英文字样），不复刻其布局；按内部视觉分析稿（未随公开包发布）+ 提示词 §11 设计令牌，组件/页面需覆盖 §10 全状态；手机优先（390×844 设计基准），适配 360–430 宽、安全区、键盘、小高度滚动；字体用 OFL 开源字体子集（LXGW WenKai 标题/手写感、Noto Sans SC 正文）自托管，不引入版权风险。

## 工程决策
- **后端单实例 + SQLite WAL**：`node:sqlite` 同步事务、`PRAGMA foreign_keys=ON`、`journal_mode=WAL`、`busy_timeout`；迁移用 `migrations/NNN_*.sql` 手写 SQL + `schema_migrations` 版本表（`001_init.sql`、`002_multi_buddy.sql`）；不用 ORM，保证 SQL 明确可测。
- **限流**：进程内滑动窗口（单实例部署足够）；可通过环境变量调低用于测试；`/api/health` 不计入。
- **图片处理**：`sharp` 读取后 `rotate()` 自动转正、缩到长边 ≤1280/1.5MP 存工作图（供 AI）、生成 `display` 长边 640 与 `thumb` 200 方形 cover 两张 JPEG 存 `images/`；原图不落盘；上传字节上限 8MiB、像素 ≤50MP；魔数嗅探 + 解码失败映射 `IMAGE_INVALID`。/仅允许 JPEG/PNG/WebP。
- **会话**：`crypto.randomBytes(32).toString('hex')` 64 位 token，仅存 SHA-256；30 天过期；每次请求校验；`last_used_at` 懒更新（>60s 才写）。密码 Argon2id（`@node-rs/argon2` 包）。
- **用户名/密码**：用户名 trim 4–20 `[A-Za-z0-9_]`，唯一性 NOCASE；密码 8–72 原样（不 trim）Argon2id。
- **API 错误**：统一 `{error:{code,message}, request_id}`；移动端按 `code` 映射固定中文文案；`401 UNAUTHORIZED` 全局回登录；其余保留会话。未知路由/畸形 JSON 也走统一 envelope。
- **AI_DAILY_LIMIT**：HTTP 429（覆盖错误表旧 409 行），带 `Retry-After` 到次日 00:00；每用户每日照片+文字合计 20 次（可配）；幂等重放不计；失败也计。
- **Mock 场景触发**：`X-Mock-Scenario` 头优先；否则照片按上传文件名关键字（`label/nofood/timeout/invalid-json/no-field/unavailable`）；文字用内容规则。`NODE_ENV=production` 时禁止 Mock（`AI_MOCK=1` 启动失败），防生产误用假数据。
- **真实 AI 适配器**：`AI_BASE_URL` 为完整 chat completions URL；system=提示词全文，user=图片 data URL 或 `用户描述：<text>`；超时 AbortController；仅网络/5xx/429 重试一次；响应取 `choices[0].message.content`，容忍 ```json 围栏，白名单校验；日志脱敏。
- **字体子集化**：本机 pip 无法访问 PyPI（fonttools 不可用），改用 npm `subset-font`（harfbuzz wasm）离线从 OFL 字体生成 `GB2312 一级 3755 常见字 + ASCII + 常用标点/符号` 子集 woff2；具体字体文件由 assets teammate 负责并记录来源+许可证，缺失时回退系统/在线？——**不引入在线字体**（离线可用优先），确保子集覆盖 App 所有固定文案与常见食物名。
- **测试**：服务端 Vitest + `app.inject`（真实 HTTP 另测启动端口）；移动端 Vitest + Testing Library（jsdom）+ 契约/Mock API；E2E-01..16 映射脚本/手工清单；APK 用 `assembleDebug` 实际构建并 `apksigner verify`/`aapt dump badging` 校验；截图用 Edge/Chrome headless + Vite preview 真实渲染（不伪造）。
- **提交**：仅 lead 统一 `git commit`；teammate 不执行 git 写操作（避免冲突）。分支：默认 `main` 单线，按里程碑提交。
- **安全基线**（按提示词 §14）：输入校验、参数化 SQL、上传校验、所有权校验、错误不泄露、日志脱敏、响应头（`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、禁用 `X-Powered-By`）、CORS 白名单可配、媒体需鉴权、连接码常量时间比较可做、暴力输入限流、健康检查不泄露内部信息。HTTPS 由反向代理/部署层终结，MANUAL 说明。
- **部署**：本机/服务器 `pnpm build && pnpm start` 或 Docker Compose（`docker-compose.yml` + `Dockerfile`）；数据持久化卷 `./data`；环境变量模板 `.env.example`；备份脚本 `scripts/backup.sh`（SQLite 热备 + 打包 `uploads/images`）；恢复说明在 MANUAL。用户远程服务器/域名未提供凭证，交付以“可照做的部署文档 + 本机实测”为准，不伪造线上部署。
- **时间与依赖版本**：使用 Node 22.24.0 便携版（`C:\oc-build\node-v22.24.0-win-x64`）；pnpm 9.15.9。依赖版本在 lockfile 锁定；在 MANUAL 记录已验证版本。

## D — 多饭搭子 + 抖音式 PK 条（用户追加需求，2026-12-16，m02854；2026-12-16 晚 UI 改造见 §G）
> 用户原话要点：「饭搭子应该可以与多个人同时做链接（配对）；房间页面应当有多个横向排列的 PK 对比图，点击后可全屏显示与这个卡片的对比详情；PK 页面展示当前热量对比的形式应当改为跟抖音直播 PK 那种形式，中间的分割点与当前两端的摄入量偏左或偏右，具体偏移量根据计算得出，如果相同那分割点才在中间，这样可以直观显示谁摄入的更多」。
- **多饭搭子模型**：一个用户可同时加入多个活跃房间（每个房间与一位饭搭子）；同一对用户最多一个活跃房间（`rooms` 部分唯一索引 `idx_rooms_active_pair`，迁移 `002_multi_buddy.sql`）。连接码**不消费、可复用**（同一个码可被 B、C… 多人 confirm；已绑定者再绑→`409 ALREADY_PAIRED`「你们已经是饭搭子了，无需重复配对」；码仅在主人刷新时失效）。`/pairing/code/refresh` 任意已引导用户随时可用且不影响已有房间。`DELETE /api/pairing/:roomId` 按房间解绑（`{room_id, today, remaining_rooms}`）；非合法 UUID→400 `VALIDATION_ERROR`，非本人活跃房间→`409 NOT_PAIRED`。
- **房间 API**：`GET /api/room?date=` 已配对返回 `{paired:true, today, date, read_only, my_code, my_code_updated_at, me, rooms:[{id(UUID string), paired_date, paired_at, updated_at, other}]}`：`rooms` 只含 `paired_date <= date` 的活跃房间（`paired_at ASC, id ASC`）；`date` 早于所有活跃房间的 `paired_date` → `400 BEFORE_PAIRING`；未来 → `400 FUTURE_DATE`；未配对形状与旧版一致（`{paired:false, today, my_code, my_code_updated_at}`）。`POST /pairing/confirm` 201 返回当天完整形状。`rooms.id` 沿用 TEXT UUID（不改表结构；API.md 数字示例为笔误已改）。
- **房间页（已配对）**：**纵向全宽卡片堆叠**（2026-12-16 晚按 m04144-6/m04160-6/m04173 从横向滚动改为纵向；每张卡=一位饭搭子：双方头像/昵称/总热量/抖音式 PK 条/「点击查看对比详情」），点卡打开**全屏对比详情**（标题、日期、PK 卡+食物区+刷新/解绑等完整对比；食物区两列并排 + 每列纵向行、全量列出无 `+N`），详情内可解绑该房间；`room-add-buddy` 打开「添加饭搭子」sheet 复用配对流程（我的连接码+6 格码输入+预览+确认）。未配对态保持旧 UI/testid。解绑成功 toast `已解除配对`；添加成功 toast `配对成功，今天的 PK 开始啦`；同名/多房间历史按日期显示各自 `paired_date` 起的数据。`registerOverlay` 支持全屏详情（Esc/返回键优先关详情）；详情关闭有 180ms 退出动画（`room-detail--closing`）。
- **PK 条（抖音直播 PK 式）**：分割点即 `VS` 圆钮；`share = me / (me + other)`（两侧均非法/负数按 0；相等含 0:0 → 0.5 居中）；`me > other` → 分割点偏右（我的色段更长），`me < other` → 偏左（对方色段更长）；圆钮用 `clamp(share, half/track, 1 - half/track)` 防溢出；左段=我色、右段=对方色；仍**不判胜负**（圆钮内为 `VS`，不写百分比/输赢文案）；双方 0/未记录时按旧规则显示空态 CTA（未记录不被当作已记录 0 卡）；`0 大卡 ≠ 未记录` 规则保留。移动端 `lib/pk.ts` 纯函数 `pkShare` 单测覆盖（相等居中、左侧更多偏左、右侧更多偏右、0:0 居中、非法值按 0、极端比例 clamp）。
- **接口错误状态**：沿用旧 HTTP 状态（`BEFORE_PAIRING` 400、`CODE_SELF` 400、`CODE_INVALID` 400、`ALREADY_PAIRED` 409、`NOT_PAIRED` 409）；不再有 `PARTNER_ALREADY_PAIRED`（码可复用）。
- **验收调整**：E2E `03-pairing-room` 重写为多饭搭子（同码复用、A 两张卡、B/C 各自视角、点卡全屏详情、按房间解绑、刷新码、ALREADY_PAIRED 等）+ PK 条几何断言（等量居中、谁多偏谁、极端 clamp）；`06-visual-360` 已按**纵向全宽卡 + 详情两列纵向行（无 `+N`）+ 历史视图**重写；`05-settings-security` 改为同码复用/多房间媒体最小可见/按房间解绑 + 设置页仅隐私/关于/退出（旧 `settings-server-*` 已删除）；`docs/MOBILE_UI_CONTRACT.md` §4.2 同步；E2E 共 16 用例（约 1.1–1.3 分钟）；截图 15–25 系列与 20–26 重拍/新增；真机多饭搭子流程与第四轮 UI 改造回归均通过（`docs/evidence/device/` 22–35）。

## E — 本机一键后端启动器（用户追加需求，2026-12-16，m03350）
> 用户原话要点：「把我后端配齐吧 给我一个一键开启后端服务的批处理文件，让我可以配置 api 然后让 app 可以连接好」。
- **入口**：仓库根 `启动后端.cmd`（一键启动；无有效 `.env` 时进配置向导）与 `配置AI.cmd`（配置菜单，等价 `--setup`）；批处理为**纯 ASCII、CRLF**（避免 cmd 在默认 GBK 控制台下解析含中文的 UTF-8 批处理时错位闪退——2026-12-16 实测修复：旧版 `call "%~dp0启动后端.cmd"` 被截成 `dp0启动后端.cmd"` 而 9009；中文提示全部由 Node 启动器输出，`chcp 65001` 保留），只做切换代码页/定位仓库根/寻找 Node/出错暂停并透传参数；本体为跨平台 `scripts/start-backend.mjs`（Node 22，无新增依赖）；根 `package.json` 增 `start:backend`。
- **`.env` 托管与本地口径**：启动器读写仓库根 `.env` 的托管键（`NODE_ENV=development`、`HOST`、`PORT`、`APP_TIMEZONE`、`LOG_LEVEL=warn`、`DATABASE_PATH/UPLOAD_DIR/TEMP_DIR=./data/*`、`ADMIN_CONTACT`、`AI_MOCK/AI_PROVIDER/AI_BASE_URL/AI_API_KEY/AI_MODEL/AI_VISION_MODEL/AI_TEXT_MODEL/AI_JSON_MODE`），保留未知键/注释；与 `apps/server/src/config.ts` 默认值口径一致（非生产默认 Mock、`.env` 加载候选含仓库根）。`data/` 统一落仓库根。
- **真实 AI 预设**：内置 OpenAI / 通义千问·阿里云百炼 / 智谱 BigModel / 硅基流动 / Kimi / OpenRouter 六个 OpenAI 兼容 `chat/completions` 地址与默认模型 + 自定义 URL；支持单独指定 vision/text 模型；API Key 仅写入本机 `.env`，终端仅显示脱敏值（`sk-…cdef`）。**不验证 Key 真实可用性**（只做占位符检查与 `/api/health` 的 `ai=configured`；真实调用由用户首次识别时验证）。
- **启动链路**：自动选 Node 22（`NODE22_EXE` / 本机缓存路径 / PATH / 常见安装路径；当前 node 非 22 时自动 re-exec）→ 缺失依赖时 `pnpm install --frozen-lockfile` → 原生依赖预检（`sharp`、`@node-rs/argon2`、`node:sqlite` 版本）→ `dist` 过期自动 `pnpm --filter @reliang-pk/server build`（失败回退 `tsc -p tsconfig.json`）→ 端口监听检测（已有本后端则复用并打印面板；被其它程序占用则报错）→ Windows 防火墙仅专用网络规则（交互询问；`--no-firewall` 跳过）→ 以仓库根为 cwd、显式环境变量 spawn `node dist/index.js` → 健康检查/连接面板（局域网 IP、USB 地址、AI 模式、数据目录、APK 路径）→ 检测 adb 设备自动 `adb reverse tcp:<端口> tcp:<端口>`（`--no-adb` 跳过）→ 等待退出并转发 Ctrl+C。
- **非交互向导**：`--setup/--mock/--port/--rebuild/--no-prompt/--no-firewall/--no-adb`；非 TTY 时一次性读入 stdin 行队列按问题顺序消费（便于自动化；`--mock --no-prompt` 且无 `.env` 时直接写 Mock 并启动）。
- **取舍**：启动器只起后端，不起浏览器前端（本机 App 直连即可；Web 预览仍用 `pnpm dev:mobile`）；本机 `.env` 固定 development（生产/Docker 仍手工用 `.env.example`）；不自动安装 Node/pnpm（缺失时给出明确指引）；**App 内已无服务器地址设置**（m04144-5/m04173：登录/注册/设置/断线页均无入口；原生默认 `http://127.0.0.1:13579`，USB 用 `adb reverse tcp:13579 tcp:13579`；局域网/公网/其他端口用 `VITE_DEFAULT_SERVER` 构建覆盖，如公网版 `https://pk.example.com`；旧 `rp.server` 被忽略）。

## F — 便携后端包与公网（内网穿透）方案（用户追加需求，2026-12-16，m03884）
> 背景：用户的站点与 LoliaFrp（托管 FRP，版本 0.71.4，三条 HTTPS 隧道）跑在**家里的 Windows 电脑**，该机没有公网 IP；开发机在 `office.example.com` 公共 Wi-Fi，家居机无法访问开发机的 8787/13579。Lolia 隧道「热量PK」本地地址 `127.0.0.1:13579` 指向家居机，但家居机此前没有后端 → 公网 `https://pk.example.com` 握手失败/502。因此把后端做成**自带 Node 的便携包**放到家居机。
- **产物**（15:33 重建版）：`scripts/build-portable.mjs` → `artifacts/deploy/reliang-pk-backend-portable/`（138.6 MB）与 `.zip`（62.4 MB / 65,442,408 B，`sha256 31AAA13AAC23380BD280864BAB850C5901FF4028237229EB40F51F40A10F9639`）；含 `apps/server`（`dist` + hoisted `node_modules` + `config` + `migrations` + `package.json`）、`node/node.exe`（87 MB，Node 22.24.0）、`scripts/start-backend.mjs`、两个 `.cmd`、`.env`（当前端口 + AI 配置；**含用户 Key，勿外传**）、`data/`（`app.db`（含 3 用户/10 条食物/2 个活跃房间，integrity ok）+ `uploads/`）、**两份 APK**（`reliang-pk-1.0.0-debug.apk` 默认 `http://127.0.0.1:13579`、`reliang-pk-1.0.0-public.apk` 默认 `https://pk.example.com`）、`使用说明.txt`（含两份 APK 的用法与更新记录）。`--no-data` 可排除数据。
- **依赖布局**：`pnpm deploy --prod` 默认产出 pnpm 符号链接/junction 布局（`.pnpm` + 顶层 junction），去引用拷贝后 `sharp` 找不到 `detect-libc`（pnpm 把依赖提升在 `.pnpm/<pkg>/node_modules/` 而顶层无）→ 改用 **`--config.node-linker=hoisted`** 得到 50 个真实目录，`require('sharp')`/`@node-rs/argon2`/sharp 编码实测通过。
- **Windows 坑**：`fs.cpSync(src, dst, {recursive:true})` 在**目标路径含中文**时静默不拷贝（本仓库路径 `双人每日热量减肥app` 含中文；ASCII 目标正常）；`fs.copyFileSync`/`mkdirSync` 到中文路径正常 → 构建脚本自写 `copyTree`（`mkdirSync/readdirSync/copyFileSync`，遇符号链接报错）。另 `spawnSync(pnpm.cmd)`/`cmd.exe` 需 `windowsVerbatimArguments:true` + 外层引号（Node 22 会二次转义）。
- **启动器便携模式**：`isPortableBundle()` = 无根 `node_modules` 且有 `apps/server/node_modules`；便携包下 `findNode22` 优先 `ROOT/node/node.exe`，`ensureDeps`/`ensureBuild` 跳过（dist 随包），`--rebuild` 提示跳过；批处理加 `%~dp0node\node.exe` 探测；`.env` 托管键不含 `TRUST_PROXY`（用户手写值保留）；`PORT=13579`、`HOST=0.0.0.0`、`TRUST_PROXY=true`（Lolia 为 HTTP 反向代理，限流按真实访客 IP；`CORS_ORIGINS` 保留 `https://localhost,capacitor://localhost`）。
- **真实 AI 联调**：用户 DeepSeek 配置（`AI_MOCK=0`、`AI_BASE_URL=https://api.deepseek.com`、`AI_MODEL=deepseek-flash`）在便携实例（13579）实测：文字「一碗牛肉面」→ 201 `牛肉面` 520 大卡（0.61s，真实 `basis`）、照片 `food-salad.jpg` → 201 `鸡胸肉蔬菜沙拉` 340 大卡（1.4s，真实依据）；`resolveChatCompletionsUrl` 对只填 base 的 URL 自动补 `/chat/completions`（`apps/server/src/ai/openai.ts:53`）；未分设 vision 模型时照片复用 `AI_MODEL`。
- **公网链路分工**：用户负责域名侧（`pk.example.com` 的 CNAME → 隧道节点域名 `jp-1.node.example.com`、白名单、Lolia HTTPS 隧道本地 `127.0.0.1:13579`、客户端保持在线）；后端侧=便携包放到家居机双击 `启动后端.cmd`；**App 侧用包内 `reliang-pk-1.0.0-public.apk`（默认 `https://pk.example.com`）即可，App 内无地址设置**；公网实测（手机流量访问 `/api/health` 与 App 全流程）待用户部署后验证（现状：`https://pk.example.com` 仍不可达）。

## G — 用户 9 条测试反馈的 UI 改造（2026-12-16，m04144 / m04160 / m04167 / m04173）
> 用户 m04173 确认的方向：「动画没卡顿，做流畅即可」「详情页食物不用改布局：中间有分割线，直接两列纵向排列即可」「日期选择可以」「体重入口混在卡片流里、默认第一个」「服务器地址一起取消就行，端口改为 13579，实际的服务器用内网穿透所以地址就是 127.0.0.1:13579」「你开始吧以第一性原理去改，有问题就找到根源解决」。
- **壳层统一底栏 + 键盘避让**（m04144-3/9）：`TabBar` 从各页面移到 `App.tsx` 壳层（仅 `/home`、`/room`、`/me` 显示）；`App` 监听焦点/`visualViewport` 给 `<html>` 加/移除 `keyboard-open`，CSS `html.keyboard-open .tabbar { display:none }`；`HomePage`/`RoomPage`/`MePage` 不再渲染 `<TabBar/>`。
- **路由转场**：`App` 用 `useNavigationType` + 上一路径推导 `routeDir`（`forward`/`back`/`tab`/`fade`），内容包在 keyed `.route-view`（`route-view--*`）约 220ms；滚动容器统一为 `.app-shell`（`overflow-y:auto`），切页滚回顶部；`prefers-reduced-motion` 下全部关闭。
- **弹层/详情退出动画**：`Sheet` 加 `phase` 状态机（`open`→`closing`→200ms 后卸载；`sheet-backdrop--closing`/`sheet-panel--closing`、`data-state`）；`Toast` 离开动画；房间详情 `RoomDetail` 加 180ms closing（`room-detail--closing`，结束再卸载并反注册 overlay）。
- **月历选日**（m04144-1）：新增 `components/CalendarSheet.tsx`（周一开头、月切换、今天 `aria-current`/选中 `aria-pressed`/未来与早于 2020-01-01 禁用、`calendar-prev|next|title|day-<date>|today` testid）；`DateBar` 标题由不可点 div 改为按钮（`date-title`，`aria-haspopup="dialog"`），点击开月历；主页与房间页共用（房间传 `min` 最早配对日）。
- **主页瀑布流**（m04144-2）：弃用「奇偶下标分列」；`distributeColumns` 最短列优先 + 偏好（文字/体重卡偏好左列：左列最多比右列高 60px；照片卡偏好右列：仅当左列比右列矮 60px 以上才进左；估算高度 体重 112 / 照片 200 / 长名文字 128 / 文字 100 / 待处理 210·114）；右列不再固定下沉；效果：照片卡成组在右、文字卡成组在左，连续照片自动左右交替。
- **主页今日体重入口**（m04144-4）：`WeightCard`（`home-weight-card`/`home-weight-value`/`home-weight-edit`）混入卡片流且**固定第一项**（仅今天）；点开 `weight-sheet` 弹层（`weight-input`/`weight-save`/`weight-cancel`/`weight-error`），保存走 `api.addWeight` → 刷新 + toast「已记录今日体重」/「已更新今日体重」；「我的」页与体重页结构保持不变（按用户「先只做主页体重入口」）。
- **房间纵向卡 + 详情纵向食物行**（m04144-6/7、m04160-6/7）：已配对 `room-buddy-list` 改纵向全宽堆叠（无横滑）；`RoomFoodSide` 去掉「≤4 缩略图 / >4 `+N`」折叠，改两列并排 + 每列纵向行 `.room-food.room-food--row`（缩略图/首字便签 + 名称 + 大卡），服务端返回几条列几条；`room-foods__grid`/`room-food--more`/`+N` 移除；`room-add-buddy` 在列表下方。
- **服务器地址取消 + 默认 13579**（m04144-5 + m04173）：`lib/server.ts` `DEV_NATIVE_PLACEHOLDER = 'http://127.0.0.1:13579'`；`SessionContext.readStoredServer()` 忽略旧 `rp.server` 恒用 `defaultServer()`；删除 `switchServer`、`ServerPanel.tsx`、`ServerSettingsSheet` 及登录/注册/设置/断线页的地址入口（`connection-server` 断线页仍只读显示当前地址）；`vite.config.ts` proxy 默认 13579；公网版用 `VITE_DEFAULT_SERVER=https://pk.example.com` 构建（随便携包提供 `reliang-pk-1.0.0-public.apk`）。
- **Android 状态栏/导航栏适配**（m04144-8）：`values/colors.xml` 加 `pagePaper=#F6F5F1`；`values/styles.xml` `AppTheme.NoActionBar` 设 `statusBarColor`/`navigationBarColor`/`windowDrawsSystemBarBackgrounds`/`windowLightStatusBar`/`windowLightNavigationBar`/`windowLayoutInDisplayCutoutMode=shortEdges`/`windowBackground`；真机整屏截图（`device/30–35`）状态栏与手势栏均浅纸色 + 深色图标。
- **对比度**：新增月历/体重卡/tab 等项（选中日白字 on `sage-600`、今天字 `sage-600` on `surface`、体重卡「更新」`tab-selected-text` on `sage-50`、图标 `sage-700` on `card-home`、tab 未选中 `ink-3` on paper 等）；报告现 **31 文本（最低 4.57:1）+ 11 非文本（最低 3.03:1）**；构建脚本同步修复 `rel_sage_50`→`--sage-50`。
- **验收**：单测 **175**（shared 19 + server 99 + mobile 57）；E2E **16**（01-auth 4、02-home 4、03-pairing-room 2、04-me-weight 2、05-settings-security 2、06-visual-360 1、smoke 1；约 1.1–1.3 分钟）；真机第四轮（vivo V2509A，APK 默认连 `http://127.0.0.1:13579` + `adb reverse`）覆盖自动登录/月历/纵向卡/详情纵向行/体重保存回滚/键盘隐藏底栏/浅色状态栏；证据根目录 44 文件（390/360 共 42 张 + `contrast-report.md` + `portable-deploy-check.md`）、`docs/evidence/device/` 35 张（新增 30–35）；两份 APK（debug 默认 127.0.0.1:13579、public 默认 `https://pk.example.com`）。
- **未做/边界**：`我的`页瘦身与「关于/隐私」文案未改（用户明确先只做主页体重入口；内容仍准确）；公网版 APK 未做真机/公网实测（待家居机部署）；相机权限拒绝/存储满/大字体/读屏等仍未真机验证（见 DELIVERY §9.3）。
