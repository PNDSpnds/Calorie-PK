-- 001_init.sql — 热量PK 初始表结构（提示词 §7.1 / docs/API.md §6）
-- 语义与不变量见 热量PK_APP_开发提示词.md §7.2。所有时间为 ISO 8601 UTC 字符串；日期为 APP_TIMEZONE 下的 YYYY-MM-DD。

-- 用户：只采集账号、昵称、头像、身高、初始体重；不采集性别/年龄等。
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  nickname TEXT NOT NULL,
  avatar_key TEXT NOT NULL,
  height_cm REAL,
  initial_weight_kg REAL,
  onboarding_completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 会话：只存 token 的 SHA-256；固定过期，可撤销。
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- 体重：每人每天一条（UNIQUE(user_id, date)），只写今天。
CREATE TABLE weights (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  weight_kg REAL NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, date)
);
CREATE INDEX idx_weights_user_date ON weights(user_id, date);

-- 每个用户最多一条活跃连接码（懒生成）；不再因配对/解绑删除，仅刷新时替换。
CREATE TABLE pairing_codes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  updated_at TEXT NOT NULL
);

-- 已退役的连接码：旧连接码永不复用（仅刷新时登记；配对/解绑不再退役码）。
-- 记录归属用户：用于把“已退役的码”映射为 CODE_SELF（本人）/ CODE_INVALID（他人）。
CREATE TABLE retired_codes (
  code TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  retired_at TEXT NOT NULL
);
CREATE INDEX idx_retired_codes_user ON retired_codes(user_id);

-- 房间：每次配对新建；解绑只标记 unbound_at，旧数据保留但不授权；同一对用户同时最多一个活跃房间（002_multi_buddy 的唯一索引）。
CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  user_a_id TEXT NOT NULL REFERENCES users(id),
  user_b_id TEXT NOT NULL REFERENCES users(id),
  paired_date TEXT NOT NULL,
  paired_at TEXT NOT NULL,
  unbound_at TEXT,
  unbound_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_rooms_user_a ON rooms(user_a_id);
CREATE INDEX idx_rooms_user_b ON rooms(user_b_id);

-- 成员关系：一人可同时有多个活跃房间（002_multi_buddy 移除了“一人一活跃房间”的唯一索引）。
CREATE TABLE room_members (
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('a', 'b')),
  active INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (room_id, user_id)
);
CREATE UNIQUE INDEX idx_room_members_one_active ON room_members(user_id) WHERE active = 1;
CREATE INDEX idx_room_members_room ON room_members(room_id);

-- 食物记录：date 为创建时服务端今天；编辑不改变 result_type/basis/raw_text/image_id/created_at。
CREATE TABLE food_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  food_name TEXT NOT NULL,
  calories_kcal INTEGER NOT NULL,
  result_type TEXT NOT NULL CHECK (result_type IN ('nutrition_label', 'ai_estimate')),
  basis TEXT NOT NULL,
  raw_text TEXT,
  image_id TEXT,
  edited_by_user INTEGER NOT NULL DEFAULT 0,
  client_request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, client_request_id)
);
CREATE INDEX idx_food_user_date ON food_entries(user_id, date);
CREATE INDEX idx_food_image ON food_entries(image_id);

-- 图片：只存 display/thumb 两个重编码后的 JPEG 路径（相对 UPLOAD_DIR）；不存原图。
CREATE TABLE images (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_path TEXT NOT NULL,
  thumb_path TEXT NOT NULL,
  display_width INTEGER NOT NULL,
  display_height INTEGER NOT NULL,
  thumb_width INTEGER NOT NULL,
  thumb_height INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_images_user ON images(user_id);

-- 幂等键与删除墓碑（权威状态机；与 food_entries 同事务维护）。
CREATE TABLE idempotency_keys (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_request_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'text')),
  fingerprint TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('processing', 'succeeded', 'failed', 'deleted')),
  food_id TEXT,
  error_code TEXT,
  http_status INTEGER,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, client_request_id)
);
CREATE INDEX idx_idem_expires ON idempotency_keys(expires_at);
CREATE INDEX idx_idem_state ON idempotency_keys(state, updated_at);

-- 每日总热量物化（与 food_entries 写同事务；读时以 food_entries 为准）。
CREATE TABLE daily_totals (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  total_calories INTEGER NOT NULL DEFAULT 0,
  food_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
);

-- 每日 PK 物化（每个房间+日期一条；由绑定/访问/食物变更创建或更新）。
CREATE TABLE pk_days (
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  user_a_total INTEGER NOT NULL DEFAULT 0,
  user_b_total INTEGER NOT NULL DEFAULT 0,
  user_a_count INTEGER NOT NULL DEFAULT 0,
  user_b_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (room_id, date)
);
