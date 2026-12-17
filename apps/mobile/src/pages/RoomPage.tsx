/**
 * 房间页（§10.5 / §11.5 + 多饭搭子 / 抖音直播 PK 式分割条改造）：
 * - 未配对（连接码配对，rooms 为空）与已配对（多饭搭子纵向全宽 PK 列表）两态互斥；
 * - 已配对：纵向全宽卡片列表（每个饭搭子一张，一行一张，含 PkBar 分割条）；点卡片 → 全屏对比详情（overlay 栈，返回键/Esc 先关详情）；
 * - 详情食物区：保留左右两列（中间竖向分割线），每列内为纵向行列表，列出全部食物（44px 缩略图 + 名称 + 热量），无 4 格网格、无 +N 折叠；
 * - 已配对页的「添加饭搭子」Sheet 复用 PairingPanel（我的连接码 + 6 位码输入/预览/确认/错误/刷新码弹层）；
 * - 不轮询：进入、回前台（useForeground）、切日期、点刷新、重试时重新 GET /room；
 * - 请求竞态用序号丢弃过期响应；BEFORE_PAIRING 回到配对当天；请求失败保留旧数据 + toast；
 * - 跨会话提示：之前无房间→现在有 →「配对成功，今天的 PK 开始啦」；之前有→现在无 →「配对已解除」；
 *   本地解绑自己 toast「已解除配对」（用 localUnpairedIds 避免刷新后重复 toast）；多房间 2→1 不额外 toast。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  filterPairCodeInput,
  fmt1,
  formatPairCodeSpaced,
  isValidPairCode,
  normalizePairCode,
} from '@reliang-pk/shared';
import { Avatar } from '../components/Avatar';
import { DateBar } from '../components/DateBar';
import { PkBar } from '../components/PkBar';
import { ConfirmDialog, Sheet } from '../components/Sheet';
import { StateView } from '../components/StateView';
import { useToast } from '../components/Toast';
import {
  IconCheck,
  IconChevronLeft,
  IconCopy,
  IconPlus,
  IconRefresh,
  IconShare,
} from '../components/Icons';
import { ERROR_MESSAGES, errorCodeOf, errorText, isErrorCode } from '../lib/errors';
import { getMediaUrl, peekMediaUrl } from '../lib/media';
import { fmtTime, formatMonthDay } from '../lib/date';
import {
  applyMyCode,
  applyPairedRoom,
  localFoodsOf,
  localPkOf,
  localTodayGuess,
  readLocal,
  removeRoomLocal,
  useLocalData,
} from '../lib/localData';
import { syncOwn, syncPk, type SyncResult } from '../lib/localSync';
import { registerOverlay } from '../lib/overlay';
import { useForeground } from '../lib/useForeground';
import { useSession } from '../state/SessionContext';
import type {
  PairPreviewResponse,
  PairedRoomResponseDto,
  RoomBuddyDto,
  RoomFoodDto,
  RoomUserDto,
} from '../lib/types';
import leafDecor from '../assets/decor/leaf.svg';
import '../styles/room.css';

const WAS_PAIRED_KEY_PREFIX = 'rp.room.wasPaired.';

/** 详情退出动画时长（与 room.css 的 `.room-detail--closing` 0.18s 对齐）：closing 结束后再卸载。 */
const DETAIL_CLOSE_MS = 180;

/**
 * 「之前有无配对」状态按账号隔离：同一台设备换账号登录时，不沿用上一个账号的
 * 状态（否则新账号首次进入房间会误弹「配对已解除」）。
 */
function wasPairedKey(userId: string | null): string {
  return `${WAS_PAIRED_KEY_PREFIX}${userId ?? 'anon'}`;
}

function readWasPaired(userId: string | null): string | null {
  try {
    const v = window.localStorage.getItem(wasPairedKey(userId));
    return v === '1' || v === '0' ? v : null;
  } catch {
    return null;
  }
}

function writeWasPaired(userId: string | null, v: '0' | '1'): void {
  try {
    window.localStorage.setItem(wasPairedKey(userId), v);
  } catch {
    /* 隐私模式 / 存储满：忽略 */
  }
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown }
  | { kind: 'unpaired'; data: import('../lib/types').UnpairedRoomDto }
  | { kind: 'paired'; data: PairedRoomResponseDto };

type CodePatch = { my_code: string; my_code_updated_at: string };

/** 热量数字：整数不带小数，非整数保留 1 位（如 68.5）。 */
function kcalNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : fmt1(n);
}

function kcalText(n: number): string {
  return `${kcalNumber(n)} 大卡`;
}

/** 复制文本：优先 Clipboard API，失败降级 execCommand。 */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 降级到 execCommand */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.left = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/* ============================ 食物缩略图 ============================ */

/** 鉴权加载小缩略图（thumb）；失败返回 failed，用于降级为便签首字。 */
function useThumbUrl(imageId: string | null): { url: string | null; failed: boolean } {
  const s = useSession();
  const [state, setState] = useState<{ url: string | null; failed: boolean }>(() => ({
    url: imageId ? peekMediaUrl(imageId, 'thumb', s.scope) : null,
    failed: false,
  }));

  useEffect(() => {
    if (!imageId) {
      setState({ url: null, failed: false });
      return;
    }
    const cached = peekMediaUrl(imageId, 'thumb', s.scope);
    if (cached) {
      setState({ url: cached, failed: false });
      return;
    }
    let alive = true;
    setState({ url: null, failed: false });
    getMediaUrl(s.api, imageId, 'thumb', undefined, s.scope)
      .then((u) => {
        if (alive) setState({ url: u, failed: u === null });
      })
      .catch(() => {
        if (alive) setState({ url: null, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [imageId, s.api, s.scope]);

  return state;
}

function RoomFoodCell({ food }: { food: RoomFoodDto }) {
  const { url, failed } = useThumbUrl(food.image_id);
  const noteChar = food.food_name.trim().slice(0, 1) || '食';
  return (
    <div
      className="room-food room-food--row"
      title={`${food.food_name} · ${kcalText(food.calories_kcal)}`}
    >
      {food.image_id ? (
        <div className="room-food__thumb">
          {url ? (
            <img src={url} alt="" draggable={false} loading="lazy" />
          ) : failed ? (
            <span className="room-food__thumb-char" aria-hidden="true">
              {noteChar}
            </span>
          ) : (
            <span className="spinner" aria-hidden="true" style={{ width: 14, height: 14, borderWidth: 1.5 }} />
          )}
        </div>
      ) : (
        <div className="room-food__thumb room-food__thumb--note" aria-hidden="true">
          {noteChar}
        </div>
      )}
      <div className="room-food__name">{food.food_name}</div>
      <div className="room-food__kcal">{kcalNumber(food.calories_kcal)}大卡</div>
    </div>
  );
}

function RoomFoodSide({
  side,
  user,
  title,
  testId,
  showEmptyCta,
  onGoRecord,
}: {
  side: 'me' | 'other';
  user: RoomUserDto;
  title: string;
  testId: string;
  /** 仅自己的空侧、且今日视图时提供「去记录」CTA。 */
  showEmptyCta?: boolean;
  onGoRecord?: () => void;
}) {
  // 服务端返回该侧全部食物：逐行全部列出（不再截取前 4 条，也没有 +N 折叠）。
  const listed = user.foods ?? [];

  return (
    <div className={`room-foods__col room-foods__col--${side}`} data-testid={testId}>
      <h2 className="room-foods__title" title={title}>
        {title}
      </h2>
      <div
        className={['room-foods__list', listed.length === 0 ? 'room-foods__list--empty' : '']
          .filter(Boolean)
          .join(' ')}
      >
        {listed.length === 0 ? (
          <div className="room-foods__empty room-foods__empty--stack">
            <span>还没有记录</span>
            {showEmptyCta ? (
              <button
                type="button"
                className="btn btn--soft btn--sm room-empty-cta"
                data-testid="room-empty-cta"
                onClick={onGoRecord}
              >
                去记录
              </button>
            ) : null}
          </div>
        ) : (
          listed.map((f) => <RoomFoodCell key={f.id} food={f} />)
        )}
      </div>
    </div>
  );
}

/* ============================ 配对面板（未配对页 + 添加饭搭子 Sheet 复用） ============================ */

interface PairingPanelProps {
  mode: 'unpaired' | 'sheet';
  myCode: string;
  hint: string;
  onCodeUpdated: (patch: CodePatch) => void;
  onPaired: (res: PairedRoomResponseDto) => void;
  /** 预览/确认返回 ALREADY_PAIRED（状态已过期）：让页面静默刷新。 */
  onStalePaired: () => void;
  /** 仅 sheet 模式：底部「关闭」按钮。 */
  onClose?: () => void;
}

function PairingPanel({
  mode,
  myCode,
  hint,
  onCodeUpdated,
  onPaired,
  onStalePaired,
  onClose,
}: PairingPanelProps) {
  const s = useSession();
  const { toast } = useToast();

  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<PairPreviewResponse['partner'] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [refreshCodeOpen, setRefreshCodeOpen] = useState(false);
  const [refreshCodeBusy, setRefreshCodeBusy] = useState(false);
  const codeInputRef = useRef<HTMLInputElement>(null);

  const [canShare] = useState<boolean>(
    () => typeof navigator !== 'undefined' && typeof navigator.share === 'function',
  );

  /* ---------- 输入 ---------- */
  const handleCodeChange = useCallback(
    (raw: string) => {
      setCode(filterPairCodeInput(raw));
      if (errorMsg) setErrorMsg(null);
    },
    [errorMsg],
  );

  /* ---------- 预览（下一步） ---------- */
  const handleNext = useCallback(async () => {
    if (lookupBusy || confirmBusy) return;
    if (!isValidPairCode(code)) return;
    setLookupBusy(true);
    setErrorMsg(null);
    try {
      const res = await s.api.pairPreview(normalizePairCode(code));
      setPreview(res.partner);
    } catch (err) {
      if (errorCodeOf(err) === 'ALREADY_PAIRED') {
        // 与目标已是饭搭子：展示明确文案（并按需刷新房间状态）
        setPreview(null);
        setErrorMsg(errorText(err, 'pair'));
        onStalePaired();
      } else {
        setErrorMsg(errorText(err, 'pair'));
      }
    } finally {
      setLookupBusy(false);
    }
  }, [code, lookupBusy, confirmBusy, s.api, onStalePaired]);

  const handleReenter = useCallback(() => {
    setPreview(null);
    setErrorMsg(null);
    window.requestAnimationFrame(() => {
      codeInputRef.current?.focus();
    });
  }, []);

  /* ---------- 确认配对 ---------- */
  const handleConfirmPair = useCallback(async () => {
    if (confirmBusy || lookupBusy) return;
    if (!isValidPairCode(code)) return;
    setConfirmBusy(true);
    setErrorMsg(null);
    try {
      const res = await s.api.pairConfirm(normalizePairCode(code));
      setPreview(null);
      setCode('');
      setErrorMsg(null);
      onPaired(res);
    } catch (err) {
      if (errorCodeOf(err) === 'ALREADY_PAIRED') {
        setPreview(null);
        setErrorMsg(errorText(err, 'pair'));
        onStalePaired();
      } else {
        setErrorMsg(errorText(err, 'pair'));
      }
    } finally {
      setConfirmBusy(false);
    }
  }, [code, confirmBusy, lookupBusy, s.api, onPaired, onStalePaired]);

  /* ---------- 我的连接码：复制 / 分享 / 刷新 ---------- */
  const handleCopy = useCallback(async () => {
    const ok = await copyToClipboard(normalizePairCode(myCode));
    toast(ok ? '已复制连接码' : '复制失败，请长按连接码手动复制');
  }, [myCode, toast]);

  const handleShare = useCallback(async () => {
    const raw = normalizePairCode(myCode);
    try {
      await navigator.share({ text: `我在“热量PK”的连接码是：${raw}，来和我一起记录今天的食物吧。` });
    } catch (err) {
      if ((err as { name?: string } | null)?.name !== 'AbortError') {
        toast('分享未完成，可复制连接码发送');
      }
    }
  }, [myCode, toast]);

  const handleRefreshCode = useCallback(async () => {
    if (refreshCodeBusy) return;
    setRefreshCodeBusy(true);
    try {
      const res = await s.api.refreshPairCode();
      onCodeUpdated({ my_code: res.my_code, my_code_updated_at: res.my_code_updated_at });
      setRefreshCodeOpen(false);
      toast('连接码已刷新');
    } catch (err) {
      setRefreshCodeOpen(false);
      toast(errorText(err));
    } finally {
      setRefreshCodeBusy(false);
    }
  }, [refreshCodeBusy, s.api, onCodeUpdated, toast]);

  const canNext = isValidPairCode(code) && !lookupBusy && !confirmBusy;

  /* ---------- 子块 ---------- */
  const codeCard = (
    <div className="card room-code-card">
      {preview ? (
        <div className="room-preview" data-testid="room-preview">
          <div className="room-preview__avatar">
            <Avatar
              avatarKey={preview.avatar_key}
              alt={preview.nickname}
              fallback={preview.nickname.slice(0, 1)}
              size={64}
              ring="selected"
            />
          </div>
          <div className="room-preview__name">{preview.nickname}</div>
          <p className="room-preview__ask">确认和 TA 配对吗？</p>
          {errorMsg ? (
            <div className="room-error" role="alert" data-testid="room-error">
              {errorMsg}
            </div>
          ) : null}
          <div className="room-preview__actions">
            <button
              type="button"
              className="btn btn--primary"
              data-testid="room-preview-confirm"
              disabled={confirmBusy || lookupBusy}
              onClick={() => void handleConfirmPair()}
            >
              {confirmBusy ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  正在配对…
                </>
              ) : (
                '确认配对'
              )}
            </button>
            <button
              type="button"
              className="btn btn--soft"
              data-testid="room-preview-reenter"
              disabled={confirmBusy}
              onClick={handleReenter}
            >
              重新输入
            </button>
          </div>
        </div>
      ) : (
        <>
          <h2 className="room-code-card__title">输入连接码</h2>
          <p className="room-code-card__sub">请让好友提供 6 位连接码</p>
          <div className={['room-code-wrap', errorMsg ? 'room-code-wrap--error' : ''].filter(Boolean).join(' ')}>
            <div className="room-code-grid" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => {
                const ch = code[i] ?? '';
                const active = inputFocused && i === Math.min(code.length, 5);
                return (
                  <div
                    key={i}
                    className={['room-code-cell', ch ? 'is-filled' : '', active ? 'is-active' : '']
                      .filter(Boolean)
                      .join(' ')}
                    data-testid={`room-code-cell-${i}`}
                  >
                    {ch}
                  </div>
                );
              })}
            </div>
            <input
              ref={codeInputRef}
              className="room-code-input"
              data-testid="room-code-input"
              type="text"
              inputMode="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={6}
              aria-label="6 位连接码"
              value={code}
              onChange={(e) => handleCodeChange(e.target.value)}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleNext();
                }
              }}
            />
          </div>
          {errorMsg ? (
            <div className="room-error" role="alert" data-testid="room-error">
              {errorMsg}
            </div>
          ) : null}
          <button
            type="button"
            className="btn btn--primary btn--block room-next"
            data-testid="room-next"
            disabled={!canNext}
            onClick={() => void handleNext()}
          >
            {lookupBusy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                正在查找…
              </>
            ) : (
              '下一步'
            )}
          </button>
        </>
      )}
    </div>
  );

  const myCodeBlock = (
    <div className="room-mycode">
      <div className="room-mycode__label" data-testid="room-mycode-label">
        我的连接码
      </div>
      <div className="room-mycode__line">
        <div className="room-mycode__code" data-testid="room-mycode">
          {formatPairCodeSpaced(myCode)}
        </div>
        <div className="room-mycode__actions">
          <button type="button" className="room-mycode__btn" data-testid="room-copy" onClick={() => void handleCopy()}>
            <IconCopy size={14} />
            复制
          </button>
          {canShare ? (
            <button
              type="button"
              className="room-mycode__btn"
              data-testid="room-share"
              onClick={() => void handleShare()}
            >
              <IconShare size={14} />
              分享
            </button>
          ) : null}
          <button
            type="button"
            className="room-mycode__btn"
            data-testid="room-code-refresh"
            onClick={() => setRefreshCodeOpen(true)}
          >
            <IconRefresh size={14} />
            刷新
          </button>
        </div>
      </div>
      <p className="room-mycode__hint">{hint}</p>
    </div>
  );

  return (
    <div
      className={`pairing-panel pairing-panel--${mode}`}
      data-testid={mode === 'unpaired' ? 'room-pairing-panel' : 'room-add-panel'}
    >
      {mode === 'sheet' ? (
        <>
          {myCodeBlock}
          {codeCard}
          <button
            type="button"
            className="btn btn--soft btn--block room-add-cancel"
            data-testid="room-add-cancel"
            onClick={onClose}
          >
            关闭
          </button>
        </>
      ) : (
        <>
          {codeCard}
          {myCodeBlock}
        </>
      )}

      <ConfirmDialog
        open={refreshCodeOpen}
        title="刷新连接码？"
        description="刷新后旧连接码立即失效，确定刷新？"
        confirmLabel="刷新"
        cancelLabel="取消"
        busy={refreshCodeBusy}
        onConfirm={() => void handleRefreshCode()}
        onCancel={() => {
          if (!refreshCodeBusy) setRefreshCodeOpen(false);
        }}
        testId="room-refresh-code-dialog"
      />
    </div>
  );
}

/* ============================ 纵向全宽 PK 卡片 ============================ */

function BuddyCard({
  me,
  room,
  isTodayView,
  onOpen,
}: {
  me: RoomUserDto;
  room: RoomBuddyDto;
  isTodayView: boolean;
  onOpen: (roomId: string) => void;
}) {
  const other = room.other;
  const meTotal = me.total_calories;
  const otherTotal = other.total_calories;
  const capt = isTodayView ? '今日热量' : '当天热量';

  return (
    <button
      type="button"
      className="room-buddy-card"
      data-testid="room-buddy-card"
      data-room-id={room.id}
      onClick={() => onOpen(room.id)}
      aria-label={`查看与${other.nickname}的对比详情`}
    >
      <span className="room-buddy-card__duel">
        <span className="room-buddy-card__who room-buddy-card__who--me">
          <Avatar
            avatarKey={me.avatar_key}
            alt={me.nickname}
            fallback={me.nickname.slice(0, 1)}
            size={44}
            ring="a"
          />
          <span className="room-buddy-card__name" title={me.nickname}>
            {me.nickname}
          </span>
        </span>
        <span className="room-buddy-card__vs" aria-hidden="true">
          VS
        </span>
        <span className="room-buddy-card__who room-buddy-card__who--other">
          <span className="room-buddy-card__name" title={other.nickname}>
            {other.nickname}
          </span>
          <Avatar
            avatarKey={other.avatar_key}
            alt={other.nickname}
            fallback={other.nickname.slice(0, 1)}
            size={44}
            ring="b"
          />
        </span>
      </span>

      <span className="room-buddy-card__totals">
        <span className="room-buddy-card__total room-buddy-card__total--me">
          <span className="room-buddy-card__amount" data-testid="room-card-me-total">
            {kcalNumber(meTotal)}
            <span className="room-buddy-card__unit">{' 大卡'}</span>
          </span>
          <span className="room-buddy-card__capt">{capt}</span>
        </span>
        <span className="room-buddy-card__total room-buddy-card__total--other">
          <span className="room-buddy-card__amount" data-testid="room-card-other-total">
            {kcalNumber(otherTotal)}
            <span className="room-buddy-card__unit">{' 大卡'}</span>
          </span>
          <span className="room-buddy-card__capt">{capt}</span>
        </span>
      </span>

      <PkBar
        meTotal={meTotal}
        otherTotal={otherTotal}
        testId="room-card-bar"
        size="sm"
        className="room-buddy-card__bar"
      />

      <span className="room-buddy-card__hint">
        点击查看对比详情 <span aria-hidden="true">›</span>
      </span>
    </button>
  );
}

/* ============================ 全屏对比详情 ============================ */

function RoomDetail({
  room,
  me,
  date,
  isTodayView,
  refreshing,
  onClose,
  onRefresh,
  onRequestUnpair,
  onGoRecord,
}: {
  room: RoomBuddyDto;
  me: RoomUserDto;
  date: string;
  isTodayView: boolean;
  refreshing: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onRequestUnpair: () => void;
  onGoRecord: () => void;
}) {
  const other = room.other;
  const meTotal = me.total_calories;
  const otherTotal = other.total_calories;
  const rootRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  /* 退出动画：关闭按钮 / 点遮罩 / Android 返回（overlay 栈）/ Esc 都先进入 closing（约 180ms）再卸载。
   * closing 期间 overlay 立即注销（返回键/Esc 不再重复触发），根节点 pointer-events:none 不拦截点击。 */
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const unregisterRef = useRef<(() => void) | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    unregisterRef.current?.();
    unregisterRef.current = null;
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      onCloseRef.current();
    }, DETAIL_CLOSE_MS);
  }, []);

  /* 接入 overlay 栈：Android 返回键 / Esc 先进入 closing；打开时锁定背景滚动并把焦点移入详情，卸载后恢复。 */
  useEffect(() => {
    const unregister = registerOverlay(requestClose);
    unregisterRef.current = unregister;
    const prevOverflow = document.body.style.overflow;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      unregister();
      unregisterRef.current = null;
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      document.body.style.overflow = prevOverflow;
      if (prevFocus && document.contains(prevFocus)) {
        try {
          prevFocus.focus({ preventScroll: true });
        } catch {
          /* 焦点恢复失败不影响关闭 */
        }
      }
    };
  }, [requestClose]);

  const capt = isTodayView ? '今日热量' : '当天热量';

  return createPortal(
    <div
      ref={rootRef}
      className={['room-detail', closing ? 'room-detail--closing' : ''].filter(Boolean).join(' ')}
      data-testid="room-detail"
      data-room-id={room.id}
      role="dialog"
      aria-modal="true"
      aria-label={`和${other.nickname}的 PK 对比详情`}
      tabIndex={-1}
      onClick={(e) => {
        /* 点遮罩（详情内容区之外的全屏底色）关闭；点内容不关闭。 */
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className="room-detail__inner">
        <header className="room-detail__head">
          <button
            type="button"
            className="room-detail__close"
            data-testid="room-detail-close"
            aria-label="关闭对比详情"
            onClick={requestClose}
          >
            <IconChevronLeft size={22} />
          </button>
          <h1 className="room-detail__title" data-testid="room-detail-title" title={`和${other.nickname}的 PK`}>
            和{other.nickname}的 PK
          </h1>
          <span className="room-detail__date" data-testid="room-detail-date">
            {formatMonthDay(date)}
          </span>
        </header>

        <div className="card room-pk-card room-detail__card" data-testid="room-pk-card" data-room-id={room.id}>
          <div className="room-pk__duel">
            <div className="room-pk__side room-pk__side--me">
              <div className="room-pk__who">
                <Avatar
                  avatarKey={me.avatar_key}
                  alt={me.nickname}
                  fallback={me.nickname.slice(0, 1)}
                  size={54}
                  ring="a"
                />
                <span className="room-pk__name" title={me.nickname}>
                  {me.nickname}
                </span>
              </div>
              <div className="room-pk__stat">
                <div className="room-pk__amount" data-testid="room-me-total">
                  {kcalText(meTotal)}
                </div>
                <div className="room-pk__capt">{capt}</div>
                {!me.has_records ? <div className="room-pk__unrecorded">未记录</div> : null}
              </div>
            </div>

            <div className="room-pk__side room-pk__side--other">
              <div className="room-pk__stat room-pk__stat--right">
                <div className="room-pk__amount" data-testid="room-other-total">
                  {kcalText(otherTotal)}
                </div>
                <div className="room-pk__capt">{capt}</div>
                {!other.has_records ? <div className="room-pk__unrecorded">未记录</div> : null}
              </div>
              <div className="room-pk__who">
                <Avatar
                  avatarKey={other.avatar_key}
                  alt={other.nickname}
                  fallback={other.nickname.slice(0, 1)}
                  size={54}
                  ring="b"
                />
                <span className="room-pk__name" title={other.nickname}>
                  {other.nickname}
                </span>
              </div>
            </div>
          </div>

          <div className="room-detail__bar">
            <PkBar meTotal={meTotal} otherTotal={otherTotal} testId="room-detail-bar" size="md" />
          </div>

          <div className="room-foods">
            <RoomFoodSide
              side="me"
              user={me}
              testId="room-me-foods"
              title={isTodayView ? '我的今日食物' : '我的食物'}
              showEmptyCta={isTodayView && !me.has_records}
              onGoRecord={onGoRecord}
            />
            <RoomFoodSide
              side="other"
              user={other}
              testId="room-other-foods"
              title={isTodayView ? `${other.nickname}的今日食物` : `${other.nickname}的食物`}
            />
          </div>
        </div>

        <div className="room-footer room-footer--detail">
          <p className="room-footer__line room-footnote">
            <img className="room-footer__leaf" src={leafDecor} alt="" aria-hidden="true" />
            <span className="room-footer__text">好食物，让我们更靠近</span>
            <img className="room-footer__leaf" src={leafDecor} alt="" aria-hidden="true" />
          </p>
          <div className="room-meta">
            <span data-testid="room-updated">更新于 {fmtTime(room.updated_at) || '—'}</span>
            <button
              type="button"
              className="room-meta__btn"
              data-testid="room-data-refresh"
              disabled={refreshing}
              onClick={onRefresh}
            >
              <IconRefresh size={12} />
              {refreshing ? '刷新中…' : '刷新'}
            </button>
          </div>
          <button type="button" className="room-unpair" data-testid="room-unpair" onClick={onRequestUnpair}>
            解除配对
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ============================ 页面 ============================ */

export default function RoomPage() {
  const s = useSession();
  const { toast } = useToast();
  const navigate = useNavigate();
  const scope = s.scope;
  const local = useLocalData(scope);

  /** 用户选择的日期；null 表示“今天”（跟随 sync/pk 返回的 today）。 */
  const [viewDate, setViewDate] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  /** 无本地缓存且请求失败时的错误（有缓存时保留本地数据，不进入错误页）。 */
  const [loadError, setLoadError] = useState<unknown>(null);
  const [syncNonce, setSyncNonce] = useState(0);

  /** 详情打开的房间 id；null 表示关闭。 */
  const [openRoomId, setOpenRoomId] = useState<string | null>(null);
  /** 添加饭搭子 Sheet。 */
  const [addOpen, setAddOpen] = useState(false);

  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const seqRef = useRef(0);
  const viewDateRef = useRef(viewDate);
  viewDateRef.current = viewDate;
  /** 最近一次“已展示成功”的视图日期：切到无本地缓存的历史日期失败时回滚用。 */
  const prevViewRef = useRef<string | null>(null);
  const wasPairedRef = useRef<string | null>(readWasPaired(s.user?.id ?? null));
  const openRoomIdRef = useRef<string | null>(openRoomId);
  openRoomIdRef.current = openRoomId;
  /** 本页刚解绑的房间 id：刷新后房间消失属于本地操作，不重复 toast「配对已解除」。 */
  const localUnpairedIdsRef = useRef<Set<string>>(new Set());

  /* ---------- 弹层 ---------- */
  const [unpairOpen, setUnpairOpen] = useState(false);
  const [unpairBusy, setUnpairBusy] = useState(false);

  /* ---------- 本地优先数据派生（首屏不等网络） ---------- */
  const today = local.today ?? localTodayGuess(local);
  const todayRef = useRef(today);
  todayRef.current = today;
  const displayDate = viewDate ?? today;
  const isTodayView = displayDate >= today;
  const pkDay = localPkOf(local, displayDate);

  /** 自己这一侧：本地食物（含待同步修正/删除）+ 本地用户资料，无需等服务端。 */
  const me = useMemo<RoomUserDto>(() => {
    const { foods } = localFoodsOf(local, displayDate);
    const total = foods.reduce((sum, f) => sum + f.calories_kcal, 0);
    return {
      nickname: local.user?.nickname ?? '',
      avatar_key: local.user?.avatar_key ?? 'peach',
      total_calories: total,
      food_count: foods.length,
      has_records: foods.length > 0,
      foods: foods.map((f) => ({
        id: f.id,
        food_name: f.food_name,
        calories_kcal: f.calories_kcal,
        image_id: f.image_id,
        source_label: f.source_label,
        edited_by_user: f.edited_by_user,
        created_at: f.created_at,
      })),
    };
  }, [local, displayDate]);

  const phase: Phase =
    pkDay && pkDay.paired && pkDay.rooms.length > 0
      ? {
          kind: 'paired',
          data: {
            paired: true,
            today,
            date: pkDay.date,
            read_only: pkDay.readOnly,
            my_code: pkDay.myCode,
            my_code_updated_at: pkDay.myCodeUpdatedAt,
            me,
            rooms: pkDay.rooms,
          },
        }
      : pkDay
        ? {
            kind: 'unpaired',
            data: { paired: false, today, my_code: pkDay.myCode, my_code_updated_at: pkDay.myCodeUpdatedAt },
          }
        : loadError !== null
          ? { kind: 'error', error: loadError }
          : { kind: 'loading' };

  /* ---------- 同步：先同步自己的数据（重放待同步修改 + 今日/历史食物/体重/资料），再拉 PK（只含对方） ---------- */
  const runPk = useCallback(
    async (target: string | null): Promise<SyncResult> => {
      const sc = scopeRef.current;
      if (!sc) return { ok: false, offline: true, pendingErrors: [] };
      const own = await syncOwn(sc, s.api, target ?? undefined);
      if (!own.ok && own.offline) {
        return { ok: false, offline: true, error: own.error, pendingErrors: own.pendingErrors };
      }
      const pk = await syncPk(sc, s.api, target ?? undefined);
      if (pk.ok) return { ok: true, offline: false, pendingErrors: own.pendingErrors };
      return { ...pk, pendingErrors: [...own.pendingErrors, ...pk.pendingErrors] };
    },
    [s.api],
  );

  const loadPk = useCallback(
    async (target: string | null, mode: 'auto' | 'manual') => {
      const sc = scopeRef.current;
      if (!sc) return;
      const seq = ++seqRef.current;
      if (mode === 'manual') setRefreshing(true);
      const beforeDate = target ?? localTodayGuess(readLocal(sc));
      const before = localPkOf(readLocal(sc), beforeDate);
      try {
        const res = await runPk(target);
        if (seq !== seqRef.current) return;
        if (mode === 'manual' && res.pendingErrors.length > 0) {
          const p = res.pendingErrors[0]!;
          toast(isErrorCode(p.code) ? ERROR_MESSAGES[p.code] : '部分修改未能同步，请稍后重试');
        }
        if (res.ok) {
          setLoadError(null);
          // 以本地最新数据为准做“前后对比”，处理远端配对变化提示（避免在 setState updater 里产生副作用）
          const afterDate = target ?? localTodayGuess(readLocal(sc));
          const after = localPkOf(readLocal(sc), afterDate);
          if (before && after) {
            const newIds = new Set(after.paired ? after.rooms.map((r) => r.id) : []);
            const prevWasPaired = before.paired && before.rooms.length > 0;
            const nowPaired = after.paired && after.rooms.length > 0;
            const hadLocalUnpair = localUnpairedIdsRef.current.size > 0;
            for (const oldRoom of before.rooms) {
              if (newIds.has(oldRoom.id)) continue;
              if (localUnpairedIdsRef.current.has(oldRoom.id)) continue;
              if (openRoomIdRef.current === oldRoom.id) toast('配对已解除');
            }
            if (prevWasPaired && !nowPaired && !hadLocalUnpair && wasPairedRef.current === '1') {
              toast('配对已解除');
            }
            if (nowPaired && wasPairedRef.current === '0') toast('配对成功，今天的 PK 开始啦');
            wasPairedRef.current = nowPaired ? '1' : '0';
            writeWasPaired(s.user?.id ?? null, nowPaired ? '1' : '0');
            for (const id of Array.from(localUnpairedIdsRef.current)) {
              if (!newIds.has(id)) localUnpairedIdsRef.current.delete(id);
            }
            if (openRoomIdRef.current !== null && !newIds.has(openRoomIdRef.current)) {
              openRoomIdRef.current = null;
              setOpenRoomId(null);
              setUnpairOpen(false);
              setUnpairBusy(false);
            }
          }
          // 当前历史日期已无可见饭搭子（或服务端说未配对）：回到今天视图（→ effect 再拉今天）
          if (after && (!after.paired || after.rooms.length === 0) && viewDateRef.current !== null) {
            prevViewRef.current = null;
            setViewDate(null);
            return;
          }
          prevViewRef.current = viewDateRef.current;
          return;
        }
        // 失败处理
        const code = errorCodeOf(res.error);
        if (code === 'UNAUTHORIZED' || code === 'ABORTED') return;
        if (code === 'BEFORE_PAIRING') {
          const curToday = todayRef.current;
          const todayDay = localPkOf(readLocal(sc), curToday);
          const pd =
            todayDay && todayDay.paired && todayDay.rooms.length > 0
              ? todayDay.rooms.reduce((min, r) => (r.paired_date < min ? r.paired_date : min), todayDay.rooms[0]!.paired_date)
              : null;
          const next = pd && target && target < pd ? (pd === curToday ? null : pd) : null;
          prevViewRef.current = next;
          setViewDate(next);
          toast('已回到配对当天');
          setSyncNonce((n) => n + 1);
          return;
        }
        if (code === 'FUTURE_DATE') {
          prevViewRef.current = null;
          setViewDate(null);
          setSyncNonce((n) => n + 1);
          return;
        }
        if (before) {
          // 有本地缓存：保留本地数据；仅手动刷新 / 切日期失败时提示
          if (mode === 'manual' || viewDateRef.current !== null) toast(errorText(res.error));
          return;
        }
        if (viewDateRef.current !== null && prevViewRef.current !== viewDateRef.current) {
          // 切到无本地缓存的历史日期失败：回滚到上一个成功视图
          setViewDate(prevViewRef.current);
          toast(errorText(res.error));
          return;
        }
        if (viewDateRef.current !== null) {
          prevViewRef.current = null;
          setViewDate(null);
          toast(errorText(res.error));
          setSyncNonce((n) => n + 1);
          return;
        }
        setLoadError(res.error ?? new Error('sync failed'));
      } finally {
        if (seq === seqRef.current) setRefreshing(false);
      }
    },
    [runPk, s.api, s.user?.id, toast],
  );

  /* 首次进入 / 切换日期 / 重试 / 跨零点：本地立即渲染 + 后台同步 */
  useEffect(() => {
    void loadPk(viewDateRef.current, 'auto');
  }, [displayDate, syncNonce, loadPk]);

  /* 未配对（或历史日期无可见房间）时不允许停留在历史日期视图 */
  useEffect(() => {
    if (viewDate !== null && pkDay !== null && (!pkDay.paired || pkDay.rooms.length === 0)) {
      prevViewRef.current = null;
      setViewDate(null);
    }
  }, [viewDate, pkDay]);

  /* 回前台 / 重新聚焦时刷新当前查看日期（400ms 节流，同一次“回来”只发一次请求） */
  useForeground(() => {
    void loadPk(viewDateRef.current, 'auto');
  });

  /* 网络恢复：补一次同步 */
  useEffect(() => {
    const onOnline = () => {
      void loadPk(viewDateRef.current, 'auto');
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [loadPk]);

  /* 跨午夜：本地时间过 00:00:02 后触发一次同步（今天视图跟随服务端 today） */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2, 0);
      const ms = Math.max(1000, next.getTime() - now.getTime());
      timer = setTimeout(() => {
        if (viewDateRef.current === null) setSyncNonce((n) => n + 1);
        else void loadPk(viewDateRef.current, 'auto');
        schedule();
      }, ms);
    };
    schedule();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [loadPk]);

  /* ---------- 日期切换（只改视图日期，数据由本地缓存/同步 effect 驱动） ---------- */
  const handleDateChange = useCallback((next: string) => {
    const curToday = todayRef.current;
    const target = next >= curToday ? null : next;
    if (target === viewDateRef.current) return;
    prevViewRef.current = viewDateRef.current;
    setViewDate(target);
  }, []);

  const handleManualRefresh = useCallback(() => {
    if (refreshing) return;
    void loadPk(viewDateRef.current, 'manual');
  }, [loadPk, refreshing]);

  /* ---------- 详情开关 ---------- */
  const openDetail = useCallback((roomId: string) => {
    openRoomIdRef.current = roomId;
    setOpenRoomId(roomId);
  }, []);

  const closeDetail = useCallback(() => {
    openRoomIdRef.current = null;
    setOpenRoomId(null);
    setUnpairOpen(false);
  }, []);

  /* ---------- 我的连接码更新（未配对页 / 添加饭搭子 Sheet 共用）：本地立即生效 ---------- */
  const handleCodeUpdated = useCallback((patch: CodePatch) => {
    const sc = scopeRef.current;
    if (sc) applyMyCode(sc, patch);
  }, []);

  /* ---------- 配对成功（未配对页 / 添加饭搭子 Sheet）：本地立即写入，卡片立刻出现 ---------- */
  const handlePairSuccess = useCallback(
    (res: PairedRoomResponseDto) => {
      const sc = scopeRef.current;
      if (!sc) return;
      const target = viewDateRef.current; // null = 今天
      applyPairedRoom(sc, {
        today: res.today,
        date: res.date,
        read_only: res.read_only,
        my_code: res.my_code,
        my_code_updated_at: res.my_code_updated_at,
        rooms: res.rooms,
      });
      wasPairedRef.current = '1';
      writeWasPaired(s.user?.id ?? null, '1');
      localUnpairedIdsRef.current.clear();
      toast('配对成功，今天的 PK 开始啦');
      // 当前在历史日期：新饭搭子 paired_date=今天，不在历史列表，保持历史日期并刷新
      if (target !== null) setSyncNonce((n) => n + 1);
    },
    [s.user?.id, toast],
  );

  /* ---------- 解除配对（仅解绑当前详情里的这位饭搭子） ---------- */
  const handleUnpair = useCallback(async () => {
    if (unpairBusy) return;
    const roomId = openRoomIdRef.current;
    if (!roomId) {
      setUnpairOpen(false);
      return;
    }
    const sc = scopeRef.current;
    setUnpairBusy(true);
    try {
      const res = await s.api.unpair(roomId);
      // 本地立即移除该卡（其余卡片/未配对态立刻生效），随后静默同步校准
      if (sc) removeRoomLocal(sc, roomId);
      wasPairedRef.current = '1';
      writeWasPaired(s.user?.id ?? null, '1');
      localUnpairedIdsRef.current.add(roomId);
      setUnpairOpen(false);
      openRoomIdRef.current = null;
      setOpenRoomId(null);
      toast('已解除配对');
      if (res.remaining_rooms === 0) {
        prevViewRef.current = null;
        setViewDate(null);
      }
      setSyncNonce((n) => n + 1);
    } catch (err) {
      setUnpairOpen(false);
      if (errorCodeOf(err) === 'NOT_PAIRED') {
        // 对方/其他端已解绑：本地移除 + 关闭详情 + toast「配对已解除」
        if (sc) removeRoomLocal(sc, roomId);
        localUnpairedIdsRef.current.add(roomId);
        if (openRoomIdRef.current === roomId) {
          openRoomIdRef.current = null;
          setOpenRoomId(null);
        }
        toast('配对已解除');
        setSyncNonce((n) => n + 1);
      } else {
        // 其他失败：保持详情打开、按钮恢复可用，并提示错误
        toast(errorText(err));
      }
    } finally {
      setUnpairBusy(false);
    }
  }, [unpairBusy, s.api, s.user?.id, toast]);

  const handleStalePairedRefresh = useCallback(() => {
    setSyncNonce((n) => n + 1);
  }, []);

  const handleRetry = useCallback(() => {
    setLoadError(null);
    setSyncNonce((n) => n + 1);
  }, []);

  /* ============================ 渲染 ============================ */
  if (phase.kind === 'loading') {
    return (
      <div className="page page--room page--tabbar" data-testid="room-state">
        <div className="page__content room-content">
          <div className="room-state" aria-busy="true" aria-label="正在加载房间">
            <div className="room-state__head">
              <div className="skel room-state__pill" />
              <div className="skel room-state__title" />
              <div className="skel room-state__sub" />
            </div>
            <div className="skel room-state__card" />
            <div className="skel room-state__row" />
          </div>
        </div>
      </div>
    );
  }

  if (phase.kind === 'error') {
    return (
      <div className="page page--room page--tabbar" data-testid="room-state">
        <div className="page__content room-content">
          <div data-testid="room-error-state">
            <StateView
              role="alert"
              title="没能加载房间"
              text={errorText(phase.error)}
              actions={
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  data-testid="room-retry"
                  onClick={handleRetry}
                >
                  重试
                </button>
              }
            />
          </div>
        </div>
      </div>
    );
  }

  const unpairedData = phase.kind === 'unpaired' ? phase.data : null;
  const paired = phase.kind === 'paired' ? phase.data : null;

  const detailRoom = paired && openRoomId ? paired.rooms.find((r) => r.id === openRoomId) ?? null : null;
  const minPairedDate =
    paired && paired.rooms.length > 0
      ? paired.rooms.reduce((min, r) => (r.paired_date < min ? r.paired_date : min), paired.rooms[0].paired_date)
      : undefined;
  const updatedAt =
    paired && paired.rooms.length > 0
      ? paired.rooms.reduce((max, r) => ((Date.parse(r.updated_at) || 0) > (Date.parse(max) || 0) ? r.updated_at : max), paired.rooms[0].updated_at)
      : '';

  return (
    <div className="page page--room page--tabbar">
      <div className="page__content room-content">
        {unpairedData ? (
          <>
            <div className="room-head">
              <span className="capsule capsule--muted room-pill" data-testid="room-pill">
                <span className="capsule__dot" aria-hidden="true" />
                未配对
              </span>
              <h1 className="room-title" data-testid="room-title">
                找到你的饭搭子
              </h1>
              <p className="room-subtitle" data-testid="room-subtitle">
                输入对方的 6 位连接码，开启每日热量 PK
              </p>
            </div>

            <PairingPanel
              mode="unpaired"
              myCode={unpairedData.my_code}
              hint="把连接码发给好友，让对方在上方输入"
              onCodeUpdated={handleCodeUpdated}
              onPaired={handlePairSuccess}
              onStalePaired={handleStalePairedRefresh}
            />
          </>
        ) : paired ? (
          <>
            <div className="room-date-wrap">
              <DateBar
                date={displayDate}
                today={today}
                onChange={handleDateChange}
                variant="room"
                showTodayMark={false}
                min={minPairedDate}
                disabled={refreshing}
              />
            </div>

            <div className="room-head room-head--paired">
              <span
                className={['capsule', 'room-pill', isTodayView ? 'capsule--sage' : 'capsule--muted'].join(' ')}
                data-testid="room-pill"
              >
                {isTodayView ? (
                  <span className="capsule__check" aria-hidden="true">
                    <IconCheck size={11} />
                  </span>
                ) : (
                  <span className="capsule__dot" aria-hidden="true" />
                )}
                {isTodayView ? '已配对 · 今日PK' : '已配对 · 历史PK'}
              </span>
              <h1 className="room-title" data-testid="room-title">
                一起吃出更好的自己
              </h1>
              <p className="room-subtitle" data-testid="room-subtitle">
                {isTodayView ? '比较每日热量，互相鼓励坚持下去' : '那天的热量对比'}
              </p>
            </div>

            <div className="room-buddy-list" data-testid="room-buddy-list">
              {paired.rooms.map((r) => (
                <BuddyCard key={r.id} me={paired.me} room={r} isTodayView={isTodayView} onOpen={openDetail} />
              ))}
            </div>

            <div className="room-add-wrap">
              <button
                type="button"
                className="btn btn--soft room-add-buddy"
                data-testid="room-add-buddy"
                onClick={() => setAddOpen(true)}
              >
                <IconPlus size={16} />
                添加饭搭子
              </button>
            </div>

            <div className="room-footer">
              <p className="room-footer__line room-footnote">
                <img className="room-footer__leaf" src={leafDecor} alt="" aria-hidden="true" />
                <span className="room-footer__text">好食物，让我们更靠近</span>
                <img className="room-footer__leaf" src={leafDecor} alt="" aria-hidden="true" />
              </p>
              <div className="room-meta">
                <span data-testid="room-updated">更新于 {fmtTime(updatedAt) || '—'}</span>
                <button
                  type="button"
                  className="room-meta__btn"
                  data-testid="room-data-refresh"
                  disabled={refreshing}
                  onClick={handleManualRefresh}
                >
                  <IconRefresh size={12} />
                  {refreshing ? '刷新中…' : '刷新'}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>

      {/* 添加饭搭子 Sheet（复用 PairingPanel） */}
      <Sheet
        open={addOpen}
        testId="room-add-sheet"
        title="添加饭搭子"
        onClose={() => {
          if (!unpairBusy) setAddOpen(false);
        }}
      >
        {paired ? (
          <PairingPanel
            mode="sheet"
            myCode={paired.my_code}
            hint="把连接码发给好友，可同时添加多位饭搭子"
            onCodeUpdated={handleCodeUpdated}
            onPaired={(res) => {
              setAddOpen(false);
              handlePairSuccess(res);
            }}
            onStalePaired={handleStalePairedRefresh}
            onClose={() => setAddOpen(false)}
          />
        ) : null}
      </Sheet>

      {/* 全屏对比详情（portal 到 body；z-index 高于 App 壳层 TabBar、低于 Sheet/ConfirmDialog/Toast） */}
      {detailRoom && paired ? (
        <RoomDetail
          room={detailRoom}
          me={paired.me}
          date={paired.date}
          isTodayView={isTodayView}
          refreshing={refreshing}
          onClose={closeDetail}
          onRefresh={handleManualRefresh}
          onRequestUnpair={() => setUnpairOpen(true)}
          onGoRecord={() => navigate('/home')}
        />
      ) : null}

      <ConfirmDialog
        open={unpairOpen}
        title="解除配对？"
        description="解除后双方无法再看共同 PK 历史；各自的食物记录与体重记录会保留。"
        confirmLabel="解除配对"
        cancelLabel="再想想"
        danger
        busy={unpairBusy}
        onConfirm={() => void handleUnpair()}
        onCancel={() => {
          if (!unpairBusy) setUnpairOpen(false);
        }}
        testId="room-unpair-dialog"
      />
    </div>
  );
}
