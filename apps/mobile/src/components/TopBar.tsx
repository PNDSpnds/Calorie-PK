/**
 * 全屏子页顶部栏：返回按钮（44×44 热区）+ 标题 + 可选右侧节点。
 * 返回逻辑：优先 onBack；否则 backTo；否则 history 后退。
 */
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconBack } from './Icons';

export interface TopBarProps {
  title?: ReactNode;
  onBack?: () => void;
  /** 无历史可退时的兜底路由（如 '/me'）。 */
  backTo?: string;
  align?: 'center' | 'left';
  right?: ReactNode;
  className?: string;
}

export function TopBar({ title, onBack, backTo, align = 'center', right, className }: TopBarProps) {
  const navigate = useNavigate();
  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (backTo) {
      navigate(backTo);
      return;
    }
    navigate(-1);
  };
  return (
    <header className={['topbar', className ?? ''].filter(Boolean).join(' ')}>
      <button type="button" className="topbar__back" aria-label="返回" onClick={handleBack} data-testid="topbar-back">
        <IconBack />
      </button>
      {title !== undefined ? (
        <h1 className={`topbar__title${align === 'left' ? ' topbar__title--left' : ''}`}>{title}</h1>
      ) : (
        <div className="topbar__title" aria-hidden="true" />
      )}
      <div className="topbar__right">{right}</div>
    </header>
  );
}
