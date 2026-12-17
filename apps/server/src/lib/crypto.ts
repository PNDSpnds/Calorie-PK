import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';

/**
 * 连接码字母表：32 个字符，去掉易混淆的 I / O / 0 / 1（提示词 §4/D7、§8.6）。
 * 6 位 → 32^6 ≈ 10.7 亿种组合；CSPRNG 生成，全局唯一，退役码永不复用。
 */
export const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PAIRING_CODE_LENGTH = 6;
const PAIRING_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

/** 规范化用户输入：trim、转大写、去空格/连字符（§8.6）。 */
export function normalizePairingCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '');
}

export function isValidPairingCodeFormat(code: string): boolean {
  return PAIRING_CODE_RE.test(code);
}

/** 密码学安全的 6 位连接码。 */
export function generatePairingCode(length: number = PAIRING_CODE_LENGTH): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += PAIRING_CODE_ALPHABET[randomInt(0, PAIRING_CODE_ALPHABET.length)];
  }
  return out;
}

export function randomUuid(): string {
  return randomUUID();
}

/** 64 位十六进制会话令牌（32 字节 CSPRNG）。 */
export function randomSessionToken(): string {
  return randomBytes(32).toString('hex');
}

export function sha256Hex(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

/** 只存会话令牌的 SHA-256，不存明文。 */
export function hashSessionToken(token: string): string {
  return sha256Hex(token);
}

/** 文字幂等指纹：规范化文本的 SHA-256（§7.1）。 */
export function hashTextFingerprint(normalizedText: string): string {
  return sha256Hex(Buffer.from(normalizedText, 'utf8'));
}

/** 照片幂等指纹固定为字面量 'photo'（照片不比较图片指纹，§7.1/§8.1）。 */
export const PHOTO_FINGERPRINT = 'photo';

export const AVATAR_KEYS = ['leaf', 'sun', 'cloud', 'peach', 'sprout', 'moon', 'star', 'berry'] as const;
export type AvatarKey = (typeof AVATAR_KEYS)[number];

/** 按用户 ID 确定性地选一个预设头像（注册时用）。 */
export function avatarKeyForUser(userId: string): AvatarKey {
  const digest = sha256Hex(userId);
  const index = Number.parseInt(digest.slice(0, 8), 16) % AVATAR_KEYS.length;
  return AVATAR_KEYS[index] as AvatarKey;
}

export function isAvatarKey(value: unknown): value is AvatarKey {
  return typeof value === 'string' && (AVATAR_KEYS as readonly string[]).includes(value);
}
