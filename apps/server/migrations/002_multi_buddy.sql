-- 002_multi_buddy.sql：多饭搭子改造（一人可同时与多人配对成饭搭子；连接码不消费）。
--
-- 1) 废止「每用户最多一个活跃房间」：一个人可同时与多个饭搭子各有一个独立活跃房间。
DROP INDEX IF EXISTS idx_room_members_one_active;

-- 2) 新增「同一对用户同时最多一个活跃房间」的部分唯一索引（防并发/重复配对产生重复房间）。
--    表达式索引先把 user_a_id/user_b_id 归一化成无序对，方向无关；
--    仅约束 unbound_at IS NULL，所以解绑后同一对用户可以重新配对（新房间、新 paired_date）。
CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_active_pair ON rooms (
  (CASE WHEN user_a_id < user_b_id THEN user_a_id ELSE user_b_id END),
  (CASE WHEN user_a_id < user_b_id THEN user_b_id ELSE user_a_id END)
) WHERE unbound_at IS NULL;
