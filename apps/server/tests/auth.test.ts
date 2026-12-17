import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { allRows, getRow } from '../src/db/index.js';
import {
  authed,
  createClock,
  createTestApp,
  registerOnboarded,
  registerUser,
  todayOf,
  type TestApp,
} from './helpers.js';

const AVATARS = ['leaf', 'sun', 'cloud', 'peach', 'sprout', 'moon', 'star', 'berry'];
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

function expectEnvelope(body: unknown, code: string, requestId?: string | null): void {
  const b = body as { error?: { code?: string; message?: string }; request_id?: string };
  expect(b.error?.code).toBe(code);
  expect(typeof b.error?.message).toBe('string');
  expect((b.error?.message ?? '').length).toBeGreaterThan(0);
  expect(b.request_id).toBeTruthy();
  if (requestId) expect(b.request_id).toBe(requestId);
}

describe('注册', () => {
  it('201：token 为 64 位 hex；返回最小 user + onboarding_required=true', async () => {
    const t = await newApp();
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'alice_01', password: 'password123' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['content-type']).toContain('application/json');
    const body = res.json() as {
      token: string;
      user: Record<string, unknown>;
      onboarding_required: boolean;
    };
    expect(Object.keys(body).sort()).toEqual(['onboarding_required', 'token', 'user']);
    expect(body.onboarding_required).toBe(true);
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(body.user).sort()).toEqual(
      ['avatar_key', 'created_at', 'height_cm', 'id', 'nickname', 'onboarding_completed', 'username'].sort(),
    );
    expect(body.user.username).toBe('alice_01');
    expect(body.user.nickname).toBe('alice_01');
    expect(AVATARS).toContain(body.user.avatar_key);
    expect(body.user.height_cm).toBeNull();
    expect(body.user.onboarding_completed).toBe(false);
    expect(body.user.id).toMatch(/^[0-9a-f-]{36}$/);
    // 不泄露密码/哈希/token 哈希
    expect(res.body).not.toContain('password');
    expect(res.body).not.toContain('argon2');
  });

  it('用户名 trim 后保存；登录大小写不敏感', async () => {
    const t = await newApp();
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: '  Bob_02  ', password: 'password123' },
    });
    expect(res.statusCode).toBe(201);
    expect((res.json() as { user: { username: string } }).user.username).toBe('Bob_02');

    const login = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bob_02', password: 'password123' },
    });
    expect(login.statusCode).toBe(200);
    const loginBody = login.json() as { token: string; user: { username: string }; onboarding_required: boolean };
    expect(loginBody.user.username).toBe('Bob_02');
    expect(loginBody.onboarding_required).toBe(true);
    expect(loginBody.token).toMatch(/^[0-9a-f]{64}$/);
  });

  it('用户名大小写重复 → 409 USERNAME_TAKEN', async () => {
    const t = await newApp();
    await registerUser(t.app, 'Alice_01');
    for (const username of ['alice_01', 'ALICE_01', '  alice_01  ']) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username, password: 'password123' },
      });
      expect(res.statusCode).toBe(409);
      expectEnvelope(res.json(), 'USERNAME_TAKEN');
    }
  });

  it('非法用户名/弱密码/缺字段/未知字段/类型错误 → 400 VALIDATION_ERROR 且不写库', async () => {
    // 关闭注册限流，专心验证参数校验（限流另有专项测试）
    const t = await newApp({ config: { rateLimitRegister: 0 } });
    const badPayloads: Array<Record<string, unknown>> = [
      { username: 'abc', password: 'password123' }, // 太短
      { username: 'a'.repeat(21), password: 'password123' }, // 太长
      { username: 'bad-name', password: 'password123' },
      { username: 'bad name', password: 'password123' },
      { username: '用户名abc', password: 'password123' },
      { username: 'good_name', password: 'short' }, // 7 位
      { username: 'good_name', password: 'p'.repeat(73) },
      { username: 'good_name' },
      { password: 'password123' },
      { username: 'good_name', password: 'password123', nickname: 'x' }, // 未知字段
      { username: 123, password: 'password123' },
      { username: 'good_name', password: 12345678 },
    ];
    for (const payload of badPayloads) {
      const res = await t.app.inject({ method: 'POST', url: '/api/auth/register', payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expectEnvelope(res.json(), 'VALIDATION_ERROR');
    }
    expect(allRows(t.ctx.db, 'SELECT id FROM users')).toHaveLength(0);
  });

  it('密码 8 与 72 位边界可注册；密码不 trim', async () => {
    const t = await newApp();
    const eight = await t.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'user_8', password: '12345678' },
    });
    expect(eight.statusCode).toBe(201);
    const seventyTwo = await t.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'user_72', password: 'p'.repeat(72) },
    });
    expect(seventyTwo.statusCode).toBe(201);
    // 密码前后空格属于密码本身（长度 10），登录必须带空格
    const spaced = await t.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'user_sp', password: '  pass12  ' },
    });
    expect(spaced.statusCode).toBe(201);
    const noSpaceLogin = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'user_sp', password: 'pass12' },
    });
    expect(noSpaceLogin.statusCode).toBe(401);
    const spacedLogin = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'user_sp', password: '  pass12  ' },
    });
    expect(spacedLogin.statusCode).toBe(200);
  });

  it('密码以 Argon2id 哈希存储；会话只存 token 的 SHA-256', async () => {
    const t = await newApp();
    const session = await registerUser(t.app, 'hash_user');
    const user = getRow<{ password_hash: string }>(t.ctx.db, 'SELECT password_hash FROM users WHERE id = ?', session.userId);
    expect(user?.password_hash.startsWith('$argon2id$')).toBe(true);
    expect(user?.password_hash).not.toContain('password123');
    const sessions = allRows<{ token_hash: string }>(t.ctx.db, 'SELECT token_hash FROM sessions');
    expect(sessions).toHaveLength(1);
    const expectedHash = crypto.createHash('sha256').update(session.token).digest('hex');
    expect(sessions[0]?.token_hash).toBe(expectedHash);
    expect(sessions[0]?.token_hash).not.toBe(session.token);
  });
});

describe('登录 / 登出 / 会话', () => {
  it('登录成功 200；密码错误与未知用户统一 401 INVALID_CREDENTIALS', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'login_user');

    const ok = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'login_user', password: 'password123' },
    });
    expect(ok.statusCode).toBe(200);
    const okBody = ok.json() as { token: string; onboarding_required: boolean; user: { id: string } };
    expect(okBody.token).toMatch(/^[0-9a-f]{64}$/);
    expect(okBody.onboarding_required).toBe(false);
    expect(okBody.user.id).toBe(session.userId);

    const wrong = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'login_user', password: 'wrong-password' },
    });
    expect(wrong.statusCode).toBe(401);
    expectEnvelope(wrong.json(), 'INVALID_CREDENTIALS');
    expect((wrong.json() as { error: { message: string } }).error.message).toBe('用户名或密码不正确');

    const unknown = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'no_such_user', password: 'password123' },
    });
    expect(unknown.statusCode).toBe(401);
    expectEnvelope(unknown.json(), 'INVALID_CREDENTIALS');
    expect((unknown.json() as { error: { message: string } }).error.message).toBe('用户名或密码不正确');

    // 格式不合法的用户名也走 401（不暴露校验细节，避免枚举）
    const badFormat = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'x', password: 'password123' },
    });
    expect(badFormat.statusCode).toBe(401);
    expectEnvelope(badFormat.json(), 'INVALID_CREDENTIALS');

    // 未知字段 / 类型错误 → 400
    const extra = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'login_user', password: 'password123', remember: true },
    });
    expect(extra.statusCode).toBe(400);
    expectEnvelope(extra.json(), 'VALIDATION_ERROR');
  });

  it('未登录/无效 token 统一 401 UNAUTHORIZED，且 request_id 与 X-Request-Id 一致', async () => {
    const t = await newApp();
    await registerOnboarded(t.app, 'guard_user');
    for (const headers of [{}, { authorization: 'Bearer not-a-real-token' }, { authorization: 'Basic abc' }, { authorization: 'Bearer' }]) {
      const res = await t.app.inject({ method: 'GET', url: '/api/me', headers });
      expect(res.statusCode).toBe(401);
      expectEnvelope(res.json(), 'UNAUTHORIZED', res.headers['x-request-id'] as string);
      expect((res.json() as { error: { message: string } }).error.message).toBe('登录已失效，请重新登录');
    }
  });

  it('登出 204；该 token 立即失效；其他会话不受影响；重复登出 → 401', async () => {
    const t = await newApp();
    const first = await registerUser(t.app, 'logout_u');
    // 再次注册同用户名不行；用登录创建第二个会话
    const secondLogin = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'logout_u', password: 'password123' },
    });
    const secondToken = (secondLogin.json() as { token: string }).token;
    expect(secondToken).not.toBe(first.token);

    const logout = await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: authed(first.token) });
    expect(logout.statusCode).toBe(204);
    expect(logout.body).toBe('');

    const afterLogout = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(first.token) });
    expect(afterLogout.statusCode).toBe(401);
    expectEnvelope(afterLogout.json(), 'UNAUTHORIZED');

    const again = await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: authed(first.token) });
    expect(again.statusCode).toBe(401);

    // 第二个会话仍有效
    const stillValid = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(secondToken) });
    expect(stillValid.statusCode).toBe(200);

    // 未登录登出 → 401
    const anon = await t.app.inject({ method: 'POST', url: '/api/auth/logout' });
    expect(anon.statusCode).toBe(401);
  });

  it('会话 30 天过期（注入时钟）：29 天有效、31 天失效；过期会话不返回业务数据', async () => {
    const clock = createClock('2026-01-01T00:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'expiry_u');

    clock.advance(29 * 24 * 60 * 60 * 1000);
    const valid = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(session.token) });
    expect(valid.statusCode).toBe(200);

    clock.advance(2 * 24 * 60 * 60 * 1000); // 共 31 天
    const expired = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(session.token) });
    expect(expired.statusCode).toBe(401);
    expectEnvelope(expired.json(), 'UNAUTHORIZED');

    // 过期后不能通过 refresh 或其它接口绕过
    const foods = await t.app.inject({ method: 'GET', url: '/api/foods', headers: authed(session.token) });
    expect(foods.statusCode).toBe(401);
    // 重新登录可获得新会话
    const relogin = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'expiry_u', password: 'password123' },
    });
    expect(relogin.statusCode).toBe(200);
    const freshToken = (relogin.json() as { token: string }).token;
    expect(freshToken).not.toBe(session.token);
    const fresh = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(freshToken) });
    expect(fresh.statusCode).toBe(200);
  });
});

describe('引导（onboarding）与 /api/me', () => {
  it('未完成引导：GET /api/me 可用但 onboarding_required=true；其它业务接口 403 ONBOARDING_REQUIRED', async () => {
    const t = await newApp();
    const session = await registerUser(t.app, 'pre_onboard');
    const me = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(session.token) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ onboarding_required: true, user: { onboarding_completed: false, height_cm: null } });

    const gated: Array<[string, string, unknown?]> = [
      ['GET', '/api/weight-goal'],
      ['GET', '/api/weights'],
      ['POST', '/api/weights', { weight_kg: 65 }],
      ['GET', '/api/foods'],
      ['POST', '/api/foods/text', { text: '一碗牛肉面', client_request_id: crypto.randomUUID() }],
      ['POST', '/api/foods/photo'],
      ['PATCH', '/api/foods/x', { food_name: 'x' }],
      ['DELETE', '/api/foods/x'],
      ['GET', '/api/room'],
      ['POST', '/api/pairing/preview', { code: 'ABCDEF' }],
      ['POST', '/api/pairing/confirm', { code: 'ABCDEF' }],
      ['POST', '/api/pairing/code/refresh'],
      ['DELETE', '/api/pairing/00000000-0000-4000-8000-000000000000'],
    ];
    for (const [method, url, payload] of gated) {
      const res = await t.app.inject({
        method: method as 'GET' | 'POST' | 'PATCH' | 'DELETE',
        url,
        headers: authed(session.token),
        ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expectEnvelope(res.json(), 'ONBOARDING_REQUIRED');
    }
  });

  it('POST /api/onboarding 参数校验：未知字段 target_weight_kg、越界、精度、类型 → 400', async () => {
    const t = await newApp();
    const session = await registerUser(t.app, 'onboard_bad');
    const bad: Array<Record<string, unknown>> = [
      { height_cm: 170, weight_kg: 65.5, target_weight_kg: 60 }, // 旧契约字段 → 未知字段
      { height_cm: 99, weight_kg: 65.5 },
      { height_cm: 251, weight_kg: 65.5 },
      { height_cm: 170.55, weight_kg: 65.5 },
      { height_cm: 19.9, weight_kg: 65.5 },
      { height_cm: 170, weight_kg: 19.9 },
      { height_cm: 170, weight_kg: 300.1 },
      { height_cm: 170, weight_kg: 65.55 },
      { height_cm: '170', weight_kg: 65.5 },
      { height_cm: 170, weight_kg: '65.5' },
      { height_cm: 170 },
      { weight_kg: 65.5 },
      { height_cm: 170, weight_kg: 65.5, nickname: '' },
      { height_cm: 170, weight_kg: 65.5, avatar_key: 'unknown' },
      { height_cm: 170, weight_kg: 65.5, nickname: 'x'.repeat(21) },
    ];
    for (const payload of bad) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/onboarding',
        headers: authed(session.token),
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expectEnvelope(res.json(), 'VALIDATION_ERROR');
    }
    // 失败不写库：仍未引导、无体重记录
    const me = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(session.token) });
    expect((me.json() as { onboarding_required: boolean }).onboarding_required).toBe(true);
    expect(allRows(t.ctx.db, 'SELECT id FROM weights')).toHaveLength(0);
  });

  it('引导成功 200：写入身高/初始体重/今天体重；weight-goal 形状正确（170/65.5 → 目标 63.6）', async () => {
    const t = await newApp();
    const session = await registerUser(t.app, 'onboard_ok');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/onboarding',
      headers: authed(session.token),
      payload: { height_cm: 170, weight_kg: 65.5, nickname: ' 小明 ', avatar_key: 'leaf' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { user: Record<string, unknown> };
    expect(Object.keys(body)).toEqual(['user']);
    expect(body.user).toMatchObject({
      username: 'onboard_ok',
      nickname: '小明',
      avatar_key: 'leaf',
      height_cm: 170,
      onboarding_completed: true,
    });

    const me = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(session.token) });
    expect(me.json()).toMatchObject({ onboarding_required: false, user: { onboarding_completed: true, height_cm: 170 } });

    // 引导写入今天的体重记录
    const weights = await t.app.inject({ method: 'GET', url: '/api/weights', headers: authed(session.token) });
    expect(weights.statusCode).toBe(200);
    const w = weights.json() as { today: string; weights: Array<{ date: string; weight_kg: number }>; has_more: boolean };
    expect(w.today).toBe(todayOf(t.ctx));
    expect(w.has_more).toBe(false);
    expect(w.weights).toHaveLength(1);
    expect(w.weights[0]).toMatchObject({ date: w.today, weight_kg: 65.5 });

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
      target_note: '按 BMI 22 估算的参考目标，仅供参考，不构成医疗建议',
      current_date: w.today,
    });

    // 重复引导 → 409 ONBOARDING_ALREADY_DONE（不覆盖数据）
    const repeat = await t.app.inject({
      method: 'POST',
      url: '/api/onboarding',
      headers: authed(session.token),
      payload: { height_cm: 180, weight_kg: 80 },
    });
    expect(repeat.statusCode).toBe(409);
    expectEnvelope(repeat.json(), 'ONBOARDING_ALREADY_DONE');
    const goalAfter = await t.app.inject({ method: 'GET', url: '/api/weight-goal', headers: authed(session.token) });
    expect((goalAfter.json() as { height_cm: number }).height_cm).toBe(170);
  });

  it('引导可只传必填项（昵称默认用户名、头像合法）', async () => {
    const t = await newApp();
    const session = await registerUser(t.app, 'plain_user');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/onboarding',
      headers: authed(session.token),
      payload: { height_cm: 160, weight_kg: 50 },
    });
    expect(res.statusCode).toBe(200);
    const user = (res.json() as { user: { nickname: string; avatar_key: string } }).user;
    expect(user.nickname).toBe('plain_user');
    expect(AVATARS).toContain(user.avatar_key);
    const goal = await t.app.inject({ method: 'GET', url: '/api/weight-goal', headers: authed(session.token) });
    expect(goal.json()).toMatchObject({ height_cm: 160, target_weight_kg: 56.3, diff_kg: -6.3, status: 'under' });
    // 50 vs 56.3: diff = -6.3 → under 文案
    expect((goal.json() as { status_text: string }).status_text).toBe('距离目标还需要增加 6.3 kg');
  });
});

describe('PATCH /api/me', () => {
  it('可改 nickname/avatar_key/height_cm；返回 {user}；已引导后修改身高会改变目标', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'patch_user');
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: authed(session.token),
      payload: { nickname: ' 小红 ', avatar_key: 'moon' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { user: { nickname: string; avatar_key: string; height_cm: number } };
    expect(Object.keys(body)).toEqual(['user']);
    expect(body.user).toMatchObject({ nickname: '小红', avatar_key: 'moon', height_cm: 170 });

    const height = await t.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: authed(session.token),
      payload: { height_cm: 180 },
    });
    expect(height.statusCode).toBe(200);
    expect((height.json() as { user: { height_cm: number } }).user.height_cm).toBe(180);
    const goal = await t.app.inject({ method: 'GET', url: '/api/weight-goal', headers: authed(session.token) });
    // 22 × 1.8² = 71.28 → 71.3
    expect(goal.json()).toMatchObject({ height_cm: 180, target_weight_kg: 71.3, current_weight_kg: 65.5 });
  });

  it('非法输入 → 400 且不改库', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'patch_bad');
    const bad: Array<Record<string, unknown>> = [
      {},
      { nickname: '' },
      { nickname: 'x'.repeat(21) },
      { nickname: 'a\nb' },
      { avatar_key: 'dragon' },
      { avatar_key: null },
      { height_cm: null },
      { height_cm: 99 },
      { height_cm: 251 },
      { height_cm: 170.55 },
      { height_cm: '170' },
      { height_cm: 170, unknown: 1 },
      { username: 'hacker' },
    ];
    for (const payload of bad) {
      const res = await t.app.inject({
        method: 'PATCH',
        url: '/api/me',
        headers: authed(session.token),
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expectEnvelope(res.json(), 'VALIDATION_ERROR');
    }
    const me = await t.app.inject({ method: 'GET', url: '/api/me', headers: authed(session.token) });
    expect((me.json() as { user: { height_cm: number } }).user.height_cm).toBe(170);
  });

  it('未引导用户 PATCH /api/me → 403 ONBOARDING_REQUIRED', async () => {
    const t = await newApp();
    const session = await registerUser(t.app, 'patch_pre');
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: authed(session.token),
      payload: { nickname: 'x' },
    });
    expect(res.statusCode).toBe(403);
    expectEnvelope(res.json(), 'ONBOARDING_REQUIRED');
  });
});
