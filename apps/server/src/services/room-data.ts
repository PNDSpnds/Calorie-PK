import { allRows, getRow, runSql, type Db } from '../db/index.js';
import type { FoodRow, PkDayRow, RoomRow } from '../types.js';

/**
 * 房间/热量聚合的共享数据层（不依赖 foods/pairing 服务，避免循环依赖）。
 * 关键不变量（API.md §6）：
 *  - daily_totals = 该用户该日 food_entries 的 SUM/COUNT，与食物写同事务维护；读时以 food_entries 为准。
 *  - pk_days 两侧总量 = 双方该日 daily_totals；绑定成功/当天食物变更时更新；历史缺失时补建、已有则只读。
 */

export interface Totals {
  total_calories: number;
  food_count: number;
}

/** 直接由 food_entries 计算某用户某日合计（权威值）。 */
export function computeTotals(db: Db, userId: string, date: string): Totals {
  const row = getRow<{ total: number | null; cnt: number }>(
    db,
    'SELECT COALESCE(SUM(calories_kcal), 0) AS total, COUNT(*) AS cnt FROM food_entries WHERE user_id = ? AND date = ?',
    userId,
    date,
  );
  return {
    total_calories: Number(row?.total ?? 0),
    food_count: Number(row?.cnt ?? 0),
  };
}

/** 重算并写入 daily_totals（与食物写同一事务调用）。 */
export function recomputeDailyTotals(db: Db, userId: string, date: string, nowIso: string): Totals {
  const totals = computeTotals(db, userId, date);
  runSql(
    db,
    `INSERT INTO daily_totals (user_id, date, total_calories, food_count, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, date) DO UPDATE SET
       total_calories = excluded.total_calories,
       food_count = excluded.food_count,
       updated_at = excluded.updated_at`,
    userId,
    date,
    totals.total_calories,
    totals.food_count,
    nowIso,
  );
  return totals;
}

/**
 * 当前用户的全部活跃房间（未解绑且本人成员关系 active=1），按 paired_at ASC, id ASC 排序。
 * 多饭搭子：一人可同时拥有多个活跃房间，每个饭搭子一个独立房间。
 */
export function listActiveRooms(db: Db, userId: string): RoomRow[] {
  return allRows<RoomRow>(
    db,
    `SELECT r.* FROM rooms r
       JOIN room_members m ON m.room_id = r.id
      WHERE m.user_id = ? AND m.active = 1 AND r.unbound_at IS NULL
      ORDER BY r.paired_at ASC, r.id ASC`,
    userId,
  );
}

/** 两个用户之间是否已存在活跃房间（同一对用户同时最多一个活跃房间）；有则返回该房间。 */
export function findActiveRoomBetween(db: Db, userA: string, userB: string): RoomRow | undefined {
  return getRow<RoomRow>(
    db,
    `SELECT * FROM rooms
      WHERE unbound_at IS NULL
        AND ((user_a_id = ? AND user_b_id = ?) OR (user_a_id = ? AND user_b_id = ?))
      LIMIT 1`,
    userA,
    userB,
    userB,
    userA,
  );
}

/** 某用户参与的指定活跃房间（未解绑且调用方是成员）；不是其活跃房间则 undefined。 */
export function findActiveRoomForUser(db: Db, userId: string, roomId: string): RoomRow | undefined {
  return getRow<RoomRow>(
    db,
    `SELECT r.* FROM rooms r
       JOIN room_members m ON m.room_id = r.id
      WHERE r.id = ? AND r.unbound_at IS NULL AND m.user_id = ? AND m.active = 1`,
    roomId,
    userId,
  );
}

/** 按当前 food_entries 重算并 upsert 某房间某日的 pk_days（updated_at = nowIso）。 */
export function writePkDay(db: Db, room: RoomRow, date: string, nowIso: string): PkDayRow {
  const a = computeTotals(db, room.user_a_id, date);
  const b = computeTotals(db, room.user_b_id, date);
  runSql(
    db,
    `INSERT INTO pk_days (room_id, date, user_a_total, user_b_total, user_a_count, user_b_count, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(room_id, date) DO UPDATE SET
       user_a_total = excluded.user_a_total,
       user_b_total = excluded.user_b_total,
       user_a_count = excluded.user_a_count,
       user_b_count = excluded.user_b_count,
       updated_at = excluded.updated_at`,
    room.id,
    date,
    a.total_calories,
    b.total_calories,
    a.food_count,
    b.food_count,
    nowIso,
  );
  return {
    room_id: room.id,
    date,
    user_a_total: a.total_calories,
    user_b_total: b.total_calories,
    user_a_count: a.food_count,
    user_b_count: b.food_count,
    updated_at: nowIso,
  };
}

/** 用户当天食物变化后，刷新其全部活跃房间当天的 pk_days（每个饭搭子房间各一份）。 */
export function refreshPkDayForUser(db: Db, userId: string, date: string, nowIso: string): void {
  for (const room of listActiveRooms(db, userId)) {
    writePkDay(db, room, date, nowIso);
  }
}

/** 某用户某日食物（稳定顺序 created_at ASC, id ASC）。 */
export function listFoodRows(db: Db, userId: string, date: string): FoodRow[] {
  return allRows<FoodRow>(
    db,
    'SELECT * FROM food_entries WHERE user_id = ? AND date = ? ORDER BY created_at ASC, id ASC',
    userId,
    date,
  );
}
