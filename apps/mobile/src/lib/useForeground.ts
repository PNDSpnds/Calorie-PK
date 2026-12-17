/**
 * 回前台/重新聚焦时触发刷新（不轮询；同一时刻只触发一次，防 visibilitychange + focus 双发）。
 * 用于「我的 / 体重 / 体重记录 / 首页」等需要“回到 App 即刷新”的页面。
 */
import { useEffect, useRef } from 'react';

export function useForeground(callback: () => void, enabled = true): void {
  const cbRef = useRef(callback);
  cbRef.current = callback;

  useEffect(() => {
    if (!enabled) return;
    let lastAt = 0;
    const run = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastAt < 400) return;
      lastAt = now;
      cbRef.current();
    };
    document.addEventListener('visibilitychange', run);
    window.addEventListener('focus', run);
    return () => {
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('focus', run);
    };
  }, [enabled]);
}
