/**
 * 我的（§10.7）：
 * - 个人信息头：头像 + 昵称 + @用户名（仅本人可见；不显示手机号/邮箱/配对状态）；
 * - 体重目标摘要卡（当前 → 目标 + 迷你进度条 + 状态短文案）+ 体重记录 / 个人信息 / 设置入口；
 * - 本地优先：直接渲染本机数据（目标由 deriveGoal 本地派生），进入与回前台时后台 syncOwn 刷新；
 *   已有本地数据时失败保持旧内容；仅「无本地目标且同步失败」时给出局部错误态 + 重试；
 *   待同步修改被服务端永久拒绝并回滚时轻提示。
 * 不放：手机号/验证码/找回密码/注销/会员/邀请/客服假入口、解绑、每日体重录入。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { clamp, computeWeightProgress, fmt1, formatKg } from '@reliang-pk/shared';
import { Avatar } from '../components/Avatar';
import { IconCalendar, IconChevronRight, IconScale, IconSettings, IconUser } from '../components/Icons';
import { useToast } from '../components/Toast';
import { ApiError, ERROR_MESSAGES, errorCodeOf, isErrorCode } from '../lib/errors';
import { deriveGoal, useLocalData } from '../lib/localData';
import { syncOwn, type PendingError, type SyncResult } from '../lib/localSync';
import { useForeground } from '../lib/useForeground';
import type { WeightGoal } from '../lib/types';
import { useSession } from '../state/SessionContext';
import '../styles/me.css';

function summaryOf(goal: WeightGoal): { pct: number; short: string } {
  const wp = computeWeightProgress(goal.initial_weight_kg, goal.current_weight_kg, goal.target_weight_kg);
  const pct = clamp(Math.round(wp.progress * 100), 0, 100);
  const short =
    wp.status === 'reached'
      ? '已达到目标'
      : wp.status === 'over'
        ? `超重 ${fmt1(wp.diffKg)} kg`
        : `还需增加 ${fmt1(Math.abs(wp.diffKg))} kg`;
  return { pct, short };
}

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

export default function MePage() {
  const s = useSession();
  const { toast } = useToast();
  const navigate = useNavigate();

  const local = useLocalData(s.scope);
  const user = s.user;
  const goal = deriveGoal(local) ?? local.goal;

  const apiRef = useRef(s.api);
  apiRef.current = s.api;
  const scopeRef = useRef(s.scope);
  scopeRef.current = s.scope;
  const goalRef = useRef<WeightGoal | null>(goal);
  goalRef.current = goal;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const [syncError, setSyncError] = useState<unknown>(null);
  const [syncSettled, setSyncSettled] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /**
   * 后台同步本机数据（先重放待同步队列，再拉 /sync 合并）。
   * 不阻塞渲染、不显示全屏 loading：本地变更会自动触发重渲染；
   * 同步失败时若本地已有目标则保留旧内容；仅本地完全没有目标时才落到错误态。
   */
  const runSync = useCallback(async (): Promise<SyncResult> => {
    const seq = ++seqRef.current;
    const scopeNow = scopeRef.current;
    if (!scopeNow) return { ok: false, offline: false, pendingErrors: [] };
    const res = await syncOwn(scopeNow, apiRef.current);
    // 待同步项的永久失败可能只出现在先到的这次同步结果里（后到的 sync 队列已空），
    // 所以先提示、再按 seq/mounted 丢弃过期的 UI 状态更新。
    if (res.pendingErrors.length > 0) toastPendingErrors(toastRef.current, res.pendingErrors);
    if (seq !== seqRef.current || !mountedRef.current) return res;
    setSyncSettled(true);
    if (res.ok) {
      setSyncError(null);
      return res;
    }
    const code = errorCodeOf(res.error);
    if (code === 'ABORTED' || code === 'UNAUTHORIZED') return res;
    // localSync 在「重放队列被网络中断」时只返回 offline 不带 error，这里补齐网络错误语义。
    const syncErr = res.error ?? (res.offline ? new ApiError('NETWORK_ERROR') : new Error('sync failed'));
    if (!goalRef.current) setSyncError(syncErr);
    return res;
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

  if (!user) return null;

  const goalLoading = !goal && !syncError && !syncSettled;
  const summary = goal ? summaryOf(goal) : null;

  return (
    <div className="page page--paper page--tabbar">
      <div className="page__content me-content">
        <header className="me-top">
          <h1 className="page-title">我的</h1>
        </header>

        <div className="me-profile-head">
          <span className="me-profile-head__avatar" data-testid="me-avatar">
            <Avatar
              avatarKey={user.avatar_key}
              alt={`${user.nickname}的头像`}
              fallback={user.nickname.slice(0, 1) || user.username.slice(0, 1)}
              size={72}
            />
          </span>
          <div className="me-profile-head__info">
            <div className="me-profile-head__name" data-testid="me-nickname">
              {user.nickname}
            </div>
            <div className="me-profile-head__username" data-testid="me-username">
              @{user.username}
            </div>
          </div>
        </div>

        {goalLoading ? (
          <div className="me-weight-card" data-testid="me-weight-card" aria-busy="true" aria-label="正在加载体重目标">
            <div className="me-weight-card__skeleton">
              <div className="skel" style={{ width: '32%', height: 14 }} />
              <div className="skel" style={{ width: '62%', height: 28 }} />
              <div className="skel" style={{ width: '100%', height: 10, borderRadius: 999 }} />
              <div className="skel" style={{ width: '44%', height: 12 }} />
            </div>
          </div>
        ) : goal && summary ? (
          <button
            type="button"
            className="me-weight-card"
            data-testid="me-weight-card"
            onClick={() => navigate('/me/weight')}
            aria-label={`体重目标：当前体重 ${formatKg(goal.current_weight_kg)}，目标体重 ${formatKg(goal.target_weight_kg)}，${summary.short}。点击查看`}
          >
            <span className="me-weight-card__head">
              <span className="me-weight-card__title">
                <IconScale size={16} />
                体重目标
              </span>
              <IconChevronRight size={18} className="me-row__chevron" />
            </span>
            <span className="me-weight-card__summary" data-testid="me-weight-summary">
              <span className="me-weight-card__body">
                <span className="me-weight-card__cur tabular">{formatKg(goal.current_weight_kg)}</span>
                <span className="me-weight-card__arrow" aria-hidden="true">
                  →
                </span>
                <span className="me-weight-card__target tabular">{formatKg(goal.target_weight_kg)}</span>
              </span>
              <span className="me-weight-card__bar">
                <span
                  className="me-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={summary.pct}
                  aria-valuetext={`目标进度 ${summary.pct}%`}
                >
                  <span className="me-progress__fill" style={{ width: `${summary.pct}%` }} />
                </span>
              </span>
              <span className="me-weight-card__status" data-testid="me-weight-status">
                {summary.short}
              </span>
            </span>
          </button>
        ) : (
          <div className="me-weight-error" role="alert" data-testid="me-weight-error">
            <span>没能加载体重目标</span>
            <button
              type="button"
              className="btn btn--soft btn--sm"
              data-testid="me-weight-retry"
              onClick={retry}
            >
              重试
            </button>
          </div>
        )}

        <div className="me-rows">
          <button
            type="button"
            className="me-row"
            data-testid="me-weight-history-row"
            onClick={() => navigate('/me/weight-history')}
          >
            <span className="me-row__icon" aria-hidden="true">
              <IconCalendar size={19} />
            </span>
            <span className="me-row__text">
              <span className="me-row__title">体重记录</span>
              <span className="me-row__sub">查看每日体重</span>
            </span>
            <IconChevronRight size={18} className="me-row__chevron" />
          </button>

          <button
            type="button"
            className="me-row"
            data-testid="me-profile-row"
            onClick={() => navigate('/me/profile')}
          >
            <span className="me-row__icon me-row__icon--peach" aria-hidden="true">
              <IconUser size={19} />
            </span>
            <span className="me-row__text">
              <span className="me-row__title">个人信息</span>
              <span className="me-row__sub">昵称、头像与身高</span>
            </span>
            <IconChevronRight size={18} className="me-row__chevron" />
          </button>

          <button
            type="button"
            className="me-row"
            data-testid="me-settings-row"
            onClick={() => navigate('/me/settings')}
          >
            <span className="me-row__icon me-row__icon--warm" aria-hidden="true">
              <IconSettings size={19} />
            </span>
            <span className="me-row__text">
              <span className="me-row__title">设置</span>
              <span className="me-row__sub">隐私说明与关于</span>
            </span>
            <IconChevronRight size={18} className="me-row__chevron" />
          </button>
        </div>
      </div>
    </div>
  );
}
