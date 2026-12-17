/**
 * PK 分割点纯函数单测：pkShare。
 * 需求：相等（含 0/0）→ 0.5；否则 me/(me+other) 并 clamp；非法/负数按 0 处理。
 */
import { describe, expect, it } from 'vitest';
import { PK_KNOB_HALF, pkShare } from './pk';

describe('pkShare：抖音直播 PK 式分割点占比', () => {
  it('双方相等（含 0/0）→ 0.5（圆钮正中）', () => {
    expect(pkShare(0, 0)).toBe(0.5);
    expect(pkShare(100, 100)).toBe(0.5);
    expect(pkShare(1408, 1408)).toBe(0.5);
    expect(pkShare(1, 1)).toBe(0.5);
  });

  it('我多于对方 → 占比 > 0.5（圆钮偏右）', () => {
    expect(pkShare(1408, 280)).toBeCloseTo(1408 / 1688, 10);
    expect(pkShare(1408, 280)).toBeCloseTo(0.8341, 4);
    expect(pkShare(100, 50)).toBeCloseTo(2 / 3, 10);
    expect(pkShare(300, 100)).toBe(0.75);
  });

  it('对方多于我 → 占比 < 0.5（圆钮偏左）', () => {
    expect(pkShare(280, 1408)).toBeCloseTo(280 / 1688, 10);
    expect(pkShare(280, 1408)).toBeCloseTo(0.1659, 4);
    expect(pkShare(50, 100)).toBeCloseTo(1 / 3, 10);
  });

  it('单方有摄入：0/100 → 0，100/0 → 1（圆钮贴到端点）', () => {
    expect(pkShare(0, 100)).toBe(0);
    expect(pkShare(100, 0)).toBe(1);
    expect(pkShare(0, 1)).toBe(0);
    expect(pkShare(1, 0)).toBe(1);
  });

  it('结果始终在 [0, 1] 内且左右对称（share(a,b) + share(b,a) = 1）', () => {
    const pairs: Array<[number, number]> = [
      [0, 0],
      [0, 100],
      [100, 0],
      [1408, 280],
      [280, 1408],
      [520, 300],
      [300, 520],
      [999, 1],
      [1, 999],
    ];
    for (const [a, b] of pairs) {
      const ab = pkShare(a, b);
      const ba = pkShare(b, a);
      expect(ab, `${a}/${b}`).toBeGreaterThanOrEqual(0);
      expect(ab, `${a}/${b}`).toBeLessThanOrEqual(1);
      expect(ab + ba, `${a}/${b} symmetric`).toBeCloseTo(1, 10);
    }
  });

  it('负值按 0 处理', () => {
    expect(pkShare(-100, 100)).toBe(0);
    expect(pkShare(100, -100)).toBe(1);
    expect(pkShare(-50, -50)).toBe(0.5);
    expect(pkShare(-1, 0)).toBe(0.5);
  });

  it('NaN / Infinity 等非法值按 0 处理（不产生 NaN/越界）', () => {
    expect(pkShare(Number.NaN, 100)).toBe(0);
    expect(pkShare(100, Number.NaN)).toBe(1);
    expect(pkShare(Number.NaN, Number.NaN)).toBe(0.5);
    expect(pkShare(Number.POSITIVE_INFINITY, 100)).toBe(0);
    expect(pkShare(100, Number.POSITIVE_INFINITY)).toBe(1);
    expect(pkShare(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(0.5);
    expect(pkShare(Number.NEGATIVE_INFINITY, 100)).toBe(0);
    expect(Number.isNaN(pkShare(Number.NaN, 100))).toBe(false);
  });

  it('小数与整数输入都按比例计算', () => {
    expect(pkShare(1.5, 0.5)).toBe(0.75);
    expect(pkShare(0.5, 1.5)).toBe(0.25);
  });
});

describe('PK_KNOB_HALF 常量', () => {
  it('为 md 圆钮半宽（22px，即 44px 圆钮）', () => {
    expect(PK_KNOB_HALF).toBe(22);
  });
});
