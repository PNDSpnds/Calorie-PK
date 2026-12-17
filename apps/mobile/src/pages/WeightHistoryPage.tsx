/**
 * 体重记录页（§10.6）：只读历史，按日期倒序；本地优先——
 * - 列表与「是否还有更早」直接来自本机缓存（local.weights / local.weightsHasMore，本地变更自动重渲染）；
 * - 挂载时后台 syncOwn 刷新；右上「刷新」手动 syncOwn（失败且有本地数据时轻提示）；
 * - 底部「加载更多」按 before 游标取更早记录并入本地；全部加载完显示「没有更早的记录了」；
 * - 首次无本地记录且同步未完成→骨架；同步失败且无本地记录→错误态 + 重试。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatKg, formatMonthDay } from '@reliang-pk/shared';
import { TopBar } from '../components/TopBar';
import { StateView } from '../components/StateView';
import { useToast } from '../components/Toast';
import { ApiError, ERROR_MESSAGES, errorCodeOf, errorText, isErrorCode } from '../lib/errors';
import { useLocalData } from '../lib/localData';
import { loadOlderWeights, syncOwn, type PendingError } from '../lib/localSync';
import { useSession } from '../state/SessionContext';
import '../styles/me.css';

/** 待同步修改被永久拒绝（已自动回滚）时的轻提示（同文案去重）。 */
function toastPendingErrors(toast: (msg: string) => void, errors: PendingError[]): void {
  const seen = new Set<string>();
  for (const e of errors) {
    const msg = isErrorCode(e.code) ? ERROR_MESSAGES[e.code] : '保存失败，请稍后重试';
    if (seen.has(msg)) continue;
    seen.add(msg);
    toast(msg);
  }
}

export default function WeightHistoryPage() {
  const s = useSession();
  const local = useLocalData(s.scope);
  const { toast } = useToast();

  // 数据来自本地缓存：同步/「加载更多」/其它页面写入都会自动刷新列表。
  const weights = local.weights;
  const hasMore = local.weightsHasMore;

  const apiRef = useRef(s.api);
  apiRef.current = s.api;
  const scopeRef = useRef(s.scope);
  scopeRef.current = s.scope;
  const weightsRef = useRef(weights);
  weightsRef.current = weights;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const moreBusyRef = useRef(false);
  const [syncError, setSyncError] = useState<unknown>(null);
  const [syncSettled, setSyncSettled] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /**
   * 后台/手动同步本机数据（先重放待同步队列，再拉 /sync 合并）。
   * manual=true（点「刷新」）：失败且有本地数据时 toast 轻提示；无本地数据时落到错误态。
   */
  const runSync = useCallback(async (manual: boolean): Promise<void> => {
    const seq = ++seqRef.current;
    const scopeNow = scopeRef.current;
    if (!scopeNow) return;
    // 没有本机记录可展示时回到骨架；已有记录则保持列表静默刷新。
    if (weightsRef.current.length === 0) {
      setSyncError(null);
      setSyncSettled(false);
    }
    const res = await syncOwn(scopeNow, apiRef.current);
    // 待同步项的永久失败可能只出现在先到的这次同步结果里（后到的 sync 队列已空），
    // 所以先提示、再按 seq/mounted 丢弃过期的 UI 状态更新。
    if (res.pendingErrors.length > 0) {
      if (manual) {
        // 手动刷新沿用轻提示：优先报待同步失败项（同 HomePage 刷新口径）。
        const p = res.pendingErrors[0]!;
        toastRef.current(isErrorCode(p.code) ? ERROR_MESSAGES[p.code] : '同步失败，请稍后重试');
      } else {
        toastPendingErrors(toastRef.current, res.pendingErrors);
      }
    }
    if (seq !== seqRef.current || !mountedRef.current) return;
    setSyncSettled(true);
    if (res.ok) {
      setSyncError(null);
      return;
    }
    const code = errorCodeOf(res.error);
    if (code === 'ABORTED' || code === 'UNAUTHORIZED') return;
    // localSync 在「重放队列被网络中断」时只返回 offline 不带 error，这里补齐网络错误语义。
    const syncErr = res.error ?? (res.offline ? new ApiError('NETWORK_ERROR') : new Error('sync failed'));
    if (weightsRef.current.length > 0) {
      // 有本机记录可展示：不落到整页错误态；手动刷新失败时轻提示。
      if (manual && res.pendingErrors.length === 0) {
        toastRef.current(`刷新失败：${errorText(syncErr)}`);
      }
      return;
    }
    setSyncError(syncErr);
  }, []);

  useEffect(() => {
    setSyncError(null);
    setSyncSettled(false);
    void runSync(false);
    return () => {
      seqRef.current += 1;
    };
  }, [s.scope, runSync]);

  const retry = useCallback(() => {
    setSyncError(null);
    setSyncSettled(false);
    void runSync(false);
  }, [runSync]);

  const loadMore = useCallback(async (): Promise<void> => {
    if (moreBusyRef.current || !hasMore || weights.length === 0) return;
    const scopeNow = scopeRef.current;
    if (!scopeNow) return;
    const last = weights[weights.length - 1]!;
    moreBusyRef.current = true;
    setLoadingMore(true);
    const res = await loadOlderWeights(scopeNow, apiRef.current, last.date);
    moreBusyRef.current = false;
    if (!mountedRef.current) return;
    setLoadingMore(false);
    if (!res.ok) toastRef.current(errorText(res.error));
  }, [hasMore, weights]);

  const refresh = useCallback(() => {
    if (loadingMore) return;
    void runSync(true);
  }, [loadingMore, runSync]);

  const loading = weights.length === 0 && !syncError && !syncSettled;
  const error = weights.length === 0 ? syncError : null;

  return (
    <div className="page page--paper">
      <div className="page__content me-content">
        <TopBar
          title="体重记录"
          backTo="/me"
          right={
            <button
              type="button"
              className="me-text-btn"
              data-testid="wh-refresh"
              disabled={loading || loadingMore}
              onClick={refresh}
            >
              刷新
            </button>
          }
        />
        <p className="profile-note" style={{ margin: '0 2px 10px' }}>
          历史记录只读
        </p>

        {loading ? (
          <div className="wh-list" aria-busy="true" aria-label="正在加载体重记录">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="wh-row">
                <span className="skel" style={{ width: `${52 - i * 4}%`, height: 15 }} />
                <span className="skel" style={{ width: 8, height: 8, borderRadius: 999 }} />
              </div>
            ))}
          </div>
        ) : error ? (
          <StateView
            role="alert"
            title="没能加载体重记录"
            text={errorText(error)}
            actions={
              <button
                type="button"
                className="btn btn--primary btn--sm"
                data-testid="wh-retry"
                onClick={retry}
              >
                重试
              </button>
            }
          />
        ) : weights.length === 0 ? (
          <div className="weight-empty" data-testid="wh-empty">
            还没有体重记录
          </div>
        ) : (
          <>
            <ul className="wh-list" data-testid="wh-list">
              {weights.map((w) => (
                <li key={w.id} className="wh-row">
                  <span className="wh-row__text tabular">
                    {formatMonthDay(w.date)} · {formatKg(w.weight_kg)}
                  </span>
                  <span className="wh-row__dot" aria-hidden="true" />
                </li>
              ))}
            </ul>
            <div className="wh-foot">
              {hasMore ? (
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  data-testid="wh-load-more"
                  disabled={loadingMore}
                  onClick={() => void loadMore()}
                >
                  {loadingMore ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      加载中…
                    </>
                  ) : (
                    '加载更多'
                  )}
                </button>
              ) : (
                <div className="wh-end" data-testid="wh-end">
                  没有更早的记录了
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
