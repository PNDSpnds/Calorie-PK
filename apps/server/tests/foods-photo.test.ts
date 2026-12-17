import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { allRows, getRow } from '../src/db/index.js';
import { inspectStorage } from '../src/media/cleanup.js';
import {
  authed,
  createClock,
  createTestApp,
  makeGif,
  makeJpeg,
  makePng,
  postText,
  registerOnboarded,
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
}

interface MutationShape {
  food: FoodShape;
  total_calories: number;
  food_count: number;
}

interface ErrorShape {
  error: { code: string; message: string };
  request_id: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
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

async function storageOf(t: TestApp) {
  return inspectStorage(t.ctx.db, t.ctx.config.uploadDir);
}

async function tempEntries(t: TestApp): Promise<string[]> {
  try {
    return await fs.readdir(t.ctx.config.tempDir);
  } catch {
    return [];
  }
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return (await fs.readdir(dir)).sort();
  } catch {
    return [];
  }
}

async function readImageMeta(filePath: string) {
  return sharp(filePath).metadata();
}

/** 构造带 EXIF Orientation=6 的 JPEG（40×20 像素，需顺时针旋转 90° 才正）。 */
async function makeExifRotatedJpeg(): Promise<Buffer> {
  return sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 200, g: 30, b: 30 } } })
    .jpeg({ quality: 90 })
    .withMetadata({ orientation: 6 })
    .toBuffer();
}

describe('照片识别成功路径与存储', () => {
  it('默认照片 → 201 一碗牛肉面 520 ai_estimate；仅落 display/thumb 各一张，无原图/工作图；DB 与 daily_totals 一致', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'photo_ok');
    const requestId = crypto.randomUUID();

    const res = await uploadPhoto(t.app, session.token, { clientRequestId: requestId });
    expect(res.statusCode).toBe(201);
    expect(res.headers['x-request-id']).toBeTruthy();
    const body = res.json() as MutationShape;

    expect(Object.keys(body.food).sort()).toEqual(FOOD_KEYS);
    expect(body.food).toMatchObject({
      date: '2026-12-16',
      food_name: '一碗牛肉面',
      calories_kcal: 520,
      source_label: 'AI 估算',
      result_type: 'ai_estimate',
      raw_text: null,
      edited_by_user: false,
      created_at: '2026-12-16T02:00:00.000Z',
      updated_at: '2026-12-16T02:00:00.000Z',
    });
    expect(body.food.id).toMatch(UUID_RE);
    expect(body.food.image_id).toMatch(UUID_RE);
    expect(body.food.basis).toContain('一碗牛肉面');
    expect(body.total_calories).toBe(520);
    expect(body.food_count).toBe(1);

    // 存储：只落 display/thumb 各一张，不保留原图与工作图
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });
    const imageId = body.food.image_id!;
    expect(await listDir(path.join(t.ctx.config.uploadDir, 'display'))).toEqual([`${imageId}.jpg`]);
    expect(await listDir(path.join(t.ctx.config.uploadDir, 'thumb'))).toEqual([`${imageId}.jpg`]);
    expect(await listDir(t.ctx.config.uploadDir)).toEqual(['display', 'thumb']);
    expect(await tempEntries(t)).toEqual([]);

    const displayMeta = await readImageMeta(path.join(t.ctx.config.uploadDir, 'display', `${imageId}.jpg`));
    expect(displayMeta.format).toBe('jpeg');
    expect(displayMeta.width).toBe(64);
    expect(displayMeta.height).toBe(48);
    expect(displayMeta.orientation).toBeUndefined();
    const thumbMeta = await readImageMeta(path.join(t.ctx.config.uploadDir, 'thumb', `${imageId}.jpg`));
    expect(thumbMeta.format).toBe('jpeg');
    expect(thumbMeta.width).toBe(64);
    expect(thumbMeta.height).toBe(48);

    // DB 行
    const foodRow = getRow<{ image_id: string; raw_text: string | null; client_request_id: string }>(
      t.ctx.db,
      'SELECT image_id, raw_text, client_request_id FROM food_entries WHERE id = ?',
      body.food.id,
    );
    expect(foodRow).toEqual({ image_id: imageId, raw_text: null, client_request_id: requestId });
    expect(allRows(t.ctx.db, 'SELECT id FROM images')).toHaveLength(1);
    expect(getRow(t.ctx.db, 'SELECT date, total_calories, food_count FROM daily_totals WHERE user_id = ?', session.userId)).toMatchObject({
      date: '2026-12-16',
      total_calories: 520,
      food_count: 1,
    });
    // 未配对：不产生 pk_days
    expect(allRows(t.ctx.db, 'SELECT * FROM pk_days')).toHaveLength(0);
  });

  it('大图 1400×900 → display 960×617、thumb 320×206；PNG 与 WebP 也被接受', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'photo_sizes');

    const big = await makeJpeg(1400, 900);
    const bigRes = await uploadPhoto(t.app, session.token, { image: big, filename: 'big.jpg' });
    expect(bigRes.statusCode).toBe(201);
    const bigBody = bigRes.json() as MutationShape;
    const imageId = bigBody.food.image_id!;
    const displayMeta = await readImageMeta(path.join(t.ctx.config.uploadDir, 'display', `${imageId}.jpg`));
    expect({ width: displayMeta.width, height: displayMeta.height }).toEqual({ width: 960, height: 617 });
    const thumbMeta = await readImageMeta(path.join(t.ctx.config.uploadDir, 'thumb', `${imageId}.jpg`));
    expect({ width: thumbMeta.width, height: thumbMeta.height }).toEqual({ width: 320, height: 206 });

    const png = await makePng(80, 60);
    const pngRes = await uploadPhoto(t.app, session.token, { image: png, filename: 'meal.png', contentType: 'image/png' });
    expect(pngRes.statusCode).toBe(201);
    const pngBody = pngRes.json() as MutationShape;
    const pngMeta = await readImageMeta(path.join(t.ctx.config.uploadDir, 'display', `${pngBody.food.image_id}.jpg`));
    expect(pngMeta.format).toBe('jpeg');
    expect({ width: pngMeta.width, height: pngMeta.height }).toEqual({ width: 80, height: 60 });

    const webp = await sharp({ create: { width: 70, height: 50, channels: 3, background: { r: 10, g: 120, b: 200 } } })
      .webp()
      .toBuffer();
    const webpRes = await uploadPhoto(t.app, session.token, { image: webp, filename: 'meal.webp', contentType: 'image/webp' });
    expect(webpRes.statusCode).toBe(201);
    expect(await storageOf(t)).toEqual({ imageRows: 3, displayFiles: 3, thumbFiles: 3 });
  });

  it('label 触发：文件名含 label（大小写不敏感）→ 薯片 520 nutrition_label 营养表；场景头 label 同样生效且优先于文件名；文字请求忽略 label', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'photo_label');

    // 文件名 label
    const byName = await uploadPhoto(t.app, session.token, { filename: 'label.jpg' });
    expect(byName.statusCode).toBe(201);
    const nameBody = byName.json() as MutationShape;
    expect(nameBody.food).toMatchObject({
      food_name: '薯片',
      calories_kcal: 520,
      result_type: 'nutrition_label',
      source_label: '营养表',
      raw_text: null,
      edited_by_user: false,
    });
    expect(nameBody.food.basis).toContain('营养成分表');
    expect(nameBody.food.image_id).toMatch(UUID_RE);

    // 大小写不敏感
    const upper = await uploadPhoto(t.app, session.token, { filename: 'LABEL.JPG' });
    expect(upper.statusCode).toBe(201);
    expect((upper.json() as MutationShape).food).toMatchObject({ food_name: '薯片', result_type: 'nutrition_label' });

    // 场景头 label（文件名不含 label）
    const byHeader = await uploadPhoto(t.app, session.token, { filename: 'meal.jpg', scenario: 'label' });
    expect(byHeader.statusCode).toBe(201);
    expect((byHeader.json() as MutationShape).food).toMatchObject({ food_name: '薯片', result_type: 'nutrition_label', source_label: '营养表' });

    // 场景头优先于文件名：estimate 头 + label 文件名 → 估算
    const headerWins = await uploadPhoto(t.app, session.token, { filename: 'label.jpg', scenario: 'estimate' });
    expect(headerWins.statusCode).toBe(201);
    const headerBody = headerWins.json() as MutationShape;
    expect(headerBody.food).toMatchObject({ food_name: '一碗牛肉面', calories_kcal: 520, result_type: 'ai_estimate', source_label: 'AI 估算' });

    // not_food 头优先于 label 文件名 → 422
    const notFoodWins = await uploadPhoto(t.app, session.token, { filename: 'label.jpg', scenario: 'not_food' });
    expect(notFoodWins.statusCode).toBe(422);
    expect((notFoodWins.json() as ErrorShape).error.code).toBe('FOOD_NOT_RECOGNIZED');

    // 文字请求忽略 label 场景头（永不 nutrition_label）
    const text = await postText(t.app, session.token, '一碗牛肉面', { scenario: 'label' });
    expect(text.statusCode).toBe(201);
    const textBody = text.json() as MutationShape;
    expect(textBody.food).toMatchObject({
      food_name: '一碗牛肉面',
      calories_kcal: 520,
      result_type: 'ai_estimate',
      source_label: 'AI 估算',
      image_id: null,
    });
  });

  it('EXIF Orientation=6 的 40×20 图自动旋转 → display 20×40，且输出不带方向标记', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'photo_exif');
    const exifJpeg = await makeExifRotatedJpeg();

    // 确认测试素材确实带 EXIF 方向
    const srcMeta = await sharp(exifJpeg).metadata();
    expect({ width: srcMeta.width, height: srcMeta.height, orientation: srcMeta.orientation }).toEqual({
      width: 40,
      height: 20,
      orientation: 6,
    });

    const res = await uploadPhoto(t.app, session.token, { image: exifJpeg, filename: 'rotated.jpg' });
    expect(res.statusCode).toBe(201);
    const imageId = (res.json() as MutationShape).food.image_id!;
    const displayMeta = await readImageMeta(path.join(t.ctx.config.uploadDir, 'display', `${imageId}.jpg`));
    expect({ width: displayMeta.width, height: displayMeta.height }).toEqual({ width: 20, height: 40 });
    expect(displayMeta.orientation).toBeUndefined();
    const thumbMeta = await readImageMeta(path.join(t.ctx.config.uploadDir, 'thumb', `${imageId}.jpg`));
    expect({ width: thumbMeta.width, height: thumbMeta.height }).toEqual({ width: 20, height: 40 });
  });

  it('照片记录手动修正后：source_label=手动修正、result_type 保留、图片仍可读；同 ID 重放返回修正后的当前记录', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now });
    const session = await registerOnboarded(t.app, 'photo_patch');
    const requestId = crypto.randomUUID();

    const first = await uploadPhoto(t.app, session.token, { filename: 'label.jpg', clientRequestId: requestId });
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as MutationShape;
    const imageId = firstBody.food.image_id!;

    const patch = await t.app.inject({
      method: 'PATCH',
      url: `/api/foods/${firstBody.food.id}`,
      headers: authed(session.token),
      payload: { food_name: '薯片（修正）', calories_kcal: 400 },
    });
    expect(patch.statusCode).toBe(200);
    const patchBody = patch.json() as MutationShape;
    expect(patchBody.food).toMatchObject({
      id: firstBody.food.id,
      food_name: '薯片（修正）',
      calories_kcal: 400,
      source_label: '手动修正',
      edited_by_user: true,
      result_type: 'nutrition_label',
      image_id: imageId,
      raw_text: null,
      created_at: '2026-12-16T02:00:00.000Z',
      updated_at: '2026-12-16T02:00:00.000Z',
    });
    expect(patchBody.total_calories).toBe(400);

    // 重放：带不同图片、同 ID → 200 当前记录（已修正），不再处理图片
    const replay = await uploadPhoto(t.app, session.token, { image: await makeJpeg(90, 70), filename: 'another.jpg', clientRequestId: requestId });
    expect(replay.statusCode).toBe(200);
    const replayBody = replay.json() as MutationShape;
    expect(replayBody.food).toEqual(patchBody.food);
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });

    // 媒体仍可读（属主）
    const media = await t.app.inject({ method: 'GET', url: `/api/media/${imageId}?variant=display`, headers: authed(session.token) });
    expect(media.statusCode).toBe(200);
    expect(media.headers['content-type']).toBe('image/jpeg');
    expect(media.rawPayload.length).toBeGreaterThan(100);
  });
});

describe('照片 Mock 失败场景：不落库、不落文件、无临时残留', () => {
  const cases: Array<{
    scenario: string;
    status: number;
    code: string;
    message: string;
    filename?: string;
  }> = [
    { scenario: 'not_food', status: 422, code: 'FOOD_NOT_RECOGNIZED', message: '没认出这是什么食物，换一张清晰的照片，或改用文字描述试试' },
    { scenario: 'invalid_json', status: 502, code: 'AI_INVALID_RESPONSE', message: '识别结果异常，请重试' },
    { scenario: 'missing_field', status: 502, code: 'AI_INVALID_RESPONSE', message: '识别结果异常，请重试' },
    { scenario: 'timeout', status: 504, code: 'AI_TIMEOUT', message: '识别超时了，请重试' },
    { scenario: 'unavailable', status: 503, code: 'AI_UNAVAILABLE', message: '识别服务暂时不可用，请稍后重试' },
    { scenario: '', status: 422, code: 'FOOD_NOT_RECOGNIZED', message: '没认出这是什么食物，换一张清晰的照片，或改用文字描述试试', filename: 'nofood.jpg' },
    { scenario: '', status: 502, code: 'AI_INVALID_RESPONSE', message: '识别结果异常，请重试', filename: 'invalid-json.jpg' },
    { scenario: '', status: 502, code: 'AI_INVALID_RESPONSE', message: '识别结果异常，请重试', filename: 'no-field.jpg' },
    { scenario: '', status: 504, code: 'AI_TIMEOUT', message: '识别超时了，请重试', filename: 'timeout.jpg' },
    { scenario: '', status: 503, code: 'AI_UNAVAILABLE', message: '识别服务暂时不可用，请稍后重试', filename: 'unavailable.jpg' },
  ];

  it('场景头与文件名触发的 5 类错误：错误码/文案/request_id 正确，DB 0 记录、upload 0 文件、temp 0 残留、幂等键 failed', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'photo_fail');

    for (const c of cases) {
      const requestId = crypto.randomUUID();
      const res = await uploadPhoto(t.app, session.token, {
        clientRequestId: requestId,
        scenario: c.scenario === '' ? undefined : c.scenario,
        filename: c.filename,
      });
      expect(res.statusCode, `${c.scenario || c.filename}`).toBe(c.status);
      const body = res.json() as ErrorShape;
      expect(body.error, `${c.scenario || c.filename}`).toEqual({ code: c.code, message: c.message });
      expect(body.request_id).toBe(res.headers['x-request-id']);
      // 无配对 → 无任何记录/文件
      expect(await storageOf(t), `${c.scenario || c.filename} storage`).toEqual({ imageRows: 0, displayFiles: 0, thumbFiles: 0 });
      expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
      expect(allRows(t.ctx.db, 'SELECT id FROM images')).toHaveLength(0);
      expect(await tempEntries(t)).toEqual([]);
      const key = getRow<{ state: string; error_code: string; http_status: number; food_id: string | null }>(
        t.ctx.db,
        'SELECT state, error_code, http_status, food_id FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?',
        session.userId,
        requestId,
      );
      expect(key, `${c.scenario || c.filename} key`).toEqual({ state: 'failed', error_code: c.code, http_status: c.status, food_id: null });
    }

    // 失败后同 ID 原图重试成功（不因之前的失败被永久卡住）
    const lastKey = getRow<{ client_request_id: string }>(
      t.ctx.db,
      "SELECT client_request_id FROM idempotency_keys WHERE user_id = ? AND state = 'failed' ORDER BY rowid DESC LIMIT 1",
      session.userId,
    );
    expect(lastKey).toBeTruthy();
    const retry = await uploadPhoto(t.app, session.token, { clientRequestId: lastKey!.client_request_id });
    expect(retry.statusCode).toBe(201);
    expect((retry.json() as MutationShape).food.food_name).toBe('一碗牛肉面');
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);
  });

  it('照片失败后同 ID 重试允许换图；成功重放不重复处理图片（换图/甚至坏字节也返回原记录，不落新文件）', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'photo_replay_image');
    const requestId = crypto.randomUUID();

    const failed = await uploadPhoto(t.app, session.token, { image: await makeJpeg(64, 48), filename: 'a.jpg', scenario: 'unavailable', clientRequestId: requestId });
    expect(failed.statusCode).toBe(503);
    expect(await storageOf(t)).toEqual({ imageRows: 0, displayFiles: 0, thumbFiles: 0 });

    // 同 ID 换一张图重试 → 成功
    const retry = await uploadPhoto(t.app, session.token, { image: await makeJpeg(80, 60), filename: 'b.jpg', clientRequestId: requestId });
    expect(retry.statusCode).toBe(201);
    const retryBody = retry.json() as MutationShape;
    expect(retryBody.food.image_id).toMatch(UUID_RE);

    // 重放：再次换图 → 200 原记录，image_id 不变，不新增文件
    const replay = await uploadPhoto(t.app, session.token, { image: await makeJpeg(90, 70), filename: 'c.jpg', clientRequestId: requestId });
    expect(replay.statusCode).toBe(200);
    const replayBody = replay.json() as MutationShape;
    expect(replayBody.food.id).toBe(retryBody.food.id);
    expect(replayBody.food.image_id).toBe(retryBody.food.image_id);
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });

    // 重放即使带非图片字节也不校验图片（幂等重放不处理图片）
    const replayGarbage = await uploadPhoto(t.app, session.token, { image: Buffer.from('not an image at all'), filename: 'garbage.jpg', clientRequestId: requestId });
    expect(replayGarbage.statusCode).toBe(200);
    expect((replayGarbage.json() as MutationShape).food.id).toBe(retryBody.food.id);
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });
  });
});

describe('图片校验：类型/魔数/大小/像素/损坏', () => {
  it('非图片字节、伪造扩展名、GIF、损坏 JPEG → 400 IMAGE_INVALID；有效 JPEG 即使文件名 .txt 也接受（按魔数校验）', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'photo_invalid');
    const invalidCases: Array<{ label: string; image: Buffer; filename: string; contentType: string }> = [
      { label: '非图片字节 + .jpg', image: Buffer.from('this is definitely not an image'), filename: 'fake.jpg', contentType: 'image/jpeg' },
      { label: 'GIF', image: await makeGif(), filename: 'anim.gif', contentType: 'image/gif' },
      { label: '截断的 JPEG', image: (await makeJpeg()).subarray(0, 40), filename: 'broken.jpg', contentType: 'image/jpeg' },
      { label: '只有 SOI 的垃圾字节', image: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(48, 0x11)]), filename: 'soi.jpg', contentType: 'image/jpeg' },
      { label: '空文件', image: Buffer.alloc(0), filename: 'empty.jpg', contentType: 'image/jpeg' },
    ];
    for (const c of invalidCases) {
      const requestId = crypto.randomUUID();
      const res = await uploadPhoto(t.app, session.token, { image: c.image, filename: c.filename, contentType: c.contentType, clientRequestId: requestId });
      expect(res.statusCode, c.label).toBe(400);
      const body = res.json() as ErrorShape;
      expect(body.error, c.label).toEqual({ code: 'IMAGE_INVALID', message: '这张图片无法识别，请重新拍摄' });
      expect(body.request_id).toBe(res.headers['x-request-id']);
      expect(await storageOf(t), c.label).toEqual({ imageRows: 0, displayFiles: 0, thumbFiles: 0 });
      expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
      expect(await tempEntries(t)).toEqual([]);
      const key = getRow<{ state: string; error_code: string; http_status: number }>(
        t.ctx.db,
        'SELECT state, error_code, http_status FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?',
        session.userId,
        requestId,
      );
      expect(key, c.label).toEqual({ state: 'failed', error_code: 'IMAGE_INVALID', http_status: 400 });
    }
    // 说明：失败后同 ID 换有效图重试的覆盖见下一个 it（本循环每轮都必须保持零残留，故不在循环内制造成功记录）。

    // 有效 JPEG 但文件名/Content-Type 伪装成 .txt → 仍按内容接受
    const valid = await uploadPhoto(t.app, session.token, { image: await makeJpeg(), filename: 'photo.txt', contentType: 'text/plain' });
    expect(valid.statusCode).toBe(201);
    expect((valid.json() as MutationShape).food.food_name).toBe('一碗牛肉面');
  });

  it('IMAGE_INVALID 失败后同 ID 换有效图重试 → 201；不会新增旧失败残留', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'photo_invalid_retry');
    const requestId = crypto.randomUUID();
    const bad = await uploadPhoto(t.app, session.token, { image: Buffer.from('nope'), clientRequestId: requestId });
    expect(bad.statusCode).toBe(400);
    expect(await storageOf(t)).toEqual({ imageRows: 0, displayFiles: 0, thumbFiles: 0 });
    const retry = await uploadPhoto(t.app, session.token, { image: await makeJpeg(), clientRequestId: requestId });
    expect(retry.statusCode).toBe(201);
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);
  });

  it('超出 MAX_UPLOAD_BYTES → 413 IMAGE_TOO_LARGE；不落库不落文件', async () => {
    const t = await newApp({ config: { maxUploadBytes: 200 } });
    const session = await registerOnboarded(t.app, 'photo_too_large');
    const image = await makeJpeg(64, 48);
    expect(image.length).toBeGreaterThan(200);

    const res = await uploadPhoto(t.app, session.token, { image, filename: 'big.jpg' });
    expect(res.statusCode).toBe(413);
    const body = res.json() as ErrorShape;
    expect(body.error).toEqual({ code: 'IMAGE_TOO_LARGE', message: '图片太大了，请重新拍摄' });
    expect(body.request_id).toBe(res.headers['x-request-id']);
    expect(await storageOf(t)).toEqual({ imageRows: 0, displayFiles: 0, thumbFiles: 0 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
    expect(allRows(t.ctx.db, 'SELECT client_request_id FROM idempotency_keys')).toHaveLength(0);
    expect(await tempEntries(t)).toEqual([]);
  });

  it('像素超限 → 413 IMAGE_TOO_LARGE；同 ID 换合规小图重试 → 201；失败键记录 IMAGE_TOO_LARGE/413', async () => {
    const t = await newApp({ config: { maxImagePixels: 100 } });
    const session = await registerOnboarded(t.app, 'photo_pixel_limit');
    const requestId = crypto.randomUUID();

    // 11×10 = 110 px > 100
    const tooMany = await uploadPhoto(t.app, session.token, { image: await makeJpeg(11, 10), filename: 'big-pixels.jpg', clientRequestId: requestId });
    expect(tooMany.statusCode).toBe(413);
    expect((tooMany.json() as ErrorShape).error).toEqual({ code: 'IMAGE_TOO_LARGE', message: '图片太大了，请重新拍摄' });
    expect(await storageOf(t)).toEqual({ imageRows: 0, displayFiles: 0, thumbFiles: 0 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
    expect(await tempEntries(t)).toEqual([]);
    expect(
      getRow(t.ctx.db, 'SELECT state, error_code, http_status FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?', session.userId, requestId),
    ).toEqual({ state: 'failed', error_code: 'IMAGE_TOO_LARGE', http_status: 413 });

    // 10×10 = 100 px，不大于上限 100 → 接受
    const retry = await uploadPhoto(t.app, session.token, { image: await makeJpeg(10, 10), filename: 'small.jpg', clientRequestId: requestId });
    expect(retry.statusCode).toBe(201);
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);
  });
});

describe('照片幂等与限额', () => {
  it('重放不消耗 AI 配额：aiDailyPhotoLimit=1 时同 ID 重放（换图）→ 200；新 ID 照片 → 429 + Retry-After；不新增文件/记录', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now, config: { aiDailyPhotoLimit: 1, rateLimitPhoto: 0 } });
    const session = await registerOnboarded(t.app, 'photo_daily');
    const requestId = crypto.randomUUID();

    const first = await uploadPhoto(t.app, session.token, { clientRequestId: requestId });
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as MutationShape;
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });

    // 重放 3 次（换图）→ 200，不消耗配额
    for (let i = 0; i < 3; i += 1) {
      const replay = await uploadPhoto(t.app, session.token, { image: await makeJpeg(70 + i, 50), clientRequestId: requestId });
      expect(replay.statusCode, `replay ${i}`).toBe(200);
      expect((replay.json() as MutationShape).food).toEqual(firstBody.food);
    }
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);

    // 新 ID → 配额已用尽 429
    const limited = await uploadPhoto(t.app, session.token, {});
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('50400');
    expect((limited.json() as ErrorShape).error).toEqual({ code: 'RATE_LIMITED', message: '操作太频繁，请稍后再试' });
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(1);
    expect(await tempEntries(t)).toEqual([]);
  });

  it('照片每小时限流：rateLimitPhoto=2 → 第 3 张 429 + Retry-After；重放不受限；61 分钟后恢复', async () => {
    const clock = createClock('2026-12-16T02:00:00.000Z');
    const t = await newApp({ now: clock.now, config: { rateLimitPhoto: 2, aiDailyPhotoLimit: 100 } });
    const session = await registerOnboarded(t.app, 'photo_hourly');
    const firstId = crypto.randomUUID();

    expect((await uploadPhoto(t.app, session.token, { clientRequestId: firstId })).statusCode).toBe(201);
    expect((await uploadPhoto(t.app, session.token, {})).statusCode).toBe(201);
    const limited = await uploadPhoto(t.app, session.token, {});
    expect(limited.statusCode).toBe(429);
    expect((limited.json() as ErrorShape).error.code).toBe('RATE_LIMITED');
    const retryAfter = Number(limited.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(3500);
    expect(retryAfter).toBeLessThanOrEqual(3600);
    expect(await storageOf(t)).toEqual({ imageRows: 2, displayFiles: 2, thumbFiles: 2 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(2);

    // 已成功记录的重放不受小时限流影响
    const replay = await uploadPhoto(t.app, session.token, { clientRequestId: firstId });
    expect(replay.statusCode).toBe(200);

    // 窗口滑出 → 恢复
    clock.advance(61 * 60 * 1000);
    const afterWindow = await uploadPhoto(t.app, session.token, {});
    expect(afterWindow.statusCode).toBe(201);
    expect(await storageOf(t)).toEqual({ imageRows: 3, displayFiles: 3, thumbFiles: 3 });
  });

  it('MAX_USER_IMAGES 上限：maxUserImages=1 → 第 2 张 429 + Retry-After: 3600；文字仍可记录', async () => {
    const t = await newApp({ config: { maxUserImages: 1, rateLimitPhoto: 0 } });
    const session = await registerOnboarded(t.app, 'photo_cap');
    expect((await uploadPhoto(t.app, session.token, {})).statusCode).toBe(201);
    const capped = await uploadPhoto(t.app, session.token, {});
    expect(capped.statusCode).toBe(429);
    expect(capped.headers['retry-after']).toBe('3600');
    expect((capped.json() as ErrorShape).error).toEqual({ code: 'RATE_LIMITED', message: '操作太频繁，请稍后再试' });
    expect(await storageOf(t)).toEqual({ imageRows: 1, displayFiles: 1, thumbFiles: 1 });
    expect(await tempEntries(t)).toEqual([]);

    // 文字记录不受图片数量上限影响
    const text = await postText(t.app, session.token, '饺子');
    expect(text.statusCode).toBe(201);
    expect((text.json() as MutationShape).food).toMatchObject({ food_name: '饺子', calories_kcal: 300, image_id: null });
  });

  it('照片小时限流按用户隔离：A 用完不影响 B', async () => {
    const t = await newApp({ config: { rateLimitPhoto: 1 } });
    const a = await registerOnboarded(t.app, 'photo_iso_a');
    const b = await registerOnboarded(t.app, 'photo_iso_b');
    expect((await uploadPhoto(t.app, a.token, {})).statusCode).toBe(201);
    expect((await uploadPhoto(t.app, a.token, {})).statusCode).toBe(429);
    expect((await uploadPhoto(t.app, b.token, {})).statusCode).toBe(201);
  });
});

describe('multipart 字段校验与鉴权', () => {
  it('缺 image / 缺 client_request_id / 非法 UUID / 未知字段 / date 字段 / 重复 image / 重复 client_request_id / 额外文件字段 / 非 multipart → 400 VALIDATION_ERROR，均不落库不落文件', async () => {
    const t = await newApp();
    const session = await registerOnboarded(t.app, 'photo_fields');

    const make = async (label: string, res: { statusCode: number; json: () => unknown; headers: Record<string, unknown> }) => {
      expect(res.statusCode, label).toBe(400);
      const body = res.json() as ErrorShape;
      expect(body.error, label).toEqual({ code: 'VALIDATION_ERROR', message: '请检查填写内容' });
      expect(body.request_id, label).toBe(res.headers['x-request-id']);
    };

    await make('缺 image', await uploadPhoto(t.app, session.token, { omitImage: true }));
    await make('缺 client_request_id', await uploadPhoto(t.app, session.token, { omitRequestId: true }));
    await make('非法 UUID', await uploadPhoto(t.app, session.token, { clientRequestId: 'not-a-uuid' }));
    await make('空 client_request_id', await uploadPhoto(t.app, session.token, { fields: { client_request_id: '' }, omitRequestId: true }));
    await make('未知字段 foo', await uploadPhoto(t.app, session.token, { fields: { foo: 'bar' } }));
    await make('写入 date 字段', await uploadPhoto(t.app, session.token, { fields: { date: '2026-12-16' } }));
    await make('重复 image 文件', await uploadPhoto(t.app, session.token, { extraFiles: [{ field: 'image', filename: 'second.jpg', contentType: 'image/jpeg', data: await makeJpeg() }] }));
    await make('重复 client_request_id', await uploadPhoto(t.app, session.token, { rawFields: [{ name: 'client_request_id', value: crypto.randomUUID() }] }));
    await make('额外文件字段', await uploadPhoto(t.app, session.token, { extraFiles: [{ field: 'other', filename: 'x.jpg', contentType: 'image/jpeg', data: await makeJpeg() }] }));

    // 非 multipart 请求体
    const jsonRes = await t.app.inject({
      method: 'POST',
      url: '/api/foods/photo',
      headers: { ...authed(session.token), 'content-type': 'application/json' },
      payload: { image: 'x', client_request_id: crypto.randomUUID() },
    });
    await make('JSON 请求体', jsonRes);

    expect(await storageOf(t)).toEqual({ imageRows: 0, displayFiles: 0, thumbFiles: 0 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
    expect(allRows(t.ctx.db, 'SELECT client_request_id FROM idempotency_keys')).toHaveLength(0);
    expect(await tempEntries(t)).toEqual([]);
  });

  it('未登录上传 → 401 UNAUTHORIZED，不处理图片、不落库', async () => {
    const t = await newApp();
    const res = await uploadPhoto(t.app, 'deadbeef'.repeat(8), {});
    expect(res.statusCode).toBe(401);
    const body = res.json() as ErrorShape;
    expect(body.error).toEqual({ code: 'UNAUTHORIZED', message: '登录已失效，请重新登录' });
    expect(body.request_id).toBe(res.headers['x-request-id']);
    expect(await storageOf(t)).toEqual({ imageRows: 0, displayFiles: 0, thumbFiles: 0 });
    expect(allRows(t.ctx.db, 'SELECT id FROM food_entries')).toHaveLength(0);
  });
});
