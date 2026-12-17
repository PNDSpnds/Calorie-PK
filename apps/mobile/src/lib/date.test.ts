/**
 * 展示层日期/时间格式化单元测试（提示词 §10.4/§10.6/§10.7 文案与时间口径）。
 */
import { describe, expect, it } from 'vitest';
import {
  fmtDateCNNoWeekday,
  fmtTime,
  fmtTimeInZone,
  fmtUpdated,
  fmtWeightRow,
  formatDateCN,
  formatMonthDay,
  formatMonthDayWeekday,
  shortDate,
} from './date';

describe('fmtTimeInZone：服务器时间（按 IANA 时区 HH:mm）', () => {
  it('Asia/Shanghai 换算正确', () => {
    expect(fmtTimeInZone('2026-12-16T00:05:00Z', 'Asia/Shanghai')).toBe('08:05');
    expect(fmtTimeInZone('2026-12-16T15:59:00Z', 'Asia/Shanghai')).toBe('23:59');
  });

  it('其它时区与非法输入', () => {
    expect(fmtTimeInZone('2026-12-16T00:05:00Z', 'UTC')).toBe('00:05');
    expect(fmtTimeInZone(null, 'Asia/Shanghai')).toBe('');
    expect(fmtTimeInZone(undefined, 'Asia/Shanghai')).toBe('');
    expect(fmtTimeInZone('not-a-date', 'Asia/Shanghai')).toBe('');
  });
});

describe('fmtTime：本地 HH:mm', () => {
  it('非法/空输入返回空串', () => {
    expect(fmtTime(null)).toBe('');
    expect(fmtTime('')).toBe('');
    expect(fmtTime('bad')).toBe('');
  });

  it('输出两位 HH:mm', () => {
    expect(fmtTime('2026-12-16T00:05:00Z')).toMatch(/^\d{2}:\d{2}$/);
  });
});

describe('fmtUpdated：更新于 M月D日', () => {
  it('接受日期字符串或 ISO 时间戳', () => {
    expect(fmtUpdated('2026-12-15')).toBe('更新于 12月15日');
    expect(fmtUpdated('2026-12-15T01:02:03Z')).toBe('更新于 12月15日');
    expect(fmtUpdated('2026-01-03T00:00:00Z')).toBe('更新于 1月3日');
  });

  it('空/非法输入返回空串', () => {
    expect(fmtUpdated(null)).toBe('');
    expect(fmtUpdated('')).toBe('');
    expect(fmtUpdated('bad-date')).toBe('');
  });
});

describe('fmtWeightRow：体重历史行 `12月15日 · 68.5 kg`', () => {
  it('固定 1 位小数与间隔符', () => {
    expect(fmtWeightRow('2026-12-15', 78.5)).toBe('12月15日 · 78.5 kg');
    expect(fmtWeightRow('2026-12-15', 80)).toBe('12月15日 · 80.0 kg');
    expect(fmtWeightRow('2026-01-03', 63.64)).toBe('1月3日 · 63.6 kg');
  });
});

describe('fmtDateCNNoWeekday / shortDate', () => {
  it('跨午夜 toast 用日期（不补零）', () => {
    expect(fmtDateCNNoWeekday('2026-12-15')).toBe('2026年12月15日');
    expect(fmtDateCNNoWeekday('2026-01-05')).toBe('2026年1月5日');
    expect(fmtDateCNNoWeekday('bad')).toBe('bad');
  });

  it('shortDate 输出 M月D日', () => {
    expect(shortDate('2026-12-15')).toBe('12月15日');
    expect(shortDate('2026-01-03')).toBe('1月3日');
  });
});

describe('shared 日期格式重导出', () => {
  it('与 @reliang-pk/shared 一致', () => {
    expect(formatDateCN('2026-12-15')).toBe('2026年12月15日 星期二');
    expect(formatMonthDay('2026-12-15')).toBe('12月15日');
    expect(formatMonthDayWeekday('2026-12-15')).toBe('12月15日 星期二');
  });
});
