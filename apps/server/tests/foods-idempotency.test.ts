import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { AiFoodResult, AiProvider } from '../src/ai/types.js';
import { allRows, getRow, runSql } from '../src/db/index.js';
import { inspectStorage } from '../src/media/cleanup.js';
import {
  authed,
  createClock,
  createTestApp,
  postText,
  registerOnboarded,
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
  raw_text: string | null;
  image_id: string | null;
  [key: string]: unknown;
}

interface MutationShape {
  food: FoodShape;
  total_calories: number;
  food_count: number;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitFor(condition: () => boolean, label: string, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error(`waitFor 超时：${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** 可控“慢 AI”provider：进入调用后挂起，直到测试放行；用于验证并发 in-flight 与 processing 状态。 */
function createGatedProvider(): { provider: AiProvider; gates: Array<Deferred<void>>; calls: { photo: number; text: number } } {
  const gates: Array<Deferred<void>> = [];
  const calls = { photo: 0, text: 0 };
  const result = (name: string): AiFoodResult => ({
    food_name: name,
    calories_kcal: 520,
    basis: '慢速 AI 测试估算。',
    result_type: 'ai_estimate',
  });
  const provider: AiProvider = {
    async estimatePhoto() {
      calls.photo += 1;
      const gate = deferred<void>();
      gates.push(gate);
      await gate.promise;
      return result('慢速照片餐');
    },
    async estimateText() {
      calls.text += 1;
      const gate = deferred<void>();
      gates.push(gate);
      await gate.promise;
      return result('慢速文字餐');
    },
  };
  return { provider, gates, calls };
}

function failKey(userId: string, requestId: string): void {
  // 通过真实失败请求创建 failed 键，再按需改写其状态/时间戳，避免在测试里重复实现指纹算法。
  void userId;
  void requestId;
}

describe('文字幂等：重放 / 冲突 / 失败重试 / 墓碑', () => {
  it('同 ID 同文本重放 → 200 返回同一 food，不新增记录、不重复计 AI（每日限额=1 时重放仍可用）', async () => {
    const t = await newApp({ config: { aiDailyTextLimit: 1, rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'idem_replay');
    const requestId = crypto.randomUUID();

    const first = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId });
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as MutationShape;
    expect(firstBody.food.calories_kcal).toBe(520);
    expect(firstBody.total_calories).toBe(520);
    expect(firstBody.food_count).toBe(1);

    // 重复提交（同 ID、同文本）→ 200 原 food，不扣配额（限额已用尽）
    for (let i = 0; i < 3; i += 1) {
      const replay = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId });
      expect(replay.statusCode, `replay ${i}`).toBe(200);
      const replayBody = replay.json() as MutationShape;
      expect(replayBody.food.id).toBe(firstBody.food.id);
      expect(replayBody.total_calories).toBe(520);
      expect(replayBody.food_count).toBe(1);
      expect(replayBody.food).toEqual(firstBody.food);
    }
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);

    // 新 ID 新文本 → 配额已满 → 429
    const limited = await postText(t.app, session.token, '饺子');
    expect(limited.statusCode).toBe(429);
    expect((limited.json() as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
  });

  it('同 ID 文本仅空白不同（规范化后相同）→ 200 重放原 food；文本不同 → 409 IDEMPOTENCY_CONFLICT', async () => {
    const t = await newApp({ config: { rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'idem_text');
    const requestId = crypto.randomUUID();
    const first = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId });
    const firstBody = first.json() as MutationShape;
    expect(first.statusCode).toBe(201);

    // 空白差异：规范化后仍是“一碗 牛肉面” vs “一碗牛肉面” → 不同！
    // 注意：指纹按 normalizeWhitespace（trim + 压缩空白），"一碗牛肉面" 与 "一碗 牛肉面" 是两个不同文本。
    const spaced = await postText(t.app, session.token, '  一碗牛肉面  ', { clientRequestId: requestId });
    expect(spaced.statusCode).toBe(200);
    expect((spaced.json() as MutationShape).food.id).toBe(firstBody.food.id);

    // 真正不同的文本（多了空格）→ 409
    const different = await postText(t.app, session.token, '一碗 牛肉面', { clientRequestId: requestId });
    expect(different.statusCode).toBe(409);
    expect((different.json() as { error: { code: string; message: string } }).error).toEqual({
      code: 'IDEMPOTENCY_CONFLICT',
      message: '重复提交的内容不一致或仍在处理中，请稍后重试',
    });
    // 不同文本（内容不同）→ 409
    const different2 = await postText(t.app, session.token, '饺子', { clientRequestId: requestId });
    expect(different2.statusCode).toBe(409);
    expect((different2.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);
    expect((await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId })).statusCode).toBe(200);
  });

  it('失败后同 ID 重试：同文本 → 201 成功且只有一条记录；失败后换文本同 ID → 409', async () => {
    const t = await newApp({ config: { rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'idem_retry');
    const requestId = crypto.randomUUID();

    const failed = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId, scenario: 'unavailable' });
    expect(failed.statusCode).toBe(503);
    expect((failed.json() as { error: { code: string } }).error.code).toBe('AI_UNAVAILABLE');
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
    expect(
      getRow<{ state: string; error_code: string; http_status: number }>(
        t.ctx.db,
        'SELECT state, error_code, http_status FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?',
        session.userId,
        requestId,
      ),
    ).toMatchObject({ state: 'failed', error_code: 'AI_UNAVAILABLE', http_status: 503 });

    // 失败后换文本 → 409（不覆盖原指纹、不允许换内容重试）
    const otherText = await postText(t.app, session.token, '饺子', { clientRequestId: requestId });
    expect(otherText.statusCode).toBe(409);
    expect((otherText.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_CONFLICT');

    // 原文本重试 → 201；随后重放 → 200 同一 food
    const retry = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId });
    expect(retry.statusCode).toBe(201);
    const retryBody = retry.json() as MutationShape;
    expect(retryBody.food.food_name).toBe('一碗牛肉面');
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries WHERE user_id = ?', session.userId)).toHaveLength(1);

    const replay = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId });
    expect(replay.statusCode).toBe(200);
    expect((replay.json() as MutationShape).food.id).toBe(retryBody.food.id);
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries WHERE user_id = ?', session.userId)).toHaveLength(1);
  });

  it('跨类型同 ID：text 后 photo、photo 后 text 均 → 409 IDEMPOTENCY_CONFLICT', async () => {
    const t = await newApp({ config: { rateLimitText: 0, rateLimitPhoto: 0 } });
    const session = await registerOnboarded(t.app, 'idem_cross');
    const textId = crypto.randomUUID();
    expect((await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: textId })).statusCode).toBe(201);

    // text 的 ID 拿来做 photo → 409
    const photoOnTextId = await (await import('./helpers.js')).uploadPhoto(t.app, session.token, { clientRequestId: textId });
    expect(photoOnTextId.statusCode).toBe(409);
    expect((photoOnTextId.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_CONFLICT');

    const photoId = crypto.randomUUID();
    expect((await (await import('./helpers.js')).uploadPhoto(t.app, session.token, { clientRequestId: photoId })).statusCode).toBe(201);
    // photo 的 ID 拿来做 text → 409
    const textOnPhotoId = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: photoId });
    expect(textOnPhotoId.statusCode).toBe(409);
    expect((textOnPhotoId.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_CONFLICT');
    // 两条记录各自保留
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(2);
  });

  it('processing 状态：未过期 → 409；已过期（> processingStaleMs）→ 允许接管重试并成功', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now, config: { rateLimitText: 0, idempotencyProcessingStaleMs: 10 * 60 * 1000 } });
    const session = await registerOnboarded(t.app, 'idem_processing');
    const requestId = crypto.randomUUID();

    // 先制造一个 failed 键（同文本），再把状态改为 processing 模拟另一个请求正在处理
    const failed = await postText(t.app, session.token, '饺子', { clientRequestId: requestId, scenario: 'timeout' });
    expect(failed.statusCode).toBe(504);
    const nowIso = '2026-12-16T02:00:00.000Z';
    runSql(
      t.ctx.db,
      `UPDATE idempotency_keys SET state = 'processing', error_code = NULL, http_status = NULL, updated_at = ? WHERE user_id = ? AND client_request_id = ?`,
      nowIso,
      session.userId,
      requestId,
    );

    // 未过期 processing → 409（即使内容相同）
    const busy = await postText(t.app, session.token, '饺子', { clientRequestId: requestId });
    expect(busy.statusCode).toBe(409);
    expect((busy.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);

    // 未过期 processing + 不同文本 → 仍是 409
    const busyOther = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: requestId });
    expect(busyOther.statusCode).toBe(409);

    // 时间推进 11 分钟 → 过期 processing 可接管 → 201
    clock.advance(11 * 60 * 1000);
    const takeover = await postText(t.app, session.token, '饺子', { clientRequestId: requestId });
    expect(takeover.statusCode).toBe(201);
    expect((takeover.json() as MutationShape).food).toMatchObject({ food_name: '饺子', calories_kcal: 300 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);
    // 接管后状态为 succeeded；重放 200
    const replay = await postText(t.app, session.token, '饺子', { clientRequestId: requestId });
    expect(replay.statusCode).toBe(200);
    expect((replay.json() as MutationShape).food.id).toBe((takeover.json() as MutationShape).food.id);
  });

  it('幂等键缺失但 food 已存在（键过期被清理的兼容回退）：text 同文本 → 200 重放；不同文本/跨类型 → 409；photo → 200', async () => {
    const t = await newApp({ config: { rateLimitText: 0, rateLimitPhoto: 0 } });
    const session = await registerOnboarded(t.app, 'idem_fallback');
    const textId = crypto.randomUUID();
    const created = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: textId });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json() as MutationShape;
    runSql(t.ctx.db, 'DELETE FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?', session.userId, textId);

    const replay = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: textId });
    expect(replay.statusCode).toBe(200);
    expect((replay.json() as MutationShape).food.id).toBe(createdBody.food.id);
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);

    const diff = await postText(t.app, session.token, '饺子', { clientRequestId: textId });
    expect(diff.statusCode).toBe(409);
    expect((diff.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_CONFLICT');

    // 跨类型：text 的 ID 拿来做 photo → 409
    const { uploadPhoto } = await import('./helpers.js');
    const photoOnText = await uploadPhoto(t.app, session.token, { clientRequestId: textId });
    expect(photoOnText.statusCode).toBe(409);

    // 照片：food 有 image_id，键被清理后同 ID 重放 → 200 原图原记录
    const photoId = crypto.randomUUID();
    const photo = await uploadPhoto(t.app, session.token, { clientRequestId: photoId });
    expect(photo.statusCode).toBe(201);
    const photoBody = photo.json() as MutationShape;
    expect(photoBody.food.image_id).toBeTruthy();
    runSql(t.ctx.db, 'DELETE FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?', session.userId, photoId);

    const photoReplay = await uploadPhoto(t.app, session.token, { clientRequestId: photoId });
    expect(photoReplay.statusCode).toBe(200);
    const replayBody = photoReplay.json() as MutationShape;
    expect(replayBody.food.id).toBe(photoBody.food.id);
    expect(replayBody.food.image_id).toBe(photoBody.food.image_id);
    expect(replayBody.food.food_name).toBe('一碗牛肉面');
    expect(await inspectStorage(t.ctx.db, t.ctx.config.uploadDir)).toEqual({ displayFiles: 1, thumbFiles: 1, imageRows: 1 });

    // 同 ID 拿去做 text → 409
    const textOnPhoto = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: photoId });
    expect(textOnPhoto.statusCode).toBe(409);
  });

  it('并发 in-flight（同 ID 同时提交）：只有一个成功 201，另一个 409 IDEMPOTENCY_CONFLICT；之后重放 200；AI 只调用一次', async () => {
    const { provider, gates, calls } = createGatedProvider();
    const t = await newApp({ aiProvider: provider, config: { rateLimitText: 0, rateLimitPhoto: 0 } });
    const session = await registerOnboarded(t.app, 'idem_race');

    // 文字并发
    const id = crypto.randomUUID();
    const p1 = postText(t.app, session.token, '一碗牛肉面', { clientRequestId: id });
    await waitFor(() => gates.length === 1, '第一个文字请求进入 AI');
    // 第一个请求仍在 processing：第二个同 ID 请求 → 409
    const p1b = postText(t.app, session.token, '一碗牛肉面', { clientRequestId: id });
    const r1b = await p1b;
    expect(r1b.statusCode).toBe(409);
    expect((r1b.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(calls.text).toBe(1);

    gates[0]!.resolve();
    const r1 = await p1;
    expect(r1.statusCode).toBe(201);
    const foodId = (r1.json() as MutationShape).food.id;
    expect(calls.text).toBe(1);
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);

    const replay = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: id });
    expect(replay.statusCode).toBe(200);
    expect((replay.json() as MutationShape).food.id).toBe(foodId);
    expect(calls.text).toBe(1);

    // 照片并发
    const { uploadPhoto } = await import('./helpers.js');
    const photoId = crypto.randomUUID();
    const pp1 = uploadPhoto(t.app, session.token, { clientRequestId: photoId });
    await waitFor(() => gates.length === 2, '第一个照片请求进入 AI');
    const pp2 = uploadPhoto(t.app, session.token, { clientRequestId: photoId });
    const rp2 = await pp2;
    expect(rp2.statusCode).toBe(409);
    expect((rp2.json() as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(calls.photo).toBe(1);

    gates[1]!.resolve();
    const rp1 = await pp1;
    expect(rp1.statusCode).toBe(201);
    const photoFood = (rp1.json() as MutationShape).food;
    expect(calls.photo).toBe(1);
    expect(await inspectStorage(t.ctx.db, t.ctx.config.uploadDir)).toEqual({ displayFiles: 1, thumbFiles: 1, imageRows: 1 });

    const photoReplay = await uploadPhoto(t.app, session.token, { clientRequestId: photoId });
    expect(photoReplay.statusCode).toBe(200);
    expect((photoReplay.json() as MutationShape).food.id).toBe(photoFood.id);
    expect(calls.photo).toBe(1);
    expect(await inspectStorage(t.ctx.db, t.ctx.config.uploadDir)).toEqual({ displayFiles: 1, thumbFiles: 1, imageRows: 1 });
  });
});

describe('AI 每日限额（分类型 + 可选总上限）', () => {
  it('文字限额：达上限后 429 RATE_LIMITED + Retry-After 到次日 00:00（APP_TIMEZONE）；重放不计数；跨天重置', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z'); // 上海 10:00 → 距次日 00:00 14h = 50400s
    const t = await newApp({ now: clock.now, config: { aiDailyTextLimit: 2, rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'daily_text');

    expect((await postText(t.app, session.token, '一碗牛肉面')).statusCode).toBe(201);
    expect((await postText(t.app, session.token, '饺子')).statusCode).toBe(201);
    // 第 3 次 → 429
    const limited = await postText(t.app, session.token, '薯片');
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('50400');
    const limitedBody = limited.json() as { error: { code: string; message: string }; request_id: string };
    expect(limitedBody.error).toEqual({ code: 'RATE_LIMITED', message: '操作太频繁，请稍后再试' });
    expect(limitedBody.request_id).toBe(limited.headers['x-request-id']);
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(2);

    // 重放（同 ID 已成功的记录）不计数、不受限额影响 → 200
    const first = await postText(t.app, session.token, '一碗牛肉面');
    void first;
    // 上面这个“新 ID”实际被限额拦了；改用已成功记录的 ID 重放：
    // 从 DB 里找第一条的 client_request_id
    const row = getRow<{ client_request_id: string }>(
      t.ctx.db,
      "SELECT client_request_id FROM food_entries WHERE user_id = ? AND food_name = '一碗牛肉面'",
      session.userId,
    );
    expect(row).toBeTruthy();
    const replay = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: row!.client_request_id });
    expect(replay.statusCode).toBe(200);
    expect((replay.json() as MutationShape).food.food_name).toBe('一碗牛肉面');

    // 跨天：+24h（上海 12-17 10:00）→ 配额重置，Retry-After 仍为 50400
    clock.advance(DAY);
    const nextDay = await postText(t.app, session.token, '薯片');
    expect(nextDay.statusCode).toBe(201);
    expect((nextDay.json() as MutationShape).food).toMatchObject({ food_name: '薯片', calories_kcal: 368, date: '2026-12-17' });
    // 新的一天配额=2：再记 1 条成功，第 2 条（总第 3 条）→ 429
    expect((await postText(t.app, session.token, '沙拉')).statusCode).toBe(201);
    const limitedAgain = await postText(t.app, session.token, '饺子');
    expect(limitedAgain.statusCode).toBe(429);
    expect(limitedAgain.headers['retry-after']).toBe('50400');
  });

  it('失败也计数：AI 失败（503/504/422/502）消耗当日配额；重放不消耗', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now, config: { aiDailyTextLimit: 1, rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'daily_fail_counts');

    const failed = await postText(t.app, session.token, '一碗牛肉面', { scenario: 'unavailable' });
    expect(failed.statusCode).toBe(503);
    // 配额已用尽 → 下一次（新 ID）429
    const limited = await postText(t.app, session.token, '饺子');
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('50400');
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);

    // 同 ID 用原文本重试（失败重试允许）→ 仍 429（配额未恢复）
    const row = getRow<{ client_request_id: string }>(
      t.ctx.db,
      "SELECT client_request_id FROM idempotency_keys WHERE user_id = ? AND error_code = 'AI_UNAVAILABLE' ORDER BY created_at ASC, rowid ASC LIMIT 1",
      session.userId,
    );
    expect(row).toBeTruthy();
    const retry = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: row!.client_request_id });
    expect(retry.statusCode).toBe(429);
    expect(retry.headers['retry-after']).toBe('50400');
    // 同 ID 重试 429 不会把键变成 succeeded
    const key = getRow<{ state: string }>(
      t.ctx.db,
      'SELECT state FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?',
      session.userId,
      row!.client_request_id,
    );
    expect(key?.state).toBe('failed');
  });

  it('照片与文字限额独立：照片失败消耗照片配额；文字不受影响', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now, config: { aiDailyPhotoLimit: 1, aiDailyTextLimit: 5, rateLimitPhoto: 0, rateLimitText: 0 } });
    const session = await registerOnboarded(t.app, 'daily_photo');
    const { uploadPhoto } = await import('./helpers.js');

    const photoFail = await uploadPhoto(t.app, session.token, { scenario: 'unavailable' });
    expect(photoFail.statusCode).toBe(503);
    const photoLimited = await uploadPhoto(t.app, session.token, {});
    expect(photoLimited.statusCode).toBe(429);
    expect(photoLimited.headers['retry-after']).toBe('50400');
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
    expect(await inspectStorage(t.ctx.db, t.ctx.config.uploadDir)).toEqual({ displayFiles: 0, thumbFiles: 0, imageRows: 0 });

    // 文字仍可用
    const text = await postText(t.app, session.token, '饺子');
    expect(text.statusCode).toBe(201);
    expect((text.json() as MutationShape).food.food_name).toBe('饺子');

    // 文字限额 5：再 4 条（共 5）成功，第 6 条 429
    for (const textValue of ['一碗牛肉面', '薯片', '沙拉', '水']) {
      const res = await postText(t.app, session.token, textValue);
      expect(res.statusCode, textValue).toBe(201);
    }
    const textLimited = await postText(t.app, session.token, '薯片');
    expect(textLimited.statusCode).toBe(429);
    expect(textLimited.headers['retry-after']).toBe('50400');
    // 照片仍受自己的限额（已用完）→ 429
    const photoStillLimited = await uploadPhoto(t.app, session.token, {});
    expect(photoStillLimited.statusCode).toBe(429);
  });

  it('可选总上限 AI_DAILY_LIMIT：文字+照片合计受限；按类型与总上限同时生效', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now, config: { aiDailyLimit: 2, aiDailyTextLimit: 100, aiDailyPhotoLimit: 100, rateLimitText: 0, rateLimitPhoto: 0 } });
    const session = await registerOnboarded(t.app, 'daily_total');
    const { uploadPhoto } = await import('./helpers.js');

    expect((await postText(t.app, session.token, '一碗牛肉面')).statusCode).toBe(201);
    expect((await uploadPhoto(t.app, session.token, {})).statusCode).toBe(201);
    // 合计已达 2 → 文字与照片都 429
    const textLimited = await postText(t.app, session.token, '饺子');
    expect(textLimited.statusCode).toBe(429);
    expect(textLimited.headers['retry-after']).toBe('50400');
    const photoLimited = await uploadPhoto(t.app, session.token, {});
    expect(photoLimited.statusCode).toBe(429);
    expect(photoLimited.headers['retry-after']).toBe('50400');

    // 跨天重置
    clock.advance(DAY);
    expect((await postText(t.app, session.token, '饺子')).statusCode).toBe(201);
    // 消费 1 次后剩 1 次：照片可用
    expect((await uploadPhoto(t.app, session.token, {})).statusCode).toBe(201);
    // 第 3 次 → 429
    expect((await postText(t.app, session.token, '薯片')).statusCode).toBe(429);
  });

  it('每小时文字限流与 AI 每日限额相互独立：小时限流 429 带 Retry-After；已成功记录的重放不受小时限流影响', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now, config: { rateLimitText: 2, aiDailyTextLimit: 100 } });
    const session = await registerOnboarded(t.app, 'hourly_text');

    const firstId = crypto.randomUUID();
    expect((await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: firstId })).statusCode).toBe(201);
    expect((await postText(t.app, session.token, '饺子')).statusCode).toBe(201);
    // 第 3 次/小时 → 429（小时限流；Retry-After ≈ 3600）
    const limited = await postText(t.app, session.token, '薯片');
    expect(limited.statusCode).toBe(429);
    expect((limited.json() as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
    const retryAfter = Number(limited.headers['retry-after']);
    expect(Number.isFinite(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(3600);
    expect(retryAfter).toBeGreaterThan(3500);
    // 每日配额仍充足（100）：说明是小时限流而非每日限额
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(2);

    // 重放第一条（同 ID 已成功）→ 200，不经过 run、不受小时限流影响
    const replay = await postText(t.app, session.token, '一碗牛肉面', { clientRequestId: firstId });
    expect(replay.statusCode).toBe(200);

    // 61 分钟后窗口滑出 → 成功
    clock.advance(61 * 60 * 1000);
    const afterWindow = await postText(t.app, session.token, '薯片');
    expect(afterWindow.statusCode).toBe(201);
  });
});
