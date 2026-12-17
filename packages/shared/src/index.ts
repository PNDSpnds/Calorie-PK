/**
 * @reliang-pk/shared — 共享纯函数（无 DOM / 无 Node 依赖），mobile 与自动化测试共用。
 * 公式与校验规则见 热量PK_APP_开发提示词.md §7.3 / §8.4 / §8.8 / D11-D13。
 */

// ---------------------------------------------------------------------------
// 头像
// ---------------------------------------------------------------------------
export const AVATAR_KEYS = ['leaf', 'sun', 'cloud', 'peach', 'sprout', 'moon', 'star', 'berry'] as const;
export type AvatarKey = (typeof AVATAR_KEYS)[number];
export const AVATAR_LABELS: Record<AvatarKey, string> = {
  leaf: '小叶子',
  sun: '小太阳',
  cloud: '小云朵',
  peach: '小桃子',
  sprout: '小芽',
  moon: '小月亮',
  star: '小星星',
  berry: '小莓果',
};
export function isAvatarKey(v: unknown): v is AvatarKey {
  return typeof v === 'string' && (AVATAR_KEYS as readonly string[]).includes(v);
}

// ---------------------------------------------------------------------------
// 日期（全部按 YYYY-MM-DD 字符串，UTC 运算避免本地 DST 漂移）
// ---------------------------------------------------------------------------
export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const WEEKDAYS_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const;

/** 严格校验 YYYY-MM-DD 且是真实存在的公历日期（含闰年/大小月）。 */
export function isValidDateStr(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1970 || y > 9999 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function toUtc(date: string): Date {
  if (!isValidDateStr(date)) throw new RangeError(`Invalid date: ${date}`);
  const m = DATE_RE.exec(date)!;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function fromUtc(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 在 YYYY-MM-DD 上加减天数（纯 UTC 日历运算）。 */
export function addDays(date: string, days: number): string {
  const dt = toUtc(date);
  dt.setUTCDate(dt.getUTCDate() + Math.trunc(days));
  return fromUtc(dt);
}

/** b - a 的天数差（b 晚于 a 为正）。 */
export function diffDays(a: string, b: string): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86_400_000);
}

/** 0=周日 … 6=周六（按日期本身，不做时区换算）。 */
export function weekdayOf(date: string): number {
  return toUtc(date).getUTCDay();
}

/** `2026年12月15日 星期二` */
export function formatDateCN(date: string): string {
  const dt = toUtc(date);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const d = dt.getUTCDate();
  return `${y}年${m}月${d}日 ${WEEKDAYS_CN[dt.getUTCDay()]}`;
}

/** `12月15日` */
export function formatMonthDay(date: string): string {
  const dt = toUtc(date);
  return `${dt.getUTCMonth() + 1}月${dt.getUTCDate()}日`;
}

/** `12月15日 星期二` */
export function formatMonthDayWeekday(date: string): string {
  const dt = toUtc(date);
  return `${dt.getUTCMonth() + 1}月${dt.getUTCDate()}日 ${WEEKDAYS_CN[dt.getUTCDay()]}`;
}

/** 将日期夹在 [min, max] 内（字符串字典序即日期序）。 */
export function clampDate(date: string, min: string, max: string): string {
  if (date < min) return min;
  if (date > max) return max;
  return date;
}

/** 用 Intl 在指定 IANA 时区取“今天”的 YYYY-MM-DD（客户端不用于写数据，仅作初始展示；权威 today 来自服务端）。 */
export function localTodayInZone(timeZone = 'Asia/Shanghai', now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return fromUtc(now);
  }
}

// ---------------------------------------------------------------------------
// 数值
// ---------------------------------------------------------------------------
/** 四舍五入到 1 位小数；消除 -0.0。 */
export function round1(n: number): number {
  const v = Math.round((n + Number.EPSILON) * 10) / 10;
  return Object.is(v, -0) ? 0 : v;
}

/** 四舍五入到 4 位小数；消除 -0.0。 */
export function round4(n: number): number {
  const v = Math.round((n + Number.EPSILON) * 10000) / 10000;
  return Object.is(v, -0) ? 0 : v;
}

/** 固定 1 位小数字符串，消除 `-0.0`。 */
export function fmt1(n: number): string {
  const v = round1(n);
  return v.toFixed(1);
}

export function clamp(n: number, min: number, max: number): number {
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

// ---------------------------------------------------------------------------
// 目标体重 / 进度（§7.3、§8.4、D11、D12）
// ---------------------------------------------------------------------------
export const BMI_TARGET = 22;
export const TARGET_NOTE = '按 BMI 22 估算的参考目标，仅供参考，不构成医疗建议';

/** 目标体重（kg），保留 1 位小数：round1(22.0 * (heightCm / 100) ** 2)。 */
export function targetWeightKg(heightCm: number): number {
  return round1(BMI_TARGET * (heightCm / 100) ** 2);
}

export type WeightStatus = 'over' | 'under' | 'reached';
export interface WeightProgress {
  /** round1(current - target)，可为负；无 -0.0 */
  diffKg: number;
  status: WeightStatus;
  statusText: '距离目标还超重 X.X kg' | '距离目标还需要增加 X.X kg' | '已达到目标体重' | string;
  /** 0..1，4 位小数 */
  progress: number;
  /** 0..100 整数 */
  progressPercent: number;
}

/** 进度与状态：distInitial=|initial-target|；distCurrent=|current-target|；初始=目标（<=0.1）时 100%。 */
export function computeWeightProgress(initialKg: number, currentKg: number, targetKg: number): WeightProgress {
  // 先把两个体重各自归一到 1 位小数（与展示/存储口径一致），再相减并 round1；
  // 避免二进制浮点把 65.05 - 65 算成 0.049999… 而被 round1 成 0（期望 0.1）。
  const diffKg = round1(round1(currentKg) - round1(targetKg));
  let status: WeightStatus;
  let statusText: string;
  if (diffKg > 0.1) {
    status = 'over';
    statusText = `距离目标还超重 ${fmt1(diffKg)} kg`;
  } else if (diffKg < -0.1) {
    status = 'under';
    statusText = `距离目标还需要增加 ${fmt1(Math.abs(diffKg))} kg`;
  } else {
    status = 'reached';
    statusText = '已达到目标体重';
  }
  const distInitial = Math.abs(initialKg - targetKg);
  const distCurrent = Math.abs(currentKg - targetKg);
  const progress = distInitial <= 0.1 ? 1 : clamp(round4((distInitial - distCurrent) / distInitial), 0, 1);
  const progressPercent = clamp(Math.round(progress * 100), 0, 100);
  return { diffKg, status, statusText, progress, progressPercent };
}

/** 不含初始体重的快捷状态（用于只有 diff 的展示）；与 computeWeightProgress 同口径。 */
export function weightStatusOf(currentKg: number, targetKg: number): { diffKg: number; status: WeightStatus; statusText: string } {
  const p = computeWeightProgress(currentKg, currentKg, targetKg);
  return { diffKg: p.diffKg, status: p.status, statusText: p.statusText };
}

// ---------------------------------------------------------------------------
// 输入校验（客户端与测试共用；服务端仍独立校验）
// ---------------------------------------------------------------------------
export const USERNAME_RE = /^[A-Za-z0-9_]{4,20}$/;
export const PAIR_CODE_LENGTH = 6;
/** 32 个无歧义字符：去掉 I、O、0、1 */
export const PAIR_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PAIR_CODE_RE = new RegExp(`^[${PAIR_CODE_ALPHABET}]{${PAIR_CODE_LENGTH}}$`);

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;
export const NICKNAME_MIN = 1;
export const NICKNAME_MAX = 20;
export const HEIGHT_MIN = 100;
export const HEIGHT_MAX = 250;
export const WEIGHT_MIN = 20;
export const WEIGHT_MAX = 300;
export const FOOD_NAME_MAX = 60;
export const CALORIES_MAX = 10000;
export const TEXT_MAX = 100;

/** 是否有超过 1 位小数（以 1 位小数精度判断，容忍浮点误差）。 */
export function hasAtMostOneDecimal(n: number): boolean {
  if (!Number.isFinite(n)) return false;
  return Math.abs(n * 10 - Math.round(n * 10)) < 1e-7;
}

export function validateUsername(raw: string): string | null {
  const v = raw.trim();
  if (!v) return '请输入用户名';
  if (!USERNAME_RE.test(v)) return '用户名需为 4–20 位字母、数字或下划线';
  return null;
}

export function validatePassword(raw: string): string | null {
  if (!raw) return '请输入密码';
  if (raw.length < PASSWORD_MIN || raw.length > PASSWORD_MAX) return '密码需为 8–72 个字符';
  return null;
}

export function validateNickname(raw: string): string | null {
  const v = raw.trim();
  if (!v) return '请输入昵称';
  if (v.length < NICKNAME_MIN || v.length > NICKNAME_MAX) return '昵称需为 1–20 个字符';
  return null;
}

export function validateHeightCm(n: number): string | null {
  if (!Number.isFinite(n) || n < HEIGHT_MIN || n > HEIGHT_MAX) return '身高需在 100–250 cm 之间';
  if (!hasAtMostOneDecimal(n)) return '身高最多保留 1 位小数';
  return null;
}

export function validateWeightKg(n: number): string | null {
  if (!Number.isFinite(n) || n < WEIGHT_MIN || n > WEIGHT_MAX) return '体重需在 20–300 kg 之间';
  if (!hasAtMostOneDecimal(n)) return '体重最多保留 1 位小数';
  return null;
}

export function validateFoodName(raw: string): string | null {
  const v = raw.trim();
  if (!v) return '请输入食物名称';
  if (v.length > FOOD_NAME_MAX) return '食物名称不能超过 60 个字符';
  if (/[<>\r\n\u0000-\u001f\u007f]/.test(v)) return '食物名称不能包含 <、> 或换行';
  return null;
}

export function validateCalories(n: number): string | null {
  if (!Number.isFinite(n) || !Number.isInteger(n)) return '热量需为整数大卡';
  if (n < 0 || n > CALORIES_MAX) return '热量需在 0–10000 大卡之间';
  return null;
}

export function validateFoodText(raw: string): string | null {
  const v = raw.trim().replace(/\s+/g, ' ');
  if (!v) return '请输入食物描述';
  if (v.length > TEXT_MAX) return '描述不能超过 100 个字符';
  return null;
}

/** 配对码规范化：trim、转大写、去空白与连字符。 */
export function normalizePairCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s\-‐‑‒–—]+/g, '');
}

/** 是否是可提交的合法配对码（规范化后 6 位、字符合法）。 */
export function isValidPairCode(raw: string): boolean {
  return PAIR_CODE_RE.test(normalizePairCode(raw));
}

/** 将任意字符串过滤为可出现在配对码输入格里的字符（最多 6 位）。 */
export function filterPairCodeInput(raw: string): string {
  const up = raw.toUpperCase();
  let out = '';
  for (const ch of up) {
    if (PAIR_CODE_ALPHABET.includes(ch)) out += ch;
    if (out.length >= PAIR_CODE_LENGTH) break;
  }
  return out;
}

/** 展示用：`7 3 A K 2 L`（每字符间空格）。 */
export function formatPairCodeSpaced(code: string): string {
  return normalizePairCode(code).split('').join(' ');
}

/** `8.0 kg` / `70.0 kg` 之类展示（1 位小数）。 */
export function formatKg(n: number): string {
  return `${fmt1(n)} kg`;
}
