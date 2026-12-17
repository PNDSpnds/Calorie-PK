/**
 * 加载 / 空 / 失败 三态占位（统一版式，配合 .state 样式）。
 */
import type { ReactNode } from 'react';

export interface StateViewProps {
  title: ReactNode;
  text?: ReactNode;
  /** 插画节点（一般传 decor 资源 <img> 或 <svg>）。 */
  art?: ReactNode;
  actions?: ReactNode;
  inline?: boolean;
  className?: string;
  role?: 'status' | 'alert';
  testId?: string;
}

export function StateView({ title, text, art, actions, inline = false, className, role = 'status', testId }: StateViewProps) {
  return (
    <div
      className={['state', inline ? 'state--inline' : '', className ?? ''].filter(Boolean).join(' ')}
      role={role}
      data-testid={testId}
    >
      {art ? (
        <div className="state__art" aria-hidden="true">
          {art}
        </div>
      ) : null}
      <div className="state__title">{title}</div>
      {text ? <div className="state__text">{text}</div> : null}
      {actions ? <div className="state__actions">{actions}</div> : null}
    </div>
  );
}
