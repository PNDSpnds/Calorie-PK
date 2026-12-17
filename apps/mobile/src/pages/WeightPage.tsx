/**
 * 体重目标页（§10.6）：
 * - 本地优先：当前体重 / 更新日期 / 目标体重 / 初始体重 / 进度 / 状态文案 / 今日体重 / 最近 7 条
 *   全部由本机数据实时派生（deriveGoal + local.weights），保存后立即更新，不再等待网络返回；
 * - 进入与回前台时后台 syncOwn 刷新；已有本地目标时失败静默保留旧内容，仅「无本地目标且同步失败」时错误态 + 重试；
 * - 保存：先乐观写本地 + 入队，立即关弹层并 toast（已记录/已更新今日体重），后台重放队列；
 *   永久失败由本地层自动回滚并 toast 错误（队列因网络保留，稍后自动重试）；
 * - 主卡：当前体重 / 更新日期 / 目标体重（参考）/ 初始体重 / 进度条 / 状态文案 / 目标说明；
 * - 今日体重卡 + 记录/更新弹层（同一天再次保存=更新今天，不提供历史日期与删除）；
 * - 最近 7 条历史（只读）+ 查看全部；本页不出现热量/PK/食物，PK 页不出现体重。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  TARGET_NOTE,
  clamp,
  computeWeightProgress,
  fmt1,
  formatKg,
  formatMonthDay,
  validateWeightKg,
} from '@reliang-pk/shared';
import { TopBar } from '../components/TopBar';
import { StateView } from '../components/StateView';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { IconScale } from '../components/Icons';
import { ApiError, ERROR_MESSAGES, errorCodeOf, errorText, isErrorCode } from '../lib/errors';
import { deriveGoal, localTodayGuess, localUpsertWeight, useLocalData } from '../lib/localData';
import { flushPendingOps, syncOwn, type PendingError } from '../lib/localSync';
import { useForeground } from '../lib/useForeground';
import { useSession } from '../state/SessionContext';
import '../styles/me.css';

function parseWeightInput(raw: string): { ok: true; value: number } | { ok: false; message: string } {
  const trimmed = raw.trim().replace(/，/g, '.');
  if (trimmed === '') return { ok: false, message: '请输入体重' };
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return { ok: false, message: '请输入数字' };
  const n = Number(trimmed);
  const msg = validateWeightKg(n);
  if (msg) return { ok: false, message: msg };
  return { ok: true, value: n };
}

/** 待同步修改被永久拒绝（已自动回滚）时的轻提示（同文案去重；自己刚保存的那条优先）。 */
function toastPendingErrors(toast: (msg: string) => void, errors: PendingError[], ownOpId?: string): void {
  const own = ownOpId ? errors.find((e) => e.opId === ownOpId) : undefined;
  const ordered = own ? [own, ...errors.filter((e) => e.opId !== ownOpId)] : errors;
  const seen = new Set<string>();
  for (const e of ordered) {
    const msg = isErrorCode(e.code) ? ERROR_MESSAGES[e.code] : '保存失败，请稍后重试';
    if (seen.has(msg)) continue;
    seen.add(msg);
    toast(msg);
  }
}

export default function WeightPage() {
  const s = useSession();
  const local = useLocalData(s.scope);
  const { toast } = useToast();
  const navigate = useNavigate();

  // 全部展示数据由本地派生：本地写入（保存/同步/回滚）后自动重渲染。
  const goal = deriveGoal(local) ?? local.goal;
  const weights = local.weights;
  const today = localTodayGuess(local);

  const apiRef = useRef(s.api);
  apiRef.current = s.api;
  const scopeRef = useRef(s.scope);
  scopeRef.current = s.scope;
  const localRef = useRef(local);
  localRef.current = local;
  const goalRef = useRef(goal);
  goalRef.current = goal;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const [syncError, setSyncError] = useState<unknown>(null);
  const [syncSettled, setSyncSettled] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [input, setInput] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const savingRef = useRef(saving);
  savingRef.current = saving;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /**
   * 后台同步本机数据（先重放待同步队列，再拉 /sync 合并）。
   * 不阻塞渲染：本地目标/体重已存在时直接展示并静默刷新；仅在本地完全没有目标且同步失败时落到错误态。
   */
  const runSync = useCallback(async (): Promise<void> => {
    const seq = ++seqRef.current;
    const scopeNow = scopeRef.current;
    if (!scopeNow) return;
    const res = await syncOwn(scopeNow, apiRef.current);
    // 待同步项的永久失败可能只出现在先到的这次同步结果里（后到的 sync 队列已空），
    // 所以先提示、再按 seq/mounted 丢弃过期的 UI 状态更新。
    if (res.pendingErrors.length > 0) toastPendingErrors(toastRef.current, res.pendingErrors);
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
    if (!goalRef.current) setSyncError(syncErr);
  }, []);

  useEffect(() => {
    setSyncError(null);
    setSyncSettled(false);
    void runSync();
    return () => {
      seqRef.current += 1;
    };
  }, [s.scope, runSync]);

  useForeground(
    useCallback(() => {
      void runSync();
    }, [runSync]),
  );

  const retry = useCallback(() => {
    setSyncError(null);
    setSyncSettled(false);
    void runSync();
  }, [runSync]);

  const todayWeight = weights.find((w) => w.date === today) ?? null;

  const openSheet = useCallback(() => {
    setInput(todayWeight ? String(todayWeight.weight_kg) : '');
    setFieldError(null);
    setSheetOpen(true);
  }, [todayWeight]);

  const closeSheet = useCallback(() => {
    if (savingRef.current) return;
    setSheetOpen(false);
    setFieldError(null);
  }, []);

  const handleSave = useCallback((): void => {
    if (savingRef.current) return;
    const parsed = parseWeightInput(input);
    if (!parsed.ok) {
      setFieldError(parsed.message);
      return;
    }
    const scopeNow = scopeRef.current;
    if (!scopeNow) return;
    const curLocal = localRef.current;
    const todayNow = localTodayGuess(curLocal);
    const curGoal = deriveGoal(curLocal) ?? curLocal.goal;
    const wasToday = curGoal?.current_date === todayNow;
    // 乐观写本地 + 入队：当前体重/目标/进度/状态/今日体重/历史立即随本地重渲染更新。
    const opId = localUpsertWeight(scopeNow, todayNow, parsed.value);
    setSheetOpen(false);
    setInput('');
    setFieldError(null);
    toastRef.current(wasToday ? '已更新今日体重' : '已记录今日体重');
    // 后台重放队列：成功由 applyWeightResult 校准（含跨零点修正）；永久失败自动回滚并提示；网络失败保留待重试。
    void (async () => {
      const flush = await flushPendingOps(scopeNow, apiRef.current);
      if (flush.errors.length > 0) toastPendingErrors(toastRef.current, flush.errors, opId);
    })();
  }, [input]);

  const wp = goal ? computeWeightProgress(goal.initial_weight_kg, goal.current_weight_kg, goal.target_weight_kg) : null;
  const pct = wp ? clamp(Math.round(wp.progress * 100), 0, 100) : 0;
  const statusText = wp
    ? wp.status === 'reached'
      ? '已达到目标体重'
      : wp.status === 'over'
        ? `距离目标还超重 ${fmt1(wp.diffKg)} kg`
        : `距离目标还需要增加 ${fmt1(Math.abs(wp.diffKg))} kg`
    : '';
  const goalLoading = !goal && !syncError && !syncSettled;

  return (
    <div className="page page--paper">
      <div className="page__content me-content">
        <TopBar
          title="体重目标"
          backTo="/me"
          right={
            <button
              type="button"
              className="me-text-btn"
              data-testid="weight-edit-height"
              onClick={() => navigate('/me/profile')}
            >
              修改身高
            </button>
          }
        />

        {goalLoading ? (
          <div className="me-skel-block" data-testid="weight-loading" aria-busy="true" aria-label="正在加载体重目标">
            <div className="card me-card">
              <div className="skel" style={{ width: '30%', height: 13 }} />
              <div className="skel" style={{ width: '52%', height: 40, marginTop: 12 }} />
              <div className="skel" style={{ width: '38%', height: 12, marginTop: 10 }} />
              <div className="skel" style={{ width: '100%', height: 10, borderRadius: 999, marginTop: 24 }} />
              <div className="skel" style={{ width: '56%', height: 12, marginTop: 12 }} />
            </div>
            <div className="card card--flat me-card">
              <div className="skel" style={{ width: '46%', height: 16 }} />
              <div className="skel" style={{ width: '32%', height: 12, marginTop: 10 }} />
            </div>
          </div>
        ) : goal && wp ? (
          <>
            <section className="card me-card weight-hero" aria-label="体重目标">
              <div className="weight-hero__label">
                <IconScale size={16} />
                当前体重
              </div>
              <div className="weight-hero__value tabular" data-testid="weight-current-value">
                <span className="weight-hero__num">{fmt1(goal.current_weight_kg)}</span>
                <span className="weight-hero__unit"> kg</span>
              </div>
              <div className="weight-hero__date" data-testid="weight-current-date">
                更新于 {formatMonthDay(goal.current_date)}
              </div>

              <div className="weight-hero__rule" />

              <div className="weight-target-row">
                <span className="weight-target-row__label">目标体重（参考）</span>
                <span className="weight-target-row__value tabular" data-testid="weight-target-value">
                  {formatKg(goal.target_weight_kg)}
                </span>
              </div>
              <div className="weight-initial" data-testid="weight-initial">
                初始体重 {formatKg(goal.initial_weight_kg)}
              </div>

              <div className="weight-bar">
                <div
                  className="me-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                  aria-valuetext={`目标进度 ${pct}%`}
                  aria-label="体重目标进度"
                  data-testid="weight-progress"
                >
                  <div className="me-progress__fill" style={{ width: `${pct}%` }} />
                </div>
                <div className="weight-status-row">
                  <span className="weight-status" data-testid="weight-status">
                    {statusText}
                  </span>
                  <span className="weight-pct tabular">{pct}%</span>
                </div>
              </div>

              <p className="weight-note">{goal.target_note || TARGET_NOTE}</p>
            </section>

            <section className="card card--flat me-card weight-today" data-testid="weight-today-card">
              {todayWeight ? (
                <>
                  <div className="weight-today__text">
                    <div className="weight-today__value tabular">
                      <span className="weight-today__label-inline">今日体重</span> {formatKg(todayWeight.weight_kg)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    data-testid="weight-update-btn"
                    onClick={openSheet}
                  >
                    更新
                  </button>
                </>
              ) : (
                <>
                  <div className="weight-today__text">
                    <div className="weight-today__empty">今天还没有记录体重</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    data-testid="weight-add-btn"
                    onClick={openSheet}
                  >
                    记录今日体重
                  </button>
                </>
              )}
            </section>

            <section className="weight-history">
              <div className="weight-history__head">
                <h2 className="section-title">体重记录</h2>
                <button
                  type="button"
                  className="me-text-btn"
                  data-testid="weight-history-all"
                  onClick={() => navigate('/me/weight-history')}
                >
                  查看全部
                </button>
              </div>
              {weights.length === 0 ? (
                <div className="weight-empty" data-testid="weight-empty">
                  还没有体重记录
                </div>
              ) : (
                <ul className="weight-list" data-testid="weight-history-list">
                  {weights.slice(0, 7).map((w) => (
                    <li key={w.id} className="weight-list__row">
                      <span className="tabular">
                        {formatMonthDay(w.date)} · {formatKg(w.weight_kg)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : (
          <StateView
            role="alert"
            title="没能加载体重目标"
            text={errorText(syncError)}
            actions={
              <button
                type="button"
                className="btn btn--primary btn--sm"
                data-testid="weight-retry"
                onClick={retry}
              >
                重试
              </button>
            }
          />
        )}

        <Sheet
          open={sheetOpen}
          onClose={closeSheet}
          dismissible={!saving}
          title={todayWeight ? '更新今日体重' : '记录今日体重'}
          testId="weight-sheet"
          actionsLayout="row"
          actions={
            <>
              <button
                type="button"
                className="btn btn--ghost"
                data-testid="weight-cancel"
                disabled={saving}
                onClick={closeSheet}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn--primary"
                data-testid="weight-save"
                disabled={saving}
                onClick={handleSave}
              >
                {saving ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    保存中…
                  </>
                ) : (
                  '保存'
                )}
              </button>
            </>
          }
        >
          <div className="field">
            <label className="field__label" htmlFor="weight-input">
              体重（kg）
            </label>
            <input
              id="weight-input"
              className="input"
              data-testid="weight-input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="例如 68.5"
              maxLength={8}
              value={input}
              autoFocus
              aria-invalid={fieldError ? 'true' : undefined}
              aria-describedby={fieldError ? 'weight-input-error' : 'weight-input-hint'}
              onChange={(e) => {
                setInput(e.target.value);
                if (fieldError) setFieldError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave();
                }
              }}
            />
            {fieldError ? (
              <div className="field__error" id="weight-input-error" role="alert" data-testid="weight-error">
                {fieldError}
              </div>
            ) : null}
            <div className="field__hint" id="weight-input-hint">
              每天记录一次即可，同一天再次保存会更新今天
            </div>
          </div>
        </Sheet>
      </div>
    </div>
  );
}
