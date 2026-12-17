/**
 * 时区与日期工具：所有「今天」判定都基于 APP_TIMEZONE（默认 Asia/Shanghai），
 * 而非服务器本地时区或 UTC。使用 Intl 计算，不依赖第三方时区库。
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 把瞬间格式化为指定时区的 YYYY-MM-DD。 */
export function formatDateInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const pick = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  return `${year}-${month}-${day}`;
}

/** 严格校验 YYYY-MM-DD 且是真实日历日期（如 2026-02-30 不合法）。 */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/** 指定时区在某个瞬间的 UTC 偏移毫秒数（本地时间 - UTC）。 */
function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const pick = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? '0');
  const asUtc = Date.UTC(pick('year'), pick('month') - 1, pick('day'), pick('hour'), pick('minute'), pick('second'));
  // 忽略毫秒，避免偏移里出现亚秒误差。
  const truncated = Math.floor(instant.getTime() / 1000) * 1000;
  return asUtc - truncated;
}

/** 求指定时区某天 00:00:00 对应的 UTC 瞬间。 */
function zonedMidnightUtc(year: number, month: number, day: number, timeZone: string): Date {
  let guess = Date.UTC(year, month - 1, day, 0, 0, 0);
  for (let i = 0; i < 4; i += 1) {
    const offset = timeZoneOffsetMs(new Date(guess), timeZone);
    const next = Date.UTC(year, month - 1, day, 0, 0, 0) - offset;
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

/** 下一个本地 00:00（用于 AI 每日限额的 Retry-After）。 */
export function nextLocalMidnight(date: Date, timeZone: string): Date {
  const today = formatDateInTimeZone(date, timeZone);
  const match = DATE_RE.exec(today);
  if (!match) return new Date(date.getTime() + 24 * 3600 * 1000);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
  return zonedMidnightUtc(nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate(), timeZone);
}

/** 距离 target 还有多少秒（向上取整，至少 1），用于 Retry-After。 */
export function retryAfterSeconds(target: Date, now: Date): number {
  return Math.max(1, Math.ceil((target.getTime() - now.getTime()) / 1000));
}

export function toIso(date: Date): string {
  return date.toISOString();
}
