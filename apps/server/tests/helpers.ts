import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import type { AiProvider } from '../src/ai/types.js';
import type { AppConfig } from '../src/config.js';
import type { AppContext } from '../src/context.js';
import { formatDateInTimeZone } from '../src/lib/time.js';

export interface TestApp {
  app: FastifyInstance;
  ctx: AppContext;
  dir: string;
  close(): Promise<void>;
}

export interface TestAppOptions {
  env?: Record<string, string | undefined>;
  config?: Partial<AppConfig>;
  now?: () => Date;
  aiProvider?: AiProvider;
}

/** 测试默认时钟：2026-12-16 10:00（Asia/Shanghai）→ today=2026-12-16。 */
export const DEFAULT_TEST_TIME = '2026-12-16T02:00:00.000Z';

export interface TestClock {
  now: () => Date;
  advance(ms: number): void;
  set(value: string | Date): void;
}

export function createClock(start: string | Date = DEFAULT_TEST_TIME): TestClock {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    advance(ms: number) {
      current += ms;
    },
    set(value: string | Date) {
      current = new Date(value).getTime();
    },
  };
}

/** 建一个隔离测试应用：临时 SQLite + 临时上传/临时目录 + 默认 AI_MOCK=1 + 可注入时钟/覆盖配置。 */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reliang-pk-test-'));
  const app = createApp({
    env: { NODE_ENV: 'test', AI_MOCK: '1', ...options.env },
    config: {
      databasePath: path.join(dir, 'app.db'),
      uploadDir: path.join(dir, 'uploads'),
      tempDir: path.join(dir, 'tmp'),
      ...options.config,
    },
    now: options.now,
    aiProvider: options.aiProvider,
  });
  await app.ready();
  return {
    app,
    ctx: app.appContext,
    dir,
    async close() {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function authed(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export function todayOf(ctx: AppContext): string {
  return formatDateInTimeZone(ctx.now(), ctx.config.appTimezone);
}

export interface SessionUser {
  token: string;
  userId: string;
  username: string;
}

/** 注册一个用户（默认密码 password123），断言 201。 */
export async function registerUser(
  app: FastifyInstance,
  username: string,
  password = 'password123',
): Promise<SessionUser> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password },
  });
  if (res.statusCode !== 201) {
    throw new Error(`register ${username} failed: ${res.statusCode} ${res.body}`);
  }
  const body = res.json() as { token: string; user: { id: string; username: string } };
  return { token: body.token, userId: body.user.id, username: body.user.username };
}

/** 注册并完成引导（默认 170cm / 65.5kg），返回 session。 */
export async function registerOnboarded(
  app: FastifyInstance,
  username: string,
  onboarding: { height_cm?: number; weight_kg?: number; nickname?: string; avatar_key?: string } = {},
): Promise<SessionUser> {
  const session = await registerUser(app, username);
  const res = await app.inject({
    method: 'POST',
    url: '/api/onboarding',
    headers: authed(session.token),
    payload: { height_cm: 170, weight_kg: 65.5, ...onboarding },
  });
  if (res.statusCode !== 200) {
    throw new Error(`onboarding ${username} failed: ${res.statusCode} ${res.body}`);
  }
  return session;
}

let cachedJpeg: Buffer | null = null;

/** 生成一张小 JPEG（默认 64×48 纯色），带缓存以便重复使用。 */
export async function makeJpeg(width = 64, height = 48): Promise<Buffer> {
  if (width === 64 && height === 48 && cachedJpeg) return cachedJpeg;
  const buffer = await sharp({
    create: { width, height, channels: 3, background: { r: 210, g: 140, b: 90 } },
  })
    .jpeg({ quality: 80 })
    .toBuffer();
  if (width === 64 && height === 48) cachedJpeg = buffer;
  return buffer;
}

export async function makePng(width = 32, height = 32): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 40, g: 160, b: 90 } } })
    .png()
    .toBuffer();
}

export async function makeGif(): Promise<Buffer> {
  return sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 0, g: 0, b: 255 } } })
    .gif()
    .toBuffer();
}

export interface MultipartFilePart {
  field: string;
  filename: string;
  contentType: string;
  data: Buffer;
}

export interface MultipartOptions {
  fields?: Record<string, string>;
  files?: MultipartFilePart[];
  /** 额外/重复的原始字段（用于未知字段、重复字段测试）。 */
  rawFields?: Array<{ name: string; value: string }>;
}

/** 手工构造 multipart/form-data 请求体（app.inject 用，确定性 boundary）。 */
export function buildMultipart(options: MultipartOptions): { payload: Buffer; headers: Record<string, string> } {
  const boundary = '----reliangpkTestBoundary7MA4YWxkTrZu0gW';
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(options.fields ?? {})) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  for (const raw of options.rawFields ?? []) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${raw.name}"\r\n\r\n${raw.value}\r\n`));
  }
  for (const file of options.files ?? []) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
      ),
    );
    chunks.push(file.data);
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

export interface PhotoUploadOptions {
  image?: Buffer;
  filename?: string;
  contentType?: string;
  clientRequestId?: string;
  scenario?: string;
  fields?: Record<string, string>;
  rawFields?: Array<{ name: string; value: string }>;
  extraFiles?: MultipartFilePart[];
  omitImage?: boolean;
  omitRequestId?: boolean;
}

/** 通过 app.inject 上传照片（multipart），返回响应。 */
export async function uploadPhoto(
  app: FastifyInstance,
  token: string,
  options: PhotoUploadOptions = {},
) {
  const image = options.image ?? (await makeJpeg());
  const fields: Record<string, string> = { ...(options.fields ?? {}) };
  if (!options.omitRequestId) fields.client_request_id = options.clientRequestId ?? crypto.randomUUID();
  const files: MultipartFilePart[] = [];
  if (!options.omitImage) {
    files.push({
      field: 'image',
      filename: options.filename ?? 'meal.jpg',
      contentType: options.contentType ?? 'image/jpeg',
      data: image,
    });
  }
  files.push(...(options.extraFiles ?? []));
  const built = buildMultipart({ fields, rawFields: options.rawFields, files });
  const headers: Record<string, string> = { ...authed(token), ...built.headers };
  if (options.scenario !== undefined) headers['x-mock-scenario'] = options.scenario;
  return app.inject({ method: 'POST', url: '/api/foods/photo', headers, payload: built.payload });
}

/** 提交文字食物记录，返回响应。 */
export async function postText(
  app: FastifyInstance,
  token: string,
  text: string,
  options: { clientRequestId?: string; scenario?: string } = {},
) {
  const headers: Record<string, string> = { ...authed(token) };
  if (options.scenario !== undefined) headers['x-mock-scenario'] = options.scenario;
  return app.inject({
    method: 'POST',
    url: '/api/foods/text',
    headers,
    payload: { text, client_request_id: options.clientRequestId ?? crypto.randomUUID() },
  });
}

/**
 * 读取用户当前活跃连接码：GET /api/room 的未配对与已配对形状都含 my_code
 * （未配对时懒生成；已配对时码仍保持有效，可被其他饭搭子复用）。
 */
export async function getMyCode(app: FastifyInstance, token: string): Promise<string> {
  const res = await app.inject({ method: 'GET', url: '/api/room', headers: authed(token) });
  if (res.statusCode !== 200) throw new Error(`get room failed: ${res.statusCode} ${res.body}`);
  const body = res.json() as { paired: boolean; my_code?: string };
  if (!body.my_code) throw new Error('room response has no my_code');
  return body.my_code;
}

/** 两个用户完成配对（a 确认 b 的码），返回完整房间视图（PairedRoom）。 */
export async function pairUsers(app: FastifyInstance, a: SessionUser, b: SessionUser) {
  const code = await getMyCode(app, b.token);
  const res = await app.inject({
    method: 'POST',
    url: '/api/pairing/confirm',
    headers: authed(a.token),
    payload: { code },
  });
  if (res.statusCode !== 201) throw new Error(`pair failed: ${res.statusCode} ${res.body}`);
  return res.json();
}
