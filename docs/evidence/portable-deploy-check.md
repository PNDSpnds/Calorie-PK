# 便携部署包与真实 AI 端到端实测记录（2026-12-16 13:18–13:33；15:33 重建含 public APK；17:12 本地优先 v1.0.0 重建）

> 对应 MANUAL §7.5（便携包部署）、DELIVERY §9.6。目标：把后端放到跑 LoliaFrp 的**家里 Windows 电脑**（无公网 IP），App 经 `https://pk.example.com` 访问。

## 1. 产物

| 项 | 值 |
| --- | --- |
| 构建命令 | `C:\oc-build\node-v22.24.0-win-x64\node.exe scripts/build-portable.mjs`（退出码 0） |
| 目录 | `artifacts/deploy/reliang-pk-backend-portable/`（**`144,940,676 bytes ≈ 138.2 MB`**；17:12 v1.0.0 本地优先版；15:33 版 138.6 MB，初版 127 MB） |
| 压缩包 | `artifacts/deploy/reliang-pk-backend-portable.zip`（**`65,458,388 bytes` ≈ `62.4 MB`**；17:12 v1.0.0 重建） |
| zip sha256 | **`2FF05FCB54FBBA1F593C5D0A80414FE0468FD3E055945E761E78F8376F6B029E`**（17:12 v1.0.0 重建；15:33 版 `31AAA13A…F9639`；初版 `CCD0970E…DAEDD7`） |
| 包内 Node | `node/node.exe` = `87,428,936 bytes`（v22.24.0） |
| 包内服务端 | `apps/server/{config,dist,migrations,node_modules,package.json}`（v1.0.0 本地优先：含 `/api/sync`、`/api/pk`）；hoisted 扁平依赖 50 包；无 `src/tests/tsconfig/vitest/.env.example/Dockerfile/.pnpm` |
| 包内数据 | `data/app.db`（`192,512 bytes`，`demo` + `demo_buddy` + `demo_buddy2` 三账号 / 10 条食物 / 2 活跃房间；`integrity ok`）+ `data/uploads/{display,thumb}` |
| 包内配置 | `.env`：`HOST=0.0.0.0`、`PORT=13579`、`AI_MOCK=0`、`AI_BASE_URL=https://api.deepseek.com`、`AI_MODEL=deepseek-flash`、`TRUST_PROXY=true`、`ADMIN_CONTACT=your-contact`（**含用户 API Key，勿外传**） |
| 其它 | `scripts/start-backend.mjs`、`启动后端.cmd`、`配置AI.cmd`、`使用说明.txt`、`artifacts/apk/reliang-pk-1.0.0-debug.apk`（v1.0.0 本地优先，默认 `127.0.0.1:13579`）与 `artifacts/apk/reliang-pk-1.0.0-public.apk`（v1.0.0 本地优先，默认 `https://pk.example.com`） |
| 链接/联接点 | 0 个（`assertNoLinks` 构建期断言 + 解压后复查） |

> 17:12 重建原因：服务端与两个 APK 升级到 v1.0.0 本地优先版（`/api/sync`、`/api/pk`、媒体长缓存），`data/` 同步；15:33 重建原因：把公网版 APK 放进便携包并同步 `data/` 与 `使用说明`。下面的解压实测与真实 AI 实测为 13:18–13:33 初版记录（各版运行逻辑一致，差异仅代码版本/APK/data）；17:12 版新增的干净交付包与真机验证见 §5。

## 2. 解压实测（模拟家里电脑：无 Node、无仓库 node_modules）

- 解压：`tar.exe -xf artifacts/deploy/reliang-pk-backend-portable.zip -C %TEMP%\pk-portable-run`（exit 0）。
- 启动：`Start-Process cmd.exe /d /c "cd /d <解压目录> && 启动后端.cmd --no-prompt --no-firewall --no-adb"`（后台隐藏窗口）。
  - 启动器自动选用 `%~dp0node\node.exe`；**未调用 pnpm、未执行构建**（`isPortableBundle()` 生效）；node 服务 `pid 44132` 监听 `13579`。
  - 面板输出（节选）：
    ```
    正在启动后端（端口 13579，数据目录 …\reliang-pk-backend-portable\data\app.db）…
    • 健康检查通过：AI=configured，日期=2026-12-16，时区=Asia/Shanghai
    AI 识别： 真实 AI：自定义服务商 · 模型 deepseek-flash · Key sk-…1c7b
    手机 App 连接：同一 Wi-Fi http://192.168.1.100:13579 ← 首选；USB 数据线：未检测到设备…
    ```
- 健康检查：`GET http://127.0.0.1:13579/api/health` → 200
  ```json
  {"ok":true,"name":"热量PK","version":"1.0.0","today":"2026-12-16","timezone":"Asia/Shanghai","server_time":"2026-12-16T05:25:59.256Z","ai":"configured","admin_contact":"your-contact"}
  ```

## 3. 真实 AI 端到端（用户 DeepSeek 配置，非 Mock）

> 真实 AI 的 `basis`（依据）为供应商返回的自然语言，**不是** Mock 固定句 `Mock 估算：…（AI_MOCK=1，仅供联调与测试）`。测试账号仅在解压副本的临时 DB 内，未进入仓库或便携包。

### 3.1 文字识别

`POST /api/foods/text`（临时账号 `ai_check_13579`，`{"text":"一碗牛肉面","client_request_id":"<uuid>"}`）→ **201，0.61s**：

```json
{"food":{"id":"7f5fa5b8-…","date":"2026-12-16","food_name":"牛肉面","calories_kcal":520,
"source_label":"AI 估算","result_type":"ai_estimate",
"basis":"按常见一碗牛肉面估算：面条、牛肉、汤与调味合计约520大卡；按普通面碗八分满估算，实际做法和份量不同会有偏差。",
"raw_text":"一碗牛肉面","image_id":null,"edited_by_user":false},
"total_calories":520,"food_count":1}
```

### 3.2 照片识别

`POST /api/foods/photo`（`scripts/fixtures/food-salad.jpg`，`98,895 bytes`）→ **201，1.4s**：

```json
{"food":{"id":"e0c27b55-…","food_name":"鸡胸肉蔬菜沙拉","calories_kcal":340,
"source_label":"AI 估算","result_type":"ai_estimate",
"basis":"插画中可见一盘沙拉：约100克切片鸡胸肉（约165大卡）、生菜叶与黄瓜片（约30大卡）、5颗圣女果与少量玉米粒（约30大卡），以及少量油醋类调味汁（约110大卡）；按常见西餐盘一份估算，调味用量不同会有偏差。",
"raw_text":null,"image_id":"393ce54c-b5f4-43a6-9c95-0a4085a99dc1"},
"total_calories":860,"food_count":2}
```

### 3.3 说明

- `AI_BASE_URL` 只填 `https://api.deepseek.com` 即可：服务端 `resolveChatCompletionsUrl` 自动补全 `/chat/completions`（`apps/server/src/ai/openai.ts:53`）。
- 未配置单独 vision 模型时，照片与文字共用 `AI_MODEL`；该模型对本次样本的图片输入可用。换供应商/视觉模型只需在目标机器双击 `配置AI.cmd`。
- 结论：**真实 AI 的文字与照片路径均可用**（单样本，非质量评估；错误路径 401/超时/限流仍由单测与代码路径覆盖）。

## 4. 收尾与现状

- 测试实例已停止（13579 无监听）；`%TEMP%\pk-portable-run`、`pk-deploy-test`、`pk-deploy-dbg`、`pk-deploy-hoisted`、`dbg-bundle`、`cp-test`、`cp-src-1`、`reliang-pk-portable-*`、`launcher-*.txt` 均已删除。
- 仓库 `data/app.db` 复核：13:33 时仅 `demo` 用户、3 条食物、1 张图片、0 个活跃房间（无测试账号）；15:24 真机第四轮后为 `demo` + `demo_buddy`（饭搭子小满）+ `demo_buddy2`（饭搭子阿栗）三账号、10 条食物、2 个活跃房间（`PRAGMA integrity_check` = ok），便携包 `data/` 已同步。
- 保留：`artifacts/deploy/reliang-pk-backend-portable/` 与 `.zip`（17:12 v1.0.0 重建版：含 `.env`、`data/` 副本与调试/公网两份 v1.0.0 APK；**含 API Key 与用户数据，请勿外传**）；对外分发请用 `交付/` 干净包（§5）。
- 待用户侧完成：拷 zip 到家里电脑 → 解压 → 双击 `启动后端.cmd`（防火墙点允许）→ `https://pk.example.com/api/health` 手机流量验证 → 用包内 `artifacts/apk/reliang-pk-1.0.0-public.apk`（默认 `https://pk.example.com`）安装连接（App 内已无服务器地址设置；MANUAL §7.4/§7.5）。

## 5. v1.0.0 本地优先重建、干净交付三件套与真机验证（17:10–17:17）

### 5.1 构建与哈希

| 产物 | 大小 | sha256 |
| --- | --- | --- |
| `artifacts/apk/reliang-pk-1.0.0-debug.apk` | 10,407,741 B ≈ 9.93 MiB | `44E3ACDFED2528D1497D8FA7C621733E3BB9CCB74C59F5DA2B29B7E7E57FD988` |
| `artifacts/apk/reliang-pk-1.0.0-public.apk` | 10,558,542 B ≈ 10.07 MiB | `FC7841EBE8678F0D2C501D31446F1143D9C050B0266A595BD3125A2D7D965E29` |
| `artifacts/deploy/reliang-pk-backend-portable.zip`（自用，含 Key/数据） | 65,458,388 B ≈ 62.4 MB | `2FF05FCB54FBBA1F593C5D0A80414FE0468FD3E055945E761E78F8376F6B029E` |
| `交付/reliang-pk-backend-portable-v1.0.0-clean.zip`（干净可部署；18:15 重建） | 46,738,623 B ≈ 44.6 MB | `3cd7ffd23ffadec98784ee7c7e7c32e4029392603a259ce19dc9c773387f9143` |
| `交付/reliang-pkv1.0.0-源码.zip`（去敏源码，280 文件；18:15 重建：含 README 展示页 + MANUAL + `docs/readme/` 配图 + `e2e/07-local-first.spec.ts`） | 7,343,806 B ≈ 7.0 MB | `fd5bb593e8ffb41857715daf0a05bcd4065e8dbb8a61496193f26d788b2a5601` |
| `交付/reliang-pk-1.0.0-public.apk` | 10,558,542 B | 同 public APK |

> `交付/` 由 `scripts/build-deliverables.mjs` 生成；`交付/交付说明.md` 含用途、使用顺序与限制。
>
> **18:15 重建（README 改版轮）**：干净后端 zip sha256 变为 `3cd7ffd2…387f9143`（`使用说明.txt` 文案微调）；源码 zip 改名 `reliang-pkv1.0.0-源码.zip`、纳入 `README.md`/`MANUAL.md`/`docs/readme/` 14 图/`e2e/07-local-first.spec.ts`（7,343,806 B/280 文件，`fd5bb593…2b2a5601`），去敏扫描 0 残留；公网 APK 未变（`fc7841eb…2d7d965e29`）。

### 5.2 干净后端包实测（`%TEMP%\rp-deliverables-verify\reliang-pk-backend-portable-v1.0.0`）

- 解压后：无 `.env` 真实 Key、无 `.db/.apk/图片`（`data/` 仅 `README.txt`）；干净 `.env`：`NODE_ENV=development`、`PORT=13579`、`AI_MOCK=1`、`AI_API_KEY=` 空、`AI_BASE_URL=` 空、`TRUST_PROXY=true`。
- 启动：`node scripts/start-backend.mjs --mock --port 13601 --no-prompt --no-firewall --no-adb` → `/api/health` 200：`{"ok":true,"name":"热量PK","version":"1.0.0","today":"2026-12-16","ai":"mock","admin_contact":""}`；自动创建空库 `data/{app.db,app.db-shm,app.db-wal,tmp,uploads}`；测试实例已停、临时目录已删。

### 5.3 源码包检查

- 解压：280 文件（`apps` 212、`docs` 17（含 `readme` 14 图）、`e2e` 10、`packages` 4、`scripts` 23 + 根文件 14；含 `源码说明.txt`）；无 `.env`/`data/`/`evidence/`/`node_modules/`/`dist/`/`build/`/`artifacts/`/APK/日志/`DELIVERY.md`/`docs/FEEDBACK.md`/`local.properties`；个人数据残留扫描 0（`pk.example.com`→`pk.example.com`、`example.com`→`example.com`、手机号→`your-contact`、局域网 IP→`192.168.1.100`、`node.example.com`→`node.example.com`、`demo_buddy`→`demo_buddy`、`dev_a`→`dev_a`、设备序列号→`DEVICE-SERIAL`、`demo`→`demo`）。

### 5.4 真机第五轮（本地优先 v1.0.0 debug APK，vivo V2509A / Android 16）

- `adb install -r artifacts/apk/reliang-pk-1.0.0-debug.apk` → `Success`（versionCode 2 / lastUpdate 17:14:55；旧安装为 15:52 的 versionCode 1，其 token 属公网后端，换开发机后端后 401 → 登录页属预期）。
- CDP 登录 `demo_buddy` → 主页：今日体重 58.0 kg + 鸡蛋 75 + 苹果 95；本地存储键 `rp.data.http___127.0.0.1_13579_08c57767-05d6-4b15-a004-5823ea0136ab`（字段 `v/userId/today/user/goal/weights/weightsHasMore/weightsSyncedAt/days/pk/pending/syncedAt`）。
- 房间：1 张卡 170:797（`room-buddy-card` x=16 w=328 h=196）；`pk[today].rooms[0].other.nickname = demo`；详情「和demo的 PK」中 demo 的照片食物（火爆鱿鱼味香菇脆 142）渲染为 `blob:` 缩略图 180×320（对方仅取 thumb）。
- **离线实测**：停开发机后端（`/api/health` → DOWN）→ `am force-stop` + 重新启动 → 直接进入主页（58.0 kg / 鸡蛋 / 苹果，来自本地缓存，无 `connection-error`）→ 房间页读本地 PK 缓存（170:797，无 `connection-error`）→ 截图 `36–40`。
- 恢复：重启后端（launcher pid 33328，`/api/health` 200）→ `home-refresh` → `syncedAt` 更新（1797412608285 → 1797412609731），主页正常。
- 收尾：`adb install -r 交付/reliang-pk-1.0.0-public.apk` → `Success`（versionCode 2，lastUpdate 17:17:20，停在登录页，默认 `https://pk.example.com`）。

### 5.5 家居机升级提示

家居电脑上运行的仍是 15:33 旧后端（无 `/api/sync`、`/api/pk`；App 会自动回退兼容旧接口，但享受不到本地优先的聚合/缓存收益）。升级：解压 `交付/reliang-pk-backend-portable-v1.0.0-clean.zip` 到新目录 → 把旧目录 `data/` 整目录拷入 → 双击 `启动后端.cmd`，首次按提示用 `配置AI.cmd` 重填 AI Key；Lolia 隧道无需改动。
