/**
 * 底部弹层 / 对话框（§11.6：圆角 24，遮罩可点关闭；Android 返回键先关弹层；Web Esc 关闭）。
 * - 通过 overlay 栈登记，App 的 backButton 监听调用 closeTopOverlay() 关闭最上层；
 * - 关闭时先播放 ~200ms 退出动画（遮罩淡出 + 面板下滑）再卸载（用户反馈 m04144-9）；
 * - 打开时锁定 body 滚动、聚焦面板、关闭后把焦点还给触发元素；
 * - 关闭按钮 40×40+ 热区（实际 44×44）。
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { registerOverlay } from '../lib/overlay';
import { IconClose } from './Icons';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  actionsLayout?: 'column' | 'row';
  /** 点击遮罩是否关闭（默认 true；Android 返回 / Esc 始终关闭）。 */
  dismissible?: boolean;
  hideClose?: boolean;
  showHandle?: boolean;
  className?: string;
  panelClassName?: string;
  bodyClassName?: string;
  /** 标题不是文本时的无障碍名称。 */
  ariaLabel?: string;
  testId?: string;
}

/** 与 theme.css 中 `fade-out` / `sheet-down` 时长保持一致。 */
const EXIT_MS = 200;

export function Sheet({
  open,
  onClose,
  title,
  children,
  actions,
  actionsLayout = 'column',
  dismissible = true,
  hideClose = false,
  showHandle = true,
  className,
  panelClassName,
  bodyClassName,
  ariaLabel,
  testId,
}: SheetProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();
  const [phase, setPhase] = useState<'closed' | 'open' | 'closing'>(open ? 'open' : 'closed');

  // open=true → 立即显示；open=false → 先进入 closing 播退出动画，结束后卸载
  useEffect(() => {
    if (open) {
      setPhase('open');
      return;
    }
    setPhase((p) => (p === 'open' ? 'closing' : p));
  }, [open]);

  useEffect(() => {
    if (phase !== 'closing') return;
    const timer = window.setTimeout(() => setPhase('closed'), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const closing = phase === 'closing';

  useEffect(() => {
    if (!open) return;
    const unregister = registerOverlay(() => onCloseRef.current());
    const prevOverflow = document.body.style.overflow;
    const prevFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      // 若弹层内已有元素拿到焦点（如自动聚焦的输入框），不要抢焦点（否则软键盘/光标会跳走）
      const panel = panelRef.current;
      if (panel && !panel.contains(document.activeElement)) {
        panel.focus({ preventScroll: true });
      }
    }, 30);
    return () => {
      unregister();
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
        try {
          prevFocus.focus({ preventScroll: true });
        } catch {
          /* 忽略焦点恢复失败 */
        }
      }
    };
  }, [open]);

  if (phase === 'closed') return null;

  const labelledBy = title !== undefined ? titleId : undefined;

  return createPortal(
    <div
      className={['sheet-backdrop', closing ? 'sheet-backdrop--closing' : '', className ?? ''].filter(Boolean).join(' ')}
      data-testid={testId ?? 'sheet'}
      data-state={closing ? 'closing' : 'open'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && dismissible && !closing) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={['sheet-panel', closing ? 'sheet-panel--closing' : '', panelClassName ?? ''].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : (ariaLabel ?? '弹层')}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {showHandle ? <div className="sheet-handle" aria-hidden="true" /> : null}
        {title !== undefined || !hideClose ? (
          <div className="sheet-head">
            {title !== undefined ? (
              <h2 className="sheet-title" id={titleId}>
                {title}
              </h2>
            ) : (
              <span />
            )}
            {!hideClose ? (
              <button
                type="button"
                className="sheet-close"
                aria-label="关闭"
                onClick={() => onClose()}
                data-testid="sheet-close"
              >
                <IconClose />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className={bodyClassName ?? 'sheet-body'}>{children}</div>
        {actions ? (
          <div className={`sheet-actions${actionsLayout === 'row' ? ' sheet-actions--row' : ''}`}>{actions}</div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testId?: string;
}

/** 二次确认弹层（取消 / 确认；Android 返回与 Esc = 取消）。 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
  testId,
}: ConfirmDialogProps) {
  return (
    <Sheet
      open={open}
      onClose={() => {
        if (!busy) onCancel();
      }}
      title={title}
      hideClose
      dismissible={!busy}
      testId={testId ?? 'confirm-dialog'}
      actionsLayout="row"
      actions={
        <>
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy} data-testid="confirm-cancel">
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`}
            onClick={onConfirm}
            disabled={busy}
            data-testid="confirm-ok"
          >
            {busy ? <span className="spinner" aria-hidden="true" /> : null}
            {confirmLabel}
          </button>
        </>
      }
    >
      {description ? <p>{description}</p> : null}
    </Sheet>
  );
}
