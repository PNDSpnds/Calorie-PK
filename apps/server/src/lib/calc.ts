/**
 * 关键计算纯函数（提示词 §7.3 / §8.4；单测覆盖）。
 * 目标体重：BMI 22 参考目标；状态/进度公式与文案严格按 §7.3。
 */

import { normalizeZero, round1 } from './text.js';
import type { WeightGoalDto, WeightStatus } from '../types.js';

export const TARGET_BMI = 22.0;
export const TARGET_NOTE = '按 BMI 22 估算的参考目标，仅供参考，不构成医疗建议';

/** 保留 4 位小数（四舍五入、归一化 -0）。 */
export function round4(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 10000) / 10000;
  return normalizeZero(rounded);
}

/** 目标体重（kg）：round1(22.0 * (heightCm/100)^2)。 */
export function targetWeightKg(heightCm: number): number {
  const meters = heightCm / 100;
  return round1(TARGET_BMI * meters * meters);
}

export interface WeightStatusResult {
  diffKg: number;
  status: WeightStatus;
  statusText: string;
}

/**
 * 差值 + 状态 + 文案（§7.3）：
 *  diff = round1(current - target)
 *  diff > 0.1  → over  → `距离目标还超重 {diff.toFixed(1)} kg`
 *  diff < -0.1 → under → `距离目标还需要增加 {|diff|.toFixed(1)} kg`
 *  |diff| <= 0.1 → reached → `已达到目标体重`
 */
export function computeWeightStatus(currentWeightKg: number, targetWeightKgValue: number): WeightStatusResult {
  // 先把两个体重各自归一到 1 位小数（与展示/存储口径一致），再相减并 round1；
  // 避免二进制浮点把 65.05 - 65 算成 0.049999… 而被 round1 成 0（期望 0.1）。
  const diffKg = round1(round1(currentWeightKg) - round1(targetWeightKgValue));
  if (diffKg > 0.1) {
    return { diffKg, status: 'over', statusText: `距离目标还超重 ${diffKg.toFixed(1)} kg` };
  }
  if (diffKg < -0.1) {
    return { diffKg, status: 'under', statusText: `距离目标还需要增加 ${Math.abs(diffKg).toFixed(1)} kg` };
  }
  return { diffKg, status: 'reached', statusText: '已达到目标体重' };
}

export interface WeightProgressResult {
  progress: number;
  progressPercent: number;
}

/**
 * 进度（0..1，4 位小数）+ 整百分比：
 *  distInitial = |initial - target|; distCurrent = |current - target|
 *  distInitial <= 0.1 → 1；否则 clamp((distInitial - distCurrent) / distInitial, 0, 1)
 *  百分比 = round(未舍入的 progress * 100)，范围 0..100。
 */
export function computeWeightProgress(
  initialWeightKg: number,
  currentWeightKg: number,
  targetWeightKgValue: number,
): WeightProgressResult {
  // 先按 1 位小数取距离，避免二进制浮点把恰好 0.1 算成 0.10000000000000142 而误判边界。
  const distInitial = round1(Math.abs(initialWeightKg - targetWeightKgValue));
  const distCurrent = round1(Math.abs(currentWeightKg - targetWeightKgValue));
  let raw: number;
  if (distInitial <= 0.1) {
    raw = 1;
  } else {
    raw = (distInitial - distCurrent) / distInitial;
    if (!Number.isFinite(raw) || raw < 0) raw = 0;
    if (raw > 1) raw = 1;
  }
  const progress = round4(raw);
  const progressPercent = Math.min(100, Math.max(0, Math.round(raw * 100)));
  return { progress, progressPercent };
}

export interface WeightGoalInput {
  heightCm: number;
  initialWeightKg: number;
  currentWeightKg: number;
  currentDate: string;
}

/** 组装 GET /api/weight-goal 与 POST /api/weights 中的 weight_goal 形状（§8.4）。 */
export function buildWeightGoal(input: WeightGoalInput): WeightGoalDto {
  const target = targetWeightKg(input.heightCm);
  const status = computeWeightStatus(input.currentWeightKg, target);
  const progress = computeWeightProgress(input.initialWeightKg, input.currentWeightKg, target);
  return {
    height_cm: input.heightCm,
    initial_weight_kg: input.initialWeightKg,
    current_weight_kg: input.currentWeightKg,
    target_weight_kg: target,
    diff_kg: status.diffKg,
    status: status.status,
    progress: progress.progress,
    progress_percent: progress.progressPercent,
    status_text: status.statusText,
    target_note: TARGET_NOTE,
    current_date: input.currentDate,
  };
}
