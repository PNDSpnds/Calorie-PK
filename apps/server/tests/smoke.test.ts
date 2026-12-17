import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, makeJpeg, type TestApp } from './helpers.js';

/**
 * 真实监听 + fetch 冒烟：app.listen(0) + 原生 fetch（含 FormData multipart 上传）。
 * 覆盖 health → register → onboarding → 文字食物 → 照片上传 → 媒体读取 → 配对 → 房间 → 解绑 → 404 全链路。
 */
describe('真实监听 + fetch 冒烟', () => {
  let testApp: TestApp;
  let baseUrl: string;

  beforeAll(async () => {
    testApp = await createTestApp();
    await testApp.app.listen({ port: 0, host: '127.0.0.1' });
    const address = testApp.app.server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await testApp.close();
  });

  async function api(
    method: string,
    path: string,
    options: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    return fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  }

  it('完整用户旅程（真实 HTTP + multipart FormData）', async () => {
    // 1) health（公开、带 X-Request-Id）
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-request-id')).toBeTruthy();
    const health = (await healthRes.json()) as { ok: boolean; ai: string; name: string };
    expect(health.ok).toBe(true);
    expect(health.ai).toBe('mock');
    expect(health.name).toBe('热量PK');

    // 2) register A
    const registerA = await api('POST', '/api/auth/register', {
      body: { username: 'smoke_a', password: 'password123' },
    });
    expect(registerA.status).toBe(201);
    const a = (await registerA.json()) as { token: string; user: { id: string; onboarding_completed: boolean } };
    expect(a.user.onboarding_completed).toBe(false);

    // 3) onboarding A（170 / 65.5 → 目标 63.6）
    const onboardingA = await api('POST', '/api/onboarding', {
      token: a.token,
      body: { height_cm: 170, weight_kg: 65.5 },
    });
    expect(onboardingA.status).toBe(200);
    const onboardingBody = (await onboardingA.json()) as { user: { onboarding_completed: boolean } };
    expect(onboardingBody.user.onboarding_completed).toBe(true);

    // 4) 文字食物
    const textRes = await api('POST', '/api/foods/text', {
      token: a.token,
      body: { text: '一碗牛肉面', client_request_id: crypto.randomUUID() },
    });
    expect(textRes.status).toBe(201);
    const textBody = (await textRes.json()) as { food: { food_name: string; calories_kcal: number }; total_calories: number };
    expect(textBody.food.food_name).toBe('一碗牛肉面');
    expect(textBody.food.calories_kcal).toBe(520);
    expect(textBody.total_calories).toBe(520);

    // 5) 照片上传（FormData + Blob，原生 fetch 自动带 boundary）
    const jpeg = await makeJpeg();
    const form = new FormData();
    form.append('client_request_id', crypto.randomUUID());
    form.append('image', new Blob([jpeg], { type: 'image/jpeg' }), 'lunch.jpg');
    const photoRes = await fetch(`${baseUrl}/api/foods/photo`, {
      method: 'POST',
      headers: { authorization: `Bearer ${a.token}` },
      body: form,
    });
    expect(photoRes.status).toBe(201);
    const photoBody = (await photoRes.json()) as {
      food: { food_name: string; calories_kcal: number; image_id: string; source_label: string };
      total_calories: number;
    };
    expect(photoBody.food.food_name).toBe('一碗牛肉面');
    expect(photoBody.food.calories_kcal).toBe(520);
    expect(photoBody.food.source_label).toBe('AI 估算');
    const imageId = photoBody.food.image_id;
    expect(imageId).toMatch(/^[0-9a-f-]{36}$/);

    // 6) 媒体读取（所有者）
    const mediaRes = await fetch(`${baseUrl}/api/media/${imageId}?variant=display`, {
      headers: { authorization: `Bearer ${a.token}` },
    });
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('content-type')).toBe('image/jpeg');
    expect(mediaRes.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    const displayBytes = Buffer.from(await mediaRes.arrayBuffer());
    expect(displayBytes.length).toBeGreaterThan(100);
    expect(displayBytes[0]).toBe(0xff);
    expect(displayBytes[1]).toBe(0xd8);

    // 7) register + onboarding B
    const registerB = await api('POST', '/api/auth/register', {
      body: { username: 'smoke_b', password: 'password123' },
    });
    expect(registerB.status).toBe(201);
    const b = (await registerB.json()) as { token: string };
    const onboardingB = await api('POST', '/api/onboarding', {
      token: b.token,
      body: { height_cm: 160, weight_kg: 50 },
    });
    expect(onboardingB.status).toBe(200);

    // 8) 未配对房间：A 拿到连接码
    const roomARes = await api('GET', '/api/room', { token: a.token });
    expect(roomARes.status).toBe(200);
    const roomA = (await roomARes.json()) as { paired: boolean; my_code: string };
    expect(roomA.paired).toBe(false);
    expect(roomA.my_code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);

    // 9) B 预览并确认 A 的码（小写 + 空格容错）
    const previewRes = await api('POST', '/api/pairing/preview', {
      token: b.token,
      body: { code: ` ${roomA.my_code.toLowerCase()} ` },
    });
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as { partner: { nickname: string } };
    expect(preview.partner.nickname).toBe('smoke_a');

    const confirmRes = await api('POST', '/api/pairing/confirm', {
      token: b.token,
      body: { code: roomA.my_code },
    });
    expect(confirmRes.status).toBe(201);
    const confirm = (await confirmRes.json()) as {
      paired: boolean;
      my_code: string;
      me: { nickname: string; total_calories: number; food_count: number; has_records: boolean };
      rooms: Array<{
        id: string;
        paired_date: string;
        paired_at: string;
        updated_at: string;
        other: { nickname: string; total_calories: number; food_count: number; has_records: boolean };
      }>;
    };
    expect(confirm.paired).toBe(true);
    expect(confirm.my_code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(confirm.me.nickname).toBe('smoke_b');
    expect(confirm.rooms).toHaveLength(1);
    expect(confirm.rooms[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(confirm.rooms[0].paired_date).toBe('2026-12-16');
    expect(confirm.rooms[0].other.nickname).toBe('smoke_a');
    expect(confirm.rooms[0].other.total_calories).toBe(1040);
    expect(confirm.rooms[0].other.food_count).toBe(2);
    expect(confirm.rooms[0].other.has_records).toBe(true);

    // 10) B 读 A 的照片：thumb 可读、display 不可读（404）
    const partnerThumb = await fetch(`${baseUrl}/api/media/${imageId}?variant=thumb`, {
      headers: { authorization: `Bearer ${b.token}` },
    });
    expect(partnerThumb.status).toBe(200);
    expect(partnerThumb.headers.get('content-type')).toBe('image/jpeg');
    const partnerDisplay = await fetch(`${baseUrl}/api/media/${imageId}?variant=display`, {
      headers: { authorization: `Bearer ${b.token}` },
    });
    expect(partnerDisplay.status).toBe(404);
    expect(((await partnerDisplay.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');

    // 11) A 的 room 视图：me 是自己、other 是 B
    const roomAfter = (await (await api('GET', '/api/room', { token: a.token })).json()) as {
      paired: boolean;
      me: { nickname: string; total_calories: number };
      rooms: Array<{ id: string; other: { nickname: string; has_records: boolean } }>;
    };
    expect(roomAfter.paired).toBe(true);
    expect(roomAfter.me.nickname).toBe('smoke_a');
    expect(roomAfter.me.total_calories).toBe(1040);
    expect(roomAfter.rooms).toHaveLength(1);
    expect(roomAfter.rooms[0].id).toBe(confirm.rooms[0].id);
    expect(roomAfter.rooms[0].other.nickname).toBe('smoke_b');
    expect(roomAfter.rooms[0].other.has_records).toBe(false);

    // 12) 解绑（按房间 id）
    const unbindRes = await api('DELETE', `/api/pairing/${confirm.rooms[0].id}`, { token: a.token });
    expect(unbindRes.status).toBe(200);
    expect((await unbindRes.json()) as { room_id: string; today: string; remaining_rooms: number }).toEqual({
      room_id: confirm.rooms[0].id,
      today: '2026-12-16',
      remaining_rooms: 0,
    });

    // 13) 解绑后：B 读 A 的照片 → 404；A（所有者）仍可读
    const partnerAfterUnbind = await fetch(`${baseUrl}/api/media/${imageId}?variant=thumb`, {
      headers: { authorization: `Bearer ${b.token}` },
    });
    expect(partnerAfterUnbind.status).toBe(404);
    const ownerAfterUnbind = await fetch(`${baseUrl}/api/media/${imageId}?variant=thumb`, {
      headers: { authorization: `Bearer ${a.token}` },
    });
    expect(ownerAfterUnbind.status).toBe(200);

    // 14) 未知路由 → 404 envelope；畸形 JSON → 400 envelope
    const notFound = await fetch(`${baseUrl}/api/nope`);
    expect(notFound.status).toBe(404);
    const notFoundBody = (await notFound.json()) as { error: { code: string }; request_id: string };
    expect(notFoundBody.error.code).toBe('NOT_FOUND');
    expect(notFoundBody.request_id).toBeTruthy();

    const badJson = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"username": "smoke_a", ',
    });
    expect(badJson.status).toBe(400);
    expect(((await badJson.json()) as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
  });
});
