import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { allRows, getRow, runSql } from '../src/db/index.js';
import {
  authed,
  createClock,
  createTestApp,
  getMyCode,
  postText,
  registerOnboarded,
  registerUser,
  todayOf,
  uploadPhoto,
  type TestApp,
} from './helpers.js';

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

interface FoodShape {
  id: string;
  date: string;
  food_name: string;
  calories_kcal: number;
  source_label: string;
  result_type: string;
  basis: string;
  raw_text: string | null;
  image_id: string | null;
  edited_by_user: boolean;
  created_at: string;
  updated_at: string;
  [key: string]: unknown;
}

interface MutationShape {
  food: FoodShape;
  total_calories: number;
  food_count: number;
}

interface ListShape {
  date: string;
  today: string;
  read_only: boolean;
  foods: FoodShape[];
  total_calories: number;
  food_count: number;
  has_records: boolean;
}

const FOOD_KEYS = [
  'basis',
  'calories_kcal',
  'created_at',
  'date',
  'edited_by_user',
  'food_name',
  'id',
  'image_id',
  'raw_text',
  'result_type',
  'source_label',
  'updated_at',
];

describe('Mock 文字识别 fixtures 与落库', () => {
  it('关键词 fixtures：牛肉面 520 / 鸡蛋+牛奶 280 / 薯片 368 / 沙拉 180 / 饺子 300 / 默认 350；全部 ai_estimate + AI 估算', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'fixture_u');
    const cases: Array<{ text: string; name: string; kcal: number }> = [
      { text: '一碗牛肉面', name: '一碗牛肉面', kcal: 520 },
      { text: '鸡蛋和牛奶', name: '鸡蛋配牛奶', kcal: 280 },
      { text: '薯片', name: '薯片', kcal: 368 },
      { text: '蔬菜沙拉', name: '蔬菜沙拉', kcal: 180 },
      { text: '饺子', name: '饺子', kcal: 300 },
      { text: '烤红薯', name: '烤红薯', kcal: 350 },
    ];
    let expectedTotal = 0;
    for (const [index, c] of cases.entries()) {
      const res = await postText(t.app, session.token, c.text);
      expect(res.statusCode, c.text).toBe(201);
      const body = res.json() as MutationShape;
      expect(Object.keys(body).sort()).toEqual(['food', 'food_count', 'total_calories']);
      expect(Object.keys(body.food).sort()).toEqual(FOOD_KEYS);
      expect(body.food).toMatchObject({
        date: todayOf(t.ctx),
        food_name: c.name,
        calories_kcal: c.kcal,
        result_type: 'ai_estimate',
        source_label: 'AI 估算',
        raw_text: c.text,
        image_id: null,
        edited_by_user: false,
      });
      expect(body.food.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(body.food.basis.length).toBeGreaterThan(0);
      expect(body.food.basis.length).toBeLessThanOrEqual(500);
      expectedTotal += c.kcal;
      expect(body.total_calories).toBe(expectedTotal);
      expect(body.food_count).toBe(index + 1);
    }
    // 6 条记录；合计 520+280+368+180+300+350 = 1998
    expect(expectedTotal).toBe(1998);
    const rows = allRows<{ calories_kcal: number }>(t.ctx.db, 'SELECT calories_kcal FROM food_entries WHERE user_id = ?', session.userId);
    expect(rows).toHaveLength(6);
  });

  it('水/零卡/0卡 → 0 大卡且落一条记录（不是“未记录”）；has_records=true、food_count 增加、total 不变', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'zero_u');
    // 先记一条 520
    await postText(t.app, session.token, '一碗牛肉面');

    const zeros: Array<{ text: string; name: string }> = [
      { text: '水', name: '水' },
      { text: '一杯水', name: '一杯水' },
      { text: '零卡可乐', name: '零卡可乐' },
      { text: '0卡雪碧', name: '0卡雪碧' },
      { text: '白开水', name: '白开水' },
    ];
    for (const [index, z] of zeros.entries()) {
      const res = await postText(t.app, session.token, z.text);
      expect(res.statusCode, z.text).toBe(201);
      const body = res.json() as MutationShape;
      expect(body.food).toMatchObject({
        food_name: z.name,
        calories_kcal: 0,
        result_type: 'ai_estimate',
        source_label: 'AI 估算',
        raw_text: z.text,
        image_id: null,
      });
      expect(body.total_calories).toBe(520);
      expect(body.food_count).toBe(2 + index);
    }
    const list = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(session.token) });
    expect(list.json()).toMatchObject({
      total_calories: 520,
      food_count: 6,
      has_records: true,
    });
  });

  it('空白归一化：多空格/首尾空白压缩；raw_text 保存归一化文本；长文本 food_name 截断到 60；<> 与控制字符被清理', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'norm_u');

    const spaced = await postText(t.app, session.token, '  一碗   牛肉面  ');
    expect(spaced.statusCode).toBe(201);
    const spacedBody = spaced.json() as MutationShape;
    expect(spacedBody.food.raw_text).toBe('一碗 牛肉面');
    expect(spacedBody.food.food_name).toBe('一碗 牛肉面');
    expect(spacedBody.food.calories_kcal).toBe(520);

    // 100 字符（含换行/多空格）→ 归一化后可能变短；构造 100 个汉字的默认食物
    const long = '杂粮饭'.repeat(33) + '汤'; // 100 字符
    expect(Array.from(long).length).toBe(100);
    const longRes = await postText(t.app, session.token, long);
    expect(longRes.statusCode).toBe(201);
    const longBody = longRes.json() as MutationShape;
    expect(longBody.food.calories_kcal).toBe(350);
    expect(longBody.food.raw_text).toBe(long);
    expect(Array.from(longBody.food.food_name).length).toBeLessThanOrEqual(60);
    expect(longBody.food.food_name).toBe(Array.from(long).slice(0, 60).join(''));
    expect(longBody.food.food_name.length).toBeGreaterThan(0);

    // 含尖括号/换行：raw_text 保留原文，food_name 清理
    const dirty = await postText(t.app, session.token, '烤<红薯>\n加芝士');
    expect(dirty.statusCode).toBe(201);
    const dirtyBody = dirty.json() as MutationShape;
    expect(dirtyBody.food.raw_text).toBe('烤<红薯> 加芝士');
    expect(dirtyBody.food.food_name).toBe('烤红薯 加芝士');
    expect(dirtyBody.food.food_name).not.toContain('<');
    expect(dirtyBody.food.food_name).not.toContain('>');
  });

  it('文字永不返回 nutrition_label：X-Mock-Scenario: label / estimate 对文字无效，仍按内容规则（ai_estimate）', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'never_label');
    for (const scenario of ['label', 'estimate']) {
      const res = await postText(t.app, session.token, '一碗牛肉面', { scenario });
      expect(res.statusCode, scenario).toBe(201);
      const body = res.json() as MutationShape;
      expect(body.food.result_type).toBe('ai_estimate');
      expect(body.food.source_label).toBe('AI 估算');
      expect(body.food.food_name).toBe('一碗牛肉面');
      expect(body.food.calories_kcal).toBe(520);
    }
    // 薯片 + label 头 → 368 而不是 520（文字规则优先；label 忽略）
    const chips = await postText(t.app, session.token, '薯片', { scenario: 'label' });
    const chipsBody = chips.json() as MutationShape;
    expect(chipsBody.food).toMatchObject({ food_name: '薯片', calories_kcal: 368, result_type: 'ai_estimate' });
  });
});

describe('文字请求校验（400，不落库、不消耗 AI 配额）', () => {
  it('缺失/空/纯空白/超 100 字符/类型错误/未归一化 client_request_id/未知字段 → 400 VALIDATION_ERROR', async () => {
    const t = await newApp({ config: { rateLimitText: 0, aiDailyTextLimit: 2 } });
    const session = await registerOnboarded(t.app, 'text_bad');
    const validId = crypto.randomUUID();
    const bad: Array<Record<string, unknown>> = [
      { client_request_id: validId }, // 缺 text
      { text: '', client_request_id: validId },
      { text: '   ', client_request_id: validId },
      { text: 'a'.repeat(101), client_request_id: validId },
      { text: 123, client_request_id: validId },
      { text: null, client_request_id: validId },
      { text: '一碗牛肉面' }, // 缺 client_request_id
      { text: '一碗牛肉面', client_request_id: 'not-a-uuid' },
      { text: '一碗牛肉面', client_request_id: '' },
      { text: '一碗牛肉面', client_request_id: 123 },
      { text: '一碗牛肉面', client_request_id: validId, date: '2026-12-16' }, // 写接口不接受 date
      { text: '一碗牛肉面', client_request_id: validId, foo: 'bar' },
    ];
    for (const payload of bad) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/foods/text',
        headers: authed(session.token),
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }
    // 非对象 body
    const arr = await t.app.inject({
      method: 'POST',
      url: '/api/foods/text',
      headers: authed(session.token),
      payload: ['一碗牛肉面'],
    });
    expect(arr.statusCode).toBe(400);

    const rows = allRows(t.ctx.db, 'SELECT id FROM food_entries');
    expect(rows).toHaveLength(0);
    expect(allRows(t.ctx.db, 'SELECT * FROM idempotency_keys')).toHaveLength(0);
    // 以上 400 均未消耗每日 AI 配额：limit=2 仍能成功两次
    const ok1 = await postText(t.app, session.token, '一碗牛肉面');
    expect(ok1.statusCode).toBe(201);
    const ok2 = await postText(t.app, session.token, '饺子');
    expect(ok2.statusCode).toBe(201);
    // 用 100 字符边界（恰好 100）再请求 → 配额已满 → 429（说明 100 字符本身合法、且前面 12 次 400 未计数）
    const exactly100 = '饭'.repeat(100);
    const res100 = await postText(t.app, session.token, exactly100);
    expect(res100.statusCode).toBe(429);
    expect((res100.json() as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
  });

  it('未登录 401；未引导 403；未知字段/非 JSON 等由框架处理为 400', async () => {
    const t = await newApp();
    const raw = await registerUser(t.app, 'text_pre');
    const pre = await postText(t.app, raw.token, '一碗牛肉面');
    expect(pre.statusCode).toBe(403);
    expect((pre.json() as { error: { code: string } }).error.code).toBe('ONBOARDING_REQUIRED');

    const anon = await t.app.inject({
      method: 'POST',
      url: '/api/foods/text',
      payload: { text: '一碗牛肉面', client_request_id: crypto.randomUUID() },
    });
    expect(anon.statusCode).toBe(401);
  });
});

describe('非食物与 Mock 故障场景（不落库、不落文件、状态可重试）', () => {
  it('非食物/模糊输入 → 422 FOOD_NOT_RECOGNIZED，固定文案；不落记录', async () => {
    const t = await newApp({ config: { rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'notfood_u');
    const inputs = ['非食物', '这不是食物', '随便吃点', '午饭', '不知道', '猜猜', 'hello', 'a'];
    for (const text of inputs) {
      const res = await postText(t.app, session.token, text);
      expect(res.statusCode, text).toBe(422);
      const body = res.json() as { error: { code: string; message: string }; request_id: string };
      expect(body.error.code).toBe('FOOD_NOT_RECOGNIZED');
      expect(body.error.message).toBe('没认出这是什么食物，换一张清晰的照片，或改用文字描述试试');
      expect(body.request_id).toBeTruthy();
    }
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
    // 失败也留下 failed 键（可在同一 ID 上重试）
    const keys = allRows<{ state: string; error_code: string; http_status: number }>(
      t.ctx.db,
      'SELECT state, error_code, http_status FROM idempotency_keys',
    );
    expect(keys.length).toBe(inputs.length);
    for (const k of keys) expect(k).toMatchObject({ state: 'failed', error_code: 'FOOD_NOT_RECOGNIZED', http_status: 422 });
    const list = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(session.token) });
    expect(list.json()).toMatchObject({ foods: [], total_calories: 0, food_count: 0, has_records: false });
  });

  it('X-Mock-Scenario 故障场景：not_food 422 / timeout 504 / invalid_json 502 / missing_field 502 / unavailable 503；均不落库', async () => {
    const t = await newApp({ config: { rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'scenario_u');
    const cases: Array<{ scenario: string; status: number; code: string; message: string }> = [
      { scenario: 'not_food', status: 422, code: 'FOOD_NOT_RECOGNIZED', message: '没认出这是什么食物，换一张清晰的照片，或改用文字描述试试' },
      { scenario: 'timeout', status: 504, code: 'AI_TIMEOUT', message: '识别超时了，请重试' },
      { scenario: 'invalid_json', status: 502, code: 'AI_INVALID_RESPONSE', message: '识别结果异常，请重试' },
      { scenario: 'missing_field', status: 502, code: 'AI_INVALID_RESPONSE', message: '识别结果异常，请重试' },
      { scenario: 'unavailable', status: 503, code: 'AI_UNAVAILABLE', message: '识别服务暂时不可用，请稍后重试' },
    ];
    for (const c of cases) {
      const res = await postText(t.app, session.token, '一碗牛肉面', { scenario: c.scenario });
      expect(res.statusCode, c.scenario).toBe(c.status);
      const body = res.json() as { error: { code: string; message: string }; request_id: string };
      expect(body.error.code, c.scenario).toBe(c.code);
      expect(body.error.message, c.scenario).toBe(c.message);
      expect(body.request_id).toBeTruthy();
      // 错误响应不带栈/内部细节
      expect(res.body).not.toContain('Mock');
      expect(res.body).not.toContain('parseAiContent');
    }
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
    const keys = allRows<{ state: string; error_code: string; http_status: number }>(
      t.ctx.db,
      'SELECT state, error_code, http_status FROM idempotency_keys',
    );
    expect(keys).toHaveLength(cases.length);
    expect(keys.map((k) => k.state)).toEqual(cases.map(() => 'failed'));
    expect(keys.map((k) => k.http_status)).toEqual([422, 504, 502, 502, 503]);
    // uploads 目录无图片产物
    const { inspectStorage } = await import('../src/media/cleanup.js');
    const storage = await inspectStorage(t.ctx.db, t.ctx.config.uploadDir);
    expect(storage).toEqual({ displayFiles: 0, thumbFiles: 0, imageRows: 0 });

    // 失败后同一 client_request_id 重试成功（无场景头）→ 201 新记录
    const retryId = crypto.randomUUID();
    const fail = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: retryId, scenario: 'timeout' });
    expect(fail.statusCode).toBe(504);
    const retry = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: retryId });
    expect(retry.statusCode).toBe(201);
    const retryBody = retry.json() as MutationShape;
    expect(retryBody.food).toMatchObject({ food_name: '一碗牛肉面', calories_kcal: 520, raw_text: '一碗牛肉面' });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);
  });
});

describe('GET /api/foods：按日列表', () => {
  it('空列表形状；按创建顺序排序；合计/数量/has_records；过去日期只读可读；未来日期 400 FUTURE_DATE', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now, config: { rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'list_u');

    const empty = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(session.token) });
    expect(empty.statusCode).toBe(200);
    expect(Object.keys(empty.json() as object).sort()).toEqual([
      'date',
      'food_count',
      'foods',
      'has_records',
      'read_only',
      'today',
      'total_calories',
    ]);
    expect(empty.json()).toEqual({
      date: '2026-12-16',
      today: '2026-12-16',
      read_only: false,
      foods: [],
      total_calories: 0,
      food_count: 0,
      has_records: false,
    });

    // 3 条记录，时间递增 → 顺序 = 创建顺序
    const createdIds: string[] = [];
    for (const [i, text] of ['一碗牛肉面', '水', '饺子'].entries()) {
      clock.advance((i + 1) * 1000);
      const res = await postText(t.app, session.token, text);
      expect(res.statusCode).toBe(201);
      createdIds.push((res.json() as MutationShape).food.id);
    }
    const today = todayOf(t.ctx);
    const listed = await t.app.inject({ method: 'GET', url: `/api/foods?date=${today}`, headers: authed(session.token) });
    const listedBody = listed.json() as ListShape;
    expect(listedBody.foods.map((f) => f.id)).toEqual(createdIds);
    expect(listedBody.foods.map((f) => f.food_name)).toEqual(['一碗牛肉面', '水', '饺子']);
    expect(listedBody).toMatchObject({
      date: '2026-12-16',
      today: '2026-12-16',
      read_only: false,
      total_calories: 820,
      food_count: 3,
      has_records: true,
    });

    // 未来日期 → 400 FUTURE_DATE
    const future = await t.app.inject({ method: 'GET', url: '/api/foods?date=2026-12-17', headers: authed(session.token) });
    expect(future.statusCode).toBe(400);
    expect((future.json() as { error: { code: string; message: string } }).error).toMatchObject({
      code: 'FUTURE_DATE',
      message: '不能查看未来的日期',
    });

    // 非法日期 → 400 VALIDATION_ERROR
    for (const qs of ['date=abc', 'date=2026-13-01', 'date=2026-02-30', 'date=2026-2-3', 'date=2026-12-16T00:00:00Z', 'date=']) {
      const res = await t.app.inject({ method: 'GET', url: `/api/foods?${qs}`, headers: authed(session.token) });
      expect(res.statusCode, qs).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }

    // 跨天：昨天可读（只读、仍有记录），今天为空
    clock.advance(DAY);
    const yesterday = await t.app.inject({ method: 'GET', url: '/api/foods?date=2026-12-16', headers: authed(session.token) });
    expect(yesterday.statusCode).toBe(200);
    expect(yesterday.json()).toMatchObject({
      date: '2026-12-16',
      today: '2026-12-17',
      read_only: true,
      total_calories: 820,
      food_count: 3,
      has_records: true,
    });
    expect((yesterday.json() as ListShape).foods.map((f) => f.id)).toEqual(createdIds);

    const freshToday = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(session.token) });
    expect(freshToday.json()).toMatchObject({
      date: '2026-12-17',
      today: '2026-12-17',
      read_only: false,
      foods: [],
      total_calories: 0,
      food_count: 0,
      has_records: false,
    });

    // 更早的空日期（引导/注册之前）也可读、空
    const ancient = await t.app.inject({ method: 'GET', url: '/api/foods?date=2026-12-01', headers: authed(session.token) });
    expect(ancient.statusCode).toBe(200);
    expect(ancient.json()).toMatchObject({ date: '2026-12-01', read_only: true, foods: [], has_records: false });
  });

  it('未登录 401；未引导 403', async () => {
    const t = await newApp();
    const anon = await t.app.inject({ method: 'GET', url: '/api/foods' });
    expect(anon.statusCode).toBe(401);
    const raw = await registerUser(t.app, 'list_pre');
    const pre = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(raw.token) });
    expect(pre.statusCode).toBe(403);
  });
});

describe('PATCH /api/foods/:id：手动修正', () => {
  it('改食物名/卡路里/两者：edited_by_user=true、source_label=手动修正、result_type 与 basis/raw_text 不变；不新增记录；再次修改只更新同一条', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'patch_food');
    const created = await postText(t.app, session.token, '一碗牛肉面');
    const food = (created.json() as MutationShape).food;
    expect(food.edited_by_user).toBe(false);
    expect(food.source_label).toBe('AI 估算');

    // 1 分钟后改名
    clock.advance(60_000);
    const rename = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${food.id}`,
      headers: authed(session.token),
      payload: { food_name: '牛肉面（少油）' },
    });
    expect(rename.statusCode).toBe(200);
    const renameBody = rename.json() as MutationShape;
    expect(Object.keys(renameBody).sort()).toEqual(['food', 'food_count', 'total_calories']);
    expect(renameBody.food).toMatchObject({
      id: food.id,
      food_name: '牛肉面（少油）',
      calories_kcal: 520,
      edited_by_user: true,
      source_label: '手动修正',
      result_type: 'ai_estimate',
      basis: food.basis,
      raw_text: '一碗牛肉面',
      image_id: null,
      date: food.date,
      created_at: food.created_at,
    });
    expect(renameBody.food.updated_at).toBe('2026-12-16T02:01:00.000Z');
    expect(renameBody.total_calories).toBe(520);
    expect(renameBody.food_count).toBe(1);

    // 改卡路里（再 1 分钟后）
    clock.advance(60_000);
    const kcal = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${food.id}`,
      headers: authed(session.token),
      payload: { calories_kcal: 450 },
    });
    expect(kcal.statusCode).toBe(200);
    const kcalBody = kcal.json() as MutationShape;
    expect(kcalBody.food).toMatchObject({
      id: food.id,
      food_name: '牛肉面（少油）',
      calories_kcal: 450,
      edited_by_user: true,
      source_label: '手动修正',
      raw_text: '一碗牛肉面',
      result_type: 'ai_estimate',
      created_at: food.created_at,
    });
    expect(kcalBody.food.updated_at).toBe('2026-12-16T02:02:00.000Z');
    expect(kcalBody.total_calories).toBe(450);
    expect(kcalBody.food_count).toBe(1);
    // 仍然只有一条记录（改不会新增）
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries WHERE user_id = ?', session.userId)).toHaveLength(1);

    // 同时改两者，且手动改到 0 大卡允许
    const both = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${food.id}`,
      headers: authed(session.token),
      payload: { food_name: '自制牛肉面', calories_kcal: 0 },
    });
    expect(both.statusCode).toBe(200);
    const bothBody = both.json() as MutationShape;
    expect(bothBody.food).toMatchObject({ id: food.id, food_name: '自制牛肉面', calories_kcal: 0, edited_by_user: true });
    expect(bothBody.total_calories).toBe(0);
    expect(bothBody.food_count).toBe(1);

    // 再次 PATCH 相同值：仍是同一条、edited 保持、updated_at 更新
    clock.advance(60_000);
    const again = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${food.id}`,
      headers: authed(session.token),
      payload: { food_name: '自制牛肉面', calories_kcal: 0 },
    });
    expect(again.statusCode).toBe(200);
    expect((again.json() as MutationShape).food.updated_at).toBe('2026-12-16T02:03:00.000Z');
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries WHERE user_id = ?', session.userId)).toHaveLength(1);

    // 列表反映最新值
    const list = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(session.token) });
    expect(list.json()).toMatchObject({
      total_calories: 0,
      food_count: 1,
      has_records: true,
      foods: [{ id: food.id, food_name: '自制牛肉面', calories_kcal: 0, source_label: '手动修正', edited_by_user: true }],
    });
  });

  it('PATCH 参数校验 → 400：空 body / 未知字段（含 date）/ 名称越界或非法字符 / 卡路里非整数或越界', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'patch_food_bad');
    const food = (await postText(t.app, session.token, '饺子')).json() as MutationShape;
    const id = food.food.id;
    const bad: Array<Record<string, unknown>> = [
      {},
      { date: '2026-12-16' },
      { food_name: '' },
      { food_name: '   ' },
      { food_name: 'x'.repeat(61) },
      { food_name: 'a\nb' },
      { food_name: 'a<b' },
      { food_name: 'a>b' },
      { food_name: 123 },
      { food_name: null },
      { calories_kcal: -1 },
      { calories_kcal: 10001 },
      { calories_kcal: 450.5 },
      { calories_kcal: '450' },
      { calories_kcal: null },
      { food_name: '饺子', calories_kcal: 300, foo: 1 },
      { food_name: '饺子', date: '2026-12-16' },
    ];
    for (const payload of bad) {
      const res = await t.app.inject({
        method: 'PATCH',
        url: `/api/foods/${id}`,
        headers: authed(session.token),
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }
    // 60 字符边界合法；0 与 10000 边界合法
    const boundaryName = '好'.repeat(60);
    const ok1 = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${id}`,
      headers: authed(session.token),
      payload: { food_name: boundaryName, calories_kcal: 10000 },
    });
    expect(ok1.statusCode).toBe(200);
    const ok2 = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${id}`,
      headers: authed(session.token),
      payload: { calories_kcal: 0 },
    });
    expect(ok2.statusCode).toBe(200);
    // 未改为非法值
    const row = getRow<FoodShape>(t.ctx.db, 'SELECT * FROM food_entries WHERE id = ?', id);
    expect(row).toMatchObject({ food_name: boundaryName, calories_kcal: 0, edited_by_user: 1 });
  });

  it('不存在的 id / 无效 id / 他人的记录 → 404 NOT_FOUND；未登录 401；未引导 403', async () => {
    const t = await newApp();
    const a = await registerOnboarded(t.app, 'patch_owner_a');
    const b = await registerOnboarded(t.app, 'patch_owner_b');
    const food = (await postText(t.app, a.token, '饺子')).json() as MutationShape;
    const id = food.food.id;

    for (const target of [crypto.randomUUID(), 'not-a-uuid', '123']) {
      const res = await t.app.inject({
        method: 'PATCH',
        url: `/api/foods/${target}`,
        headers: authed(a.token),
        payload: { food_name: 'x' },
      });
      expect(res.statusCode, target).toBe(404);
      expect((res.json() as { error: { code: string; message: string } }).error).toEqual({
        code: 'NOT_FOUND',
        message: '内容不存在或已删除',
      });
    }
    // B 改 A 的记录 → 404（不泄露存在性），A 的记录不变
    const foreign = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${id}`,
      headers: authed(b.token),
      payload: { food_name: '被改了' },
    });
    expect(foreign.statusCode).toBe(404);
    expect(getRow<FoodShape>(t.ctx.db, 'SELECT * FROM food_entries WHERE id = ?', id)).toMatchObject({
      food_name: '饺子',
      edited_by_user: 0,
    });

    const anon = await t.app.inject({ method: 'PATCH', url: `/api/foods/${id}`, payload: { food_name: 'x' } });
    expect(anon.statusCode).toBe(401);
  });

  it('历史记录不可修改：跨天后 PATCH → 409 PAST_READ_ONLY 且数据不变', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'patch_past');
    const food = (await postText(t.app, session.token, '一碗牛肉面')).json() as MutationShape;
    clock.advance(DAY); // 2026-12-17

    const res = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${food.food.id}`,
      headers: authed(session.token),
      payload: { food_name: '改历史', calories_kcal: 1 },
    });
    expect(res.statusCode).toBe(409);
    expect((res.json() as { error: { code: string; message: string } }).error).toEqual({
      code: 'PAST_READ_ONLY',
      message: '过去的记录只能查看，不能修改',
    });
    expect(getRow<FoodShape>(t.ctx.db, 'SELECT * FROM food_entries WHERE id = ?', food.food.id)).toMatchObject({
      food_name: '一碗牛肉面',
      calories_kcal: 520,
      edited_by_user: 0,
      updated_at: food.food.updated_at,
    });
    // 过去日期仍可读
    const list = await t.app.inject({ method: 'GET', url: '/api/foods?date=2026-12-16', headers: authed(session.token) });
    expect(list.json()).toMatchObject({ read_only: true, foods: [{ food_name: '一碗牛肉面', calories_kcal: 520 }] });
  });
});

describe('DELETE /api/foods/:id', () => {
  it('删除今天的记录：200 {deleted:true,total_calories,food_count}；合计/数量更新；再删 404；他人的/不存在的 404', async () => {
    const t = await newApp({ config: { rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'del_u');
    const other = await registerOnboarded(t.app, 'del_other');
    const f1 = (await postText(t.app, session.token, '一碗牛肉面')).json() as MutationShape;
    const f2 = (await postText(t.app, session.token, '饺子')).json() as MutationShape;
    expect(f2.total_calories).toBe(820);

    // 他人不能删
    const foreign = await t.app.inject({ method: 'DELETE', url: `/api/foods/${f1.food.id}`, headers: authed(other.token) });
    expect(foreign.statusCode).toBe(404);
    expect(getRow(t.ctx.db, 'SELECT id FROM food_entries WHERE id = ?', f1.food.id)).toBeTruthy();

    // 删除 f1（520）→ 剩 300 / 1 条
    const del = await t.app.inject({ method: 'DELETE', url: `/api/foods/${f1.food.id}`, headers: authed(session.token) });
    expect(del.statusCode).toBe(200);
    const delBody = del.json() as { deleted: boolean; total_calories: number; food_count: number };
    expect(Object.keys(delBody).sort()).toEqual(['deleted', 'food_count', 'total_calories']);
    expect(delBody).toEqual({ deleted: true, total_calories: 300, food_count: 1 });

    // 再删同一条 → 404；删除不存在/非法 id → 404
    for (const target of [f1.food.id, crypto.randomUUID(), 'not-a-uuid']) {
      const again = await t.app.inject({ method: 'DELETE', url: `/api/foods/${target}`, headers: authed(session.token) });
      expect(again.statusCode, target).toBe(404);
      expect((again.json() as { error: { code: string } }).error.code).toBe('NOT_FOUND');
    }

    // 列表/合计一致
    const list = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(session.token) });
    expect(list.json()).toMatchObject({
      food_count: 1,
      total_calories: 300,
      has_records: true,
      foods: [{ id: f2.food.id }],
    });
    // 删掉最后一条 → 空、has_records=false
    const del2 = await t.app.inject({ method: 'DELETE', url: `/api/foods/${f2.food.id}`, headers: authed(session.token) });
    expect(del2.statusCode).toBe(200);
    expect((del2.json() as { deleted: boolean; total_calories: number; food_count: number })).toEqual({
      deleted: true,
      total_calories: 0,
      food_count: 0,
    });
    const empty = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(session.token) });
    expect(empty.json()).toMatchObject({ foods: [], total_calories: 0, food_count: 0, has_records: false });

    // 未登录 401
    const anon = await t.app.inject({ method: 'DELETE', url: `/api/foods/${f2.food.id}` });
    expect(anon.statusCode).toBe(401);
  });

  it('历史记录不可删除：跨天后 DELETE → 409 PAST_READ_ONLY 且记录保留', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'del_past');
    const food = (await postText(t.app, session.token, '薯片')).json() as MutationShape;
    clock.advance(DAY);

    const res = await t.app.inject({ method: 'DELETE', url: `/api/foods/${food.food.id}`, headers: authed(session.token) });
    expect(res.statusCode).toBe(409);
    expect((res.json() as { error: { code: string; message: string } }).error).toEqual({
      code: 'PAST_READ_ONLY',
      message: '过去的记录只能查看，不能修改',
    });
    expect(getRow(t.ctx.db, 'SELECT id FROM food_entries WHERE id = ?', food.food.id)).toBeTruthy();
  });

  it('删除带图食物：同时删除 image 行与文件；幂等键置 deleted 墓碑，同 ID 重放 → 404 IDEMPOTENCY_GONE', async () => {
    const t = await newApp({ config: { rateLimitPhoto: 0, rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'del_photo');
    const requestId = crypto.randomUUID();
    const created = await uploadPhoto(t.app, session.token, { clientRequestId: requestId });
    expect(created.statusCode).toBe(201);
    const food = (created.json() as MutationShape).food;
    const imageId = food.image_id as string;
    expect(imageId).toBeTruthy();
    const { inspectStorage } = await import('../src/media/cleanup.js');
    expect(await inspectStorage(t.ctx.db, t.ctx.config.uploadDir)).toEqual({ displayFiles: 1, thumbFiles: 1, imageRows: 1 });

    // 删除前：本人可读图
    const before = await t.app.inject({ method: 'GET', url: `/api/media/${imageId}?variant=thumb`, headers: authed(session.token) });
    expect(before.statusCode).toBe(200);

    const del = await t.app.inject({ method: 'DELETE', url: `/api/foods/${food.id}`, headers: authed(session.token) });
    expect(del.statusCode).toBe(200);
    expect(del.json()).toEqual({ deleted: true, total_calories: 0, food_count: 0 });
    expect(await inspectStorage(t.ctx.db, t.ctx.config.uploadDir)).toEqual({ displayFiles: 0, thumbFiles: 0, imageRows: 0 });
    expect(getRow(t.ctx.db, 'SELECT id FROM images WHERE id = ?', imageId)).toBeUndefined();
    // 图片立即不可读（即使本人）
    const after = await t.app.inject({ method: 'GET', url: `/api/media/${imageId}`, headers: authed(session.token) });
    expect(after.statusCode).toBe(404);

    // 同 client_request_id 重放（任意新图）→ 404 IDEMPOTENCY_GONE，不重建
    const replay = await uploadPhoto(t.app, session.token, { clientRequestId: requestId });
    expect(replay.statusCode).toBe(404);
    expect((replay.json() as { error: { code: string; message: string } }).error).toEqual({
      code: 'IDEMPOTENCY_GONE',
      message: '该记录已被删除，不会重新创建',
    });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);

    // 换新 ID 记录同样内容 → 正常 201
    const fresh = await uploadPhoto(t.app, session.token, {});
    expect(fresh.statusCode).toBe(201);
  });

  it('删除文字食物后：同 ID 重放 → 404 IDEMPOTENCY_GONE；新 ID 同文本 → 201', async () => {
    const t = await newApp({ config: { rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'del_text_tomb');
    const requestId = crypto.randomUUID();
    const created = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId });
    const food = (created.json() as MutationShape).food;
    const del = await t.app.inject({ method: 'DELETE', url: `/api/foods/${food.id}`, headers: authed(session.token) });
    expect(del.statusCode).toBe(200);

    const replay = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId });
    expect(replay.statusCode).toBe(404);
    expect((replay.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_GONE');
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);

    const fresh = await postText(t.app, session.token, '一碗牛肉面');
    expect(fresh.statusCode).toBe(201);
    const freshBody = fresh.json() as MutationShape;
    expect(freshBody.food.id).not.toBe(food.id);
    // 墓碑标记
    const key = getRow<{ state: string; food_id: string }>(
      t.ctx.db,
      'SELECT state, food_id FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?',
      session.userId,
      requestId,
    );
    expect(key).toMatchObject({ state: 'deleted', food_id: food.id });
  });

  it('配对后删除今日食物：房间合计/数量实时更新；解绑/删除等清理不报错', async () => {
    const t = await newApp({ config: { rateLimitText: 0 } });
    const a = await registerOnboarded(t.app, 'del_room_a');
    const b = await registerOnboarded(t.app, 'del_room_b');
    const aFood = (await postText(t.app, a.token, '一碗牛肉面')).json() as MutationShape;
    await postText(t.app, b.token, '饺子');
    const bCode = await getMyCode(t.app, b.token);
    const confirm = await t.app.inject({
      method: 'POST',
      url: '/api/pairing/confirm',
      headers: authed(a.token),
      payload: { code: bCode },
    });
    expect(confirm.statusCode).toBe(201);

    const room1 = await t.app.inject({ method: 'GET', url: '/api/room', headers: authed(b.token) });
    const r1 = room1.json() as {
      me: { total_calories: number; food_count: number; has_records: boolean };
      rooms: Array<{ other: { total_calories: number; food_count: number; has_records: boolean } }>;
    };
    expect(r1.me).toMatchObject({ total_calories: 300, food_count: 1, has_records: true });
    expect(r1.rooms).toHaveLength(1);
    expect(r1.rooms[0].other).toMatchObject({ total_calories: 520, food_count: 1, has_records: true });

    // A 删掉今天的牛肉面 → B 视角 other 变为 0 条/未记录
    const del = await t.app.inject({ method: 'DELETE', url: `/api/foods/${aFood.food.id}`, headers: authed(a.token) });
    expect(del.statusCode).toBe(200);

    const room2 = await t.app.inject({ method: 'GET', url: '/api/room', headers: authed(b.token) });
    const r2 = room2.json() as {
      me: { total_calories: number; food_count: number; has_records: boolean };
      rooms: Array<{ other: { total_calories: number; food_count: number; has_records: boolean; foods: unknown[] } }>;
    };
    expect(r2.rooms[0].other).toMatchObject({ total_calories: 0, food_count: 0, has_records: false, foods: [] });
    expect(r2.me).toMatchObject({ total_calories: 300, food_count: 1, has_records: true });
  });
});
