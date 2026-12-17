import { describe, it, expect } from 'vitest';
import {
  addDays,
  clampDate,
  computeWeightProgress,
  diffDays,
  filterPairCodeInput,
  fmt1,
  formatDateCN,
  formatMonthDay,
  formatPairCodeSpaced,
  hasAtMostOneDecimal,
  isValidDateStr,
  isValidPairCode,
  localTodayInZone,
  normalizePairCode,
  round1,
  round4,
  targetWeightKg,
  validateCalories,
  validateFoodName,
  validateFoodText,
  validateHeightCm,
  validateNickname,
  validatePassword,
  validateUsername,
  validateWeightKg,
  weekdayOf,
  AVATAR_KEYS,
  isAvatarKey,
} from './index';

describe('日期工具', () => {
  it('isValidDateStr 严格校验真实日期', () => {
    expect(isValidDateStr('2026-12-15')).toBe(true);
    expect(isValidDateStr('2024-02-29')).toBe(true);
    expect(isValidDateStr('2026-02-29')).toBe(false);
    expect(isValidDateStr('2026-13-01')).toBe(false);
    expect(isValidDateStr('2026-04-31')).toBe(false);
    expect(isValidDateStr('2026-1-5')).toBe(false);
    expect(isValidDateStr('2026-12-15T00:00:00Z')).toBe(false);
    expect(isValidDateStr(null)).toBe(false);
    expect(isValidDateStr(20261215)).toBe(false);
  });

  it('addDays / diffDays 跨月跨年', () => {
    expect(addDays('2026-12-15', 1)).toBe('2026-12-16');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-12-15', -7)).toBe('2026-12-08');
    expect(addDays('2026-12-15', 0)).toBe('2026-12-15');
    expect(diffDays('2026-12-10', '2026-12-15')).toBe(5);
    expect(diffDays('2026-12-15', '2026-12-10')).toBe(-5);
    expect(diffDays('2026-12-15', '2026-12-15')).toBe(0);
  });

  it('中文日期格式', () => {
    expect(formatDateCN('2026-12-15')).toBe('2026年12月15日 星期二');
    expect(weekdayOf('2026-12-15')).toBe(2);
    expect(weekdayOf('2026-12-13')).toBe(0);
    expect(formatMonthDay('2026-12-15')).toBe('12月15日');
    expect(formatMonthDay('2026-01-03')).toBe('1月3日');
  });

  it('clampDate 与 localTodayInZone', () => {
    expect(clampDate('2026-12-01', '2026-12-10', '2026-12-15')).toBe('2026-12-10');
    expect(clampDate('2026-12-20', '2026-12-10', '2026-12-15')).toBe('2026-12-15');
    expect(clampDate('2026-12-12', '2026-12-10', '2026-12-15')).toBe('2026-12-12');
    // 2026-12-15T16:30:00Z = 上海 2026-12-16 00:30
    expect(localTodayInZone('Asia/Shanghai', new Date('2026-12-15T16:30:00.000Z'))).toBe('2026-12-16');
    expect(localTodayInZone('UTC', new Date('2026-12-15T16:30:00.000Z'))).toBe('2026-12-15');
  });
});

describe('数值与目标体重', () => {
  it('round1 / round4 消除 -0.0', () => {
    expect(round1(63.65)).toBe(63.7);
    expect(round1(-0.04)).toBe(0);
    expect(Object.is(round1(-0.04), -0)).toBe(false);
    expect(fmt1(-0.04)).toBe('0.0');
    expect(round4(0.609756)).toBe(0.6098);
    expect(Object.is(round4(-0.00001), -0)).toBe(false);
  });

  it('targetWeightKg 按 BMI 22 估算并保留 1 位小数', () => {
    expect(targetWeightKg(170)).toBe(63.6);
    expect(targetWeightKg(160)).toBe(56.3);
    expect(targetWeightKg(180)).toBe(71.3);
    expect(targetWeightKg(100)).toBe(22);
    expect(targetWeightKg(250)).toBe(137.5);
    expect(targetWeightKg(165)).toBe(59.9);
  });

  it('computeWeightProgress 规范示例：80 / 70 / 63.6 → 61%', () => {
    const p = computeWeightProgress(80, 70, 63.6);
    expect(p.diffKg).toBe(6.4);
    expect(p.status).toBe('over');
    expect(p.statusText).toBe('距离目标还超重 6.4 kg');
    expect(p.progress).toBe(0.6098);
    expect(p.progressPercent).toBe(61);
  });

  it('80 / 70 / 65 → 67%；到目标 100%', () => {
    expect(computeWeightProgress(80, 70, 65).progressPercent).toBe(67);
    expect(computeWeightProgress(80, 70, 65).progress).toBe(0.6667);
    const reached = computeWeightProgress(80, 65, 65);
    expect(reached.status).toBe('reached');
    expect(reached.statusText).toBe('已达到目标体重');
    expect(reached.diffKg).toBe(0);
    expect(reached.progress).toBe(1);
    expect(reached.progressPercent).toBe(100);
  });

  it('低于目标：under + “还需要增加”，进度回落且不越界', () => {
    const under = computeWeightProgress(80, 60, 65);
    expect(under.status).toBe('under');
    expect(under.diffKg).toBe(-5);
    expect(under.statusText).toBe('距离目标还需要增加 5.0 kg');
    expect(under.progressPercent).toBe(67);
    expect(under.progress).toBeCloseTo(0.6667, 4);
    // 反向走远（当前 50 比初始 80 离目标 65 更远）：0，不出现负值
    const far = computeWeightProgress(80, 50, 65);
    expect(far.status).toBe('under');
    expect(far.progress).toBe(0);
    expect(far.progressPercent).toBe(0);
  });

  it('初始=目标 → 100%；跨过目标仍不超过 100%', () => {
    const same = computeWeightProgress(65, 65, 65);
    expect(same.status).toBe('reached');
    expect(same.progress).toBe(1);
    expect(same.progressPercent).toBe(100);
    const crossed = computeWeightProgress(80, 60, 65);
    expect(crossed.progressPercent).toBeLessThanOrEqual(100);
    expect(crossed.progress).toBeGreaterThanOrEqual(0);
    // |diff| <= 0.1 判定为 reached
    const near = computeWeightProgress(80, 65.05, 65);
    expect(near.status).toBe('reached');
    expect(near.statusText).toBe('已达到目标体重');
    expect(near.diffKg).toBe(0.1);
  });

  it('边界与 -0.0 防护', () => {
    expect(computeWeightProgress(80, 65.04, 65).diffKg).toBe(0);
    expect(fmt1(computeWeightProgress(80, 65.04, 65).diffKg)).toBe('0.0');
    expect(computeWeightProgress(80, 63.6, 63.6).statusText).toBe('已达到目标体重');
    expect(computeWeightProgress(80, 70, 63.6).progressPercent).toBe(61);
  });
});

describe('输入校验', () => {
  it('用户名', () => {
    expect(validateUsername('xiaoming')).toBeNull();
    expect(validateUsername('abcd')).toBeNull();
    expect(validateUsername('a'.repeat(20))).toBeNull();
    expect(validateUsername('abc')).not.toBeNull();
    expect(validateUsername('a'.repeat(21))).not.toBeNull();
    expect(validateUsername('小明')).not.toBeNull();
    expect(validateUsername('ab cd')).not.toBeNull();
    expect(validateUsername('ab-cd')).not.toBeNull();
    expect(validateUsername('   ')).not.toBeNull();
    expect(validateUsername(' abc_1 ')).toBeNull(); // trim 后合法
  });

  it('密码', () => {
    expect(validatePassword('12345678')).toBeNull();
    expect(validatePassword('a'.repeat(72))).toBeNull();
    expect(validatePassword('1234567')).not.toBeNull();
    expect(validatePassword('a'.repeat(73))).not.toBeNull();
    expect(validatePassword('')).not.toBeNull();
    expect(validatePassword(' 1234567 ')).toBeNull(); // 不 trim：8 字符
  });

  it('昵称', () => {
    expect(validateNickname('小明')).toBeNull();
    expect(validateNickname('a'.repeat(20))).toBeNull();
    expect(validateNickname('a'.repeat(21))).not.toBeNull();
    expect(validateNickname('  ')).not.toBeNull();
  });

  it('身高 100–250、体重 20–300，至多 1 位小数', () => {
    expect(validateHeightCm(100)).toBeNull();
    expect(validateHeightCm(250)).toBeNull();
    expect(validateHeightCm(170.5)).toBeNull();
    expect(validateHeightCm(99.9)).not.toBeNull();
    expect(validateHeightCm(250.1)).not.toBeNull();
    expect(validateHeightCm(170.55)).not.toBeNull();
    expect(validateHeightCm(NaN)).not.toBeNull();
    expect(validateWeightKg(20)).toBeNull();
    expect(validateWeightKg(300)).toBeNull();
    expect(validateWeightKg(68.5)).toBeNull();
    expect(validateWeightKg(19.9)).not.toBeNull();
    expect(validateWeightKg(300.1)).not.toBeNull();
    expect(validateWeightKg(68.55)).not.toBeNull();
    expect(hasAtMostOneDecimal(70)).toBe(true);
    expect(hasAtMostOneDecimal(70.1)).toBe(true);
    expect(hasAtMostOneDecimal(70.12)).toBe(false);
  });

  it('食物名称 / 热量 / 文字', () => {
    expect(validateFoodName('牛肉面')).toBeNull();
    expect(validateFoodName('a'.repeat(60))).toBeNull();
    expect(validateFoodName('a'.repeat(61))).not.toBeNull();
    expect(validateFoodName('  ')).not.toBeNull();
    expect(validateFoodName('a<b')).not.toBeNull();
    expect(validateFoodName('a>b')).not.toBeNull();
    expect(validateFoodName('a\nb')).not.toBeNull();
    expect(validateCalories(0)).toBeNull();
    expect(validateCalories(10000)).toBeNull();
    expect(validateCalories(520)).toBeNull();
    expect(validateCalories(-1)).not.toBeNull();
    expect(validateCalories(10001)).not.toBeNull();
    expect(validateCalories(520.5)).not.toBeNull();
    expect(validateFoodText('一碗牛肉面')).toBeNull();
    expect(validateFoodText('  ')).not.toBeNull();
    expect(validateFoodText('字'.repeat(100))).toBeNull();
    expect(validateFoodText('字'.repeat(101))).not.toBeNull();
  });
});

describe('配对码', () => {
  it('规范化与校验', () => {
    expect(normalizePairCode(' 73-ak-2l ')).toBe('73AK2L');
    expect(normalizePairCode('73 ak 2l')).toBe('73AK2L');
    expect(normalizePairCode('73—AK–2L')).toBe('73AK2L');
    expect(isValidPairCode('73AK2L')).toBe(true);
    expect(isValidPairCode('73-ak-2l')).toBe(true);
    expect(isValidPairCode('73AK2')).toBe(false);
    expect(isValidPairCode('73AK2L0')).toBe(false);
    expect(isValidPairCode('73AK2I')).toBe(false); // I 不在字母表
    expect(isValidPairCode('73AK2O')).toBe(false);
    expect(isValidPairCode('73AK21')).toBe(false); // 1 不在字母表
    expect(isValidPairCode('')).toBe(false);
  });

  it('输入过滤与展示', () => {
    expect(filterPairCodeInput('73-ak 2l')).toBe('73AK2L');
    expect(filterPairCodeInput('73ak2lxyz')).toBe('73AK2L');
    expect(filterPairCodeInput('abio01cd')).toBe('ABCD');
    expect(formatPairCodeSpaced('73ak2l')).toBe('7 3 A K 2 L');
    expect(formatPairCodeSpaced('73-ak-2L')).toBe('7 3 A K 2 L');
  });

  it('头像 key 固定 8 个', () => {
    expect(AVATAR_KEYS).toHaveLength(8);
    expect(AVATAR_KEYS).toEqual(['leaf', 'sun', 'cloud', 'peach', 'sprout', 'moon', 'star', 'berry']);
    expect(isAvatarKey('leaf')).toBe(true);
    expect(isAvatarKey('dragon')).toBe(false);
  });
});
