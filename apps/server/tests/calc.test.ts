import { describe, expect, it } from 'vitest';
import {
  TARGET_NOTE,
  buildWeightGoal,
  computeWeightProgress,
  computeWeightStatus,
  round4,
  targetWeightKg,
} from '../src/lib/calc.js';
import { normalizeZero, round1 } from '../src/lib/text.js';

describe('目标体重 / BMI 22 公式与四舍五入', () => {
  it('目标体重 = round1(22 × 身高(m)²)', () => {
    // 提示词示例：身高 170 → round1(22 × 1.7²) = round1(63.58) = 63.6
    expect(targetWeightKg(170)).toBe(63.6);
    expect(targetWeightKg(160)).toBe(56.3); // 22 × 2.56 = 56.32
    expect(targetWeightKg(175)).toBe(67.4); // 22 × 3.0625 = 67.375 → 四舍五入 67.4
    expect(targetWeightKg(165)).toBe(59.9); // 22 × 2.7225 = 59.895 → 59.9
    expect(targetWeightKg(100)).toBe(22);
    expect(targetWeightKg(250)).toBe(137.5);
  });

  it('round1 四舍五入且不产生 -0', () => {
    expect(round1(1.25)).toBe(1.3);
    expect(round1(1.24)).toBe(1.2);
    expect(round1(-1.25)).toBe(-1.3);
    expect(Object.is(round1(-0.04), 0)).toBe(true);
    expect(Object.is(normalizeZero(-0), 0)).toBe(true);
    expect(round1(0.05)).toBe(0.1);
    expect(round1(63.58)).toBe(63.6);
  });

  it('round4 保留 4 位小数', () => {
    expect(round4(0.3684210526315789)).toBe(0.3684);
    expect(round4(1)).toBe(1);
    expect(round4(0)).toBe(0);
    expect(Object.is(round4(-0.00001), 0)).toBe(true);
  });
});

describe('体重状态与文案', () => {
  it('over：diff > 0.1', () => {
    const r = computeWeightStatus(65.5, 63.6);
    expect(r.diffKg).toBe(1.9);
    expect(r.status).toBe('over');
    expect(r.statusText).toBe('距离目标还超重 1.9 kg');
  });

  it('reached：|diff| <= 0.1（含恰好 +0.1 / -0.1）', () => {
    expect(computeWeightStatus(63.6, 63.6)).toMatchObject({ diffKg: 0, status: 'reached', statusText: '已达到目标体重' });
    expect(computeWeightStatus(63.7, 63.6)).toMatchObject({ diffKg: 0.1, status: 'reached', statusText: '已达到目标体重' });
    expect(computeWeightStatus(63.5, 63.6)).toMatchObject({ diffKg: -0.1, status: 'reached', statusText: '已达到目标体重' });
  });

  it('under：diff < -0.1，文案用绝对值', () => {
    const r = computeWeightStatus(63.4, 63.6);
    expect(r.diffKg).toBe(-0.2);
    expect(r.status).toBe('under');
    expect(r.statusText).toBe('距离目标还需要增加 0.2 kg');
  });
});

describe('体重进度', () => {
  it('起点=当前 → 0；达到目标 → 1/100%', () => {
    expect(computeWeightProgress(65.5, 65.5, 63.6)).toEqual({ progress: 0, progressPercent: 0 });
    expect(computeWeightProgress(65.5, 63.6, 63.6)).toEqual({ progress: 1, progressPercent: 100 });
    // 越过目标 0.2 kg（距目标 0.2，起点距目标 1.9）：(1.9-0.2)/1.9 = 0.8947 → 89%
    expect(computeWeightProgress(65.5, 63.4, 63.6)).toEqual({ progress: 0.8947, progressPercent: 89 });
  });

  it('中间值按未舍入进度计算百分比（四舍五入）', () => {
    // (1.9 - 1.2) / 1.9 = 0.36842... → progress 0.3684，百分比 round(36.84)=37
    expect(computeWeightProgress(65.5, 64.8, 63.6)).toEqual({ progress: 0.3684, progressPercent: 37 });
    // 反方向增长：distCurrent 变大 → 进度钳制为 0
    expect(computeWeightProgress(65.5, 66.5, 63.6)).toEqual({ progress: 0, progressPercent: 0 });
    // 低于目标（越过目标 1.6 kg，起点距离 1.9 kg）：按公式 (1.9-1.6)/1.9 = 0.1579 → 16%
    expect(computeWeightProgress(65.5, 62.0, 63.6)).toEqual({ progress: 0.1579, progressPercent: 16 });
    // 越过目标太多（distCurrent > distInitial）→ 钳制为 0
    expect(computeWeightProgress(65.5, 61.6, 63.6)).toEqual({ progress: 0, progressPercent: 0 });
  });

  it('起点已接近目标（|initial-target| <= 0.1）→ progress=1', () => {
    expect(computeWeightProgress(63.6, 63.6, 63.6)).toEqual({ progress: 1, progressPercent: 100 });
    expect(computeWeightProgress(63.5, 64.5, 63.6)).toEqual({ progress: 1, progressPercent: 100 });
  });
});

describe('buildWeightGoal 规范形状', () => {
  it('组装 12 字段（含 initial_weight_kg/diff_kg/status/progress/status_text/target_note）', () => {
    expect(buildWeightGoal({ heightCm: 170, initialWeightKg: 65.5, currentWeightKg: 65.5, currentDate: '2026-12-16' })).toEqual({
      height_cm: 170,
      initial_weight_kg: 65.5,
      current_weight_kg: 65.5,
      target_weight_kg: 63.6,
      diff_kg: 1.9,
      status: 'over',
      progress: 0,
      progress_percent: 0,
      status_text: '距离目标还超重 1.9 kg',
      target_note: TARGET_NOTE,
      current_date: '2026-12-16',
    });
    expect(TARGET_NOTE).toBe('按 BMI 22 估算的参考目标，仅供参考，不构成医疗建议');
  });

  it('不出现 -0', () => {
    const goal = buildWeightGoal({ heightCm: 170, initialWeightKg: 63.6, currentWeightKg: 63.6, currentDate: '2026-12-16' });
    expect(Object.is(goal.diff_kg, 0)).toBe(true);
    expect(Object.is(goal.progress, 0)).toBe(false);
    expect(goal.status).toBe('reached');
    expect(goal.progress).toBe(1);
    expect(goal.progress_percent).toBe(100);
  });
});
