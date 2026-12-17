/** 文本校验/规范化纯函数（供校验层、AI 白名单、业务层共用）。 */

/** 按 Unicode 码点计数的字符长度（emoji 记 1 个字符）。 */
export function charLength(value: string): number {
  return Array.from(value).length;
}

/** 是否包含 C0 控制字符 / DEL（换行、制表符都算控制字符）。 */
export function hasControlChars(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

/** 规范化用户文字：trim + 连续空白压缩为单个空格（§8.5 / API.md §3.4）。 */
export function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** 用户名：4–20 位 [A-Za-z0-9_]（调用方先 trim）。 */
export function isValidUsernameFormat(username: string): boolean {
  return /^[A-Za-z0-9_]{4,20}$/.test(username);
}

/**
 * 食物名称白名单（AI 输出与手动 PATCH 共用，API.md §3.4）：
 * trim 后 1–60 字符；不允许 `<`、`>`、换行/控制符。
 */
export function isValidFoodName(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed !== value) return false;
  const len = charLength(trimmed);
  if (len < 1 || len > 60) return false;
  if (hasControlChars(trimmed)) return false;
  if (trimmed.includes('<') || trimmed.includes('>')) return false;
  return true;
}

/** AI 依据：trim 后 1–500 字符；不允许换行/控制符。 */
export function isValidBasis(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed !== value) return false;
  const len = charLength(trimmed);
  if (len < 1 || len > 500) return false;
  if (hasControlChars(trimmed)) return false;
  return true;
}

/** 昵称：trim 后 1–20 字符；不允许换行/控制符（允许普通标点与 emoji；输出由客户端转义）。 */
export function isValidNickname(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed !== value) return false;
  const len = charLength(trimmed);
  if (len < 1 || len > 20) return false;
  if (hasControlChars(trimmed)) return false;
  return true;
}

/** 是否最多 1 位小数（容忍浮点表示误差）。 */
export function hasAtMostOneDecimal(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  return Math.abs(value * 10 - Math.round(value * 10)) < 1e-9;
}

/** 保留 1 位小数、四舍五入（负数的 .5 远离 0，如 -1.25 → -1.3）、归一化 -0。 */
export function round1(value: number): number {
  const sign = value < 0 ? -1 : 1;
  const rounded = (sign * Math.round(Math.abs(value) * 10 + Number.EPSILON)) / 10;
  return normalizeZero(rounded);
}

export function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}
