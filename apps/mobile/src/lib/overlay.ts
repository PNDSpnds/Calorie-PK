/**
 * 弹层栈：用于 Android 硬件返回键「先关弹层」的优先级（提示词 §10.1 / §12.2）。
 * Sheet / ConfirmDialog 打开时注册，关闭或卸载时注销；App 的 backButton 监听先调用 closeTopOverlay()。
 */
type CloseFn = () => void;

interface Entry {
  close: CloseFn;
}

const stack: Entry[] = [];

/** 注册一个弹层关闭器，返回注销函数（幂等）。 */
export function registerOverlay(close: CloseFn): () => void {
  const entry: Entry = { close };
  stack.push(entry);
  return () => {
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** 关闭最上层弹层；没有弹层时返回 false。 */
export function closeTopOverlay(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  // 先弹出栈，避免 onClose 内再次触发同一弹层（例如关闭动画期间重复按返回键）。
  stack.pop();
  try {
    top.close();
  } catch {
    /* 关闭回调异常不应阻断返回键逻辑 */
  }
  return true;
}

export function hasOverlay(): boolean {
  return stack.length > 0;
}

export function overlayCount(): number {
  return stack.length;
}

// Web 端 Esc：统一关闭最上层弹层（只注册一次；不要在 Sheet 里重复监听，避免一次 Esc 连关多层）。
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stack.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      closeTopOverlay();
    }
  });
}
