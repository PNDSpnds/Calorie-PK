/**
 * 展示层日期/时间工具。日期字符串运算与中文格式优先复用 @reliang-pk/shared。
 */
import { formatDateCN, formatMonthDay, formatMonthDayWeekday } from '@reliang-pk/shared';

export { formatDateCN, formatMonthDay, formatMonthDayWeekday };

/** ISO 时间戳 → 本地 HH:mm（如 `08:05`）。 */
export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/** ISO 时间戳 → 指定 IANA 时区的 HH:mm（用于服务器时间展示）。 */
export function fmtTimeInZone(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: timeZone || 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return fmtTime(iso);
  }
}

/** `更新于 12月15日`（传入日期字符串或 ISO）。 */
export function fmtUpdated(dateOrIso: string | null | undefined): string {
  if (!dateOrIso) return '';
  const dateStr = dateOrIso.length >= 10 ? dateOrIso.slice(0, 10) : dateOrIso;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  return `更新于 ${formatMonthDay(dateStr)}`;
}

/** 体重历史行：`12月15日 · 68.5 kg`。 */
export function fmtWeightRow(date: string, weightKg: number): string {
  return `${formatMonthDay(date)} · ${weightKg.toFixed(1)} kg`;
}

/** 2026-12-15 → 2026年12月15日（无星期，用于跨午夜 toast `已记入 {日期}`）。 */
export function fmtDateCNNoWeekday(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`;
}

/** 时间段内的短日期（如 `12月15日`），用于历史标题等。 */
export function shortDate(date: string): string {
  return formatMonthDay(date);
}
