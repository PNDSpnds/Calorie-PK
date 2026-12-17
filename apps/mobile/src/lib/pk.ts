/**
 * 房间 PK 对比条的纯计算（「抖音直播 PK」式分割点）。
 *
 * 设计：分割点（VS 圆钮）位置 = 我的摄入量占双方合计的比例。
 *  - 我 = 对方（含 0:0）→ 0.5，圆钮在正中；
 *  - 我多于对方 → share > 0.5，圆钮在正中偏右（我段更长）；
 *  - 对方多于我 → share < 0.5，圆钮在正中偏左（对方段更长）。
 *
 * 该函数只做纯数值计算，不依赖 DOM，便于单测与 PkBar 复用。
 */

/** VS 圆钮半宽（px）的默认值（md 尺寸）；样式里用 `--pk-knob` 同步覆盖。 */
export const PK_KNOB_HALF = 22;

/** 单个摄入量归一化：非法（NaN/Infinity/非数字）、负数一律按 0 处理。 */
function safeAmount(v: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return 0;
  return v;
}

/**
 * 计算「我」一侧在 PK 条上的占比（0..1）。
 * - me=other（含 0/0）→ 0.5；
 * - 否则 clamp(me/(me+other), 0, 1)；
 * - 负值 / NaN / Infinity 等非法输入按 0 处理。
 */
export function pkShare(meTotal: number, otherTotal: number): number {
  const me = safeAmount(meTotal);
  const other = safeAmount(otherTotal);
  if (me === other) return 0.5;
  const total = me + other;
  if (!Number.isFinite(total) || total <= 0) return 0.5;
  const share = me / total;
  if (!Number.isFinite(share)) return 0.5;
  return Math.min(1, Math.max(0, share));
}
