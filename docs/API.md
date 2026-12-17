# 热量PK — HTTP API 契约

> 权威来源：`热量PK_APP_开发提示词.md` §8（行 504-751）、§9、§13.2。本文件与提示词保持一致；实现见 `apps/server`。
> 客户端只调用本文件的端点；所有“今天”以服务端 `today` 为准（`APP_TIMEZONE`，默认 `Asia/Shanghai`）。

## 0. 通用约定

- Base URL：`http://<server>:<port>/api`，默认端口 **8787**；开发默认 `http://localhost:8787/api`。
- 认证：`Authorization: Bearer <token>`（不使用 Cookie / CSRF）。`401` 后客户端清会话回登录页。
- 日期：`YYYY-MM-DD`；响应中的 `today` 是“今天/未来”的唯一权威；时间戳 ISO 8601 UTC（`...Z`）。
- JSON 字段一律 snake_case；图片上传用 `multipart/form-data`。
- **写接口（POST/PATCH/DELETE）不接受 `date` 字段，出现即 `400 VALIDATION_ERROR`**（照片上传的 multipart 出现 `date` 同样 400）；“今天”由服务端决定。GET 的 `date` 按各端点校验。
- 校验失败：`400 VALIDATION_ERROR`，不返回字段级内部结构。
- 成功响应直接返回对象；错误统一：
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "请检查填写内容" }, "request_id": "uuid" }
  ```
  `request_id` 同时写入响应头 `X-Request-Id`；500 只返回通用文案，不返回堆栈/SQL/供应商信息。
- 幂等：`POST /api/foods/photo`、`POST /api/foods/text` 必须带 `client_request_id`（UUID）。状态机见 §4。
- 路由守卫：`/api/health`、`/api/auth/register|login` 公开；`GET /api/me`、`POST /api/auth/logout`、`POST /api/onboarding` 仅需登录；`/api/media/:imageId` 仅需登录；其余业务端点需 登录+已完善资料。
  - 未登录 → `401 UNAUTHORIZED`；未完成资料访问业务端点 → `403 ONBOARDING_REQUIRED`。
- 登录/注册/配对错误防枚举：不因“用户/码是否存在、属于谁”返回不同结果（`CODE_SELF` 除外）。
- 分页：体重历史 `?limit=&before=`（limit 1–365 默认 100，倒序；before=YYYY-MM-DD 取更早；`has_more`）；其余按日返回，不做通用游标分页。

## 1. 错误码表（§8.8）

| code | HTTP | 固定用户文案（服务端 `message`，客户端按 code 展示） |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 请检查填写内容 |
| `USERNAME_TAKEN` | 409 | 这个用户名已被使用，换一个试试 |
| `INVALID_CREDENTIALS` | 401 | 用户名或密码不正确 |
| `UNAUTHORIZED` | 401 | 登录已失效，请重新登录 |
| `ONBOARDING_REQUIRED` | 403 | 请先完成基础资料 |
| `ONBOARDING_ALREADY_DONE` | 409 | 基础资料已完成 |
| `NOT_FOUND` | 404 | 内容不存在或已删除 |
| `PAST_READ_ONLY` | 409 | 过去的记录只能查看，不能修改 |
| `FUTURE_DATE` | 400 | 不能查看未来的日期 |
| `BEFORE_PAIRING` | 400 | 配对前的日期没有共同 PK（该日期早于你所有饭搭子的配对日期） |
| `ALREADY_PAIRED` | 409 | 你们已经是饭搭子了，无需重复配对 |
| `NOT_PAIRED` | 409 | 当前没有配对 |
| `CODE_INVALID` | 400 | 连接码无效或已失效，请核对后再试 |
| `CODE_SELF` | 400 | 不能和自己绑定 |
| `IDEMPOTENCY_CONFLICT` | 409 | 重复提交的内容不一致或仍在处理中，请稍后重试 |
| `IDEMPOTENCY_GONE` | 404 | 该记录已被删除，不会重新创建 |
| `IMAGE_INVALID` | 400 | 这张图片无法识别，请重新拍摄 |
| `IMAGE_TOO_LARGE` | 413 | 图片太大了，请重新拍摄 |
| `AI_TIMEOUT` | 504 | 识别超时了，请重试 |
| `AI_UNAVAILABLE` | 503 | 识别服务暂时不可用，请稍后重试 |
| `AI_INVALID_RESPONSE` | 502 | 识别结果异常，请重试 |
| `FOOD_NOT_RECOGNIZED` | 422 | 没认出这是什么食物，换一张清晰的照片，或改用文字描述试试 |
| `RATE_LIMITED` | 429 | 操作太频繁，请稍后再试 |
| `INTERNAL_ERROR` | 500 | 出了点小问题，请稍后再试 |

- `FOOD_NOT_RECOGNIZED` 在文字流程客户端覆盖为“没估算出来，换个说法再试试”。
- 客户端不直接展示服务端 `message`（按 `code` 用本地固定文案）；未知 code 显示通用失败文案。
- `RATE_LIMITED` 带 `Retry-After` 头。

## 2. 数据形状

```ts
User = { id, username, nickname, avatar_key, height_cm: number|null, onboarding_completed: boolean, created_at }
Food = {
  id, date, food_name, calories_kcal,            // 整数大卡
  source_label: '营养表'|'AI 估算'|'手动修正',  // 服务端派生
  result_type: 'nutrition_label'|'ai_estimate',  // 原始识别类型，编辑不改
  basis, raw_text: string|null, image_id: string|null,
  edited_by_user: boolean, created_at, updated_at
}
WeightEntry = { id, date, weight_kg, created_at, updated_at }
RoomFood = { id, food_name, calories_kcal, image_id, source_label, edited_by_user, created_at }
RoomUser = { nickname, avatar_key, total_calories, food_count, has_records, foods: RoomFood[] } // foods created_at ASC
RoomBuddy = { id: string /* rooms.id UUID */, paired_date, paired_at, updated_at, other: RoomUser } // 一个饭搭子（房间）的对比数据
PairedRoom = { paired: true, today, date, read_only, my_code, my_code_updated_at, me: RoomUser, rooms: RoomBuddy[] } // rooms 按 paired_at ASC, id ASC
PkResponse = (PairedRoom 去掉 me) | { paired: false, today, my_code, my_code_updated_at } // GET /api/pk：任何情况下都不含 me
SyncResponse = { today, date, read_only, user: User, onboarding_required: false, weight_goal: WeightGoal, weights: WeightEntry[], weights_has_more: boolean, foods: Food[], total_calories, food_count, has_records } // GET /api/sync：只含调用方本人数据
```
- `source_label`：`edited_by_user=true` → `手动修正`；否则 `result_type='nutrition_label'` → `营养表`；否则 `AI 估算`。
- 头像固定 8 个 key：`leaf | sun | cloud | peach | sprout | moon | star | berry`。

## 3. 端点

### 3.1 健康检查
`GET /api/health`（公开）→ 200
```json
{ "ok": true, "name": "热量PK", "version": "1.0.0", "today": "2026-12-15", "timezone": "Asia/Shanghai",
  "server_time": "2026-12-15T10:00:00.000Z", "ai": "mock", "admin_contact": "" }
```
- `server_time` = 服务器当前时间（ISO UTC）；`ai` = `mock | configured | unconfigured`；不暴露 provider/base URL/key/模型名/路径/env。
- `admin_contact` 可选（来自 `ADMIN_CONTACT`；空则不返回或空串），供“隐私说明”展示管理员删除渠道。

### 3.2 账号与会话

**`POST /api/auth/register`**（公开）`{ "username": "xiaoming", "password": "……" }` → 201
```json
{ "token": "opaque-token", "user": { "id": "uuid", "username": "xiaoming", "nickname": "xiaoming", "avatar_key": "leaf",
  "height_cm": null, "onboarding_completed": false, "created_at": "..." }, "onboarding_required": true }
```
- 用户名 4–20 位 `[A-Za-z0-9_]`，唯一且不区分大小写；密码 8–72 字符（不 trim）；昵称默认=用户名；`avatar_key` 由 user id 确定性选择；成功即创建会话并登录。
- 409 `USERNAME_TAKEN`；400 `VALIDATION_ERROR`；429 `RATE_LIMITED`。不返回密码/哈希。

**`POST /api/auth/login`**（公开）`{ "username", "password" }` → 200，形状同注册（`onboarding_required` 按实际状态）；错误统一 `401 INVALID_CREDENTIALS`。

**`POST /api/auth/logout`**（登录）→ 204；撤销当前 token（幂等：已失效可 204 或 401，客户端均清本地）；其他设备会话不受影响。

**`GET /api/me`**（登录）→ 200 `{ "user": User, "onboarding_required": boolean }`；不返回 initial_weight/体重/目标/密码/token。

**`PATCH /api/me`**（登录+已完善）`{ "nickname"?, "avatar_key"?, "height_cm"? }`（至少一个；昵称 1–20 字符；头像合法 key；身高 100–250 至多 1 位小数）→ 200 `{ "user": User }`。
- 改身高只改 `users.height_cm`；目标/进度按新身高实时计算，初始体重快照不变；非法 → 400 VALIDATION_ERROR。

**`POST /api/onboarding`**（登录）`{ "height_cm": 170, "weight_kg": 68.5, "nickname"?: "可选", "avatar_key"?: "可选" }` → 200 `{ "user": { ...onboarding_completed: true, height_cm: 170 } }`
- 身高 100–250、体重 20–300（1 位小数）；不接收性别/年龄/生日/活动量/目标体重（目标由身高按 BMI 22 估算）。
- 仅允许未完成用户；已完成 → 409 `ONBOARDING_ALREADY_DONE`。
- 单事务：设身高、`initial_weight_kg = weight_kg`、写 `onboarding_completed_at`、upsert 今日体重记录（覆盖异常已有今日记录）。

### 3.3 体重与目标

**`GET /api/weight-goal`**（登录+已完善）→ 200
```json
{ "height_cm": 170, "initial_weight_kg": 80.0, "current_weight_kg": 70.0, "target_weight_kg": 63.6,
  "diff_kg": 6.4, "status": "over", "progress": 0.6098, "progress_percent": 61,
  "status_text": "距离目标还超重 6.4 kg", "target_note": "按 BMI 22 估算的参考目标，仅供参考，不构成医疗建议",
  "current_date": "2026-12-15" }
```
- `target_weight_kg = round1(22 * (height_cm/100)^2)`；`initial_weight_kg` = 首次建档快照；`current_weight_kg` = 最新体重记录（无记录回退初始）。
- `diff_kg = round1(current - target)`；`diff > 0.1` → `over`，`diff < -0.1` → `under`，`|diff| <= 0.1` → `reached`；`status_text`：`距离目标还超重 {diff.toFixed(1)} kg` / `距离目标还需要增加 {|diff|.toFixed(1)} kg` / `已达到目标体重`（不出现 `+`/`-` 前缀、`-0.0`）。
- `progress`：`distInitial=|initial-target|`，`distCurrent=|current-target|`；`distInitial<=0.1 → 1`；否则 `clamp((distInitial-distCurrent)/distInitial, 0, 1)`，4 位小数；`progress_percent = round(progress*100)`（0–100 整数）。
- 只含体重进度字段，不含热量/PK。

**`GET /api/weights?limit=100&before=YYYY-MM-DD`**（登录+已完善）→ 200
```json
{ "today": "2026-12-15", "weights": [ WeightEntry, ... ], "has_more": false }
```
- `date DESC`；limit 1–365 默认 100；`before` 只返回更早；`has_more=true` 时以本页最旧日期作为下一页 `before`；只含当前用户。

**`POST /api/weights`**（登录+已完善）`{ "weight_kg": 68.5 }`（20–300，至多 1 位小数；**不接受 date**）→ 当天首次 201 / 更新 200
```json
{ "weight": WeightEntry, "weight_goal": { ...同 GET /api/weight-goal... }, "created": true }
```
- 不提供历史补录/修改/删除；请求出现 `date` → 400 VALIDATION_ERROR。

### 3.4 首页与食物

**`GET /api/foods?date=YYYY-MM-DD`**（登录+已完善；date 省略=今天）→ 200
```json
{ "date": "2026-12-15", "today": "2026-12-15", "read_only": false,
  "foods": [ Food, ... ], "total_calories": 520, "food_count": 1, "has_records": true }
```
- 未来日期 → 400 `FUTURE_DATE`；非法日期 → 400 `VALIDATION_ERROR`；过去任意日期可读（含注册前，返回空态）；`read_only = date < today`；`has_records = food_count > 0`；`foods` 按 `created_at ASC, id ASC`；`total_calories = SUM(food_entries.calories_kcal)` 整数。
- 只返回当前用户自己的食物；不返回图片二进制。

**`POST /api/foods/photo`**（登录+已完善，`multipart/form-data`）
- 字段：`image` 文件（必填，JPEG/PNG/WebP，≤8MB；客户端工作图压到长边 ≤2048、≤5MB）；`client_request_id`（必填 UUID 字符串）。出现 `date` 字段 → 400。
- 日期固定服务端今天；一次请求=一张卡；不接受重量/分量/营养表字段。
- 流程：校验 → 解码/旋转/去 EXIF → 展示图(≤960 长边)+缩略图(≤320 长边) → AI（工作图长边 ≤2048）→ 校验输出 → 事务写 food+image+`daily_totals`+`pk_days` → 成功 201；失败不留食物/图片/临时文件。
- 成功 201（幂等重放 200）：`{ "food": Food, "total_calories": 520, "food_count": 1 }`。
- 错误：`IMAGE_INVALID`、`IMAGE_TOO_LARGE`、`AI_TIMEOUT`、`AI_UNAVAILABLE`、`AI_INVALID_RESPONSE`、`FOOD_NOT_RECOGNIZED`、`RATE_LIMITED`、`IDEMPOTENCY_CONFLICT`、`IDEMPOTENCY_GONE`；AI 失败不写 0 卡占位。

**`POST /api/foods/text`**（登录+已完善）`{ "text": "一碗牛肉面", "client_request_id": "uuid" }` → 201/200
- 响应同照片：`{ "food": Food, "total_calories": 520, "food_count": 1 }`；`image_id:null`、`raw_text` 保留原文（trim、连续空白压缩）、`result_type:"ai_estimate"`、`source_label:"AI 估算"`。
- `text` 规范化后 1–100 字符；空/超长 → 400；同文新 `client_request_id` 视为新记录；重试复用原 ID；同 ID 文字规范化后不同 → 409 `IDEMPOTENCY_CONFLICT`；已删除 → 404 `IDEMPOTENCY_GONE`。

**`PATCH /api/foods/:id`**（登录+已完善）`{ "food_name"?: "...", "calories_kcal"?: 520 }`（至少一个；名称 1–60；热量整数 0–10000）→ 200
```json
{ "food": Food, "total_calories": 520, "food_count": 1 }
```
- 仅今天可改：`food.date < today` → 409 `PAST_READ_ONLY`；非本人/不存在 → 404 `NOT_FOUND`。
- 保存后 `edited_by_user=true`、`source_label='手动修正'`；保留 `result_type`/`basis`/`raw_text`/`image_id`；`created_at` 不变（位置不变）；更新 `updated_at`；重算 `daily_totals` 与当天 `pk_days`；`food_name` 不允许 `<`/`>`/换行/控制符；绝不接受重量/分量/营养表/日期/图片字段。

**`DELETE /api/foods/:id`**（登录+已完善）→ 200 `{ "deleted": true, "total_calories": 0, "food_count": 0 }`
- 仅今天可删：过去 → 409 `PAST_READ_ONLY`；非本人/不存在/重复删除 → 404 `NOT_FOUND`。
- 事务：删 food/images 行、重算 `daily_totals`、更新当天 `pk_days`、幂等键置 `deleted` 墓碑（保留 30 天）；提交后删媒体文件（失败仅记日志，孤儿清理兜底；DB 已删媒体返回 404）。

### 3.5 房间与配对（多饭搭子）

> 2026-12-16 需求变更：一个人可**同时与多人**配对成饭搭子（每个饭搭子一个独立房间，各有配对日期与历史）；连接码**可被多人复用、不消费**；任何人随时可刷新自己的码（旧码立即失效）；解绑只影响对应饭搭子。原「一人一房间/连接码一次性/PARTNER_ALREADY_PAIRED」设计废止。

**`GET /api/room?date=YYYY-MM-DD`**（登录+已完善；date 省略=今天）
- 无任何活跃房间 → 200 `{ "paired": false, "today": "2026-12-15", "my_code": "73AK2L", "my_code_updated_at": "..." }`（无码则懒生成 CSPRNG 6 位全局唯一；忽略 date；不泄露任何饭搭子信息）。
- 有活跃房间 → 200 `PairedRoom`：
```json
{ "paired": true, "today": "2026-12-15", "date": "2026-12-15", "read_only": false,
  "my_code": "73AK2L", "my_code_updated_at": "2026-12-15T...",
  "me": { "nickname": "小明", "avatar_key": "leaf", "total_calories": 520, "food_count": 1, "has_records": true,
          "foods": [ RoomFood, ... ] },
  "rooms": [
    { "id": "0f5d2c1e-9a4b-4c7d-8e2f-1a2b3c4d5e6f", "paired_date": "2026-12-10", "paired_at": "2026-12-10T...", "updated_at": "2026-12-15T...",
      "other": { "nickname": "小美", "avatar_key": "sun", "total_calories": 300, "food_count": 1, "has_records": true, "foods": [ RoomFood, ... ] } }
  ] }
```
- `rooms` 仅包含 `paired_date <= date` 的活跃房间，按 `paired_at ASC, id ASC` 排序；`me` 恒为当前用户，`rooms[i].other` 恒为对方；`foods` 按 `created_at ASC`；`total_calories`/`food_count` 与首页该日一致；`has_records = food_count > 0`；`updated_at = pk_days.updated_at`；`read_only = date < today`。
- `date` 未来 → 400 `FUTURE_DATE`；`date` 早于所有活跃房间中最早的 `paired_date`（无任何房间覆盖该日期）→ 400 `BEFORE_PAIRING`；非法 → 400 `VALIDATION_ERROR`。
- 今天：对每个活跃房间重算双方 `daily_totals` 并 upsert `pk_days`；历史：读 `pk_days` 快照，缺失时按该房间双方当日 `daily_totals` 补建；历史只读稳定。
- 仅活跃房间；不返回对方用户名/身高/体重/目标/体重记录/user_id；解绑某房间后该房间不再出现；全部解绑后 GET 返回未配对（本人码保持或懒生成）。

**`POST /api/pairing/preview`**（登录+已完善）`{ "code": "73ak2l" }` → 200 `{ "partner": { "nickname": "小美", "avatar_key": "sun" } }`
- 规范化：trim、转大写、去空格/连字符；必须 6 位且字符属于 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`；否则 400 `CODE_INVALID`。
- 自己的当前码或本人已退役旧码 → 400 `CODE_SELF`；码不存在/被本人刷新失效/他人退役码/过期 → 400 `CODE_INVALID`；与码目标已是饭搭子（双方存在活跃房间）→ 409 `ALREADY_PAIRED`。
- 调用方或码目标已有的**其他**饭搭子不影响预览；**不消费码、不改状态、不自动绑定**；只返回昵称+头像；限流。

**`POST /api/pairing/confirm`**（登录+已完善）`{ "code": "73AK2L" }` → **201 当天完整 `PairedRoom`**（= 配对后 `GET /api/room?date=today`，含调用方全部活跃房间）
- 校验：本人码/本人旧码 → 400 `CODE_SELF`；无效码 → 400 `CODE_INVALID`；与目标已是饭搭子 → 409 `ALREADY_PAIRED`。
- 单事务：`INSERT rooms(paired_date=今天, paired_at=now, user_a_id=当前用户, user_b_id=目标)`、两条 `room_members(active=1)`、为今天 upsert 该房间 `pk_days`（含双方配对前当天已有食物）；**不退役、不消费任何连接码**（双方码保持有效，供继续添加其他饭搭子；调用方无码则懒生成）。响应体为调用方当天完整 `PairedRoom`。
- 同一对用户同时最多一个活跃房间由 DB 部分唯一索引兜底；并发/重复确认：仅一个成功，其余 409 `ALREADY_PAIRED`；不得出现重复房间/单边/半条数据；失败回滚。

**`POST /api/pairing/code/refresh`**（登录+已完善）→ 200 `{ "my_code": "NEWCOD", "my_code_updated_at": "..." }`
- 任何已引导用户（未配对/已配对均可）随时可刷新；把当前活跃码退役并生成新码；旧码立即失效（旧码预览/确认 → 400 `CODE_INVALID`）；不影响任何已存在房间；限流。

**`DELETE /api/pairing/:roomId`**（登录+已完善）→ 200 `{ "room_id": "0f5d2c1e-9a4b-4c7d-8e2f-1a2b3c4d5e6f", "today": "2026-12-15", "remaining_rooms": 1 }`
- 只解绑该饭搭子（房间）；`roomId` 为房间 UUID 字符串，格式非法 → 400 `VALIDATION_ERROR`；合法 UUID 但不是当前用户参与的活跃房间 → 409 `NOT_PAIRED`（不区分不存在/非成员/已解绑，防枚举）。（`rooms.id` 沿用现有 TEXT UUID，不改表结构。）
- 无需对方同意；单事务标记 `rooms.unbound_at/unbound_by`、该房间 `room_members.active=0`；**不动连接码**；其他房间与历史不受影响；`remaining_rooms` = 解绑后当前用户仍活跃的房间数。
- 双方首页/体重/资料保留；该房间共同 PK/历史/对方该房间食物/对方该房间图片立即不可访问；重新配对创建新 room、新 paired_date；旧房间/PK 不复用。

### 3.6 媒体

**`GET /api/media/:imageId?variant=thumb|display`**（仅需登录）→ 200 `Content-Type: image/jpeg`，`Content-Length`，`Cache-Control: private, max-age=31536000, immutable`（不 public、不走公开 CDN）。
- 长缓存依据：图片按 `imageId` 内容不可变（同一 `imageId` 永不指向不同内容，换图只会产生新 `imageId`），故 `max-age=31536000` + `immutable`；仅成功响应带该头。权限校验逻辑不变（每次请求仍按下方规则鉴权；401/404 响应不缓存，仍为 `no-store`），且始终 `private`、不公开、不共享缓存。客户端解绑/退出/换账号仍需清空本地缓存并 revoke（见下方客户端约定）。
- `variant` 默认 `display`；`thumb` ≤320 长边；`display` ≤960 长边；不存在/参数非法/文件缺失 → 404 `NOT_FOUND`；未登录 → 401。
- 访问控制（任一满足）：① 图片所有者（`images.user_id = 当前用户`）可读 thumb 与 display；② 当前用户与图片所有者之间存在**任一活跃房间**，且图片关联食物属于对方、`food.date >= 该房间.paired_date`，**仅可读 thumb**；否则（含请求 display）一律 404（不返回 403，避免枚举）。
- 图片文件存于 `UPLOAD_DIR` 子目录，不做静态目录托管；不通过 `/uploads/...` 公开；服务端不保留原始上传文件。
- 客户端用 `fetch` + `Authorization` 取 blob 后以 object URL 渲染；**绝不把 token 拼进 URL/query**；按 `imageId+variant` 缓存，解绑/退出/换账号清空并 revoke；失败显示占位/回退本地原图。

### 3.7 本地优先：只拉对方数据 + 本人数据聚合（v1.0.0）

> 背景：App 改为本地优先（本机缓存自己的首页/我的/体重并后台刷新；PK 页只拉取对方数据）。服务端新增两个只读接口 `GET /api/pk`、`GET /api/sync`；旧接口 `GET /api/room`、`GET /api/me`、`GET /api/foods`、`GET /api/weights`、`GET /api/weight-goal` **全部保留、行为不变**（旧客户端与 404 回退继续可用）。

**`GET /api/pk?date=YYYY-MM-DD`**（登录+已完善；date 省略=今天）→ 200 `PkResponse`（`PairedRoom` 去掉 `me`；未配对时 `{ paired:false, ... }`）

- **与 `/api/room` 同源**：服务端复用同一 `getRoomView` 结果，只做「去掉 `me`」投影。因此 `rooms` 可见性/排序（`paired_at ASC, id ASC`）、历史日期规则、`read_only`、`my_code`、`my_code_updated_at`、`date` 校验与错误码均与 `GET /api/room` 完全一致（`pk` 与 `room` 的 `rooms`/`other` 逐字段相同，仅少 `me`）。
- **任何情况下都不含 `me`**，也绝不含调用方自己的任何数据（自己的食物/合计/食物 id/图片 id/昵称/用户名/用户 id 均不返回）；只含配对元信息 + 对方数据 `rooms[].other`。
- `other.foods[]` 只有 `RoomFood` 字段：`{ id, food_name, calories_kcal, image_id, source_label, edited_by_user, created_at }`；`image_id` 只可能来自对方食物（自己的图片 id 不出现）；**不返回对方 display 大图/图片 URL**，前端对 `other.foods[].image_id` 只应请求 `GET /api/media/:imageId?variant=thumb`（权限仍按 §3.6 校验）。
- `date`：省略=今天；**未配对时忽略 `date`**（返回未配对形状）；已配对时非法 → 400 `VALIDATION_ERROR`、未来 → 400 `FUTURE_DATE`、早于所有可见房间最早 `paired_date` → 400 `BEFORE_PAIRING`；`read_only = date < today`。
- 未配对（该日期没有任何可见房间）→ 200：
```json
{ "paired": false, "today": "2026-12-16", "my_code": "N5KB99", "my_code_updated_at": "2026-12-16T02:00:00.000Z" }
```
- 已配对 → 200：
```json
{ "paired": true, "today": "2026-12-16", "date": "2026-12-16", "read_only": false,
  "my_code": "J3AW79", "my_code_updated_at": "2026-12-16T02:00:00.000Z",
  "rooms": [
    { "id": "2a4224f3-8fc2-4be2-9f0f-b3e7bde40cfd", "paired_date": "2026-12-16",
      "paired_at": "2026-12-16T02:00:00.000Z", "updated_at": "2026-12-16T02:00:00.000Z",
      "other": { "nickname": "小美", "avatar_key": "sun", "total_calories": 180, "food_count": 1, "has_records": true,
        "foods": [ { "id": "53285651-82ac-405b-8c9e-4d38ff28839e", "food_name": "沙拉", "calories_kcal": 180,
                     "image_id": null, "source_label": "AI 估算", "edited_by_user": false,
                     "created_at": "2026-12-16T02:00:00.000Z" } ] } }
  ] }
```
- 历史：`rooms` 仅含 `paired_date <= date` 的活跃房间（历史只显示当天已配对房间，今天新配的房间不出现在历史日期）；今天对每个活跃房间重算双方 `daily_totals` 并 upsert `pk_days`，历史读 `pk_days` 快照（缺失补建）、只读稳定。
- 错误：401 `UNAUTHORIZED`；403 `ONBOARDING_REQUIRED`；400 `VALIDATION_ERROR` / `FUTURE_DATE` / `BEFORE_PAIRING`；429 `RATE_LIMITED`（全局/媒体限流，带 `Retry-After`）。
- 兼容：`GET /api/room` 原样保留（仍含 `me`）；新客户端用 `/api/pk`，旧客户端/回退继续用 `/api/room`。

**`GET /api/sync?date=YYYY-MM-DD`**（登录+已完善；date 省略=今天）→ 200 `SyncResponse`：一次拉齐当前用户自己的「首页/我的/体重」数据，供本地缓存 + 后台刷新；**不含任何房间/配对/对方信息**（对方数据走 `/api/pk`）。

- `date` 规则与 `GET /api/foods` 完全一致：省略=今天；非法 → 400 `VALIDATION_ERROR`；未来 → 400 `FUTURE_DATE`；`read_only = date < today`；`foods`/`total_calories`/`food_count`/`has_records` 为该日数据。
- 各字段与旧接口逐字段一致（可无缝替代旧接口的聚合读取）：`user`/`onboarding_required` = `GET /api/me`（已过守卫，`onboarding_required` 恒 `false`）；`weight_goal` = `GET /api/weight-goal`；`weights` = `GET /api/weights?limit=365`（`date DESC`，最多 365 条；`weights_has_more = has_more`）；`foods` = `GET /api/foods?date=`（`Food` 全字段）。
- `user`/`weight_goal`/`weights` 不随 `date` 过滤（始终是当前最新资料/目标/体重记录）；只有 `date`/`read_only`/`foods`/合计随 `date` 变化。
- 200 示例（今天，`weights` 为今天新增/更新后的最新记录）：
```json
{ "today": "2026-12-16", "date": "2026-12-16", "read_only": false,
  "user": { "id": "176f077a-0b25-458e-8d57-7c44b736526d", "username": "xiaoming", "nickname": "小明", "avatar_key": "leaf",
            "height_cm": 170, "onboarding_completed": true, "created_at": "2026-12-16T02:00:00.000Z" },
  "onboarding_required": false,
  "weight_goal": { "height_cm": 170, "initial_weight_kg": 65.5, "current_weight_kg": 65.5, "target_weight_kg": 63.6,
                   "diff_kg": 1.9, "status": "over", "progress": 0, "progress_percent": 0,
                   "status_text": "距离目标还超重 1.9 kg",
                   "target_note": "按 BMI 22 估算的参考目标，仅供参考，不构成医疗建议", "current_date": "2026-12-16" },
  "weights": [ { "id": "b4170a4d-353c-48d3-a7ed-0ec58d72f4af", "date": "2026-12-16", "weight_kg": 65.5,
                 "created_at": "2026-12-16T02:00:00.000Z", "updated_at": "2026-12-16T02:00:00.000Z" } ],
  "weights_has_more": false,
  "foods": [ { "id": "59c85f1e-6311-4b43-af6c-2da9a144c1bd", "date": "2026-12-16", "food_name": "一碗牛肉面",
               "calories_kcal": 520, "source_label": "AI 估算", "result_type": "ai_estimate",
               "basis": "Mock 估算：按常见一碗牛肉面约 520 大卡（AI_MOCK=1，仅供联调与测试）。", "raw_text": "一碗牛肉面",
               "image_id": null, "edited_by_user": false, "created_at": "2026-12-16T02:00:00.000Z",
               "updated_at": "2026-12-16T02:00:00.000Z" } ],
  "total_calories": 520, "food_count": 1, "has_records": true }
```
- 过去日期（`date < today`）：`read_only: true`，`foods`/合计为那天的（可为空 `foods: []`、合计 0、`has_records: false`）；`user`/`weight_goal`/`weights` 仍为当前最新。
- 错误：401 `UNAUTHORIZED`；403 `ONBOARDING_REQUIRED`；400 `VALIDATION_ERROR` / `FUTURE_DATE`；429 `RATE_LIMITED`。
- 兼容：`/api/me`、`/api/weight-goal`、`/api/weights`、`/api/foods` 全部保留、行为不变；新客户端用 `/api/sync` 聚合拉取，写操作仍走原接口。

## 4. 幂等状态机（`POST /foods/photo`、`POST /foods/text`）

- 键：`(user_id, client_request_id)`；状态：`processing → succeeded | failed | deleted`。
- 请求处理：
  - 无记录 → 建 `processing`，调用 AI；成功 → 事务写 food + 置 `succeeded`（记录 food_id、kind、text hash 等）；AI/校验失败 → 置 `failed`（失败不落 food/图片）。
  - 已有 `succeeded` 同请求语义（photo：任意图片；text：规范化文本相同；kind 相同）→ **200** 返回原 `{food, total_calories, food_count}`（按当前状态重算/返回原 food），不重复计热量/图片；照片重放的新临时文件清理掉。
  - 已有 `processing` → **409 `IDEMPOTENCY_CONFLICT`**（客户端短退避后同 ID 重试）。
  - 已有 `failed`：kind 相同 + 请求语义相同（photo 任意新图允许；text 规范化文本相同）→ **允许同 ID 重试**（重置 processing 并重新调用 AI）；text 文本不同或 kind 不同 → 409 `IDEMPOTENCY_CONFLICT`。
  - 已有 `deleted` 墓碑 → **404 `IDEMPOTENCY_GONE`**（不重建）。
  - 同 ID 跨类型（photo↔text）或 text 规范化文本不同 → 409 `IDEMPOTENCY_CONFLICT`。
  - 并发 in-flight：唯一约束 + 事务；只有一个创建/处理成功，其余按上表返回。
- 客户端不得换 ID 重试；对账统一用同一 ID 重发对应接口（无单独 pending 查询端点）；404 `IDEMPOTENCY_GONE` → 清 pending；409 → 短退避同 ID 重试（最多 3 次，仍失败给重试/丢弃）。
- 删除 food：同事务把对应幂等键置 `deleted`（保留 30 天墓碑）；之后同 ID 重放 → 404 `IDEMPOTENCY_GONE`。

## 5. 限流默认值（全部可配，写 `.env.example`）

| 范围 | 默认 |
|---|---|
| 登录 | 10 次/5 分钟/IP+用户名 |
| 注册 | 5 次/小时/IP |
| 配对预览 | 20 次/10 分钟/用户 |
| 确认配对 | 10 次/10 分钟/用户 |
| 刷新码 | 10 次/小时/用户 |
| 照片识别 | 20 次/小时/用户（另可配每日 `AI_DAILY_LIMIT`） |
| 文字识别 | 60 次/小时/用户 |
| 媒体 | 600 次/分钟/用户+IP |
| 全局 | 300 次/分钟/IP |

超限 `429 RATE_LIMITED` + `Retry-After`。限流为单进程内存或 SQLite 实现（单实例部署；多实例需共享存储）。业务校验不依赖限流；并发绑定/幂等由 DB 约束 + 事务保证。

环境变量名：`RATE_LIMIT_GLOBAL_PER_MIN`、`RATE_LIMIT_LOGIN_FAILS`、`RATE_LIMIT_REGISTER`、`RATE_LIMIT_PAIR_PREVIEW`、`RATE_LIMIT_PAIR_CONFIRM`、`RATE_LIMIT_PAIR_REFRESH`、`RATE_LIMIT_PHOTO`、`RATE_LIMIT_TEXT`、`RATE_LIMIT_MEDIA`（均 `0`=关闭；窗口固定为上表默认：登录 5 分钟、注册/刷新码/照片/文字 1 小时、配对 10 分钟、媒体/全局 1 分钟）。

AI 每日成本护栏：`AI_DAILY_PHOTO_LIMIT=100`、`AI_DAILY_TEXT_LIMIT=200`（按用户+自然日 `APP_TIMEZONE` 分类型计数）与可选总上限 `AI_DAILY_LIMIT`（`0`/不设=关闭）；超限返回 `429 RATE_LIMITED` + `Retry-After`（到次日本地 00:00 的秒数）；幂等重放不计、失败调用也计、跨天重置。

## 6. 关键不变量（实现/测试对照 §7.2）

1. `daily_totals.total_calories = SUM(food_entries.calories_kcal)`（按用户+日期），`food_count` 同；与食物写同事务。
2. `pk_days` 两侧总量 = 双方该日 `daily_totals`；绑定成功时为配对当天创建/更新（含配对前食物）；之后每次食物变更更新当天；读历史缺失时补建；历史只读不变。
3. 日期：所有“今天”由服务端 `APP_TIMEZONE` 计算；过去/未来 date 不可创建；体重只写今天；历史只读；房间日期 ≥ paired_date。
4. 一人可同时拥有多个 active room（每个饭搭子一个）；**同一对用户同时最多一个 active room**（DB 部分唯一索引兜底）；绑定/解绑单事务；并发无重复房间/单边；失败回滚。
5. 每用户有且仅有一条当前连接码（CSPRNG、全局唯一）；码**可被多人复用、不消费**；仅本人刷新时旧码失效（旧码对本人 → CODE_SELF，对他人 → CODE_INVALID）；解绑/配对不改码。
6. 幂等见 §4；删除时幂等键墓碑；重复 AI 结果清理多余临时/图片文件。
7. 只读边界：过去日期 food 不允许 POST/PATCH/DELETE；对方不能改我的数据；未配对不可读房间/对方图片。
8. 删除级联：food → images 行 + 两文件 → 重算 daily_totals → 更新当天 pk_days → 客户端清本地原图。
9. 解绑隔离：仅该房间失效——双方看不到该房间历史/对方该房间食物/对方该房间图片；其他饭搭子不受影响；个人数据保留；重绑新 room 不复用旧记录；全部解绑后双方 GET /room 为未配对。
10. 隐私：房间/配对/媒体不返回对方用户名、身高、体重、目标、体重记录；不可枚举。
11. 数值：热量整数、体重 1 位小数、身高 1 位小数；不出现 `-0.0`。
12. 重启后 SQLite/图片/会话/PK/历史仍在；迁移幂等；容器重建不丢卷。

## 7. 健康检查/启动约定

- 生产 `NODE_ENV=production` 且 `AI_MOCK=1` 时**启动 fail fast**（见 §9/§13）；生产 `AI_MOCK=0` 但缺 AI 必填（`AI_BASE_URL`、`AI_API_KEY`，以及可用模型：`AI_MODEL` 或 `AI_VISION_MODEL`+`AI_TEXT_MODEL` 同时非空）→ **启动 fail fast**，明确列出缺失项；不打印密钥。
- 非生产（`NODE_ENV=development|test`）：`AI_MOCK=1` → `ai=mock`；`AI_MOCK=0` 且缺 AI 配置 → 服务仍可启动（warn 日志），`/api/health` 的 `ai=unconfigured`，照片/文字识别接口返回 `503 AI_UNAVAILABLE`；配置完整 → `ai=configured`。
- 数据目录：`DATABASE_PATH`、`UPLOAD_DIR`、`TEMP_DIR`（默认 `./data/app.db`、`./data/uploads`、`./data/tmp`）。
- 启动迁移自动执行且幂等。
- 提示词文件缺失/为空 → 启动 fail fast（见 §9）。

## 8. 环境变量（规范名；实现以 `apps/server/.env.example` 与根 `.env.example` 为准）

见 `.env.example`。关键项：`PORT=8787`、`HOST=0.0.0.0`、`APP_TIMEZONE=Asia/Shanghai`、`DATABASE_PATH`、`UPLOAD_DIR`、`TEMP_DIR`、`SESSION_TTL_DAYS=30`、`IDEMPOTENCY_TTL_DAYS=7`、`IDEMPOTENCY_TOMBSTONE_DAYS=30`、`PAIR_CODE_LENGTH=6`、`CORS_ORIGINS`、`TRUST_PROXY=false`、`MAX_UPLOAD_BYTES=8388608`、`AI_MOCK`、`AI_PROVIDER=openai-compatible`、`AI_BASE_URL`（完整 chat/completions URL）、`AI_API_KEY`、`AI_MODEL`、`AI_VISION_MODEL`、`AI_TEXT_MODEL`、`AI_JSON_MODE=1`、`AI_TIMEOUT_MS=45000`、`AI_TEXT_TIMEOUT_MS=30000`、`AI_MAX_TOKENS=800`、`AI_EXTRA_BODY_JSON={}`、`AI_MAX_RETRIES=1`、`AI_DAILY_PHOTO_LIMIT=100`、`AI_DAILY_TEXT_LIMIT=200`、`AI_DAILY_LIMIT`、`RATE_LIMIT_GLOBAL_PER_MIN`、`RATE_LIMIT_LOGIN_FAILS`、`RATE_LIMIT_REGISTER`、`RATE_LIMIT_PAIR_PREVIEW`、`RATE_LIMIT_PAIR_CONFIRM`、`RATE_LIMIT_PAIR_REFRESH`、`RATE_LIMIT_PHOTO`、`RATE_LIMIT_TEXT`、`RATE_LIMIT_MEDIA`、`PROMPT_DIR`、`APP_VERSION`、`ADMIN_CONTACT`、`LOG_LEVEL`。

## 9. 变更记录

- 2026-12-16（本地优先 v1.0.0）：新增只读接口 `GET /api/pk?date=`（仅返回配对元信息+对方数据，与 `/api/room` 同源「去掉 me」投影，任何情况下不含自己数据；`image_id` 仅来自对方食物，前端只取 thumb）与 `GET /api/sync?date=`（一次返回本人 `user/onboarding_required/weight_goal/weights(≤365)/weights_has_more/foods/total_calories/food_count/has_records/read_only`，date 规则同 `/api/foods`）；媒体 `Cache-Control` 由 `private, max-age=300` 改为 `private, max-age=31536000, immutable`（图片按 imageId 内容不可变，权限校验不变、不 public、错误响应不缓存）；旧 `GET /api/room`、`/api/me`、`/api/foods`、`/api/weights`、`/api/weight-goal` 全部保留不变。
- 2026-12-16（多饭搭子）：`GET /api/room` 已配对形状改为 `{paired, today, date, read_only, my_code, my_code_updated_at, me, rooms:[{id, paired_date, paired_at, updated_at, other}]}`；`POST /api/pairing/confirm` 返回 201 新形状；连接码改为可复用、不消费、随时可 refresh；`DELETE /api/pairing/:roomId` 按房间解绑并返回 `{room_id, today, remaining_rooms}`；`ALREADY_PAIRED` 文案改为「你们已经是饭搭子了，无需重复配对」；删除 `PARTNER_ALREADY_PAIRED`；`BEFORE_PAIRING` 改为早于所有活跃房间最早配对日期；媒体访问控制按「任一活跃房间的对方 thumb 且 food.date>=该房间 paired_date」判定。
- 2026-12-16：按提示词 §8 全量对齐：错误码/固定文案、注册仅 username+password、onboarding 无 target_weight_kg、weight-goal 规范形状（含 initial_weight_kg/diff_kg/status/progress/status_text/target_note）、weights POST 仅 weight_kg、foods 响应含 total_calories/food_count、DELETE 返回 200、配对错误码 CODE_INVALID/CODE_SELF/PARTNER_ALREADY_PAIRED、媒体路径 `?variant=`（thumb ≤320/display ≤960）、failed 幂等可同 ID 重试、默认端口 8787。
