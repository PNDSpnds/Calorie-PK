/**
 * 「抖音直播 PK」式热量对比条（§4.2 多饭搭子改造）：
 * - 中间分割点（VS 圆钮）位置 = 我的摄入量占比（pkShare）：我多于对方 → 偏右；对方多于我 → 偏左；相等/0:0 → 正中；
 * - 轨道（左右内缩 var(--pk-knob)）上两段分别为「我」（左，sage 渐变）与「对方」（右，暖色渐变），
 *   两段交界点恒等于圆钮圆心：圆钮 left = (100% - 2*knob) * share，圆心 = left + knob = knob + (W-2knob)*share；
 * - 纯展示组件，几何全部由 data-share / 内联 style 决定，无动画，便于 E2E 精确断言位置。
 */
import { pkShare } from '../lib/pk';

export interface PkBarProps {
  meTotal: number;
  otherTotal: number;
  /** 根节点 data-testid；子节点为 `${testId}-me` / `-other` / `-knob`。默认 `pk-bar`。 */
  testId?: string;
  /** sm：圆钮 32px、轨道 10px、条高 32px；md：圆钮 44px、轨道 12px、条高 44px。 */
  size?: 'sm' | 'md';
  className?: string;
}

/** 圆钮/轨道几何常量（与 room.css 的 `--pk-knob` 对应）。 */
export const PK_BAR_KNOB_PX = { sm: 16, md: 22 } as const;

export function PkBar({ meTotal, otherTotal, testId = 'pk-bar', size = 'md', className }: PkBarProps) {
  const share = pkShare(meTotal, otherTotal);
  const mePct = share * 100;
  const otherPct = (1 - share) * 100;

  return (
    <div
      className={['pk-bar', `pk-bar--${size}`, className ?? ''].filter(Boolean).join(' ')}
      data-testid={testId}
      data-share={share.toFixed(4)}
      data-me={meTotal}
      data-other={otherTotal}
      role="img"
      aria-label={`我的热量 ${meTotal} 大卡，对方热量 ${otherTotal} 大卡`}
    >
      <div className="pk-bar__track">
        <span
          className="pk-bar__me"
          data-testid={`${testId}-me`}
          style={{ width: `${mePct}%` }}
          aria-hidden="true"
        />
        <span
          className="pk-bar__other"
          data-testid={`${testId}-other`}
          style={{ width: `${otherPct}%` }}
          aria-hidden="true"
        />
      </div>
      <span
        className="pk-bar__knob"
        data-testid={`${testId}-knob`}
        style={{ left: `calc((100% - 2 * var(--pk-knob)) * ${share})` }}
        aria-hidden="true"
      >
        VS
      </span>
    </div>
  );
}
