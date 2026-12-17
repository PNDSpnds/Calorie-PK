import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { getRow, runSql } from '../src/db/index.js';
import type { PkResponseDto, RoomResponseDto, SyncResponseDto } from '../src/types.js';
import {
  authed,
  createClock,
  createTestApp,
  getMyCode,
  postText,
  registerOnboarded,
  registerUser,
  uploadPhoto,
  type SessionUser,
  type TestApp,
} from './helpers.js';

/**
 * 本地优先 v1.0.0 服务端契约测试（只拉对方数据 + 本人数据聚合）：
 *  - GET /api/pk?date=：与 GET /api/room 同源，仅去掉 me；只含配对元信息 + 对方数据；
 *    绝不泄露自己（食物/合计/图片 id/昵称等）；历史日期只显示当天已配对房间；错误码与 /room 一致；
 *  - GET /api/sync?date=：一次拉齐 首页/我的/体重 的本人数据；date 规则与 /api/foods 一致；
 *    字段与旧接口 /api/me、/api/weight-goal、/api/weights、/api/foods 一致；
 *  - 媒体 Cache-Control 长缓存（private, max-age=31536000, immutable），授权逻辑不变；
 *  - 旧接口（/api/room、/api/foods、/api/me、/api/weights、/api/weight-goal）保留不变。
 */

const appRefs: TestApp[] = [];

async function newApp(...args: Parameters<typeof createTestApp>): Promise<TestApp> {
  const t = await createTestApp(...args);
  appRefs.push(t);
  return t;
}

afterEach(async () => {
  while (appRefs.length > 0) {
    const t = appRefs.pop();
    if (t) await t.close();
  }
});

const DAY = 24 * 60 * 60 * 1000;
const T0 = '2026-12-16T02:00:00.000Z'; // 上海 2026-12-16 10:00 → today=2026-12-16
const DAY0 = '2026-12-16';
const DAY1 = '2026-12-17';
const DAY2 = '2026-12-18';
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
const CACHE_IMMUTABLE = 'private, max-age=31536000, immutable';

const PAIR_LIMITS_OFF = { rateLimitPairPreview: 0, rateLimitPairConfirm: 0, rateLimitPairRefresh: 0 };

interface ErrorShape {
  error: { code: string; message: string };
  request_id: string;
}

interface RoomFoodShape {
  id: string;
  food_name: string;
  calories_kcal: number;
  image_id: string | null;
  source_label: string;
  edited_by_user: boolean;
  created_at: string;
}

interface RoomUserShape {
  nickname: string;
  avatar_key: string;
  total_calories: number;
  food_count: number;
  has_records: boolean;
  foods: RoomFoodShape[];
}

interface RoomBuddyShape {
  id: string;
  paired_date: string;
  paired_at: string;
  updated_at: string;
  other: RoomUserShape;
}

interface PairedRoomShape {
  paired: true;
  today: string;
  date: string;
  read_only: boolean;
  my_code: string;
  my_code_updated_at: string;
  me: RoomUserShape;
  rooms: RoomBuddyShape[];
}

/* --------------------------------- 小工具 --------------------------------- */

function errOf(res: { json(): unknown }): { code: string; message: string } {
  return (res.json() as ErrorShape).error;
}

function getPk(app: FastifyInstance, token: string, date?: string) {
  const url = date === undefined ? '/api/pk' : `/api/pk?date=${encodeURIComponent(date)}`;
  return app.inject({ method: 'GET', url, headers: authed(token) });
}

function getSync(app: FastifyInstance, token: string, date?: string) {
  const url = date === undefined ? '/api/sync' : `/api/sync?date=${encodeURIComponent(date)}`;
  return app.inject({ method: 'GET', url, headers: authed(token) });
}

function getRoom(app: FastifyInstance, token: string, date?: string) {
  const url = date === undefined ? '/api/room' : `/api/room?date=${encodeURIComponent(date)}`;
  return app.inject({ method: 'GET', url, headers: authed(token) });
}

async function getJson<T>(app: FastifyInstance, url: string, token: string): Promise<T> {
  const res = await app.inject({ method: 'GET', url, headers: authed(token) });
  if (res.statusCode !== 200) throw new Error(`GET ${url} failed: ${res.statusCode} ${res.body}`);
  return res.json() as T;
}

async function confirmOk(app: FastifyInstance, token: string, code: string): Promise<PairedRoomShape> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/pairing/confirm',
    headers: authed(token),
    payload: { code },
  });
  if (res.statusCode !== 201) throw new Error(`confirm failed: ${res.statusCode} ${res.body}`);
  return res.json() as PairedRoomShape;
}

async function addFood(app: FastifyInstance, token: string, text: string): Promise<RoomFoodShape> {
  const res = await postText(app, token, text);
  if (res.statusCode !== 201) throw new Error(`post food failed: ${res.statusCode} ${res.body}`);
  return (res.json() as { food: RoomFoodShape }).food;
}

async function addPhoto(
  app: FastifyInstance,
  token: string,
): Promise<{ imageId: string; foodId: string; caloriesKcal: number }> {
  const res = await uploadPhoto(app, token);
  if (res.statusCode !== 201) throw new Error(`upload failed: ${res.statusCode} ${res.body}`);
  const body = res.json() as { food: { id: string; image_id: string; calories_kcal: number } };
  if (!body.food.image_id) throw new Error('photo food has no image_id');
  return { imageId: body.food.image_id, foodId: body.food.id, caloriesKcal: body.food.calories_kcal };
}

function media(app: FastifyInstance, token: string, imageId: string, variant: 'thumb' | 'display') {
  return app.inject({ method: 'GET', url: `/api/media/${imageId}?variant=${variant}`, headers: authed(token) });
}

/** 从已配对 /api/room 视图里去掉 me，得到与 /api/pk 应完全相等的投影（用于对比同源）。 */
function withoutMe(view: RoomResponseDto): PkResponseDto {
  if (!view.paired) return view;
  const { me, ...rest } = view;
  void me;
  return rest;
}

/** 断言 /api/pk 的 payload 不包含该用户的任何“自己的数据”（昵称/用户名/id/食物/id/图片 id）。 */
function expectNoSelfLeak(raw: string, user: SessionUser, ownFoods: RoomFoodShape[], ownImageIds: string[]): void {
  expect(raw).not.toContain(user.userId);
  expect(raw).not.toContain(user.username);
  for (const food of ownFoods) {
    expect(raw).not.toContain(food.id);
    // 照片食物的默认 mock 名称可能与他人照片同名，只对文字食物的可区分名称做断言。
    if (food.image_id === null) expect(raw).not.toContain(food.food_name);
  }
  for (const imageId of ownImageIds) expect(raw).not.toContain(imageId);
}

/* ================================== /api/sync ================================== */

describe('GET /api/sync：一次拉齐本人「首页 / 我的 / 体重」数据', () => {
  it('401 未登录；未引导 403 ONBOARDING_REQUIRED；正常返回 user/goal/weights/foods/totals 且与旧接口一致；历史只读；日期错误', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now });
    const app = t.app;

    // 未登录：401 UNAUTHORIZED（无 token / 无效 token）。
    for (const headers of [undefined, authed('not-a-real-token')]) {
      const res = await app.inject({ method: 'GET', url: '/api/sync', headers });
      expect(res.statusCode).toBe(401);
      expect(errOf(res).code).toBe('UNAUTHORIZED');
    }

    // 未完成引导：403 ONBOARDING_REQUIRED（与现有 requireOnboarded 行为一致）。
    const pending = await registerUser(app, 'sync_pending');
    const pendingSync = await getSync(app, pending.token);
    expect(pendingSync.statusCode).toBe(403);
    expect(errOf(pendingSync)).toMatchObject({ code: 'ONBOARDING_REQUIRED', message: '请先完成基础资料' });
    const pendingPk = await getPk(app, pending.token);
    expect(pendingPk.statusCode).toBe(403);
    expect(errOf(pendingPk).code).toBe('ONBOARDING_REQUIRED');

    const a = await registerOnboarded(app, 'sync_a');

    // today=DAY0：引导写入的初始体重 65.5 已在今天；再加两条食物（520+300）并把今天体重更新为 64.2。
    let added = await postText(app, a.token, '一碗牛肉面');
    expect(added.statusCode).toBe(201);
    added = await postText(app, a.token, '饺子');
    expect(added.statusCode).toBe(201);
    let weightRes = await app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(a.token),
      payload: { weight_kg: 64.2 },
    });
    expect(weightRes.statusCode).toBe(200); // 同日更新

    const todayRes = await getSync(app, a.token);
    expect(todayRes.statusCode).toBe(200);
    const today = todayRes.json() as SyncResponseDto;

    // 精确字段集合（不多不少；无 me / rooms / 对方数据）。
    expect(Object.keys(today).sort()).toEqual(
      [
        'today',
        'date',
        'read_only',
        'user',
        'onboarding_required',
        'weight_goal',
        'weights',
        'weights_has_more',
        'foods',
        'total_calories',
        'food_count',
        'has_records',
      ].sort(),
    );
    expect(Object.keys(today.user).sort()).toEqual(
      ['id', 'username', 'nickname', 'avatar_key', 'height_cm', 'onboarding_completed', 'created_at'].sort(),
    );
    expect(Object.keys(today.foods[0]!).sort()).toEqual(
      [
        'id',
        'date',
        'food_name',
        'calories_kcal',
        'source_label',
        'result_type',
        'basis',
        'raw_text',
        'image_id',
        'edited_by_user',
        'created_at',
        'updated_at',
      ].sort(),
    );
    expect(Object.keys(today.weights[0]!).sort()).toEqual(
      ['id', 'date', 'weight_kg', 'created_at', 'updated_at'].sort(),
    );
    expect(today).not.toHaveProperty('me');
    expect(today).not.toHaveProperty('rooms');
    expect(today).not.toHaveProperty('paired');

    expect(today).toMatchObject({
      today: DAY0,
      date: DAY0,
      read_only: false,
      onboarding_required: false,
      total_calories: 820,
      food_count: 2,
      has_records: true,
      weights_has_more: false,
    });
    expect(today.user).toMatchObject({
      id: a.userId,
      username: 'sync_a',
      nickname: 'sync_a',
      height_cm: 170,
      onboarding_completed: true,
    });
    expect(today.foods.map((f) => f.food_name).sort()).toEqual(['一碗牛肉面', '饺子'].sort());
    expect(today.foods.every((f) => f.date === DAY0)).toBe(true);
    expect(today.weights).toHaveLength(1);
    expect(today.weights[0]).toMatchObject({ date: DAY0, weight_kg: 64.2 });

    // 与旧接口逐字段一致：/api/me、/api/weight-goal、/api/weights、/api/foods。
    const me = await getJson<{ user: unknown; onboarding_required: boolean }>(app, '/api/me', a.token);
    expect(today.user).toEqual(me.user);
    expect(today.onboarding_required).toBe(me.onboarding_required);
    const goal = await getJson<unknown>(app, '/api/weight-goal', a.token);
    expect(today.weight_goal).toEqual(goal);
    expect(today.weight_goal).toMatchObject({ height_cm: 170, current_weight_kg: 64.2, current_date: DAY0 });
    const weights = await getJson<{ today: string; weights: unknown[]; has_more: boolean }>(app, '/api/weights', a.token);
    expect(today.weights).toEqual(weights.weights);
    expect(today.weights_has_more).toBe(weights.has_more);
    const foods = await getJson<{
      date: string;
      foods: unknown[];
      total_calories: number;
      food_count: number;
      has_records: boolean;
    }>(app, '/api/foods', a.token);
    expect(today.foods).toEqual(foods.foods);
    expect(today.total_calories).toBe(foods.total_calories);
    expect(today.food_count).toBe(foods.food_count);
    expect(today.has_records).toBe(foods.has_records);

    // 次日：新增今天体重 63.8（含今天新增）与一条食物 180；weights 按 date DESC。
    clock.advance(DAY);
    added = await postText(app, a.token, '沙拉');
    expect(added.statusCode).toBe(201);
    weightRes = await app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(a.token),
      payload: { weight_kg: 63.8 },
    });
    expect(weightRes.statusCode).toBe(201);

    const day1Res = await getSync(app, a.token);
    expect(day1Res.statusCode).toBe(200);
    const day1 = day1Res.json() as SyncResponseDto;
    expect(day1.today).toBe(DAY1);
    expect(day1.date).toBe(DAY1);
    expect(day1.read_only).toBe(false);
    expect(day1.foods.map((f) => f.food_name)).toEqual(['沙拉']);
    expect(day1).toMatchObject({ total_calories: 180, food_count: 1, has_records: true });
    expect(day1.weights.map((w) => [w.date, w.weight_kg])).toEqual([
      [DAY1, 63.8],
      [DAY0, 64.2],
    ]);
    expect(day1.weights_has_more).toBe(false);
    // 目标随最新体重更新，仍与 /api/weight-goal 一致。
    const goalDay1 = await getJson<unknown>(app, '/api/weight-goal', a.token);
    expect(day1.weight_goal).toEqual(goalDay1);
    expect(day1.weight_goal).toMatchObject({ current_weight_kg: 63.8, current_date: DAY1 });

    // 过去日期：read_only=true，foods/totals 是该日的；weights 仍返回最近体重（不按 date 过滤）。
    const histRes = await getSync(app, a.token, DAY0);
    expect(histRes.statusCode).toBe(200);
    const hist = histRes.json() as SyncResponseDto;
    expect(hist.today).toBe(DAY1);
    expect(hist.date).toBe(DAY0);
    expect(hist.read_only).toBe(true);
    expect(hist.foods.map((f) => f.food_name).sort()).toEqual(['一碗牛肉面', '饺子'].sort());
    expect(hist).toMatchObject({ total_calories: 820, food_count: 2, has_records: true });
    expect(hist.weights.map((w) => w.date)).toEqual([DAY1, DAY0]);
    const foodsHist = await getJson<{
      date: string;
      read_only: boolean;
      foods: unknown[];
      total_calories: number;
      food_count: number;
      has_records: boolean;
    }>(app, `/api/foods?date=${DAY0}`, a.token);
    expect(hist.foods).toEqual(foodsHist.foods);
    expect(hist.total_calories).toBe(foodsHist.total_calories);
    expect(hist.food_count).toBe(foodsHist.food_count);
    expect(hist.has_records).toBe(foodsHist.has_records);
    expect(hist.read_only).toBe(foodsHist.read_only);

    // 注册前的过去日期：可读、空态、只读（与 /api/foods 的过去日期规则一致）。
    const emptyRes = await getSync(app, a.token, '2026-12-15');
    expect(emptyRes.statusCode).toBe(200);
    const empty = emptyRes.json() as SyncResponseDto;
    expect(empty).toMatchObject({
      today: DAY1,
      date: '2026-12-15',
      read_only: true,
      total_calories: 0,
      food_count: 0,
      has_records: false,
    });
    expect(empty.foods).toEqual([]);

    // 非法 date → 400 VALIDATION_ERROR；未来 date → 400 FUTURE_DATE（文案与 /api/foods 一致）。
    for (const badDate of ['not-a-date', '2026-13-01', '2026-02-30', '2026-12-1', '']) {
      const res = await getSync(app, a.token, badDate);
      expect(res.statusCode, badDate).toBe(400);
      expect(errOf(res).code, badDate).toBe('VALIDATION_ERROR');
    }
    const future = await getSync(app, a.token, DAY2);
    expect(future.statusCode).toBe(400);
    expect(errOf(future)).toEqual({ code: 'FUTURE_DATE', message: '不能查看未来的日期' });
    const foodsFuture = await app.inject({ method: 'GET', url: `/api/foods?date=${DAY2}`, headers: authed(a.token) });
    expect(foodsFuture.statusCode).toBe(400);
    expect(errOf(future)).toEqual(errOf(foodsFuture));
  });

  it('weights 上限 365：记录超过 365 条时只返回最近 365 条（date DESC）且 weights_has_more=true', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now });
    const app = t.app;
    const a = await registerOnboarded(app, 'sync_many');

    // 引导时已写入今天（DAY0）一条；再补 365 条更早的，共 366 条 → 超出 limit 上限。
    const base = Date.UTC(2026, 11, 16); // DAY0
    for (let i = 1; i <= 365; i += 1) {
      const date = new Date(base - i * DAY).toISOString().slice(0, 10);
      runSql(
        t.ctx.db,
        'INSERT INTO weights (id, user_id, date, weight_kg, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        crypto.randomUUID(),
        a.userId,
        date,
        60 + (i % 5),
        T0,
        T0,
      );
    }

    const syncRes = await getSync(app, a.token);
    expect(syncRes.statusCode).toBe(200);
    const sync = syncRes.json() as SyncResponseDto;
    expect(sync.weights).toHaveLength(365);
    expect(sync.weights_has_more).toBe(true);
    // date DESC：第一条是今天；最后一条是 DAY0-364，DAY0-365 被截断。
    expect(sync.weights[0]).toMatchObject({ date: DAY0, weight_kg: 65.5 });
    expect(sync.weights[364]!.date).toBe(new Date(base - 364 * DAY).toISOString().slice(0, 10));
    expect(sync.weights.map((w) => w.date)).not.toContain(new Date(base - 365 * DAY).toISOString().slice(0, 10));

    // 与 GET /api/weights?limit=365 完全一致。
    const weights = await getJson<{ weights: unknown[]; has_more: boolean }>(app, '/api/weights?limit=365', a.token);
    expect(sync.weights).toEqual(weights.weights);
    expect(sync.weights_has_more).toBe(weights.has_more);
    // 体重记录未被 /api/sync 改动。
    expect(
      getRow<{ count: number }>(t.ctx.db, 'SELECT COUNT(*) AS count FROM weights WHERE user_id = ?', a.userId)?.count,
    ).toBe(366);
  });
});

/* ================================== /api/pk ================================== */

describe('GET /api/pk：只返回配对元信息 + 对方数据（不含 me）', () => {
  it('未配对：与 /api/room 未配对形状一致（paired:false，无 me/rooms），忽略 date；401/403', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now });
    const app = t.app;

    // 未登录 → 401。
    const noAuth = await app.inject({ method: 'GET', url: '/api/pk' });
    expect(noAuth.statusCode).toBe(401);
    expect(errOf(noAuth).code).toBe('UNAUTHORIZED');

    // 未完成引导 → 403。
    const pending = await registerUser(app, 'pk_pending');
    const pendingRes = await getPk(app, pending.token);
    expect(pendingRes.statusCode).toBe(403);
    expect(errOf(pendingRes)).toMatchObject({ code: 'ONBOARDING_REQUIRED', message: '请先完成基础资料' });

    const a = await registerOnboarded(app, 'pk_solo', { nickname: '独行用户' });

    const pkRes = await getPk(app, a.token);
    expect(pkRes.statusCode).toBe(200);
    const pk = pkRes.json() as PkResponseDto;
    expect(pk.paired).toBe(false);
    // 未配对形状：仅 4 字段；无 me、无 rooms、无任何对方数据。
    expect(Object.keys(pk).sort()).toEqual(['paired', 'today', 'my_code', 'my_code_updated_at'].sort());
    expect(pk).not.toHaveProperty('me');
    expect(pk).not.toHaveProperty('rooms');
    expect(pk.today).toBe(DAY0);
    if (pk.paired) throw new Error('expected unpaired');
    expect(pk.my_code).toMatch(CODE_RE);
    expect(typeof pk.my_code_updated_at).toBe('string');

    // 与 /api/room 未配对形状完全一致。
    const roomRes = await getRoom(app, a.token);
    expect(roomRes.statusCode).toBe(200);
    expect(pk).toEqual(roomRes.json());

    // 未配对时忽略 date（不校验）：未来/非法日期都仍返回未配对形状（与 /api/room 一致）。
    for (const weird of [DAY2, 'not-a-date']) {
      const shared = await getPk(app, a.token, weird);
      const roomShared = await getRoom(app, a.token, weird);
      expect(shared.statusCode, weird).toBe(200);
      expect(shared.json(), weird).toEqual(roomShared.json());
      expect((shared.json() as PkResponseDto).paired).toBe(false);
    }
  });

  it('配对后：只含对方数据、顶层无 me；rooms/other 与 /api/room 一致；image_id 只来自对方食物；不泄露自己任何数据', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const app = t.app;
    const a = await registerOnboarded(app, 'pk_a', { nickname: '甲用户' });
    const b = await registerOnboarded(app, 'pk_b', { nickname: '乙用户' });

    // A 的食物：文字（350）+ 照片（520，aImageId）+ 文字（180）——名称/id 都可区分，用于泄露检测。
    const aTextFood = await addFood(app, a.token, '甲专属秘密餐'); // 350
    const aPhoto = await addPhoto(app, a.token); // 520 + A 自己的图片 id
    const aOtherFood = await addFood(app, a.token, '甲专属沙拉'); // 180
    // B 的食物：文字（520）+ 照片（bImageId）+ 文字（180）。
    const bTextFood = await addFood(app, b.token, '乙的牛肉面'); // 520
    const bPhoto = await addPhoto(app, b.token); // 520 + B 的图片 id
    const bOtherFood = await addFood(app, b.token, '乙专属沙拉'); // 180
    const bTotal = bTextFood.calories_kcal + bPhoto.caloriesKcal + bOtherFood.calories_kcal;
    expect(bTotal).toBe(1220);

    // A 确认 B 的码 → A=user_a，B=user_b。
    const paired = await confirmOk(app, a.token, await getMyCode(app, b.token));
    const room = paired.rooms[0]!;
    expect(room.paired_date).toBe(DAY0);
    expect(room.paired_at).toBe(T0);

    const pkRes = await getPk(app, a.token);
    expect(pkRes.statusCode).toBe(200);
    const pk = pkRes.json() as PkResponseDto;
    expect(pk.paired).toBe(true);
    if (!pk.paired) throw new Error('expected paired');
    expect(pk).not.toHaveProperty('me');
    // 顶层字段精确集合：不应有 me，也不应有任何额外字段。
    expect(Object.keys(pk).sort()).toEqual(
      ['paired', 'today', 'date', 'read_only', 'my_code', 'my_code_updated_at', 'rooms'].sort(),
    );
    expect(pk.today).toBe(DAY0);
    expect(pk.date).toBe(DAY0);
    expect(pk.read_only).toBe(false);
    expect(pk.my_code).toMatch(CODE_RE);
    expect(pk.my_code_updated_at).toBe(T0);
    expect(pk.rooms).toHaveLength(1);

    const pkRoom = pk.rooms[0]!;
    expect(Object.keys(pkRoom).sort()).toEqual(['id', 'paired_date', 'paired_at', 'updated_at', 'other'].sort());
    expect(Object.keys(pkRoom)).not.toContain('me');
    expect(pkRoom.id).toBe(room.id);
    expect(pkRoom.paired_date).toBe(DAY0);
    expect(pkRoom.paired_at).toBe(T0);
    expect(pkRoom.updated_at).toBe(T0);

    const other = pkRoom.other;
    expect(Object.keys(other).sort()).toEqual(
      ['nickname', 'avatar_key', 'total_calories', 'food_count', 'has_records', 'foods'].sort(),
    );
    expect(other.nickname).toBe('乙用户');
    expect(other).toMatchObject({ total_calories: bTotal, food_count: 3, has_records: true });
    expect(other.foods.map((f) => f.id).sort()).toEqual([bTextFood.id, bPhoto.foodId, bOtherFood.id].sort());
    expect(other.foods.map((f) => f.food_name)).toContain('乙的牛肉面');
    expect(other.foods.map((f) => f.food_name)).toContain('乙专属沙拉');
    expect(other.foods.map((f) => f.food_name)).not.toContain('甲专属秘密餐');
    expect(other.foods.map((f) => f.food_name)).not.toContain('甲专属沙拉');

    // other.foods[] 精确字段：仅对方食物卡片字段（无 date/user_id/raw_text/basis）。
    for (const food of other.foods) {
      expect(Object.keys(food).sort()).toEqual(
        ['id', 'food_name', 'calories_kcal', 'image_id', 'source_label', 'edited_by_user', 'created_at'].sort(),
      );
      expect(food).not.toHaveProperty('date');
      expect(food).not.toHaveProperty('user_id');
      expect(food).not.toHaveProperty('raw_text');
      expect(food).not.toHaveProperty('basis');
      expect(typeof food.created_at).toBe('string');
    }
    // image_id 只来自对方食物：有图的只有 B 的照片卡；A 自己的图片 id 绝不出现。
    const imageIds = other.foods.map((f) => f.image_id).filter((id): id is string => id !== null);
    expect(imageIds).toEqual([bPhoto.imageId]);
    expect(imageIds).not.toContain(aPhoto.imageId);
    expect(other.foods.find((f) => f.id === bTextFood.id)!.image_id).toBeNull();
    expect(other.foods.find((f) => f.id === bPhoto.foodId)!.image_id).toBe(bPhoto.imageId);

    // 对比 /api/room：除 me 外完全一致。
    const roomRes = await getRoom(app, a.token);
    expect(roomRes.statusCode).toBe(200);
    expect(pk).toEqual(withoutMe(roomRes.json() as RoomResponseDto));

    // 严格不泄露自己：JSON 字符串里不含 A 的用户名/昵称/用户 id/文字食物名称/食物 id/图片 id。
    expectNoSelfLeak(pkRes.body, a, [aTextFood, aPhoto, aOtherFood], [aPhoto.imageId]);

    // 反向视角（B 的 /api/pk）：other 是 A，B 自己的数据不出现；A 的图片 id 作为对方 thumb 来源出现。
    const pkBRes = await getPk(app, b.token);
    expect(pkBRes.statusCode).toBe(200);
    const pkB = pkBRes.json() as PkResponseDto;
    if (!pkB.paired) throw new Error('expected paired');
    expect(pkB).not.toHaveProperty('me');
    expect(pkB.rooms).toHaveLength(1);
    const otherFromB = pkB.rooms[0]!.other;
    expect(otherFromB.nickname).toBe('甲用户');
    expect(otherFromB.foods.map((f) => f.id).sort()).toEqual(
      [aTextFood.id, aPhoto.foodId, aOtherFood.id].sort(),
    );
    expect(otherFromB.foods.map((f) => f.image_id).filter((id): id is string => id !== null)).toEqual([
      aPhoto.imageId,
    ]);
    expect(pkBRes.body).not.toContain('乙的牛肉面');
    expect(pkBRes.body).not.toContain('乙专属沙拉');
    expect(pkBRes.body).not.toContain('乙用户');
    expectNoSelfLeak(pkBRes.body, b, [bTextFood, bPhoto, bOtherFood], [bPhoto.imageId]);
    // 反向也对比 /api/room。
    const roomBRes = await getRoom(app, b.token);
    expect(pkB).toEqual(withoutMe(roomBRes.json() as RoomResponseDto));
  });

  it('历史日期规则与 /api/room 同源：历史只显示当天已配对房间（今天新配的不出现）、只读、快照稳定；未来/非法/早于配对日错误码一致', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const app = t.app;
    const a = await registerOnboarded(app, 'hi_a', { nickname: '甲历史' });
    const b = await registerOnboarded(app, 'hi_b', { nickname: '乙历史' });
    const c = await registerOnboarded(app, 'hi_c', { nickname: '丙历史' });

    // DAY0：A 与 B 配对；A 180，B 520。
    const roomAB = (await confirmOk(app, a.token, await getMyCode(app, b.token))).rooms[0]!;
    expect(roomAB.paired_date).toBe(DAY0);
    await addFood(app, a.token, '甲专属沙拉'); // 180（自己的数据，不应泄露到 /api/pk）
    await addFood(app, b.token, '乙的牛肉面'); // 520

    const pk0Res = await getPk(app, a.token);
    expect(pk0Res.statusCode).toBe(200);
    const pk0 = pk0Res.json() as PkResponseDto;
    if (!pk0.paired) throw new Error('expected paired');
    expect(pk0.today).toBe(DAY0);
    expect(pk0.date).toBe(DAY0);
    expect(pk0.read_only).toBe(false);
    expect(pk0.rooms).toHaveLength(1);
    expect(pk0.rooms[0]!.id).toBe(roomAB.id);
    expect(pk0.rooms[0]!.other).toMatchObject({ nickname: '乙历史', total_calories: 520, food_count: 1 });
    expect(pk0.rooms[0]!.updated_at).toBe(T0);
    expect(pk0Res.body).not.toContain('甲历史');
    expect(pk0Res.body).not.toContain('甲专属沙拉');

    // DAY1：A 与 C 新配对（paired_date=DAY1）；三人各加一条今日餐（350）。
    clock.advance(DAY);
    // confirm 201 返回调用方当天完整 PairedRoom（含全部活跃房间，按 paired_at ASC）：新房间在末尾。
    const afterAc = (await confirmOk(app, a.token, await getMyCode(app, c.token))).rooms;
    expect(afterAc.map((r) => r.id)).toEqual([roomAB.id, expect.any(String)]);
    const roomAC = afterAc.find((r) => r.paired_date === DAY1)!;
    expect(roomAC.paired_date).toBe(DAY1);
    await addFood(app, c.token, '丙今日专属餐'); // 350
    await addFood(app, b.token, '乙今日专属餐'); // 350
    await addFood(app, a.token, '甲今日专属餐'); // 350

    // 今天（DAY1）：两个房间都出现，按 paired_at ASC, id ASC 排序；other 是各自对方。
    const pkTodayRes = await getPk(app, a.token);
    expect(pkTodayRes.statusCode).toBe(200);
    const pkToday = pkTodayRes.json() as PkResponseDto;
    if (!pkToday.paired) throw new Error('expected paired');
    expect(pkToday.today).toBe(DAY1);
    expect(pkToday.date).toBe(DAY1);
    expect(pkToday.read_only).toBe(false);
    expect(pkToday.rooms.map((r) => r.id)).toEqual([roomAB.id, roomAC.id]);
    expect(pkToday.rooms.map((r) => r.paired_date)).toEqual([DAY0, DAY1]);
    expect(pkToday.rooms.map((r) => r.other.nickname)).toEqual(['乙历史', '丙历史']);
    expect(pkToday.rooms.map((r) => r.other.total_calories)).toEqual([350, 350]);
    expect(pkTodayRes.body).not.toContain('甲历史');
    expect(pkTodayRes.body).not.toContain('甲今日专属餐');

    // 历史（DAY0）：只显示当天已配对的 AB 房间；今天新配的 AC 不出现；read_only=true；历史快照 updated_at 仍为 T0。
    const pkHistRes = await getPk(app, a.token, DAY0);
    expect(pkHistRes.statusCode).toBe(200);
    const pkHist = pkHistRes.json() as PkResponseDto;
    if (!pkHist.paired) throw new Error('expected paired');
    expect(pkHist.today).toBe(DAY1);
    expect(pkHist.date).toBe(DAY0);
    expect(pkHist.read_only).toBe(true);
    expect(pkHist.rooms).toHaveLength(1);
    expect(pkHist.rooms[0]!.id).toBe(roomAB.id);
    expect(pkHist.rooms[0]!.other).toMatchObject({ nickname: '乙历史', total_calories: 520, food_count: 1 });
    expect(pkHist.rooms[0]!.other.foods.map((f) => f.food_name)).toEqual(['乙的牛肉面']); // 不含 B 的 DAY1 食物
    expect(pkHist.rooms[0]!.updated_at).toBe(T0);
    expect(pkHistRes.body).not.toContain('甲历史');
    expect(pkHistRes.body).not.toContain('甲今日专属餐');

    // 与 /api/room 同源：除 me 外完全一致（历史 + 今天）。
    const roomHist = await getRoom(app, a.token, DAY0);
    expect(roomHist.statusCode).toBe(200);
    expect(pkHist).toEqual(withoutMe(roomHist.json() as RoomResponseDto));
    const roomToday = await getRoom(app, a.token);
    expect(roomToday.statusCode).toBe(200);
    expect(pkToday).toEqual(withoutMe(roomToday.json() as RoomResponseDto));

    // 错误码与 /api/room 完全一致：非法日期（400 VALIDATION_ERROR）、未来（400 FUTURE_DATE）、早于配对日（400 BEFORE_PAIRING）。
    for (const badDate of ['not-a-date', '2026-13-01', '2026-02-30', '2026-12-1', '']) {
      const pkErr = await getPk(app, a.token, badDate);
      const roomErr = await getRoom(app, a.token, badDate);
      expect(pkErr.statusCode, badDate).toBe(400);
      expect(errOf(pkErr), badDate).toEqual(errOf(roomErr));
      expect(errOf(pkErr).code, badDate).toBe('VALIDATION_ERROR');
    }
    const futurePk = await getPk(app, a.token, DAY2);
    const futureRoom = await getRoom(app, a.token, DAY2);
    expect(futurePk.statusCode).toBe(400);
    expect(errOf(futurePk)).toEqual(errOf(futureRoom));
    expect(errOf(futurePk)).toEqual({ code: 'FUTURE_DATE', message: '不能查看未来的日期' });
    const beforePk = await getPk(app, a.token, '2026-12-15');
    const beforeRoom = await getRoom(app, a.token, '2026-12-15');
    expect(beforePk.statusCode).toBe(400);
    expect(errOf(beforePk)).toEqual(errOf(beforeRoom));
    expect(errOf(beforePk)).toEqual({ code: 'BEFORE_PAIRING', message: '配对前的日期没有共同 PK' });

    // 多房间下历史仍只含当天已配对房间：B 的视角（B 只在 DAY0 与 A 配对，DAY1 也仍可见 AB 房间；历史 DAY0 同样）。
    const pkBHistRes = await getPk(app, b.token, DAY0);
    expect(pkBHistRes.statusCode).toBe(200);
    const pkBHist = pkBHistRes.json() as PkResponseDto;
    if (!pkBHist.paired) throw new Error('expected paired');
    expect(pkBHist.rooms.map((r) => r.id)).toEqual([roomAB.id]);
    expect(pkBHist.rooms[0]!.other.nickname).toBe('甲历史');
  });
});

/* ================================== 媒体长缓存 ================================== */

describe('媒体长缓存：private, max-age=31536000, immutable（授权逻辑不变）', () => {
  it('本人 thumb/display、对方 thumb 均为长缓存且 private；对方 display / 陌生人 thumb 仍 404 且不缓存', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const app = t.app;
    const a = await registerOnboarded(app, 'cache_a');
    const b = await registerOnboarded(app, 'cache_b');
    const c = await registerOnboarded(app, 'cache_c');
    const photo = await addPhoto(app, a.token); // A 的照片卡（DAY0）

    // A 与 B 配对（A=user_a，B=user_b）；C 未配对。
    await confirmOk(app, a.token, await getMyCode(app, b.token));

    // 本人：thumb 与 display 都可读，Cache-Control 为长缓存 immutable。
    for (const variant of ['thumb', 'display'] as const) {
      const res = await media(app, a.token, photo.imageId, variant);
      expect(res.statusCode, `owner ${variant}`).toBe(200);
      expect(res.headers['content-type'], `owner ${variant}`).toBe('image/jpeg');
      expect(res.headers['cache-control'], `owner ${variant}`).toBe(CACHE_IMMUTABLE);
    }

    // 对方（B）：仅 thumb 可读，同一长缓存头（仍 private，不 public）。
    const partnerThumb = await media(app, b.token, photo.imageId, 'thumb');
    expect(partnerThumb.statusCode).toBe(200);
    expect(partnerThumb.headers['content-type']).toBe('image/jpeg');
    expect(partnerThumb.headers['cache-control']).toBe(CACHE_IMMUTABLE);

    // 对方 display 仍 404；陌生人 thumb 仍 404（授权逻辑不变，不因长缓存放开）。
    const partnerDisplay = await media(app, b.token, photo.imageId, 'display');
    expect(partnerDisplay.statusCode).toBe(404);
    expect(errOf(partnerDisplay).code).toBe('NOT_FOUND');
    expect(partnerDisplay.headers['cache-control']).toBe('no-store');
    const strangerThumb = await media(app, c.token, photo.imageId, 'thumb');
    expect(strangerThumb.statusCode).toBe(404);
    expect(errOf(strangerThumb).code).toBe('NOT_FOUND');
    expect(strangerThumb.headers['cache-control']).toBe('no-store');

    // 未登录仍 401（不公开）。
    const noAuth = await app.inject({ method: 'GET', url: `/api/media/${photo.imageId}?variant=thumb` });
    expect(noAuth.statusCode).toBe(401);
  });
});
