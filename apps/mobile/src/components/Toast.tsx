/**
 * 全局轻提示（顶部居中胶囊，自动消失；深色底高对比；不阻断操作）。
 * 用法：const { toast } = useToast(); toast('已保存修改');
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

export interface ToastOptions {
  durationMs?: number;
}

export interface ToastApi {
  toast: (message: string, opts?: ToastOptions) => void;
  show: (message: string, opts?: ToastOptions) => void;
}

interface ToastItem {
  id: number;
  message: string;
  leaving: boolean;
}

const DEFAULT_DURATION_MS = 2400;
const LEAVE_MS = 180;
const MAX_VISIBLE = 3;

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, { enter?: ReturnType<typeof setTimeout>; leave?: ReturnType<typeof setTimeout> }>>(
    new Map(),
  );

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, leaving: true } : it)));
    const leaveTimer = setTimeout(() => {
      setItems((prev) => prev.filter((it) => it.id !== id));
      timersRef.current.delete(id);
    }, LEAVE_MS);
    const rec = timersRef.current.get(id);
    if (rec) rec.leave = leaveTimer;
  }, []);

  const toast = useCallback(
    (message: string, opts?: ToastOptions) => {
      const id = nextIdRef.current;
      nextIdRef.current += 1;
      setItems((prev) => [...prev, { id, message, leaving: false }].slice(-MAX_VISIBLE));
      const enterTimer = setTimeout(() => dismiss(id), opts?.durationMs ?? DEFAULT_DURATION_MS);
      timersRef.current.set(id, { enter: enterTimer });
    },
    [dismiss],
  );

  useEffect(
    () => () => {
      for (const t of timersRef.current.values()) {
        if (t.enter) clearTimeout(t.enter);
        if (t.leave) clearTimeout(t.leave);
      }
      timersRef.current.clear();
    },
    [],
  );

  const value = useMemo<ToastApi>(() => ({ toast, show: toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-wrap" aria-live="polite" aria-atomic="false" data-testid="toast-wrap">
        {items.map((it) => (
          <div key={it.id} className={`toast${it.leaving ? ' toast--leaving' : ''}`} role="status" data-testid="toast">
            {it.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within <ToastProvider>');
  return ctx;
}
