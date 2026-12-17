import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { allRows, getRow, isUniqueConstraintError, runSql } from '../src/db/index.js';
import {
  authed,
  createClock,
  createTestApp,
  getMyCode,
  postText,
  registerOnboarded,
  uploadPhoto,
  type SessionUser,
  type TestApp,
} from './helpers.js';

/**
 * 多饭搭子（2026-12-16 需求变更）服务端契约测试：
 *  - 一人可同时与多人配对；连接码可被多人复用、不消费、可随时 refresh；解绑只影响对应房间；
 *  - GET /room 新形状（me + rooms[]）；confirm 201 返回完整 PairedRoom；
 *  - DELETE /api/pairing/:roomId；错误码（ALREADY_PAIRED / NOT_PAIRED / BEFORE_PAIRING / CODE_* 系列 / FUTURE_DATE）；
 *  - 历史只读稳定（pk_days 快照）；媒体按“各自房间 paired_date”授权 thumb。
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
const T1 = '2026-12-17T02:00:00.000Z';
const T2 = '2026-12-18T02:00:00.000Z';
const DAY0 = '2026-12-16';
const DAY1 = '2026-12-17';
const DAY2 = '2026-12-18';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

const PAIR_LIMITS_OFF = { rateLimitPairPreview: 0, rateLimitPairConfirm: 0, rateLimitPairRefresh: 0 };
const ALREADY_PAIRED_MESSAGE = '你们已经是饭搭子了，无需重复配对';

/* --------------------------------- 响应形状 --------------------------------- */

interface RoomFoodShape {
  id: string;
  date: string;
  food_name: string;
  calories_kcal: number;
  source_label: string;
  result_type: string;
  image_id: string | null;
  [key: string]: unknown;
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

interface UnpairedRoomShape {
  paired: false;
  today: string;
  my_code: string;
  my_code_updated_at: string;
}

type RoomShape = PairedRoomShape | UnpairedRoomShape;

interface ErrorShape {
  error: { code: string; message: string };
  request_id: string;
}

interface UnbindShape {
  room_id: string;
  today: string;
  remaining_rooms: number;
}

interface PkDayShape {
  room_id: string;
  date: string;
  user_a_total: number;
  user_b_total: number;
  user_a_count: number;
  user_b_count: number;
  updated_at: string;
}

/* --------------------------------- 小工具 --------------------------------- */

function errOf(res: { json(): unknown }): { code: string; message: string } {
  return (res.json() as ErrorShape).error;
}

function avatarOf(ctx: TestApp['ctx'], user: SessionUser): string {
  const row = getRow<{ avatar_key: string }>(ctx.db, 'SELECT avatar_key FROM users WHERE id = ?', user.userId);
  if (!row) throw new Error(`user not found: ${user.username}`);
  return row.avatar_key;
}

async function getRoom(app: FastifyInstance, token: string, date?: string) {
  const url = date === undefined ? '/api/room' : `/api/room?date=${encodeURIComponent(date)}`;
  return app.inject({ method: 'GET', url, headers: authed(token) });
}

async function pairedRoom(app: FastifyInstance, token: string, date?: string): Promise<PairedRoomShape> {
  const res = await getRoom(app, token, date);
  if (res.statusCode !== 200) throw new Error(`GET /room failed: ${res.statusCode} ${res.body}`);
  const body = res.json() as RoomShape;
  if (!body.paired) throw new Error('expected paired room');
  return body;
}

async function unpairedRoom(app: FastifyInstance, token: string, date?: string): Promise<UnpairedRoomShape> {
  const res = await getRoom(app, token, date);
  if (res.statusCode !== 200) throw new Error(`GET /room failed: ${res.statusCode} ${res.body}`);
  const body = res.json() as RoomShape;
  if (body.paired) throw new Error('expected unpaired room');
  return body;
}

function preview(app: FastifyInstance, token: string, code: string) {
  return app.inject({ method: 'POST', url: '/api/pairing/preview', headers: authed(token), payload: { code } });
}

function previewRaw(app: FastifyInstance, token: string, payload: unknown) {
  return app.inject({
    method: 'POST',
    url: '/api/pairing/preview',
    headers: authed(token),
    payload: payload as Record<string, unknown>,
  });
}

function confirm(app: FastifyInstance, token: string, code: string) {
  return app.inject({ method: 'POST', url: '/api/pairing/confirm', headers: authed(token), payload: { code } });
}

async function confirmOk(app: FastifyInstance, token: string, code: string): Promise<PairedRoomShape> {
  const res = await confirm(app, token, code);
  if (res.statusCode !== 201) throw new Error(`confirm failed: ${res.statusCode} ${res.body}`);
  return res.json() as PairedRoomShape;
}

function refresh(app: FastifyInstance, token: string) {
  return app.inject({ method: 'POST', url: '/api/pairing/code/refresh', headers: authed(token) });
}

function delRoom(app: FastifyInstance, token: string, roomId: string) {
  return app.inject({ method: 'DELETE', url: `/api/pairing/${encodeURIComponent(roomId)}`, headers: authed(token) });
}

async function delRoomOk(app: FastifyInstance, token: string, roomId: string): Promise<UnbindShape> {
  const res = await delRoom(app, token, roomId);
  if (res.statusCode !== 200) throw new Error(`unbind failed: ${res.statusCode} ${res.body}`);
  return res.json() as UnbindShape;
}

async function addFood(app: FastifyInstance, token: string, text: string): Promise<RoomFoodShape> {
  const res = await postText(app, token, text);
  if (res.statusCode !== 201) throw new Error(`post food failed: ${res.statusCode} ${res.body}`);
  return (res.json() as { food: RoomFoodShape }).food;
}

async function addPhoto(app: FastifyInstance, token: string): Promise<{ imageId: string; foodId: string }> {
  const res = await uploadPhoto(app, token);
  if (res.statusCode !== 201) throw new Error(`upload failed: ${res.statusCode} ${res.body}`);
  const body = res.json() as { food: { id: string; image_id: string } };
  return { imageId: body.food.image_id, foodId: body.food.id };
}

function media(app: FastifyInstance, token: string, imageId: string, variant: 'thumb' | 'display') {
  return app.inject({ method: 'GET', url: `/api/media/${imageId}?variant=${variant}`, headers: authed(token) });
}

async function expectMedia(
  label: string,
  app: FastifyInstance,
  token: string,
  imageId: string,
  variant: 'thumb' | 'display',
  expected: 200 | 404,
): Promise<void> {
  const res = await media(app, token, imageId, variant);
  expect(res.statusCode, `${label} ${variant} ${imageId}`).toBe(expected);
  if (expected === 404) {
    expect(errOf(res).code, `${label} ${variant}`).toBe('NOT_FOUND');
  } else {
    expect(res.headers['content-type'], `${label} ${variant}`).toBe('image/jpeg');
  }
}

function pkRow(ctx: TestApp['ctx'], roomId: string, date: string): PkDayShape | undefined {
  return getRow<PkDayShape>(ctx.db, 'SELECT * FROM pk_days WHERE room_id = ? AND date = ?', roomId, date);
}

/** 取一个确定不存在于 pairing_codes / retired_codes 的合法格式连接码。 */
function unusedCode(ctx: TestApp['ctx']): string {
  const used = new Set<string>([
    ...allRows<{ code: string }>(ctx.db, 'SELECT code FROM pairing_codes').map((row) => row.code),
    ...allRows<{ code: string }>(ctx.db, 'SELECT code FROM retired_codes').map((row) => row.code),
  ]);
  for (const candidate of ['AAAAAA', 'BBBBBB', 'CCCCCC', 'DDDDDD', 'EEEEEE', 'FFFFFF', 'GGGGGG', 'HHHHHH']) {
    if (!used.has(candidate)) return candidate;
  }
  throw new Error('no unused code candidate');
}

/* ================================== 用例 ================================== */

describe('多饭搭子：连接码复用与多房间视图', () => {
  it('A 与 B、C 依次配对：同一个连接码可被多人复用；A 看到 2 个房间（按 paired_at/id 排序），B/C 只看到与 A 的 1 个', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'mb_a');
    const b = await registerOnboarded(t.app, 'mb_b');
    const c = await registerOnboarded(t.app, 'mb_c');

    // 1) A 未配对：懒生成连接码，响应为旧未配对形状
    const aUnpaired = await unpairedRoom(t.app, a.token);
    expect(aUnpaired).toEqual({
      paired: false,
      today: DAY0,
      my_code: aUnpaired.my_code,
      my_code_updated_at: T0,
    });
    expect(aUnpaired.my_code).toMatch(CODE_RE);
    const codeA = aUnpaired.my_code;
    expect(Object.keys(aUnpaired).sort()).toEqual(['my_code', 'my_code_updated_at', 'paired', 'today']);

    // 2) B 预览并确认 A 的码 → 201 完整 PairedRoom；A 的码不消费
    const bPreview = await preview(t.app, b.token, codeA);
    expect(bPreview.statusCode).toBe(200);
    const previewBody = bPreview.json() as { partner: { nickname: string; avatar_key: string } };
    expect(Object.keys(previewBody.partner).sort()).toEqual(['avatar_key', 'nickname']);
    expect(previewBody.partner).toEqual({ nickname: 'mb_a', avatar_key: avatarOf(t.ctx, a) });

    const bConfirm = await confirmOk(t.app, b.token, codeA);
    expect(bConfirm.paired).toBe(true);
    expect(bConfirm.today).toBe(DAY0);
    expect(bConfirm.date).toBe(DAY0);
    expect(bConfirm.read_only).toBe(false);
    expect(bConfirm.me).toMatchObject({ nickname: 'mb_b', total_calories: 0, food_count: 0, has_records: false, foods: [] });
    expect(bConfirm.rooms).toHaveLength(1);
    const roomAB = bConfirm.rooms[0]!;
    expect(roomAB.id).toMatch(UUID_RE);
    expect(roomAB.paired_date).toBe(DAY0);
    expect(roomAB.paired_at).toBe(T0);
    expect(roomAB.updated_at).toBe(T0);
    expect(roomAB.other).toMatchObject({ nickname: 'mb_a', total_calories: 0, food_count: 0, has_records: false });
    // B 无码则懒生成（confirm 不消费任何码）
    expect(bConfirm.my_code).toMatch(CODE_RE);
    expect(bConfirm.my_code).not.toBe(codeA);

    // 3) 同一时钟再配 C：paired_at 相同 → 由 id ASC 决定顺序（先记下两个房间 id）
    clock.advance(60_000);
    const cPreview = await preview(t.app, c.token, codeA); // 同一个 A 的码仍有效
    expect(cPreview.statusCode).toBe(200);
    expect((cPreview.json() as { partner: { nickname: string } }).partner.nickname).toBe('mb_a');
    const cConfirm = await confirmOk(t.app, c.token, codeA);
    expect(cConfirm.rooms).toHaveLength(1);
    const roomAC = cConfirm.rooms[0]!;
    expect(roomAC.id).not.toBe(roomAB.id);
    expect(roomAC.paired_at).toBe('2026-12-16T02:01:00.000Z');
    expect(roomAC.other.nickname).toBe('mb_a');

    // 4) A 的视图：2 个房间，按 paired_at ASC（B 先、C 后）；A 的码仍是 codeA（未被消费）
    const aPaired = await pairedRoom(t.app, a.token);
    expect(aPaired.today).toBe(DAY0);
    expect(aPaired.date).toBe(DAY0);
    expect(aPaired.read_only).toBe(false);
    expect(aPaired.my_code).toBe(codeA);
    expect(aPaired.my_code_updated_at).toBe(T0);
    expect(aPaired.me.nickname).toBe('mb_a');
    expect(aPaired.me.avatar_key).toBe(avatarOf(t.ctx, a));
    expect(aPaired.rooms.map((r) => r.id)).toEqual([roomAB.id, roomAC.id]);
    expect(aPaired.rooms.map((r) => r.other.nickname)).toEqual(['mb_b', 'mb_c']);
    // 今天（date===today）的 GET 会对每个活跃房间重算并 writePkDay → 两个房间 updated_at 都刷新为本次访问时间
    expect(aPaired.rooms[0]!.updated_at).toBe('2026-12-16T02:01:00.000Z');
    expect(aPaired.rooms[1]!.updated_at).toBe('2026-12-16T02:01:00.000Z');
    for (const room of aPaired.rooms) {
      expect(room.paired_date).toBe(DAY0);
      expect(Object.keys(room).sort()).toEqual(['id', 'other', 'paired_at', 'paired_date', 'updated_at']);
      expect(Object.keys(room.other).sort()).toEqual([
        'avatar_key',
        'food_count',
        'foods',
        'has_records',
        'nickname',
        'total_calories',
      ]);
    }

    // 5) B/C 各自只看到与 A 的 1 个房间
    const bPaired = await pairedRoom(t.app, b.token);
    expect(bPaired.rooms).toHaveLength(1);
    expect(bPaired.rooms[0]!.id).toBe(roomAB.id);
    expect(bPaired.rooms[0]!.other.nickname).toBe('mb_a');
    expect(bPaired.my_code).toBe(bConfirm.my_code);
    const cPaired = await pairedRoom(t.app, c.token);
    expect(cPaired.rooms).toHaveLength(1);
    expect(cPaired.rooms[0]!.id).toBe(roomAC.id);
    expect(cPaired.rooms[0]!.other.nickname).toBe('mb_a');

    // 6) 食物变化刷新调用方全部活跃房间的 pk_days（A 发一条 → 两个房间都写入）
    await addFood(t.app, a.token, '一碗牛肉面'); // 520
    let pkAB = pkRow(t.ctx, roomAB.id, DAY0);
    let pkAC = pkRow(t.ctx, roomAC.id, DAY0);
    // roomAB: user_a=B, user_b=A；roomAC: user_a=C, user_b=A
    expect(pkAB).toMatchObject({ user_a_total: 0, user_b_total: 520, user_b_count: 1 });
    expect(pkAC).toMatchObject({ user_a_total: 0, user_b_total: 520, user_b_count: 1 });

    await addFood(t.app, b.token, '饺子'); // 300
    await addFood(t.app, c.token, '沙拉'); // 180
    pkAB = pkRow(t.ctx, roomAB.id, DAY0);
    pkAC = pkRow(t.ctx, roomAC.id, DAY0);
    expect(pkAB).toMatchObject({ user_a_total: 300, user_b_total: 520, user_a_count: 1, user_b_count: 1 });
    expect(pkAC).toMatchObject({ user_a_total: 180, user_b_total: 520, user_a_count: 1, user_b_count: 1 });

    // 7) 今日视图：me 是我；每个房间 other 是对方；foods 只含当餐记录
    const aAfterFood = await pairedRoom(t.app, a.token);
    expect(aAfterFood.me).toMatchObject({ nickname: 'mb_a', total_calories: 520, food_count: 1, has_records: true });
    expect(aAfterFood.me.foods.map((f) => f.food_name)).toEqual(['一碗牛肉面']);
    const buddyB = aAfterFood.rooms.find((r) => r.id === roomAB.id)!;
    const buddyC = aAfterFood.rooms.find((r) => r.id === roomAC.id)!;
    expect(buddyB.other).toMatchObject({ nickname: 'mb_b', total_calories: 300, food_count: 1, has_records: true });
    expect(buddyB.other.foods.map((f) => f.food_name)).toEqual(['饺子']);
    expect(buddyC.other).toMatchObject({ nickname: 'mb_c', total_calories: 180, food_count: 1, has_records: true });
    expect(buddyC.other.foods.map((f) => f.food_name)).toEqual(['沙拉']);

    const bAfterFood = await pairedRoom(t.app, b.token);
    expect(bAfterFood.me).toMatchObject({ nickname: 'mb_b', total_calories: 300, food_count: 1, has_records: true });
    expect(bAfterFood.rooms[0]!.other).toMatchObject({ nickname: 'mb_a', total_calories: 520, food_count: 1 });
    const cAfterFood = await pairedRoom(t.app, c.token);
    expect(cAfterFood.me).toMatchObject({ nickname: 'mb_c', total_calories: 180, food_count: 1, has_records: true });
    expect(cAfterFood.rooms[0]!.other).toMatchObject({ nickname: 'mb_a', total_calories: 520, food_count: 1 });

    // 8) paired_at 相同时按 id ASC 兜底排序
    runSql(t.ctx.db, 'UPDATE rooms SET paired_at = ? WHERE id IN (?, ?)', T0, roomAB.id, roomAC.id);
    const tied = await pairedRoom(t.app, a.token);
    expect(tied.rooms.map((r) => r.id)).toEqual([roomAB.id, roomAC.id].sort());
    expect(tied.rooms.map((r) => r.other.nickname)).toEqual(
      tied.rooms.map((r) => (r.id === roomAB.id ? 'mb_b' : 'mb_c')),
    );
  });

  it('自己码/本人退役码 → CODE_SELF；无效码/他人退役码 → CODE_INVALID；未配对用户 refresh 正常且旧码立即失效', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'cd_a');
    const b = await registerOnboarded(t.app, 'cd_b');
    const c = await registerOnboarded(t.app, 'cd_c');

    const codeA0 = await getMyCode(t.app, a.token);
    const codeB0 = await getMyCode(t.app, b.token);
    const invalidCode = unusedCode(t.ctx);

    // 自己的当前码 → CODE_SELF（preview/confirm）
    expect(errOf(await preview(t.app, a.token, codeA0))).toMatchObject({ code: 'CODE_SELF', message: '不能和自己绑定' });
    expect((await preview(t.app, a.token, codeA0)).statusCode).toBe(400);
    const selfConfirm = await confirm(t.app, a.token, codeA0);
    expect(selfConfirm.statusCode).toBe(400);
    expect(errOf(selfConfirm).code).toBe('CODE_SELF');
    expect(errOf(await preview(t.app, b.token, codeB0)).code).toBe('CODE_SELF');
    expect(errOf(await confirm(t.app, b.token, codeB0)).code).toBe('CODE_SELF');

    // 无效码：格式非法 / 合法格式但不存在 → CODE_INVALID；body 形状非法 → VALIDATION_ERROR
    for (const bad of ['abc', 'ABCDE', 'ABCDEFG', 'IIIIII', '', invalidCode]) {
      const res = await preview(t.app, a.token, bad);
      expect(res.statusCode, `preview ${JSON.stringify(bad)}`).toBe(400);
      expect(errOf(res).code, `preview ${JSON.stringify(bad)}`).toBe('CODE_INVALID');
    }
    const badConfirm = await confirm(t.app, a.token, invalidCode);
    expect(badConfirm.statusCode).toBe(400);
    expect(errOf(badConfirm).code).toBe('CODE_INVALID');
    const malformedConfirm = await confirm(t.app, a.token, 'abc');
    expect(malformedConfirm.statusCode).toBe(400);
    expect(errOf(malformedConfirm).code).toBe('CODE_INVALID');

    for (const payload of [{}, { code: 123 }, { code: codeA0, extra: true }, { code: null }]) {
      const res = await previewRaw(t.app, a.token, payload);
      expect(res.statusCode, `payload ${JSON.stringify(payload)}`).toBe(400);
      expect(errOf(res).code).toBe('VALIDATION_ERROR');
    }

    // 未配对用户 A refresh：200，旧码立即失效
    const refreshA = await refresh(t.app, a.token);
    expect(refreshA.statusCode).toBe(200);
    const refreshABody = refreshA.json() as { my_code: string; my_code_updated_at: string };
    expect(Object.keys(refreshABody).sort()).toEqual(['my_code', 'my_code_updated_at']);
    expect(refreshABody.my_code).toMatch(CODE_RE);
    expect(refreshABody.my_code).not.toBe(codeA0);
    expect(refreshABody.my_code_updated_at).toBe(T0);
    const codeA1 = refreshABody.my_code;
    expect((await unpairedRoom(t.app, a.token)).my_code).toBe(codeA1);

    // 旧码：他人 preview/confirm → CODE_INVALID；本人（退役码）→ CODE_SELF
    expect(errOf(await preview(t.app, b.token, codeA0)).code).toBe('CODE_INVALID');
    expect(errOf(await confirm(t.app, b.token, codeA0)).code).toBe('CODE_INVALID');
    expect(errOf(await preview(t.app, a.token, codeA0)).code).toBe('CODE_SELF');
    expect(errOf(await confirm(t.app, a.token, codeA0)).code).toBe('CODE_SELF');

    // 新码可正常被他人预览；B 也 refresh 一次，旧码同理失效
    expect((await preview(t.app, b.token, codeA1)).statusCode).toBe(200);
    const refreshB = await refresh(t.app, b.token);
    expect(refreshB.statusCode).toBe(200);
    const codeB1 = (refreshB.json() as { my_code: string }).my_code;
    expect(codeB1).not.toBe(codeB0);
    expect(errOf(await preview(t.app, c.token, codeB0)).code).toBe('CODE_INVALID');
    expect(errOf(await confirm(t.app, c.token, codeB0)).code).toBe('CODE_INVALID');
    expect(errOf(await preview(t.app, b.token, codeB0)).code).toBe('CODE_SELF');
    expect((await preview(t.app, c.token, codeB1)).statusCode).toBe(200);

    // 全程没有产生任何房间
    expect(allRows(t.ctx.db, 'SELECT * FROM rooms')).toHaveLength(0);
    expect(allRows(t.ctx.db, 'SELECT * FROM room_members')).toHaveLength(0);
  });

  it('重复配对 → 409 ALREADY_PAIRED（新文案）；已有饭搭子仍可加新饭搭子；已配对 refresh 不影响房间且新码可用', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'al_a');
    const b = await registerOnboarded(t.app, 'al_b');
    const c = await registerOnboarded(t.app, 'al_c');
    const d = await registerOnboarded(t.app, 'al_d');

    const codeA = await getMyCode(t.app, a.token);
    const codeB = await getMyCode(t.app, b.token);
    const codeC = await getMyCode(t.app, c.token);

    // A-B 配对（B 确认 A 的码；B=user_a，A=user_b）
    const first = await confirmOk(t.app, b.token, codeA);
    const roomAB = first.rooms[0]!;
    expect(first.rooms).toHaveLength(1);

    // 重复：B 再 preview/confirm A 的码；A preview/confirm B 的码 → 409 ALREADY_PAIRED（新文案）
    const duplicates: Array<{ label: string; res: Awaited<ReturnType<typeof preview>> }> = [
      { label: 'B preview A', res: await preview(t.app, b.token, codeA) },
      { label: 'B confirm A', res: await confirm(t.app, b.token, codeA) },
      { label: 'A preview B', res: await preview(t.app, a.token, codeB) },
      { label: 'A confirm B', res: await confirm(t.app, a.token, codeB) },
    ];
    for (const { label, res } of duplicates) {
      expect(res.statusCode, label).toBe(409);
      expect(errOf(res), label).toEqual({ code: 'ALREADY_PAIRED', message: ALREADY_PAIRED_MESSAGE });
    }
    // 不产生重复房间/半条数据
    expect(allRows(t.ctx.db, 'SELECT id FROM rooms')).toHaveLength(1);
    expect(allRows(t.ctx.db, 'SELECT * FROM room_members')).toHaveLength(2);

    // 目标已有其他饭搭子也允许预览：C 预览 A 的码 → 200；C 确认 → 201（A 有第二个饭搭子）
    expect((await preview(t.app, c.token, codeA)).statusCode).toBe(200);
    const cConfirm = await confirmOk(t.app, c.token, codeA);
    expect(cConfirm.rooms).toHaveLength(1);
    const roomAC = cConfirm.rooms[0]!;
    expect(roomAC.other.nickname).toBe('al_a');
    expect((await pairedRoom(t.app, a.token)).rooms).toHaveLength(2);

    // 调用方已有其他饭搭子也不阻止：B 预览 C 的码 → 200；B 确认 → 201（B 新增与 C 的房间）
    expect((await preview(t.app, b.token, codeC)).statusCode).toBe(200);
    const bConfirmC = await confirmOk(t.app, b.token, codeC);
    expect(bConfirmC.rooms).toHaveLength(2);
    const roomBC = bConfirmC.rooms.find((r) => r.other.nickname === 'al_c')!;
    expect(roomBC).toBeDefined();
    expect(roomBC.paired_date).toBe(DAY0);
    expect((await pairedRoom(t.app, c.token)).rooms).toHaveLength(2);

    // 目标已有多个饭搭子仍可预览：D 预览 A 的码 → 200
    expect((await preview(t.app, d.token, codeA)).statusCode).toBe(200);

    // 已配对用户 A refresh：200；旧码立即失效；现有房间与码归属不受影响；新码可被 D 使用
    const aBefore = await pairedRoom(t.app, a.token);
    expect(aBefore.my_code).toBe(codeA);
    expect(aBefore.rooms.map((r) => r.other.nickname).sort()).toEqual(['al_b', 'al_c']);

    const refreshA = await refresh(t.app, a.token);
    expect(refreshA.statusCode).toBe(200);
    const codeA1 = (refreshA.json() as { my_code: string }).my_code;
    expect(codeA1).toMatch(CODE_RE);
    expect(codeA1).not.toBe(codeA);

    const aAfter = await pairedRoom(t.app, a.token);
    expect(aAfter.my_code).toBe(codeA1);
    expect(aAfter.rooms.map((r) => r.other.nickname).sort()).toEqual(['al_b', 'al_c']);
    expect(aAfter.rooms.map((r) => r.id).sort()).toEqual([roomAB.id, roomAC.id].sort());
    expect(pkRow(t.ctx, roomAB.id, DAY0)).toBeDefined();
    expect(pkRow(t.ctx, roomAC.id, DAY0)).toBeDefined();

    // 旧码：本人 → CODE_SELF；他人 → CODE_INVALID（即使已与 A 配对，也先按无效码处理）
    expect(errOf(await preview(t.app, a.token, codeA)).code).toBe('CODE_SELF');
    expect((await confirm(t.app, a.token, codeA)).statusCode).toBe(400);
    expect(errOf(await preview(t.app, b.token, codeA)).code).toBe('CODE_INVALID');
    expect(errOf(await confirm(t.app, b.token, codeA)).code).toBe('CODE_INVALID');

    // 新码：D 预览 + 确认 → 201，A 有 3 个房间
    expect((await preview(t.app, d.token, codeA1)).statusCode).toBe(200);
    const dConfirm = await confirmOk(t.app, d.token, codeA1);
    expect(dConfirm.rooms).toHaveLength(1);
    expect(dConfirm.rooms[0]!.other.nickname).toBe('al_a');
    const aFinal = await pairedRoom(t.app, a.token);
    expect(aFinal.rooms).toHaveLength(3);
    expect(aFinal.rooms.map((r) => r.other.nickname).sort()).toEqual(['al_b', 'al_c', 'al_d']);
  });
});

describe('解绑与重新配对', () => {
  it('同一对用户解绑后可重新配对：新房间新 paired_date；旧房间历史不可见（BEFORE_PAIRING）', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'rp_a');
    const b = await registerOnboarded(t.app, 'rp_b');

    const codeA = await getMyCode(t.app, a.token);
    const first = await confirmOk(t.app, b.token, codeA); // B=user_a, A=user_b
    const room1 = first.rooms[0]!;
    expect(room1.paired_date).toBe(DAY0);
    const room1Id = room1.id;

    // 12-16：双方各记一笔
    await addFood(t.app, a.token, '一碗牛肉面'); // 520
    await addFood(t.app, b.token, '饺子'); // 300
    const aDay0 = await pairedRoom(t.app, a.token);
    expect(aDay0.me).toMatchObject({ total_calories: 520, food_count: 1, has_records: true });
    expect(aDay0.rooms[0]!.other).toMatchObject({ total_calories: 300, food_count: 1, has_records: true });
    expect(pkRow(t.ctx, room1Id, DAY0)).toMatchObject({ user_a_total: 300, user_b_total: 520, updated_at: T0 });

    // 12-17：再记一笔；今日视图重算
    clock.advance(DAY); // → 12-17 10:00
    await addFood(t.app, a.token, '鸡蛋和牛奶'); // 280
    await addFood(t.app, b.token, '沙拉'); // 180
    const aDay1 = await pairedRoom(t.app, a.token);
    expect(aDay1.today).toBe(DAY1);
    expect(aDay1.me).toMatchObject({ total_calories: 280, food_count: 1 });
    expect(aDay1.rooms[0]!.other).toMatchObject({ total_calories: 180, food_count: 1 });
    expect(aDay1.rooms[0]!.updated_at).toBe(T1);
    expect(pkRow(t.ctx, room1Id, DAY1)).toMatchObject({
      user_a_total: 180,
      user_b_total: 280,
      user_a_count: 1,
      user_b_count: 1,
      updated_at: T1,
    });

    // 12-17 查看 12-16 历史：read_only，读 pk_days 快照（updated_at 保持 T0）
    const historyDay0 = await pairedRoom(t.app, a.token, DAY0);
    expect(historyDay0.date).toBe(DAY0);
    expect(historyDay0.read_only).toBe(true);
    expect(historyDay0.me).toMatchObject({ total_calories: 520, food_count: 1 });
    expect(historyDay0.rooms[0]!.other).toMatchObject({ total_calories: 300, food_count: 1 });
    expect(historyDay0.rooms[0]!.updated_at).toBe(T0);

    // 12-18：A 解绑 B → 双方都回到未配对；A 的连接码未被动过
    clock.advance(DAY); // → 12-18 10:00
    const unbind = await delRoomOk(t.app, a.token, room1Id);
    expect(unbind).toEqual({ room_id: room1Id, today: DAY2, remaining_rooms: 0 });

    const aUnpaired = await unpairedRoom(t.app, a.token);
    expect(aUnpaired.my_code).toBe(codeA);
    expect(aUnpaired.today).toBe(DAY2);
    const bUnpaired = await unpairedRoom(t.app, b.token);
    expect(bUnpaired.my_code).toMatch(CODE_RE);

    // 解绑后双方无活跃房间：忽略 date 返回旧未配对形状（旧房间的 12-16/12-17 历史不可见）
    for (const [who, session] of [
      ['A', a],
      ['B', b],
    ] as const) {
      for (const date of [DAY0, DAY1]) {
        const res = await getRoom(t.app, session.token, date);
        expect(res.statusCode, `${who} ${date}`).toBe(200);
        const body = res.json() as RoomShape;
        expect(body.paired, `${who} ${date}`).toBe(false);
        expect(Object.keys(body).sort(), `${who} ${date}`).toEqual([
          'my_code',
          'my_code_updated_at',
          'paired',
          'today',
        ]);
      }
    }

    // 同一对用户重新配对：新房间、新 id、新 paired_date=12-18
    const second = await confirmOk(t.app, b.token, codeA); // A 的码解绑后仍有效
    const room2 = second.rooms[0]!;
    expect(room2.id).not.toBe(room1Id);
    expect(room2.id).toMatch(UUID_RE);
    expect(room2.paired_date).toBe(DAY2);
    expect(room2.paired_at).toBe(T2);
    expect(room2.other.nickname).toBe('rp_a');
    expect(second.rooms).toHaveLength(1);
    expect(second.today).toBe(DAY2);

    // 新房间只从新 paired_date 起有效；旧历史（含旧房间 pk_days）不再可见/不复用
    for (const date of [DAY0, DAY1]) {
      const res = await getRoom(t.app, a.token, date);
      expect(res.statusCode, `A after re-pair ${date}`).toBe(400);
      expect(errOf(res).code).toBe('BEFORE_PAIRING');
    }
    const bAfter = await getRoom(t.app, b.token, DAY1);
    expect(bAfter.statusCode).toBe(400);
    expect(errOf(bAfter).code).toBe('BEFORE_PAIRING');

    const aToday = await pairedRoom(t.app, a.token);
    expect(aToday.rooms).toHaveLength(1);
    expect(aToday.rooms[0]!.id).toBe(room2.id);
    expect(aToday.rooms[0]!.paired_date).toBe(DAY2);

    // 旧房间数据保留在 DB（仅不再授权），新房间不复制旧历史
    expect(pkRow(t.ctx, room1Id, DAY0)).toMatchObject({ user_a_total: 300, user_b_total: 520, updated_at: T0 });
    expect(pkRow(t.ctx, room1Id, DAY1)).toMatchObject({ user_a_total: 180, user_b_total: 280, updated_at: T1 });
    expect(pkRow(t.ctx, room2.id, DAY0)).toBeUndefined();
    expect(pkRow(t.ctx, room2.id, DAY1)).toBeUndefined();
    expect(pkRow(t.ctx, room2.id, DAY2)).toMatchObject({ user_a_total: 0, user_b_total: 0 });
    expect(allRows(t.ctx.db, 'SELECT id FROM rooms WHERE unbound_at IS NULL')).toHaveLength(1);
    expect(allRows(t.ctx.db, 'SELECT id FROM rooms WHERE unbound_at IS NOT NULL')).toHaveLength(1);
  });

  it('DELETE /api/pairing/:roomId：只解绑指定饭搭子；remaining_rooms、未配对形状、非成员/已解绑/非法 id 的错误码', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'ub_a');
    const b = await registerOnboarded(t.app, 'ub_b');
    const c = await registerOnboarded(t.app, 'ub_c');
    const d = await registerOnboarded(t.app, 'ub_d');

    const codeA = await getMyCode(t.app, a.token);
    const codeB = await getMyCode(t.app, b.token);
    const codeC = await getMyCode(t.app, c.token);

    const roomAB = (await confirmOk(t.app, b.token, codeA)).rooms[0]!; // B=user_a, A=user_b
    const roomAC = (await confirmOk(t.app, c.token, codeA)).rooms[0]!; // C=user_a, A=user_b
    expect(roomAB.id).not.toBe(roomAC.id);

    // 食物：A 520；B 180；C 300
    await addFood(t.app, a.token, '一碗牛肉面');
    await addFood(t.app, b.token, '沙拉');
    await addFood(t.app, c.token, '饺子');

    // 非成员 D 解绑 A-B 房间 → 409 NOT_PAIRED
    const nonMember = await delRoom(t.app, d.token, roomAB.id);
    expect(nonMember.statusCode).toBe(409);
    expect(errOf(nonMember)).toEqual({ code: 'NOT_PAIRED', message: '当前没有配对' });

    // 非法 roomId → 400 VALIDATION_ERROR；合法 UUID 但不是自己的活跃房间 → 409 NOT_PAIRED
    for (const badId of ['not-a-uuid', '123', '123e4567-e89b-12d3-a456-42661417400']) {
      const res = await delRoom(t.app, a.token, badId);
      expect(res.statusCode, badId).toBe(400);
      expect(errOf(res).code, badId).toBe('VALIDATION_ERROR');
    }
    const missingRoom = await delRoom(t.app, a.token, '00000000-0000-4000-8000-000000000000');
    expect(missingRoom.statusCode).toBe(409);
    expect(errOf(missingRoom).code).toBe('NOT_PAIRED');

    // A 解绑 B：只影响 A-B 房间；A 仍与 C 配对
    const unbindAB = await delRoomOk(t.app, a.token, roomAB.id);
    expect(unbindAB).toEqual({ room_id: roomAB.id, today: DAY0, remaining_rooms: 1 });

    const aAfter = await pairedRoom(t.app, a.token);
    expect(aAfter.rooms).toHaveLength(1);
    expect(aAfter.rooms[0]!.id).toBe(roomAC.id);
    expect(aAfter.rooms[0]!.other).toMatchObject({ nickname: 'ub_c', total_calories: 300 });
    expect(aAfter.me).toMatchObject({ nickname: 'ub_a', total_calories: 520 });
    // 连接码不动
    expect(aAfter.my_code).toBe(codeA);
    expect(aAfter.my_code_updated_at).toBe(T0);

    // B 变未配对：返回未配对形状且 my_code 保持原码（未被动过）
    const bAfter = await unpairedRoom(t.app, b.token);
    expect(bAfter.paired).toBe(false);
    expect(bAfter.today).toBe(DAY0);
    expect(bAfter.my_code).toBe(codeB);
    expect(bAfter.my_code_updated_at).toBe(T0);
    expect(Object.keys(bAfter).sort()).toEqual(['my_code', 'my_code_updated_at', 'paired', 'today']);

    // B 再删已解绑房间 / 非成员删 A-C 房间 / D 删 A-C 房间 → 409 NOT_PAIRED
    for (const [label, session, roomId] of [
      ['B re-delete A-B', b, roomAB.id],
      ['B delete A-C', b, roomAC.id],
      ['D delete A-C', d, roomAC.id],
    ] as const) {
      const res = await delRoom(t.app, session.token, roomId);
      expect(res.statusCode, label).toBe(409);
      expect(errOf(res).code, label).toBe('NOT_PAIRED');
    }

    // B 解绑后：A 仍与 C 的 PK 数据不受影响；旧 A-B 房间 pk_days 仍保留
    expect(pkRow(t.ctx, roomAC.id, DAY0)).toMatchObject({ user_a_total: 300, user_b_total: 520 });
    expect(pkRow(t.ctx, roomAB.id, DAY0)).toMatchObject({ user_a_total: 180, user_b_total: 520 });

    // A 再解绑 C → 无活跃房间 → 未配对；A 码保持 codeA
    const unbindAC = await delRoomOk(t.app, a.token, roomAC.id);
    expect(unbindAC).toEqual({ room_id: roomAC.id, today: DAY0, remaining_rooms: 0 });
    const aUnpaired = await unpairedRoom(t.app, a.token);
    expect(aUnpaired.paired).toBe(false);
    expect(aUnpaired.my_code).toBe(codeA);
    expect(aUnpaired.my_code_updated_at).toBe(T0);
    // C 也变未配对，码保持 codeC
    const cUnpaired = await unpairedRoom(t.app, c.token);
    expect(cUnpaired.my_code).toBe(codeC);

    // C 再删已解绑房间 → NOT_PAIRED
    expect(errOf(await delRoom(t.app, c.token, roomAC.id)).code).toBe('NOT_PAIRED');

    // DB 状态：两个房间都标记 unbound（unbound_by=A），成员全部 active=0，连接码行仍在
    const dbRooms = allRows<{ id: string; unbound_at: string | null; unbound_by: string | null }>(
      t.ctx.db,
      'SELECT id, unbound_at, unbound_by FROM rooms ORDER BY id',
    );
    expect(dbRooms).toHaveLength(2);
    for (const row of dbRooms) {
      expect(row.unbound_at).toBe(T0);
      expect(row.unbound_by).toBe(a.userId);
    }
    expect(allRows(t.ctx.db, 'SELECT * FROM room_members WHERE active = 1')).toHaveLength(0);
    expect(allRows<{ user_id: string }>(t.ctx.db, 'SELECT user_id FROM pairing_codes ORDER BY user_id')).toHaveLength(3);
    for (const session of [a, b, c]) {
      expect(getRow<{ code: string }>(t.ctx.db, 'SELECT code FROM pairing_codes WHERE user_id = ?', session.userId)?.code).toBeTruthy();
    }
    // 解绑不影响双方食物/体重等数据
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(3);
  });
});

describe('房间日期语义：今天重算、历史只读快照、日期边界', () => {
  it('date < 最早 paired_date → BEFORE_PAIRING；今天实时重算；历史 read_only 且 pk_days 快照稳定不被改写', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'dt_a');
    const b = await registerOnboarded(t.app, 'dt_b');

    // A 确认 B 的码：A=user_a，B=user_b
    const codeB = await getMyCode(t.app, b.token);
    const paired = await confirmOk(t.app, a.token, codeB);
    const room = paired.rooms[0]!;
    expect(room.paired_date).toBe(DAY0);
    expect(room.paired_at).toBe(T0);

    // 12-16：A 520，B 300
    await addFood(t.app, a.token, '一碗牛肉面');
    await addFood(t.app, b.token, '饺子');
    const a0 = await pairedRoom(t.app, a.token);
    expect(a0.today).toBe(DAY0);
    expect(a0.date).toBe(DAY0);
    expect(a0.read_only).toBe(false);
    expect(a0.me).toMatchObject({ nickname: 'dt_a', total_calories: 520, food_count: 1, has_records: true });
    expect(a0.rooms[0]!.other).toMatchObject({ nickname: 'dt_b', total_calories: 300, food_count: 1, has_records: true });
    expect(a0.rooms[0]!.updated_at).toBe(T0);
    const pkDay0 = { user_a_total: 520, user_b_total: 300, user_a_count: 1, user_b_count: 1, updated_at: T0 };
    expect(pkRow(t.ctx, room.id, DAY0)).toMatchObject(pkDay0);
    expect(getRow(t.ctx.db, 'SELECT total_calories, food_count FROM daily_totals WHERE user_id = ? AND date = ?', a.userId, DAY0)).toEqual({
      total_calories: 520,
      food_count: 1,
    });

    // 12-17：A 280，B 180 → 今日视图重算并写 pk_days
    clock.advance(DAY);
    await addFood(t.app, a.token, '鸡蛋和牛奶'); // 280
    await addFood(t.app, b.token, '沙拉'); // 180
    const a1 = await pairedRoom(t.app, a.token);
    expect(a1.today).toBe(DAY1);
    expect(a1.me).toMatchObject({ total_calories: 280, food_count: 1 });
    expect(a1.rooms[0]!.other).toMatchObject({ total_calories: 180, food_count: 1 });
    expect(a1.rooms[0]!.updated_at).toBe(T1);
    const pkDay1 = { user_a_total: 280, user_b_total: 180, user_a_count: 1, user_b_count: 1, updated_at: T1 };
    expect(pkRow(t.ctx, room.id, DAY1)).toMatchObject(pkDay1);

    // 历史 12-16：只读；读已有 pk_days，不改写
    const h0 = await pairedRoom(t.app, a.token, DAY0);
    expect(h0.date).toBe(DAY0);
    expect(h0.read_only).toBe(true);
    expect(h0.me).toMatchObject({ total_calories: 520, food_count: 1 });
    expect(h0.rooms[0]!.other).toMatchObject({ total_calories: 300, food_count: 1 });
    expect(h0.rooms[0]!.updated_at).toBe(T0);
    expect(pkRow(t.ctx, room.id, DAY0)).toMatchObject(pkDay0);

    // 12-18：A 520，B 300 → 今日重算写 12-18；前两日历史仍稳定
    clock.advance(DAY);
    await addFood(t.app, a.token, '一碗牛肉面'); // 520
    await addFood(t.app, b.token, '饺子'); // 300
    const a2 = await pairedRoom(t.app, a.token);
    expect(a2.today).toBe(DAY2);
    expect(a2.me).toMatchObject({ total_calories: 520, food_count: 1 });
    expect(a2.rooms[0]!.other).toMatchObject({ total_calories: 300, food_count: 1 });
    expect(a2.rooms[0]!.updated_at).toBe(T2);
    expect(pkRow(t.ctx, room.id, DAY2)).toMatchObject({
      user_a_total: 520,
      user_b_total: 300,
      user_a_count: 1,
      user_b_count: 1,
      updated_at: T2,
    });
    // 历史 12-17：只读；updated_at 仍是 T1；pk_days 未被今日重算覆盖
    const h1 = await pairedRoom(t.app, a.token, DAY1);
    expect(h1.date).toBe(DAY1);
    expect(h1.read_only).toBe(true);
    expect(h1.today).toBe(DAY2);
    expect(h1.me).toMatchObject({ total_calories: 280, food_count: 1 });
    expect(h1.me.foods.map((f) => f.food_name)).toEqual(['鸡蛋配牛奶']);
    expect(h1.rooms[0]!.other).toMatchObject({ total_calories: 180, food_count: 1 });
    expect(h1.rooms[0]!.updated_at).toBe(T1);
    expect(pkRow(t.ctx, room.id, DAY1)).toMatchObject(pkDay1);
    // 历史 12-16 同样稳定
    const h0Again = await pairedRoom(t.app, a.token, DAY0);
    expect(h0Again.rooms[0]!.updated_at).toBe(T0);
    expect(h0Again.me).toMatchObject({ total_calories: 520, food_count: 1 });
    expect(pkRow(t.ctx, room.id, DAY0)).toMatchObject(pkDay0);

    // 模拟“配对后某天数据变更”：直接往昨天（12-17）插入一条食物，历史读取仍以已有 pk_days 快照为准（不重写）
    runSql(
      t.ctx.db,
      `INSERT INTO food_entries
         (id, user_id, date, food_name, calories_kcal, result_type, basis, raw_text, image_id, edited_by_user, client_request_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'ai_estimate', ?, NULL, NULL, 0, ?, ?, ?)`,
      crypto.randomUUID(),
      a.userId,
      DAY1,
      '历史补录',
      50,
      '测试用历史补录',
      crypto.randomUUID(),
      T2,
      T2,
    );
    const h1After = await pairedRoom(t.app, a.token, DAY1);
    expect(h1After.read_only).toBe(true);
    expect(h1After.rooms[0]!.updated_at).toBe(T1);
    expect(pkRow(t.ctx, room.id, DAY1)).toMatchObject(pkDay1);
    // 今天的 pk_days / daily_totals 不受历史读取影响
    expect(pkRow(t.ctx, room.id, DAY2)).toMatchObject({ user_a_total: 520, user_b_total: 300, updated_at: T2 });

    // daily_totals：每天独立；12-17 的物化值由 12-17 当天写入，不随后续日期变化
    expect(
      getRow(t.ctx.db, 'SELECT total_calories, food_count FROM daily_totals WHERE user_id = ? AND date = ?', a.userId, DAY1),
    ).toEqual({ total_calories: 280, food_count: 1 });
    expect(
      getRow(t.ctx.db, 'SELECT total_calories, food_count FROM daily_totals WHERE user_id = ? AND date = ?', b.userId, DAY1),
    ).toEqual({ total_calories: 180, food_count: 1 });
    expect(
      getRow(t.ctx.db, 'SELECT total_calories, food_count FROM daily_totals WHERE user_id = ? AND date = ?', a.userId, DAY2),
    ).toEqual({ total_calories: 520, food_count: 1 });

    // 日期边界：未来 → 400 FUTURE_DATE；非法 → 400 VALIDATION_ERROR；早于配对日 → 400 BEFORE_PAIRING
    const future = await getRoom(t.app, a.token, '2026-12-19');
    expect(future.statusCode).toBe(400);
    expect(errOf(future).code).toBe('FUTURE_DATE');
    expect(errOf(future).message).toBe('不能查看未来的日期');
    for (const badDate of ['not-a-date', '2026-13-01', '2026-02-30', '2026-12-1', '']) {
      const res = await getRoom(t.app, a.token, badDate);
      expect(res.statusCode, badDate).toBe(400);
      expect(errOf(res).code, badDate).toBe('VALIDATION_ERROR');
    }
    const before = await getRoom(t.app, a.token, '2026-12-15');
    expect(before.statusCode).toBe(400);
    expect(errOf(before)).toEqual({ code: 'BEFORE_PAIRING', message: '配对前的日期没有共同 PK' });
    // 配对日当天本身可读（12-16 为最早 paired_date）
    expect((await pairedRoom(t.app, a.token, DAY0)).read_only).toBe(true);
  });

  it('多房间不同配对日：date 只返回 paired_date <= date 的房间；仅当早于所有活跃房间最早 paired_date 才 BEFORE_PAIRING', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'mx_a');
    const b = await registerOnboarded(t.app, 'mx_b');
    const c = await registerOnboarded(t.app, 'mx_c');
    const codeB = await getMyCode(t.app, b.token);
    const codeC = await getMyCode(t.app, c.token);

    // 12-16：A 与 B 配对（paired_date=12-16）；A 520，B 300
    const roomAB = (await confirmOk(t.app, a.token, codeB)).rooms[0]!;
    expect(roomAB.paired_date).toBe(DAY0);
    await addFood(t.app, a.token, '一碗牛肉面'); // A 520
    await addFood(t.app, b.token, '饺子'); // B 300

    // 12-17：A 280，B 180
    clock.advance(DAY);
    await addFood(t.app, a.token, '鸡蛋和牛奶'); // A 280
    await addFood(t.app, b.token, '沙拉'); // B 180

    // 12-18：A 520，B 300；A 再与 C 配对（paired_date=12-18）；C 180
    clock.advance(DAY);
    await addFood(t.app, a.token, '一碗牛肉面'); // A 520
    await addFood(t.app, b.token, '饺子'); // B 300
    const acConfirm = await confirmOk(t.app, a.token, codeC);
    expect(acConfirm.rooms).toHaveLength(2);
    const roomAC = acConfirm.rooms.find((r) => r.other.nickname === 'mx_c')!;
    expect(roomAC.paired_date).toBe(DAY2);
    await addFood(t.app, c.token, '沙拉'); // C 180

    // 12-18 今日：A 看到两个房间（B、C），按 paired_at 排序
    const today = await pairedRoom(t.app, a.token);
    expect(today.rooms).toHaveLength(2);
    expect(today.rooms.map((r) => r.other.nickname)).toEqual(['mx_b', 'mx_c']);
    expect(today.me).toMatchObject({ total_calories: 520, food_count: 1 });
    expect(today.rooms[0]!.other).toMatchObject({ nickname: 'mx_b', total_calories: 300 });
    expect(today.rooms[1]!.other).toMatchObject({ nickname: 'mx_c', total_calories: 180 });

    // 12-17：只返回覆盖该日期的房间（roomAB 配对 12-16；roomAC 配对 12-18 不覆盖）→ 不是 BEFORE_PAIRING
    const h17 = await pairedRoom(t.app, a.token, DAY1);
    expect(h17.date).toBe(DAY1);
    expect(h17.read_only).toBe(true);
    expect(h17.rooms).toHaveLength(1);
    expect(h17.rooms[0]!.id).toBe(roomAB.id);
    expect(h17.rooms[0]!.other).toMatchObject({ nickname: 'mx_b', total_calories: 180 });
    expect(h17.me).toMatchObject({ total_calories: 280, food_count: 1 });
    expect(h17.rooms[0]!.updated_at).toBe(T1);
    // 新房间不复制旧历史：12-17 只有 roomAB 的 pk_days
    expect(pkRow(t.ctx, roomAB.id, DAY1)).toMatchObject({ user_a_total: 280, user_b_total: 180, updated_at: T1 });
    expect(pkRow(t.ctx, roomAC.id, DAY1)).toBeUndefined();

    // 12-16：仍只有 roomAB（roomAC 配对日为 12-18）
    const h16 = await pairedRoom(t.app, a.token, DAY0);
    expect(h16.rooms.map((r) => r.id)).toEqual([roomAB.id]);
    expect(h16.me).toMatchObject({ total_calories: 520, food_count: 1 });
    expect(h16.rooms[0]!.other).toMatchObject({ total_calories: 300, food_count: 1 });
    expect(h16.rooms[0]!.updated_at).toBe(T0);

    // 12-15：早于所有活跃房间中最早的 paired_date（12-16）→ BEFORE_PAIRING
    const tooEarly = await getRoom(t.app, a.token, '2026-12-15');
    expect(tooEarly.statusCode).toBe(400);
    expect(errOf(tooEarly).code).toBe('BEFORE_PAIRING');

    // C 只有 12-18 配对的房间：12-16/12-17 均 BEFORE_PAIRING（A 的另一个房间覆盖 12-17 也不算 C 的）
    for (const date of [DAY0, DAY1]) {
      const res = await getRoom(t.app, c.token, date);
      expect(res.statusCode, `C ${date}`).toBe(400);
      expect(errOf(res).code, `C ${date}`).toBe('BEFORE_PAIRING');
    }
    const cToday = await pairedRoom(t.app, c.token);
    expect(cToday.rooms.map((r) => r.id)).toEqual([roomAC.id]);
    expect(cToday.rooms[0]!.other).toMatchObject({ nickname: 'mx_a', total_calories: 520 });
  });
});

describe('媒体读取：多房间授权', () => {
  it('thumb 按“调用方与图片 owner 的某个活跃房间 + food.date >= 该房间 paired_date”授权；display 仅本人；解绑立即失效', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'md_a');
    const b = await registerOnboarded(t.app, 'md_b');
    const c = await registerOnboarded(t.app, 'md_c');
    const d = await registerOnboarded(t.app, 'md_d');

    // 12-16（配对前）：A 上传一张图 img1（food.date=12-16）
    const img1 = await addPhoto(t.app, a.token);
    expect(getRow<{ date: string }>(t.ctx.db, 'SELECT date FROM food_entries WHERE id = ?', img1.foodId)?.date).toBe(DAY0);

    // 12-17：A 与 B 配对（A 确认 B 的码；A=user_a，B=user_b），paired_date=12-17
    clock.advance(DAY);
    const codeB = await getMyCode(t.app, b.token);
    const roomAB = (await confirmOk(t.app, a.token, codeB)).rooms[0]!;
    expect(roomAB.paired_date).toBe(DAY1);

    // A 配对前的旧图（12-16 < 12-17）对 B 不可见
    await expectMedia('B→A img1(旧图)', t.app, b.token, img1.imageId, 'thumb', 404);

    // A 在 12-17 上传 img2（food.date=12-17 >= paired_date=12-17）：B 可读 thumb，不可读 display
    const img2 = await addPhoto(t.app, a.token);
    await expectMedia('B→A img2', t.app, b.token, img2.imageId, 'thumb', 200);
    await expectMedia('B→A img2', t.app, b.token, img2.imageId, 'display', 404);
    await expectMedia('A 自己 img2', t.app, a.token, img2.imageId, 'display', 200);
    await expectMedia('A 自己 img2', t.app, a.token, img2.imageId, 'thumb', 200);
    // 未与 A 配对的 C 不可读
    await expectMedia('C→A img2(未配对)', t.app, c.token, img2.imageId, 'thumb', 404);
    await expectMedia('D→A img2(未配对)', t.app, d.token, img2.imageId, 'thumb', 404);

    // 12-18：A 与 C 配对，paired_date=12-18；A 当天上传 img3
    clock.advance(DAY);
    const codeC = await getMyCode(t.app, c.token);
    // 此时 A 已有 A-B 房间；confirm 返回 A 的全部房间，取与 C 的新房间
    const acConfirm = await confirmOk(t.app, a.token, codeC);
    expect(acConfirm.rooms).toHaveLength(2);
    const roomAC = acConfirm.rooms.find((r) => r.other.nickname === 'md_c')!;
    expect(roomAC.paired_date).toBe(DAY2);
    const img3 = await addPhoto(t.app, a.token); // food.date=12-18

    // B（roomAB paired 12-17）与 C（roomAC paired 12-18）均可读 img3 thumb；未配对的 D 不可读
    await expectMedia('B→A img3', t.app, b.token, img3.imageId, 'thumb', 200);
    await expectMedia('C→A img3', t.app, c.token, img3.imageId, 'thumb', 200);
    await expectMedia('D→A img3(未配对)', t.app, d.token, img3.imageId, 'thumb', 404);
    await expectMedia('D→A img3(未配对)', t.app, d.token, img3.imageId, 'display', 404);
    // display 仅本人可读
    await expectMedia('B→A img3', t.app, b.token, img3.imageId, 'display', 404);
    await expectMedia('C→A img3', t.app, c.token, img3.imageId, 'display', 404);
    await expectMedia('A 自己 img3', t.app, a.token, img3.imageId, 'display', 200);
    await expectMedia('A 自己 img3', t.app, a.token, img3.imageId, 'thumb', 200);

    // 每个房间独立按自己的 paired_date 判断：
    //  - B 仍可读 img2（12-17 >= roomAB.paired_date 12-17）；
    //  - C 不可读 img2（12-17 < roomAC.paired_date 12-18）；
    //  - B 仍不可读 img1（12-16 < 12-17）。
    await expectMedia('B→A img2(仍可)', t.app, b.token, img2.imageId, 'thumb', 200);
    await expectMedia('C→A img2(早于 C 配对日)', t.app, c.token, img2.imageId, 'thumb', 404);
    await expectMedia('B→A img1(配对前旧图)', t.app, b.token, img1.imageId, 'thumb', 404);

    // 图片 owner 必须是该房间的“对方”：B 上传 imgB；A 作为 B 的饭搭子可读 thumb，C/D 不可读
    const imgB = await addPhoto(t.app, b.token);
    await expectMedia('A→B imgB', t.app, a.token, imgB.imageId, 'thumb', 200);
    await expectMedia('A→B imgB', t.app, a.token, imgB.imageId, 'display', 404);
    await expectMedia('B 自己 imgB', t.app, b.token, imgB.imageId, 'display', 200);
    await expectMedia('C→B imgB(非饭搭子)', t.app, c.token, imgB.imageId, 'thumb', 404);
    await expectMedia('D→B imgB(非饭搭子)', t.app, d.token, imgB.imageId, 'thumb', 404);

    // A 解绑 B：B 立即失去对 A 图片的访问（A-C 房间仍在 → C 仍可读 A 的 thumb）
    const unbindAB = await delRoomOk(t.app, a.token, roomAB.id);
    expect(unbindAB.remaining_rooms).toBe(1);
    await expectMedia('B→A img3(解绑后)', t.app, b.token, img3.imageId, 'thumb', 404);
    await expectMedia('B→A img2(解绑后)', t.app, b.token, img2.imageId, 'thumb', 404);
    await expectMedia('B 自己 imgB(解绑后)', t.app, b.token, imgB.imageId, 'display', 200);
    await expectMedia('C→A img3(A-C 仍配对)', t.app, c.token, img3.imageId, 'thumb', 200);
    await expectMedia('A→B imgB(解绑后)', t.app, a.token, imgB.imageId, 'thumb', 404);
    await expectMedia('A 自己 img3(解绑后)', t.app, a.token, img3.imageId, 'display', 200);

    // A 再解绑 C：C 也立即失去访问
    const unbindAC = await delRoomOk(t.app, a.token, roomAC.id);
    expect(unbindAC.remaining_rooms).toBe(0);
    await expectMedia('C→A img3(解绑后)', t.app, c.token, img3.imageId, 'thumb', 404);
    await expectMedia('C→A img2(解绑后)', t.app, c.token, img2.imageId, 'thumb', 404);
    await expectMedia('A 自己 img3(全部解绑后)', t.app, a.token, img3.imageId, 'display', 200);
  });
});

describe('旧流程回归、参数校验与限流', () => {
  it('未配对用户 preview/confirm 正常；确认后返回 paired:true 完整新形状；旧 DELETE /api/pairing 已移除；未配对忽略 date', async () => {
    const clock = createClock(T0);
    const t = await newApp({ now: clock.now, config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'rg_a');
    const b = await registerOnboarded(t.app, 'rg_b');
    const c = await registerOnboarded(t.app, 'rg_c');

    // 未配对：忽略 date（非法/未来都不报错），懒生成 my_code
    const aNoDate = await unpairedRoom(t.app, a.token, 'not-a-date');
    expect(aNoDate).toEqual({ paired: false, today: DAY0, my_code: aNoDate.my_code, my_code_updated_at: T0 });
    const aFutureDate = await unpairedRoom(t.app, a.token, '2030-01-01');
    expect(aFutureDate.my_code).toBe(aNoDate.my_code);
    const codeA = aNoDate.my_code;

    // 无效输入
    const invalidCode = unusedCode(t.ctx);
    expect(errOf(await preview(t.app, a.token, 'abc')).code).toBe('CODE_INVALID');
    expect(errOf(await preview(t.app, a.token, invalidCode)).code).toBe('CODE_INVALID');
    expect(errOf(await confirm(t.app, a.token, invalidCode)).code).toBe('CODE_INVALID');
    expect(errOf(await preview(t.app, a.token, '')).code).toBe('CODE_INVALID');

    // B 预览（小写+空格容错）→ 200 {partner}；确认 → 201 完整 PairedRoom
    const previewRes = await preview(t.app, b.token, ` ${codeA.toLowerCase()} `);
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json()).toEqual({ partner: { nickname: 'rg_a', avatar_key: avatarOf(t.ctx, a) } });

    const confirmRes = await confirm(t.app, b.token, codeA);
    expect(confirmRes.statusCode).toBe(201);
    const confirmed = confirmRes.json() as PairedRoomShape;
    expect(Object.keys(confirmed).sort()).toEqual([
      'date',
      'me',
      'my_code',
      'my_code_updated_at',
      'paired',
      'read_only',
      'rooms',
      'today',
    ]);
    expect(Object.keys(confirmed.me).sort()).toEqual([
      'avatar_key',
      'food_count',
      'foods',
      'has_records',
      'nickname',
      'total_calories',
    ]);
    expect(confirmed).toMatchObject({
      paired: true,
      today: DAY0,
      date: DAY0,
      read_only: false,
      me: { nickname: 'rg_b', avatar_key: avatarOf(t.ctx, b), total_calories: 0, food_count: 0, has_records: false, foods: [] },
    });
    expect(confirmed.my_code).toMatch(CODE_RE);
    expect(confirmed.my_code_updated_at).toBe(T0);
    expect(confirmed.rooms).toHaveLength(1);
    const room = confirmed.rooms[0]!;
    expect(room.id).toMatch(UUID_RE);
    expect(room).toMatchObject({ paired_date: DAY0, paired_at: T0, updated_at: T0 });
    expect(room.other).toMatchObject({
      nickname: 'rg_a',
      avatar_key: avatarOf(t.ctx, a),
      total_calories: 0,
      food_count: 0,
      has_records: false,
      foods: [],
    });

    // 配对的双方码都保持有效：A 的码 === codeA，B 的码 === confirm 返回的 my_code
    expect((await pairedRoom(t.app, a.token)).my_code).toBe(codeA);
    expect((await pairedRoom(t.app, b.token)).my_code).toBe(confirmed.my_code);

    // 已配对后日期校验
    const future = await getRoom(t.app, a.token, '2026-12-17');
    expect(future.statusCode).toBe(400);
    expect(errOf(future).code).toBe('FUTURE_DATE');
    for (const badDate of ['not-a-date', '2026-02-30', '']) {
      const res = await getRoom(t.app, a.token, badDate);
      expect(res.statusCode, badDate).toBe(400);
      expect(errOf(res).code, badDate).toBe('VALIDATION_ERROR');
    }
    const before = await getRoom(t.app, a.token, '2026-12-15');
    expect(before.statusCode).toBe(400);
    expect(errOf(before).code).toBe('BEFORE_PAIRING');

    // 旧的无参 DELETE /api/pairing 已移除 → 404 NOT_FOUND（不再支持）
    const oldUnbind = await t.app.inject({ method: 'DELETE', url: '/api/pairing', headers: authed(a.token) });
    expect(oldUnbind.statusCode).toBe(404);
    expect(errOf(oldUnbind).code).toBe('NOT_FOUND');

    // 已有饭搭子的调用方仍可预览他人码；目标已有饭搭子也允许预览
    const codeC = await getMyCode(t.app, c.token);
    expect((await preview(t.app, b.token, codeC)).statusCode).toBe(200); // 调用方 B 已有饭搭子
    expect((await preview(t.app, c.token, codeA)).statusCode).toBe(200); // 目标 A 已有饭搭子
  });

  it('配对接口限流沿用现有：preview / confirm / refresh 超限 → 429 RATE_LIMITED + Retry-After', async () => {
    const clock = createClock(T0);
    const t = await newApp({
      now: clock.now,
      config: { rateLimitPairPreview: 2, rateLimitPairConfirm: 1, rateLimitPairRefresh: 1 },
    });
    const a = await registerOnboarded(t.app, 'rl_a');
    await registerOnboarded(t.app, 'rl_b');
    const invalidCode = unusedCode(t.ctx);

    // preview：2 次/窗口（失败的校验也计数）→ 第 3 次 429
    expect((await preview(t.app, a.token, invalidCode)).statusCode).toBe(400);
    expect((await preview(t.app, a.token, invalidCode)).statusCode).toBe(400);
    const previewLimited = await preview(t.app, a.token, invalidCode);
    expect(previewLimited.statusCode).toBe(429);
    expect(errOf(previewLimited)).toEqual({ code: 'RATE_LIMITED', message: '操作太频繁，请稍后再试' });
    expect(Number(previewLimited.headers['retry-after'])).toBeGreaterThan(0);

    // confirm：1 次/窗口 → 第 2 次 429
    expect((await confirm(t.app, a.token, invalidCode)).statusCode).toBe(400);
    const confirmLimited = await confirm(t.app, a.token, invalidCode);
    expect(confirmLimited.statusCode).toBe(429);
    expect(errOf(confirmLimited).code).toBe('RATE_LIMITED');

    // refresh：1 次/窗口 → 第 2 次 429
    const refreshOk = await refresh(t.app, a.token);
    expect(refreshOk.statusCode).toBe(200);
    const refreshLimited = await refresh(t.app, a.token);
    expect(refreshLimited.statusCode).toBe(429);
    expect(errOf(refreshLimited).code).toBe('RATE_LIMITED');
    // 限流按用户隔离：另一个用户不受 A 的 preview 限额影响
    const b = await registerOnboarded(t.app, 'rl_c');
    expect((await preview(t.app, b.token, invalidCode)).statusCode).toBe(400);
  });
});

describe('迁移 002：多饭搭子约束', () => {
  it('旧“一人一活跃房间”唯一索引已删除；同一对用户活跃房间由方向无关的部分唯一索引约束；解绑后可重建', async () => {
    const t = await newApp({ config: PAIR_LIMITS_OFF });
    const a = await registerOnboarded(t.app, 'ix_a');
    const b = await registerOnboarded(t.app, 'ix_b');
    const c = await registerOnboarded(t.app, 'ix_c');

    const indexes = allRows<{ name: string }>(
      t.ctx.db,
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('rooms', 'room_members')",
    ).map((row) => row.name);
    expect(indexes).not.toContain('idx_room_members_one_active');
    expect(indexes).toContain('idx_rooms_active_pair');

    const insertRoom = (id: string, userA: string, userB: string) =>
      runSql(
        t.ctx.db,
        `INSERT INTO rooms (id, user_a_id, user_b_id, paired_date, paired_at, unbound_at, unbound_by, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`,
        id,
        userA,
        userB,
        DAY0,
        T0,
        T0,
      );

    // 一人可同时在多个活跃房间（旧索引已删除）：A-B 与 A-C 同时活跃
    const roomAB = crypto.randomUUID();
    const roomAC = crypto.randomUUID();
    insertRoom(roomAB, a.userId, b.userId);
    insertRoom(roomAC, a.userId, c.userId);
    runSql(t.ctx.db, "INSERT INTO room_members (room_id, user_id, role, active) VALUES (?, ?, 'a', 1)", roomAB, a.userId);
    runSql(t.ctx.db, "INSERT INTO room_members (room_id, user_id, role, active) VALUES (?, ?, 'b', 1)", roomAB, b.userId);
    runSql(t.ctx.db, "INSERT INTO room_members (room_id, user_id, role, active) VALUES (?, ?, 'a', 1)", roomAC, a.userId);
    runSql(t.ctx.db, "INSERT INTO room_members (room_id, user_id, role, active) VALUES (?, ?, 'b', 1)", roomAC, c.userId);
    expect(
      allRows(t.ctx.db, 'SELECT * FROM room_members WHERE user_id = ? AND active = 1', a.userId),
    ).toHaveLength(2);

    // 同一对用户第二个活跃房间被拒（方向无关：A-B 活跃时再插 B-A 也冲突）
    let caught: unknown;
    try {
      insertRoom(crypto.randomUUID(), b.userId, a.userId);
    } catch (error) {
      caught = error;
    }
    expect(isUniqueConstraintError(caught)).toBe(true);
    expect(allRows(t.ctx.db, 'SELECT id FROM rooms WHERE unbound_at IS NULL')).toHaveLength(2);

    // 解绑（unbound_at 非空）后，同一对用户可以重新配对（新房间）
    runSql(t.ctx.db, 'UPDATE rooms SET unbound_at = ?, unbound_by = ? WHERE id = ?', T0, a.userId, roomAB);
    const roomAB2 = crypto.randomUUID();
    expect(() => insertRoom(roomAB2, b.userId, a.userId)).not.toThrow();
    expect(allRows(t.ctx.db, 'SELECT id FROM rooms WHERE unbound_at IS NULL')).toHaveLength(2);

    // 再次形成同一对用户的第二个活跃房间仍被拒
    let caughtAgain: unknown;
    try {
      insertRoom(crypto.randomUUID(), a.userId, b.userId);
    } catch (error) {
      caughtAgain = error;
    }
    expect(isUniqueConstraintError(caughtAgain)).toBe(true);
  });
});
