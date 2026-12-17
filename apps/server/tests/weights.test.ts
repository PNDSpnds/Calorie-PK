import { afterEach, describe, expect, it } from 'vitest';
import { allRows, getRow, runSql } from '../src/db/index.js';
import { TARGET_NOTE } from '../src/lib/calc.js';
import {
  authed,
  createClock,
  createTestApp,
  registerOnboarded,
  registerUser,
  todayOf,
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

interface WeightEntryShape {
  id: string;
  date: string;
  weight_kg: number;
  created_at: string;
  updated_at: string;
}

interface GoalShape {
  height_cm: number;
  initial_weight_kg: number;
  current_weight_kg: number;
  target_weight_kg: number;
  diff_kg: number;
  status: string;
  progress: number;
  progress_percent: number;
  status_text: string;
  target_note: string;
  current_date: string;
  [key: string]: unknown;
}

describe('POST /api/weights：记录/覆盖今日体重', () => {
  it('首次记录 201，同日再记录 200 且覆盖同一条（不新增）；weight_goal 随当前体重实时更新', async () => {
    const clock = createClock('2026-12-10T02:00:00.000Z'); // 上海 2026-12-10 10:00
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'weight_u', { height_cm: 170, weight_kg: 65.5 });

    // 引导已写入今天 65.5；再记录 64.8 → 同日覆盖 → 200
    const first = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 64.8 },
    });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json() as { weight: WeightEntryShape; weight_goal: GoalShape; created: boolean };
    expect(Object.keys(firstBody).sort()).toEqual(['created', 'weight', 'weight_goal']);
    expect(firstBody.created).toBe(false);
    expect(Object.keys(firstBody.weight).sort()).toEqual(['created_at', 'date', 'id', 'updated_at', 'weight_kg']);
    expect(firstBody.weight).toMatchObject({ date: '2026-12-10', weight_kg: 64.8 });
    expect(firstBody.weight.id).toMatch(/^[0-9a-f-]{36}$/);
    // 覆盖不改变 created_at
    expect(firstBody.weight.created_at).toBe('2026-12-10T02:00:00.000Z');
    expect(firstBody.weight.updated_at).toBe('2026-12-10T02:00:00.000Z');

    expect(firstBody.weight_goal).toEqual({
      height_cm: 170,
      initial_weight_kg: 65.5,
      current_weight_kg: 64.8,
      target_weight_kg: 63.6,
      diff_kg: 1.2,
      status: 'over',
      progress: 0.3684,
      progress_percent: 37,
      status_text: '距离目标还超重 1.2 kg',
      target_note: TARGET_NOTE,
      current_date: '2026-12-10',
    });
    // 不含旧契约字段
    expect(firstBody.weight_goal).not.toHaveProperty('bmi');
    expect(firstBody.weight_goal).not.toHaveProperty('target_bmi');
    expect(firstBody.weight_goal).not.toHaveProperty('current_bmi');

    // 5 分钟后再次记录：更新同一条、updated_at 变化
    clock.advance(5 * 60 * 1000);
    const second = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 64.5 },
    });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json() as { weight: WeightEntryShape; weight_goal: GoalShape; created: boolean };
    expect(secondBody.created).toBe(false);
    expect(secondBody.weight.id).toBe(firstBody.weight.id);
    expect(secondBody.weight.created_at).toBe('2026-12-10T02:00:00.000Z');
    expect(secondBody.weight.updated_at).toBe('2026-12-10T02:05:00.000Z');
    expect(secondBody.weight_goal).toMatchObject({
      current_weight_kg: 64.5,
      diff_kg: 0.9,
      status: 'over',
      progress: 0.5263,
      progress_percent: 53,
      status_text: '距离目标还超重 0.9 kg',
    });

    // DB 里今天只有一条体重记录
    const rows = allRows<WeightEntryShape>(t.ctx.db, 'SELECT * FROM weights WHERE user_id = ?', session.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: firstBody.weight.id, weight_kg: 64.5, date: '2026-12-10' });

    const list = await t.app.inject({ method: 'GET', url: '/api/weights', headers: authed(session.token) });
    expect(list.json()).toMatchObject({
      today: '2026-12-10',
      has_more: false,
      weights: [{ id: firstBody.weight.id, date: '2026-12-10', weight_kg: 64.5 }],
    });
  });

  it('校验：date 字段被拒绝（400，未知字段）；weight_kg 越界/精度/类型/缺失/未知字段 → 400；边界值 20 与 300 可接受', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'weight_bad', { height_cm: 170, weight_kg: 65.5 });

    const bad: Array<Record<string, unknown>> = [
      { weight_kg: 65, date: '2026-12-16' }, // 传 date → 未知字段
      { weight_kg: 65, date: '2026-12-15' },
      { weight_kg: 19.9 },
      { weight_kg: 300.1 },
      { weight_kg: 65.55 },
      { weight_kg: 65.555 },
      { weight_kg: '65' },
      { weight_kg: null },
      { weight_kg: 65, foo: 'bar' },
      {},
      { weight_kg: 65, note: 'x' },
    ];
    for (const payload of bad) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/weights',
        headers: authed(session.token),
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }

    // 非对象 body
    const arr = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: [65],
    });
    expect(arr.statusCode).toBe(400);

    // 失败不写库：仍只有引导时写入的 65.5
    const rows = allRows<WeightEntryShape>(t.ctx.db, 'SELECT * FROM weights WHERE user_id = ?', session.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.weight_kg).toBe(65.5);

    // 边界值可接受（20 与 300 都是合法体重）
    for (const weight of [20, 300]) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/weights',
        headers: authed(session.token),
        payload: { weight_kg: weight },
      });
      expect(res.statusCode, `weight ${weight}`).toBe(200);
      expect((res.json() as { weight: WeightEntryShape }).weight.weight_kg).toBe(weight);
    }
  });

  it('未登录 401；未引导 403', async () => {
    const t = await newApp();
    const anon = await t.app.inject({ method: 'POST', url: '/api/weights', payload: { weight_kg: 65 } });
    expect(anon.statusCode).toBe(401);
    const raw = await registerUser(t.app, 'weight_pre');
    const pre = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(raw.token),
      payload: { weight_kg: 65 },
    });
    expect(pre.statusCode).toBe(403);
    expect((pre.json() as { error: { code: string } }).error.code).toBe('ONBOARDING_REQUIRED');
  });

  it('首次无体重记录时 POST 返回 201 created=true（直接操作 DB 删除引导写入的记录后验证）', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'weight_first');
    runSql(t.ctx.db, 'DELETE FROM weights WHERE user_id = ?', session.userId);
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 64.0 },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as { created: boolean; weight: WeightEntryShape };
    expect(body.created).toBe(true);
    expect(body.weight).toMatchObject({ date: todayOf(t.ctx), weight_kg: 64 });
    const rows = allRows<WeightEntryShape>(t.ctx.db, 'SELECT * FROM weights WHERE user_id = ?', session.userId);
    expect(rows).toHaveLength(1);
  });
});

describe('GET /api/weights：历史与分页', () => {
  it('只返回已有记录的日期，倒序；before 严格早于；limit 分页 + has_more；total 无', async () => {
    const clock = createClock('2026-12-10T02:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'hist_u', { height_cm: 170, weight_kg: 65.5 });
    // 12-10 引导写入 65.5；再记录 11~14 日
    const plan: Array<[number, number]> = [
      [1, 65.2],
      [2, 64.9],
      [3, 64.8],
      [4, 64.6],
    ];
    for (const [dayOffset, weight] of plan) {
      clock.advance(DAY);
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/weights',
        headers: authed(session.token),
        payload: { weight_kg: weight },
      });
      expect(res.statusCode).toBe(201);
      expect((res.json() as { weight: WeightEntryShape }).weight.date).toBe(`2026-12-${10 + dayOffset}`);
    }

    const all = await t.app.inject({ method: 'GET', url: '/api/weights', headers: authed(session.token) });
    expect(all.statusCode).toBe(200);
    const allBody = all.json() as { today: string; weights: WeightEntryShape[]; has_more: boolean };
    expect(Object.keys(allBody).sort()).toEqual(['has_more', 'today', 'weights']);
    expect(allBody.today).toBe('2026-12-14');
    expect(allBody.has_more).toBe(false);
    expect(allBody.weights.map((w) => w.date)).toEqual(['2026-12-14', '2026-12-13', '2026-12-12', '2026-12-11', '2026-12-10']);
    expect(allBody.weights.map((w) => w.weight_kg)).toEqual([64.6, 64.8, 64.9, 65.2, 65.5]);

    const page1 = await t.app.inject({ method: 'GET', url: '/api/weights?limit=2', headers: authed(session.token) });
    expect(page1.json()).toMatchObject({ today: '2026-12-14', has_more: true });
    expect((page1.json() as { weights: WeightEntryShape[] }).weights.map((w) => w.date)).toEqual([
      '2026-12-14',
      '2026-12-13',
    ]);

    const page2 = await t.app.inject({
      method: 'GET',
      url: '/api/weights?limit=2&before=2026-12-13',
      headers: authed(session.token),
    });
    expect((page2.json() as { weights: WeightEntryShape[] }).weights.map((w) => w.date)).toEqual([
      '2026-12-12',
      '2026-12-11',
    ]);
    expect((page2.json() as { has_more: boolean }).has_more).toBe(true);

    const lastPage = await t.app.inject({
      method: 'GET',
      url: '/api/weights?limit=2&before=2026-12-11',
      headers: authed(session.token),
    });
    expect((lastPage.json() as { weights: WeightEntryShape[] }).weights.map((w) => w.date)).toEqual(['2026-12-10']);
    expect((lastPage.json() as { has_more: boolean }).has_more).toBe(false);

    const empty = await t.app.inject({
      method: 'GET',
      url: '/api/weights?before=2026-12-10',
      headers: authed(session.token),
    });
    expect(empty.json()).toEqual({ today: '2026-12-14', weights: [], has_more: false });

    // before=今天 → 严格早于今天
    const beforeToday = await t.app.inject({
      method: 'GET',
      url: '/api/weights?before=2026-12-14',
      headers: authed(session.token),
    });
    expect((beforeToday.json() as { weights: WeightEntryShape[] }).weights.map((w) => w.date)).toEqual([
      '2026-12-13',
      '2026-12-12',
      '2026-12-11',
      '2026-12-10',
    ]);
    expect((beforeToday.json() as { has_more: boolean }).has_more).toBe(false);

    // limit=1 的分页链
    const one = await t.app.inject({
      method: 'GET',
      url: '/api/weights?limit=1&before=2026-12-14',
      headers: authed(session.token),
    });
    expect((one.json() as { weights: WeightEntryShape[] }).weights.map((w) => w.date)).toEqual(['2026-12-13']);
    expect((one.json() as { has_more: boolean }).has_more).toBe(true);
  });

  it('limit/before 非法 → 400 VALIDATION_ERROR', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'query_bad');
    const badQueries = [
      'limit=0',
      'limit=366',
      'limit=-1',
      'limit=abc',
      'limit=1.5',
      'limit=',
      'before=abc',
      'before=2026-13-01',
      'before=2026-02-30',
      'before=2026-2-3',
      'before=',
      'before=2026-12-16T00:00:00Z',
      'limit=2&before=not-a-date',
    ];
    for (const qs of badQueries) {
      const res = await t.app.inject({ method: 'GET', url: `/api/weights?${qs}`, headers: authed(session.token) });
      expect(res.statusCode, qs).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }
    // 边界合法：limit=1 与 limit=365
    for (const qs of ['limit=1', 'limit=365']) {
      const res = await t.app.inject({ method: 'GET', url: `/api/weights?${qs}`, headers: authed(session.token) });
      expect(res.statusCode, qs).toBe(200);
    }
    // 未登录 / 未引导
    const anon = await t.app.inject({ method: 'GET', url: '/api/weights' });
    expect(anon.statusCode).toBe(401);
    const raw = await registerUser(t.app, 'query_pre');
    const pre = await t.app.inject({ method: 'GET', url: '/api/weights', headers: authed(raw.token) });
    expect(pre.statusCode).toBe(403);
  });
});

describe('GET /api/weight-goal 与日期/当前体重规则', () => {
  it('未引导 403；引导但无体重记录时回退初始体重，current_date=today', async () => {
    const clock = createClock('2026-12-10T02:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const raw = await registerUser(t.app, 'goal_pre');
    const pre = await t.app.inject({ method: 'GET', url: '/api/weight-goal', headers: authed(raw.token) });
    expect(pre.statusCode).toBe(403);
    expect((pre.json() as { error: { code: string } }).error.code).toBe('ONBOARDING_REQUIRED');

    const session = await registerOnboarded(t.app, 'goal_fallback', { height_cm: 170, weight_kg: 65.5 });
    runSql(t.ctx.db, 'DELETE FROM weights WHERE user_id = ?', session.userId);
    clock.advance(3 * DAY);

    const goal = await t.app.inject({ method: 'GET', url: '/api/weight-goal', headers: authed(session.token) });
    expect(goal.statusCode).toBe(200);
    expect(goal.json()).toEqual({
      height_cm: 170,
      initial_weight_kg: 65.5,
      current_weight_kg: 65.5,
      target_weight_kg: 63.6,
      diff_kg: 1.9,
      status: 'over',
      progress: 0,
      progress_percent: 0,
      status_text: '距离目标还超重 1.9 kg',
      target_note: TARGET_NOTE,
      current_date: '2026-12-13',
    });
    const list = await t.app.inject({ method: 'GET', url: '/api/weights', headers: authed(session.token) });
    expect(list.json()).toEqual({ today: '2026-12-13', weights: [], has_more: false });
  });

  it('当前体重取最新日期（不是最大体重、不是最后插入）；历史更早的记录不影响当前值', async () => {
    const clock = createClock('2026-12-10T02:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'goal_latest', { height_cm: 170, weight_kg: 65.5 });
    clock.advance(DAY); // 12-11
    await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 64.0 },
    });
    // 直接插入一条更早日期、更大体重的记录（模拟历史补录/数据迁移）
    runSql(
      t.ctx.db,
      'INSERT INTO weights (id, user_id, date, weight_kg, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      '00000000-0000-4000-8000-000000000001',
      session.userId,
      '2026-12-05',
      70.0,
      '2026-12-05T02:00:00.000Z',
      '2026-12-05T02:00:00.000Z',
    );

    const goal = await t.app.inject({ method: 'GET', url: '/api/weight-goal', headers: authed(session.token) });
    expect(goal.json()).toMatchObject({
      current_weight_kg: 64.0,
      current_date: '2026-12-11',
      diff_kg: 0.4,
      status: 'over',
      progress: 0.7895,
      progress_percent: 79,
    });
    const list = await t.app.inject({ method: 'GET', url: '/api/weights', headers: authed(session.token) });
    expect((list.json() as { weights: WeightEntryShape[] }).weights.map((w) => w.date)).toEqual([
      '2026-12-11',
      '2026-12-10',
      '2026-12-05',
    ]);
  });

  it('三态判定：reached（|diff|<=0.1）/ under / over 及进度边界', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'goal_states', { height_cm: 170, weight_kg: 65.5 });

    // 63.5 vs 63.6 → diff -0.1 → reached；进度按公式 (1.9-0.1)/1.9
    const reached = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 63.5 },
    });
    expect(reached.statusCode).toBe(200);
    expect((reached.json() as { weight_goal: GoalShape }).weight_goal).toMatchObject({
      current_weight_kg: 63.5,
      diff_kg: -0.1,
      status: 'reached',
      status_text: '已达到目标体重',
      progress: 0.9474,
      progress_percent: 95,
    });

    // 63.6 → 正好达标，进度 1 / 100
    const exact = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 63.6 },
    });
    expect((exact.json() as { weight_goal: GoalShape }).weight_goal).toMatchObject({
      current_weight_kg: 63.6,
      diff_kg: 0,
      status: 'reached',
      status_text: '已达到目标体重',
      progress: 1,
      progress_percent: 100,
    });

    // 60 → diff -3.6 → under；进度 0
    const under = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 60 },
    });
    expect((under.json() as { weight_goal: GoalShape }).weight_goal).toMatchObject({
      current_weight_kg: 60,
      diff_kg: -3.6,
      status: 'under',
      status_text: '距离目标还需要增加 3.6 kg',
      progress: 0,
      progress_percent: 0,
    });

    // 65.5 → 回到初始值，diff 1.9 → over，进度 0
    const over = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 65.5 },
    });
    expect((over.json() as { weight_goal: GoalShape }).weight_goal).toMatchObject({
      current_weight_kg: 65.5,
      diff_kg: 1.9,
      status: 'over',
      progress: 0,
      progress_percent: 0,
    });
  });

  it('APP_TIMEZONE 决定“今天”：上海 00:30（UTC 前一日 16:30）算新的一天', async () => {
    // 2026-12-10T17:00:00Z = 上海 2026-12-11 01:00
    const clock = createClock('2026-12-10T17:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'tz_u', { height_cm: 170, weight_kg: 65.5 });
    const goal = await t.app.inject({ method: 'GET', url: '/api/weight-goal', headers: authed(session.token) });
    expect(goal.json()).toMatchObject({ current_date: '2026-12-11' });
    const list = await t.app.inject({ method: 'GET', url: '/api/weights', headers: authed(session.token) });
    expect(list.json()).toMatchObject({ today: '2026-12-11', weights: [{ date: '2026-12-11', weight_kg: 65.5 }] });

    // 23 小时后 = UTC 2026-12-11T16:00Z = 上海 2026-12-12 00:00 → 新的一天
    clock.advance(23 * 60 * 60 * 1000);
    const post = await t.app.inject({
      method: 'POST',
      url: '/api/weights',
      headers: authed(session.token),
      payload: { weight_kg: 64.5 },
    });
    expect((post.json() as { weight: WeightEntryShape }).weight.date).toBe('2026-12-12');
    const list2 = await t.app.inject({ method: 'GET', url: '/api/weights', headers: authed(session.token) });
    expect(list2.json()).toMatchObject({
      today: '2026-12-12',
      weights: [
        { date: '2026-12-12', weight_kg: 64.5 },
        { date: '2026-12-11', weight_kg: 65.5 },
      ],
    });
  });

  it('未登录 GET /api/weight-goal → 401；引导后 GET /api/me 的 user.height_cm 同步', async () => {
    const t = await newApp();
    const anon = await t.app.inject({ method: 'GET', url: '/api/weight-goal' });
    expect(anon.statusCode).toBe(401);
    const session = await registerOnboarded(t.app, 'me_sync', { height_cm: 175, weight_kg: 70 });
    const me = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(session.token) });
    expect((me.json() as { user: { height_cm: number } }).user.height_cm).toBe(175);
    // 22 × 1.75² = 67.375 → 67.4
    const goal = await t.app.inject({ method: 'GET', url: '/api/weight-goal', headers: authed(session.token) });
    expect((goal.json() as { target_weight_kg: number }).target_weight_kg).toBe(67.4);
    // 直接查库确认初始体重=引导体重
    const row = getRow<{ initial_weight_kg: number }>(t.ctx.db, 'SELECT initial_weight_kg FROM users WHERE id = ?', session.userId);
    expect(row?.initial_weight_kg).toBe(70);
  });
});
