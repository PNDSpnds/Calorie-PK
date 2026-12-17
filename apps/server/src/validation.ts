/**
 * 输入校验（zod 形状校验 + 业务规则校验）。统一抛 VALIDATION_ERROR（400），不返回字段级内部结构。
 * 所有写接口 body 均为 strict：未知字段（包括 date）一律 400 VALIDATION_ERROR。
 */

import { z } from 'zod';
import { AppError } from './errors.js';
import { isAvatarKey, type AvatarKey } from './lib/crypto.js';
import { charLength, hasAtMostOneDecimal, isValidFoodName, isValidNickname, isValidUsernameFormat, normalizeWhitespace } from './lib/text.js';

/* ------------------------------ 基础工具 ------------------------------ */

function fail(): never {
  throw new AppError('VALIDATION_ERROR');
}

export function parseBody<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    fail();
  }
  const result = schema.safeParse(input);
  if (!result.success) fail();
  return result.data as z.infer<T>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function assertUuid(value: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) fail();
  return value;
}

/* ------------------------------ Body 形状 ------------------------------ */

export const registerBodySchema = z
  .object({
    username: z.string(),
    password: z.string(),
  })
  .strict();

export const loginBodySchema = z
  .object({
    username: z.string(),
    password: z.string(),
  })
  .strict();

export const patchMeBodySchema = z
  .object({
    nickname: z.string().optional(),
    avatar_key: z.string().optional(),
    height_cm: z.number().optional(),
  })
  .strict();

export const onboardingBodySchema = z
  .object({
    height_cm: z.number(),
    weight_kg: z.number(),
    nickname: z.string().optional(),
    avatar_key: z.string().optional(),
  })
  .strict();

export const weightPostBodySchema = z
  .object({
    weight_kg: z.number(),
  })
  .strict();

export const foodTextBodySchema = z
  .object({
    text: z.string(),
    client_request_id: z.string(),
  })
  .strict();

export const foodPatchBodySchema = z
  .object({
    food_name: z.string().optional(),
    calories_kcal: z.number().optional(),
  })
  .strict();

export const pairingCodeBodySchema = z
  .object({
    code: z.string(),
  })
  .strict();

/* --------------------------- 字段级业务校验 --------------------------- */

export interface ValidatedCredentials {
  username: string;
  password: string;
}

/** 注册凭据：用户名 trim 后 4–20 位 [A-Za-z0-9_]；密码 8–72 字符、不 trim。 */
export function validateRegisterCredentials(input: unknown): ValidatedCredentials {
  const body = parseBody(registerBodySchema, input);
  const username = body.username.trim();
  if (!isValidUsernameFormat(username)) fail();
  if (charLength(body.password) < 8 || charLength(body.password) > 72) fail();
  return { username, password: body.password };
}

/** 登录凭据：只要求非空字符串（格式不符统一走 401 INVALID_CREDENTIALS，避免枚举）。 */
export function validateLoginCredentials(input: unknown): { username: string; password: string } {
  const body = parseBody(loginBodySchema, input);
  const username = body.username.trim();
  if (username.length < 1 || username.length > 64) fail();
  if (body.password.length < 1 || body.password.length > 200) fail();
  return { username, password: body.password };
}

export interface ValidatedNickname {
  nickname: string;
}

export function validateNickname(raw: string): string {
  const nickname = raw.trim();
  if (!isValidNickname(nickname)) fail();
  return nickname;
}

export function validateAvatarKey(raw: string): AvatarKey {
  if (!isAvatarKey(raw)) fail();
  return raw;
}

/** 身高：100–250，至多 1 位小数。 */
export function validateHeightCm(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail();
  if (value < 100 || value > 250 || !hasAtMostOneDecimal(value)) fail();
  return value;
}

/** 体重：20–300，至多 1 位小数。 */
export function validateWeightKg(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail();
  if (value < 20 || value > 300 || !hasAtMostOneDecimal(value)) fail();
  return value;
}

export interface ValidatedOnboarding {
  height_cm: number;
  weight_kg: number;
  nickname?: string;
  avatar_key?: AvatarKey;
}

export function validateOnboarding(input: unknown): ValidatedOnboarding {
  const body = parseBody(onboardingBodySchema, input);
  const result: ValidatedOnboarding = {
    height_cm: validateHeightCm(body.height_cm),
    weight_kg: validateWeightKg(body.weight_kg),
  };
  if (body.nickname !== undefined) result.nickname = validateNickname(body.nickname);
  if (body.avatar_key !== undefined) result.avatar_key = validateAvatarKey(body.avatar_key);
  return result;
}

export interface ValidatedPatchMe {
  nickname?: string;
  avatar_key?: AvatarKey;
  height_cm?: number;
}

export function validatePatchMe(input: unknown): ValidatedPatchMe {
  const body = parseBody(patchMeBodySchema, input);
  const result: ValidatedPatchMe = {};
  if (body.nickname !== undefined) result.nickname = validateNickname(body.nickname);
  if (body.avatar_key !== undefined) result.avatar_key = validateAvatarKey(body.avatar_key);
  if (body.height_cm !== undefined) result.height_cm = validateHeightCm(body.height_cm);
  if (Object.keys(result).length === 0) fail();
  return result;
}

export function validateWeightPost(input: unknown): { weight_kg: number } {
  const body = parseBody(weightPostBodySchema, input);
  return { weight_kg: validateWeightKg(body.weight_kg) };
}

export interface ValidatedFoodText {
  /** 规范化文本：trim + 连续空白压缩；1–100 字符（码点）。 */
  text: string;
  client_request_id: string;
}

export function validateFoodText(input: unknown): ValidatedFoodText {
  const body = parseBody(foodTextBodySchema, input);
  const normalized = normalizeWhitespace(body.text);
  const len = charLength(normalized);
  if (len < 1 || len > 100) fail();
  const clientRequestId = assertUuid(body.client_request_id);
  return { text: normalized, client_request_id: clientRequestId };
}

export interface ValidatedFoodPatch {
  food_name?: string;
  calories_kcal?: number;
}

export function validateFoodPatch(input: unknown): ValidatedFoodPatch {
  const body = parseBody(foodPatchBodySchema, input);
  const result: ValidatedFoodPatch = {};
  if (body.food_name !== undefined) {
    const trimmed = body.food_name.trim();
    if (!isValidFoodName(trimmed)) fail();
    result.food_name = trimmed;
  }
  if (body.calories_kcal !== undefined) {
    const value = body.calories_kcal;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10000) fail();
    result.calories_kcal = value;
  }
  if (Object.keys(result).length === 0) fail();
  return result;
}

/** 配对连接码原文（规范化/格式校验在配对服务里，格式错误 → CODE_INVALID 而非 VALIDATION_ERROR）。 */
export function validatePairingCodeBody(input: unknown): { code: string } {
  const body = parseBody(pairingCodeBodySchema, input);
  return { code: body.code };
}

/* ------------------------------ Query 校验 ------------------------------ */

/** limit：默认值；必须是 1..max 的十进制整数；非法（含空串/负数/小数）→ VALIDATION_ERROR。 */
export function parseLimitQuery(raw: unknown, defaultValue: number, min: number, max: number): number {
  if (raw === undefined) return defaultValue;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) fail();
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) fail();
  return value;
}

/** before：可选 YYYY-MM-DD（真实日历日期）；非法 → VALIDATION_ERROR。 */
export function parseBeforeQuery(raw: unknown, isValidDate: (v: unknown) => v is string): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !isValidDate(raw)) fail();
  return raw;
}
