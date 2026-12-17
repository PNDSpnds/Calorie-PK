/**
 * 主页（§10.4 / §11.4 / §12.2–12.6）：
 * - 顶部日期切换（回到今天）+ 手动刷新/下拉刷新；两列错落纸卡画布 + 轻涂鸦；
 * - 卡片：照片卡（4:3 图 + 手写菜名 + 热量 + 来源）/ 文字便签（无图）；不显示总热量/数量/目标；
 * - 添加：右下 FAB（仅今天可见，识别中禁用）→ 拍照添加 / 文字添加 / 取消；
 * - 待处理（pending）：识别中 / 失败态（重试、改用文字、取消），只在今天展示；
 * - 详情弹层：今天可修正/删除，历史只读；删除二次确认；
 * - 不轮询：进入、切日期、回前台、下游刷新、下拉刷新时 GET /foods；
 * - 对账 §12.6：进入主页/回前台/加载完成后用同一 client_request_id 重发 pending；
 *   409 退避重试；404 IDEMPOTENCY_GONE 清 pending + 固定提示；丢弃前对不确定错误同 ID 确认。
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type TouchEvent as ReactTouchEvent } from 'react';
import {
  TEXT_MAX,
  fmt1,
  formatKg,
  formatMonthDay,
  localTodayInZone,
  validateCalories,
  validateFoodName,
  validateFoodText,
  validateWeightKg,
} from '@reliang-pk/shared';
import { DateBar } from '../components/DateBar';
import { ConfirmDialog, Sheet } from '../components/Sheet';
import { StateView } from '../components/StateView';
import { useToast } from '../components/Toast';
import { IconCamera, IconEdit, IconPlus, IconRefresh, IconScale, IconTrash } from '../components/Icons';
import { ERROR_MESSAGES, errorCodeOf, errorText, isErrorCode, type ErrorCode } from '../lib/errors';
import { useForeground } from '../lib/useForeground';
import { CaptureError, captureFoodPhoto } from '../lib/capture';
import { ImageTooLargeError, prepareImages } from '../lib/image';
import { newRequestId } from '../lib/id';
import {
  PENDING_OLD_MS,
  addPendingPhoto,
  addPendingText,
  deleteLocalPhoto,
  getLocalPhotoUrl,
  getPendingOriginalUrl,
  listPending,
  promotePendingPhoto,
  readPendingImages,
  removePending,
  updatePending,
  type PendingOp,
  type StoreScope,
} from '../lib/localStore';
import { dropMediaUrl, getMediaUrl } from '../lib/media';
import {
  applyFoodCreated,
  localDeleteFood,
  localFoodsOf,
  localPatchFood,
  localUpsertWeight,
  useLocalData,
} from '../lib/localData';
import { flushPendingOps, hasFoodsCached, syncOwn, type SyncResult } from '../lib/localSync';
import { fmtTime } from '../lib/date';
import type { ApiClient } from '../lib/api';
import type { Food, FoodWriteResponse } from '../lib/types';
import { useSession } from '../state/SessionContext';
import bowlDecor from '../assets/decor/bowl.svg';
import cloudDecor from '../assets/decor/cloud.svg';
import goodDayDecor from '../assets/decor/good-day.svg';
import heartDecor from '../assets/decor/heart.svg';
import leafDecor from '../assets/decor/leaf.svg';
import smileDecor from '../assets/decor/smile.svg';
import squiggleDecor from '../assets/decor/squiggle.svg';
import '../styles/home.css';

const PULL_TRIGGER = 40;
const PULL_MAX = 92;
/** 不确定结果：可先尝试“随时可能已成功”的错误码，丢弃前须同 ID 确认。 */
const UNCERTAIN_CODES: ReadonlySet<string> = new Set([
  'NETWORK_ERROR',
  'TIMEOUT',
  'ABORTED',
  'UNKNOWN',
  'INTERNAL_ERROR',
  'IDEMPOTENCY_CONFLICT',
]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/** 稳定 hash：让每张卡片的倾斜角由 id 决定（同一张卡每次一致，不随机跳）。 */
function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** -3.0° ~ +3.0° 的确定性倾斜角（避开 0 附近，让纸卡感明显）。 */
function tiltOf(id: string): number {
  const deg = ((hashString(id) % 61) - 30) / 10;
  return deg === 0 ? 1.2 : deg;
}

function sourceKind(label: string): 'label' | 'ai' | 'manual' {
  if (label === '营养表') return 'label';
  if (label === '手动修正') return 'manual';
  return 'ai';
}

function isUncertain(code: string | undefined): boolean {
  return Boolean(code && UNCERTAIN_CODES.has(code));
}

function pendingErrorText(op: PendingOp): string {
  const code = op.lastErrorCode;
  if (!code) return '这次没成功，点重试再试一次';
  if (!isErrorCode(code)) return '出了点小问题，请稍后重试';
  if (code === 'IDEMPOTENCY_CONFLICT') return '仍在识别，稍后重试';
  if (code === 'TIMEOUT') return '识别超时了，请重试';
  if (code === 'FOOD_NOT_RECOGNIZED') {
    return op.kind === 'text' ? '没估算出来，换个说法再试试' : ERROR_MESSAGES.FOOD_NOT_RECOGNIZED;
  }
  return ERROR_MESSAGES[code];
}

function parseCaloriesInput(raw: string): { ok: true; value: number } | { ok: false; message: string } {
  const trimmed = raw.trim().replace(/[，,\s]/g, '');
  if (trimmed === '') return { ok: false, message: '请输入热量' };
  if (!/^\d+$/.test(trimmed)) return { ok: false, message: '热量需为整数大卡' };
  const n = Number(trimmed);
  const msg = validateCalories(n);
  if (msg) return { ok: false, message: msg };
  return { ok: true, value: n };
}

/** 与 WeightPage 同规则：全角逗号当小数点；最多 1 位小数；20–300 kg。 */
function parseWeightInput(raw: string): { ok: true; value: number } | { ok: false; message: string } {
  const trimmed = raw.trim().replace(/，/g, '.');
  if (trimmed === '') return { ok: false, message: '请输入体重' };
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return { ok: false, message: '请输入数字' };
  const n = Number(trimmed);
  const msg = validateWeightKg(n);
  if (msg) return { ok: false, message: msg };
  return { ok: true, value: n };
}

/* -------------------------------------------------------------------------- */
/* 图片：本机原图优先 → 服务端 display 图 → 占位；加载失败自动回退                */
/* -------------------------------------------------------------------------- */
function FoodImage({ food, api, scope }: { food: Food; api: ApiClient; scope: StoreScope | null }) {
  const [src, setSrc] = useState<string | null>(null);
  const [dead, setDead] = useState(false);
  const [triedMedia, setTriedMedia] = useState(false);
  const imageId = food.image_id;

  useEffect(() => {
    let alive = true;
    setSrc(null);
    setDead(false);
    setTriedMedia(false);
    (async () => {
      let url: string | null = null;
      if (scope) {
        url = await getLocalPhotoUrl(scope, food.id).catch(() => null);
      }
      if (!url && imageId) {
        url = await getMediaUrl(api, imageId, 'display', undefined, scope).catch(() => null);
      }
      if (alive) setSrc(url);
    })();
    return () => {
      alive = false;
    };
  }, [food.id, imageId, api, scope]);

  const handleError = () => {
    if (imageId && !triedMedia) {
      setTriedMedia(true);
      setSrc(null);
      void getMediaUrl(api, imageId, 'display', undefined, scope)
        .then((url) => {
          if (url) setSrc(url);
          else setDead(true);
        })
        .catch(() => setDead(true));
      return;
    }
    setDead(true);
  };

  if (!src || dead) {
    return (
      <div className="food-img food-img--placeholder" aria-hidden="true">
        <img src={bowlDecor} alt="" />
      </div>
    );
  }
  return <img className="food-img" src={src} alt="" loading="lazy" onError={handleError} />;
}

/* -------------------------------------------------------------------------- */
/* 卡片                                                                        */
/* -------------------------------------------------------------------------- */
function FoodCard({
  food,
  api,
  scope,
  onOpen,
}: {
  food: Food;
  api: ApiClient;
  scope: StoreScope | null;
  onOpen: () => void;
}) {
  const isPhoto = Boolean(food.image_id);
  const kind = sourceKind(food.source_label);
  return (
    <button
      type="button"
      className={`food-card ${isPhoto ? 'food-card--photo' : 'food-card--note'}`}
      data-testid="food-card"
      data-food-id={food.id}
      data-food-name={food.food_name}
      data-calories={food.calories_kcal}
      data-source={food.source_label}
      aria-label={`${food.food_name}，${food.calories_kcal} 大卡，${food.source_label}`}
      onClick={onOpen}
      style={{ '--tilt': `${tiltOf(food.id)}deg` } as CSSProperties}
    >
      {isPhoto ? (
        <div className="food-card__photo">
          <FoodImage food={food} api={api} scope={scope} />
        </div>
      ) : null}
      <div className="food-card__meta">
        <div className="food-card__name hand">{food.food_name}</div>
        <div className="food-card__line">
          <span className="food-card__kcal hand">{food.calories_kcal}大卡</span>
          <span className="source-dot" aria-hidden="true">
            ·
          </span>
          <span className={`source source--${kind}`}>{food.source_label}</span>
        </div>
      </div>
    </button>
  );
}

function PendingCard({
  op,
  photoUrl,
  busy,
  old,
  onRetry,
  onUseText,
  onCancel,
}: {
  op: PendingOp;
  photoUrl: string | null;
  busy: boolean;
  old: boolean;
  onRetry: () => void;
  onUseText: () => void;
  onCancel: () => void;
}) {
  const failed = op.status === 'failed';
  const errorMessage = failed ? pendingErrorText(op) : '';
  return (
    <article
      className={`food-card pending-card ${op.kind === 'photo' ? 'food-card--photo' : 'food-card--note pending-card--note'}`}
      data-testid="pending-card"
      data-request-id={op.requestId}
      data-kind={op.kind}
      data-status={failed ? 'failed' : 'pending'}
      data-busy={busy ? 'true' : 'false'}
      style={{ '--tilt': `${tiltOf(op.requestId)}deg` } as CSSProperties}
    >
      {op.kind === 'photo' ? (
        <div className="food-card__photo food-card__photo--pending">
          {photoUrl ? (
            <img className="food-img" src={photoUrl} alt="" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
          ) : (
            <div className="food-img food-img--placeholder" aria-hidden="true">
              <img src={bowlDecor} alt="" />
            </div>
          )}
          {!failed ? (
            <div className="pending-overlay" data-testid="pending-status">
              <span className="spinner" aria-hidden="true" />
              <span>识别中…</span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="pending-card__note">
          <div className="pending-card__kind">文字记录</div>
          <div className="pending-card__text hand">{op.text}</div>
        </div>
      )}
      <div className="pending-card__body">
        {old ? (
          <span className="pending-card__old" data-testid="pending-old-note">
            上次未完成的记录
          </span>
        ) : null}
        {failed ? (
          <>
            <div className="pending-card__error" role="alert" data-testid="pending-error">
              {errorMessage}
            </div>
            <div className="pending-card__actions">
              <button type="button" className="btn btn--soft btn--xs" data-testid="pending-retry" disabled={busy} onClick={onRetry}>
                重试
              </button>
              {op.kind === 'photo' ? (
                <button type="button" className="btn btn--ghost btn--xs" data-testid="pending-use-text" disabled={busy} onClick={onUseText}>
                  改用文字
                </button>
              ) : null}
              <button type="button" className="btn btn--ghost btn--xs" data-testid="pending-cancel" disabled={busy} onClick={onCancel}>
                取消
              </button>
            </div>
          </>
        ) : op.kind === 'text' ? (
          <div className="pending-card__status" data-testid="pending-status">
            <span className="spinner" aria-hidden="true" />
            <span>识别中…</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}

/* ------------------------------ 今日体重卡（m04144-4：像食物卡一样混入卡片流） ------------------------------ */

function WeightCard({
  weightKg,
  recordedToday,
  onEdit,
}: {
  weightKg: number;
  recordedToday: boolean;
  onEdit: () => void;
}) {
  return (
    <button
      type="button"
      className="home-weight-card"
      data-testid="home-weight-card"
      data-recorded={recordedToday ? 'true' : 'false'}
      aria-label={
        recordedToday
          ? `今日体重 ${formatKg(weightKg)}，点按更新`
          : '今天还没记录体重，点按记录'
      }
      onClick={onEdit}
      style={{ '--tilt': '1.3deg' } as CSSProperties}
    >
      <span className="home-weight-card__top">
        <span className="home-weight-card__icon" aria-hidden="true">
          <IconScale />
        </span>
        <span className="home-weight-card__label">{recordedToday ? '今日体重' : '今天还没称'}</span>
      </span>
      <span className="home-weight-card__value hand" data-testid="home-weight-value">
        {recordedToday ? (
          <>
            {fmt1(weightKg)}
            <span className="home-weight-card__unit"> kg</span>
          </>
        ) : (
          <span className="home-weight-card__dash">— —</span>
        )}
      </span>
      <span className="home-weight-card__edit" data-testid="home-weight-edit">
        {recordedToday ? '更新' : '记录体重'}
      </span>
    </button>
  );
}

/* ------------------------------ 瀑布流分配（m04144-2：最短列优先，照片卡独占一侧） ------------------------------ */

type HomeItem =
  | { kind: 'weight'; key: string; weightKg: number; recordedToday: boolean }
  | { kind: 'food'; key: string; food: Food }
  | { kind: 'pending'; key: string; op: PendingOp };

/** 仅用于估算列高（px），不必精确：决定"下一张卡进哪列"。 */
function estimateItemHeight(item: HomeItem): number {
  if (item.kind === 'weight') return 112;
  if (item.kind === 'food') {
    if (item.food.image_id) return 200; // 照片卡：4:3 图 + 2 行文字
    return item.food.food_name.length > 8 ? 128 : 100; // 文字卡：长名多一行
  }
  if (item.op.kind === 'photo') return 210;
  return (item.op.text ?? '').length > 10 ? 114 : 100;
}

/**
 * 把卡片分配到左右两列（最短列瀑布流 + 轻微偏好）：
 * - 文字/体重卡偏好左列：只要左列不比右列高出 60px 以上就继续放左边——这样"文字卡拼在一起"；
 * - 照片卡偏好右列：除非左列明显更矮（矮 60px 以上），否则放右边——高照片不会把文字挤到右侧；
 * - 同类卡片连续出现时（如 4 张照片）会自动左右交替，形成参考稿的 2×2 错落。
 * 效果：照片卡独占一侧、文字/体重卡紧凑同列，而不是被奇偶下标强行拆散。
 */
function distributeColumns(items: HomeItem[]): { left: HomeItem[]; right: HomeItem[] } {
  const left: HomeItem[] = [];
  const right: HomeItem[] = [];
  let leftH = 0;
  let rightH = 0;
  for (const item of items) {
    const h = estimateItemHeight(item);
    const isPhoto =
      (item.kind === 'food' && item.food.image_id !== null) ||
      (item.kind === 'pending' && item.op.kind === 'photo');
    const diff = leftH - rightH;
    const toLeft = isPhoto ? diff < -60 : diff <= 60;
    if (toLeft) {
      left.push(item);
      leftH += h;
    } else {
      right.push(item);
      rightH += h;
    }
  }
  return { left, right };
}

function HomeSkeleton() {
  return (
    <div className="home-skel" data-testid="home-loading" aria-hidden="true">
      <div className="home-cols">
        <div className="home-col">
          <div className="home-skel__card">
            <div className="skel home-skel__img" />
            <div className="skel home-skel__line" />
            <div className="skel home-skel__line home-skel__line--short" />
          </div>
          <div className="home-skel__card home-skel__card--note">
            <div className="skel home-skel__line" />
            <div className="skel home-skel__line home-skel__line--short" />
          </div>
        </div>
        <div className="home-col home-col--right">
          <div className="home-skel__card">
            <div className="skel home-skel__img" />
            <div className="skel home-skel__line" />
            <div className="skel home-skel__line home-skel__line--short" />
          </div>
          <div className="home-skel__card">
            <div className="skel home-skel__img" />
            <div className="skel home-skel__line" />
            <div className="skel home-skel__line home-skel__line--short" />
          </div>
        </div>
      </div>
    </div>
  );
}

function Doodles() {
  return (
    <div className="home-doodles" aria-hidden="true">
      <img className="home-doodle home-doodle--leaf" src={leafDecor} alt="" />
      <img className="home-doodle home-doodle--heart" src={heartDecor} alt="" />
      <img className="home-doodle home-doodle--smile" src={smileDecor} alt="" />
      <img className="home-doodle home-doodle--cloud" src={cloudDecor} alt="" />
      <img className="home-doodle home-doodle--squiggle" src={squiggleDecor} alt="" />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 页面                                                                        */
/* -------------------------------------------------------------------------- */
export default function HomePage() {
  const session = useSession();
  const toastApi = useToast();

  const apiRef = useRef<ApiClient>(session.api);
  apiRef.current = session.api;
  const scopeRef = useRef<StoreScope | null>(session.scope);
  scopeRef.current = session.scope;
  const toastRef = useRef(toastApi.toast);
  toastRef.current = toastApi.toast;

  const todayRef = useRef<string>(localTodayInZone());
  const dateRef = useRef<string>(todayRef.current);
  const statusRef = useRef<'loading' | 'ready' | 'error'>('loading');
  const pullRef = useRef(0);
  const busyRef = useRef<Set<string>>(new Set());
  const seqRef = useRef(0);
  const [syncNonce, setSyncNonce] = useState(0);

  const [today, setToday] = useState<string>(todayRef.current);
  const [date, setDate] = useState<string>(todayRef.current);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [pendingOps, setPendingOps] = useState<PendingOp[]>([]);
  const [pendingUrls, setPendingUrls] = useState<Record<string, string | null>>({});
  const [busyIds, setBusyIds] = useState<Record<string, true>>({});
  const [pullY, setPullY] = useState(0);

  // 添加动作表
  const [actionsOpen, setActionsOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const capturingRef = useRef(false);

  // 文字弹层
  const [textOpen, setTextOpen] = useState(false);
  const [textValue, setTextValue] = useState('');
  const [textSubmitting, setTextSubmitting] = useState(false);
  const [textErrorText, setTextErrorText] = useState<string | null>(null);
  const textSubmittingRef = useRef(false);
  textSubmittingRef.current = textSubmitting;
  const textAbortRef = useRef<AbortController | null>(null);
  const textReqIdRef = useRef<string | null>(null);
  const textPrevReqRef = useRef<string | null>(null);
  const textSentRef = useRef('');
  const textGenRef = useRef(0);

  // 详情 / 修正 / 删除
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCalories, setEditCalories] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // 今日体重（m04144-4：主页卡片流内置入口）
  const [weightSheetOpen, setWeightSheetOpen] = useState(false);
  const [weightInput, setWeightInput] = useState('');
  const [weightError, setWeightError] = useState<string | null>(null);
  const [weightSaving, setWeightSaving] = useState(false);
  const weightSavingRef = useRef(false);

  /* ------------------------------ 本地数据（本地优先） ------------------------------ */
  const scope = session.scope;
  const local = useLocalData(scope);
  const localDay = localFoodsOf(local, date);
  const foods = localDay.foods;
  const readOnlyForDate = localDay.readOnly || date < today;
  /** 有本地缓存即直接可读；只有在「无缓存且同步失败」时才进入整页错误态。 */
  const status: 'loading' | 'ready' | 'error' = localDay.known ? 'ready' : loadError ? 'error' : 'loading';
  statusRef.current = status;
  const weightGoal = local.goal;

  /* ------------------------------ 数据同步（本地优先） ------------------------------ */
  /** 同步：先重放待同步队列，再拉 /api/sync 并合并到本地；本地缓存变化通过 useLocalData 自动刷新 UI。 */
  const runSync = useCallback(async (target: string): Promise<SyncResult> => {
    const seq = ++seqRef.current;
    const scopeNow = scopeRef.current;
    if (!scopeNow) return { ok: false, offline: false, pendingErrors: [] };
    const res = await syncOwn(scopeNow, apiRef.current, target);
    if (seq !== seqRef.current) return res;
    if (res.ok) {
      setLoadError(null);
      return res;
    }
    const code = errorCodeOf(res.error);
    if (code === 'ABORTED' || code === 'UNAUTHORIZED') return res;
    if (code === 'FUTURE_DATE' && dateRef.current !== todayRef.current) {
      dateRef.current = todayRef.current;
      setDate(todayRef.current);
      setSyncNonce((n) => n + 1);
      return res;
    }
    // 有本地缓存时继续展示本机数据（离线可用）；完全无缓存才落到整页错误态。
    if (!hasFoodsCached(scopeNow, target)) setLoadError(res.error ?? new Error('sync failed'));
    return res;
  }, []);

  /** 手动/下拉刷新：同步后若失败、且有本地数据可显示，则轻提示；错误态（无缓存）时直接重试。 */
  const refresh = useCallback(async (): Promise<void> => {
    const target = dateRef.current;
    const hasLocal = scopeRef.current ? hasFoodsCached(scopeRef.current, target) : false;
    const res = await runSync(target);
    if (res.ok) return;
    if (res.pendingErrors.length > 0) {
      const p = res.pendingErrors[0]!;
      toastRef.current(isErrorCode(p.code) ? ERROR_MESSAGES[p.code] : '同步失败，请稍后重试');
      return;
    }
    if (hasLocal && res.error) toastRef.current(`刷新失败：${errorText(res.error)}`);
  }, [runSync]);

  const changeDate = useCallback(
    (next: string): void => {
      if (!next || next === dateRef.current) return;
      if (next > todayRef.current) return;
      dateRef.current = next;
      setDate(next);
      setLoadError(null);
      setSyncNonce((n) => n + 1);
    },
    [],
  );

  /* ------------------------- 新增成功后的数据同步 ------------------------- */
  const handleFoodCreated = useCallback(
    (food: Food): void => {
      const scopeNow = scopeRef.current;
      if (scopeNow) applyFoodCreated(scopeNow, food);
      const cur = dateRef.current;
      const t = todayRef.current;
      if (food.date === cur || food.date === t) {
        // 正在看历史，识别结果落在今天：不打断当前浏览，回到今天即可看到
        if (food.date === t && cur !== t) toastRef.current('已记入今天');
        return;
      }
      toastRef.current(`已记入 ${formatMonthDay(food.date)}`);
    },
    [],
  );

  /* ------------------------------ 上传执行 ------------------------------ */
  const runPhotoUpload = useCallback(
    async (requestId: string, work: Blob): Promise<{ ok: boolean; code?: ErrorCode }> => {
      const scope = scopeRef.current;
      if (!scope || busyRef.current.has(requestId)) return { ok: false, code: 'ABORTED' };
      busyRef.current.add(requestId);
      setBusyIds((prev) => ({ ...prev, [requestId]: true }));
      const clearLocal = (): void => {
        setPendingOps((prev) => prev.filter((o) => o.requestId !== requestId));
        setPendingUrls((prev) => {
          if (!(requestId in prev)) return prev;
          const next = { ...prev };
          delete next[requestId];
          return next;
        });
      };
      try {
        let res: FoodWriteResponse | null = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            res = await apiRef.current.addFoodPhoto(work, requestId);
            break;
          } catch (err) {
            if (errorCodeOf(err) === 'IDEMPOTENCY_CONFLICT' && attempt === 0) {
              await sleep(1500);
              continue;
            }
            throw err;
          }
        }
        if (!res) {
          await updatePending(scope, requestId, { status: 'failed', lastErrorCode: 'UNKNOWN' }).catch(() => {});
          setPendingOps((prev) =>
            prev.map((o) => (o.requestId === requestId ? { ...o, status: 'failed' as const, lastErrorCode: 'UNKNOWN' } : o)),
          );
          return { ok: false, code: 'UNKNOWN' };
        }
        const promoted = await promotePendingPhoto(scope, requestId, res.food.id, {
          foodId: res.food.id,
          date: res.food.date,
          createdAt: new Date().toISOString(),
        }).catch(() => false);
        if (!promoted) await removePending(scope, requestId).catch(() => {});
        clearLocal();
        handleFoodCreated(res.food);
        return { ok: true };
      } catch (err) {
        const code = errorCodeOf(err);
        if (code === 'ABORTED' || code === 'UNAUTHORIZED') return { ok: false, code };
        if (code === 'IDEMPOTENCY_GONE') {
          await removePending(scope, requestId).catch(() => {});
          clearLocal();
          toastRef.current(ERROR_MESSAGES.IDEMPOTENCY_GONE);
          void runSync(dateRef.current);
          return { ok: false, code };
        }
        await updatePending(scope, requestId, { status: 'failed', lastErrorCode: code }).catch(() => {});
        setPendingOps((prev) => prev.map((o) => (o.requestId === requestId ? { ...o, status: 'failed' as const, lastErrorCode: code } : o)));
        return { ok: false, code };
      } finally {
        busyRef.current.delete(requestId);
        setBusyIds((prev) => {
          if (!(requestId in prev)) return prev;
          const next = { ...prev };
          delete next[requestId];
          return next;
        });
      }
    },
    [handleFoodCreated, runSync],
  );

  const runTextUpload = useCallback(
    async (
      requestId: string,
      text: string,
      signal?: AbortSignal,
    ): Promise<{ ok: boolean; code?: ErrorCode; error?: unknown }> => {
      const scope = scopeRef.current;
      if (!scope || busyRef.current.has(requestId)) return { ok: false, code: 'ABORTED' };
      busyRef.current.add(requestId);
      setBusyIds((prev) => ({ ...prev, [requestId]: true }));
      const markFailed = async (code: ErrorCode): Promise<void> => {
        await updatePending(scope, requestId, { status: 'failed', lastErrorCode: code }).catch(() => {});
        setPendingOps((prev) => prev.map((o) => (o.requestId === requestId ? { ...o, status: 'failed' as const, lastErrorCode: code } : o)));
      };
      try {
        let res: FoodWriteResponse | null = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            res = await apiRef.current.addFoodText(text, requestId, signal);
            break;
          } catch (err) {
            if (errorCodeOf(err) === 'IDEMPOTENCY_CONFLICT' && attempt === 0) {
              await sleep(1500);
              continue;
            }
            throw err;
          }
        }
        if (!res) {
          await markFailed('UNKNOWN');
          return { ok: false, code: 'UNKNOWN', error: new Error('empty response') };
        }
        await removePending(scope, requestId).catch(() => {});
        setPendingOps((prev) => prev.filter((o) => o.requestId !== requestId));
        handleFoodCreated(res.food);
        return { ok: true };
      } catch (err) {
        const code = errorCodeOf(err);
        if (code === 'UNAUTHORIZED') return { ok: false, code, error: err };
        if (code === 'ABORTED') {
          await markFailed('ABORTED');
          return { ok: false, code, error: err };
        }
        if (code === 'IDEMPOTENCY_GONE') {
          await removePending(scope, requestId).catch(() => {});
          setPendingOps((prev) => prev.filter((o) => o.requestId !== requestId));
          toastRef.current(ERROR_MESSAGES.IDEMPOTENCY_GONE);
          return { ok: false, code, error: err };
        }
        await markFailed(code);
        return { ok: false, code, error: err };
      } finally {
        busyRef.current.delete(requestId);
        setBusyIds((prev) => {
          if (!(requestId in prev)) return prev;
          const next = { ...prev };
          delete next[requestId];
          return next;
        });
      }
    },
    [handleFoodCreated],
  );

  /* ------------------------------ 丢弃 / 对账 ------------------------------ */
  const discardOp = useCallback(
    async (op: PendingOp): Promise<void> => {
      const scope = scopeRef.current;
      if (!scope) return;
      const id = op.requestId;
      const clearLocal = async (): Promise<void> => {
        await removePending(scope, id).catch(() => {});
        setPendingOps((prev) => prev.filter((o) => o.requestId !== id));
        setPendingUrls((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      };
      const uncertain = isUncertain(op.lastErrorCode);
      if (uncertain && !busyRef.current.has(id)) {
        try {
          let res: FoodWriteResponse;
          if (op.kind === 'photo') {
            const imgs = await readPendingImages(scope, id);
            if (!imgs.work) {
              await clearLocal();
              toastRef.current('已丢弃');
              return;
            }
            res = await apiRef.current.addFoodPhoto(imgs.work, id);
          } else {
            if (!op.text) {
              await clearLocal();
              return;
            }
            res = await apiRef.current.addFoodText(op.text, id);
          }
          if (op.kind === 'photo') {
            const promoted = await promotePendingPhoto(scope, id, res.food.id, {
              foodId: res.food.id,
              date: res.food.date,
              createdAt: new Date().toISOString(),
            }).catch(() => false);
            if (!promoted) await removePending(scope, id).catch(() => {});
          } else {
            await removePending(scope, id).catch(() => {});
          }
          setPendingOps((prev) => prev.filter((o) => o.requestId !== id));
          setPendingUrls((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          handleFoodCreated(res.food);
          toastRef.current('这条记录已经保存好了');
          return;
        } catch (err) {
          const code = errorCodeOf(err);
          if (code === 'UNAUTHORIZED') return;
          if (code === 'IDEMPOTENCY_GONE') {
            await clearLocal();
            toastRef.current(ERROR_MESSAGES.IDEMPOTENCY_GONE);
            void runSync(dateRef.current);
            return;
          }
          if (code === 'IDEMPOTENCY_CONFLICT') {
            await updatePending(scope, id, { status: 'failed', lastErrorCode: code }).catch(() => {});
            setPendingOps((prev) =>
              prev.map((o) => (o.requestId === id ? { ...o, status: 'failed' as const, lastErrorCode: code } : o)),
            );
            toastRef.current('仍在识别，请稍后再试');
            return;
          }
          // 其他失败：仍按本地丢弃处理
        }
      }
      await clearLocal();
      toastRef.current(uncertain ? '已取消等待；若识别已完成，刷新后会出现在记录中' : '已丢弃');
    },
    [handleFoodCreated, runSync],
  );

  const reconcile = useCallback(async (): Promise<void> => {
    const scope = scopeRef.current;
    if (!scope) return;
    let ops: PendingOp[];
    try {
      ops = await listPending(scope);
    } catch {
      return;
    }
    const photoEntries = await Promise.all(
      ops
        .filter((o) => o.kind === 'photo')
        .map(async (o) => [o.requestId, await getPendingOriginalUrl(scope, o.requestId).catch(() => null)] as const),
    );
    const freshUrls: Record<string, string | null> = {};
    for (const [id, url] of photoEntries) freshUrls[id] = url;
    setPendingUrls((prev) => {
      const next: Record<string, string | null> = {};
      for (const o of ops) {
        if (o.kind === 'photo') next[o.requestId] = freshUrls[o.requestId] ?? prev[o.requestId] ?? null;
      }
      return next;
    });
    setPendingOps(ops);
    for (const op of ops) {
      if (op.status !== 'pending' || busyRef.current.has(op.requestId)) continue;
      if (op.kind === 'photo') {
        const imgs = await readPendingImages(scope, op.requestId).catch(() => ({ original: null, work: null }));
        if (!imgs.work) {
          await removePending(scope, op.requestId).catch(() => {});
          setPendingOps((prev) => prev.filter((o) => o.requestId !== op.requestId));
          continue;
        }
        void runPhotoUpload(op.requestId, imgs.work);
      } else if (op.text) {
        void runTextUpload(op.requestId, op.text);
      }
    }
  }, [runPhotoUpload, runTextUpload]);

  /* ------------------------------ 今日体重（m04144-4；本地优先乐观更新） ------------------------------ */

  const openWeightSheet = (): void => {
    const recordedToday = weightGoal !== null && weightGoal.current_date === todayRef.current;
    setWeightInput(recordedToday ? fmt1(weightGoal.current_weight_kg) : '');
    setWeightError(null);
    setWeightSheetOpen(true);
  };

  const closeWeightSheet = (): void => {
    if (weightSavingRef.current) return;
    setWeightSheetOpen(false);
    setWeightError(null);
  };

  const handleWeightSave = async (): Promise<void> => {
    if (weightSavingRef.current) return;
    const scopeNow = scopeRef.current;
    if (!scopeNow) return;
    const parsed = parseWeightInput(weightInput);
    if (!parsed.ok) {
      setWeightError(parsed.message);
      return;
    }
    const wasToday = local.goal?.current_date === todayRef.current;
    const opId = localUpsertWeight(scopeNow, todayRef.current, parsed.value);
    setWeightSheetOpen(false);
    setWeightInput('');
    setWeightError(null);
    toastRef.current(wasToday ? '已更新今日体重' : '已记录今日体重');
    // 后台重放队列；永久失败时回滚并发轻提示（不阻塞主页操作）
    void (async () => {
      const flush = await flushPendingOps(scopeNow, apiRef.current);
      const err = flush.errors.find((e) => e.opId === opId);
      if (err) toastRef.current(isErrorCode(err.code) ? ERROR_MESSAGES[err.code] : '体重没保存成功，请稍后重试');
    })();
  };

  /* ------------------------------ 首屏 / 对账 / 回前台 / 跨零点 ------------------------------ */
  useEffect(() => {
    void runSync(dateRef.current);
  }, [date, syncNonce, runSync]);

  // 跨零点：本地 today 被同步结果推进 → 若正在看“今天”，自动切到新的一天
  useEffect(() => {
    const nt = local.today;
    if (!nt || nt === todayRef.current) return;
    const old = todayRef.current;
    todayRef.current = nt;
    setToday(nt);
    if (dateRef.current === old) {
      dateRef.current = nt;
      setDate(nt);
      toastRef.current('新的一天开始了');
    }
  }, [local.today]);

  useEffect(() => {
    if (status === 'ready' && date === today) void reconcile();
  }, [status, date, today, reconcile]);

  useForeground(
    useCallback(() => {
      void runSync(dateRef.current);
      void reconcile();
    }, [runSync, reconcile]),
  );

  // 网络恢复时自动补同步（离线期间的操作/数据）
  useEffect(() => {
    const onOnline = (): void => {
      void runSync(dateRef.current);
      void reconcile();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [runSync, reconcile]);

  /* ------------------------------ 拍照添加 ------------------------------ */
  const openAddSheet = (): void => {
    if (Object.keys(busyIds).length > 0 || capturing) return;
    setCaptureError(null);
    setActionsOpen(true);
  };

  const closeAddSheet = (): void => {
    if (capturingRef.current) return;
    setActionsOpen(false);
    setCaptureError(null);
  };

  const handleAddPhoto = async (): Promise<void> => {
    if (capturingRef.current) return;
    const scope = scopeRef.current;
    if (!scope) return;
    capturingRef.current = true;
    setCapturing(true);
    setCaptureError(null);
    try {
      let raw: Blob | null = null;
      try {
        raw = await captureFoodPhoto();
      } catch (err) {
        if (err instanceof CaptureError) {
          if (err.reason === 'denied') setCaptureError('需要相机权限才能拍照，请在系统设置中开启后重试');
          else if (err.reason === 'unavailable') setCaptureError('当前设备无法使用相机，请改用文字添加');
          else setCaptureError('拍照失败，请重试');
        } else {
          setCaptureError('拍照失败，请重试');
        }
        return;
      }
      if (!raw) {
        // 用户取消拍照：关闭动作表，不提示
        setActionsOpen(false);
        return;
      }
      let images: { original: Blob; work: Blob };
      try {
        images = await prepareImages(raw);
      } catch (err) {
        if (err instanceof ImageTooLargeError) setCaptureError(err.message);
        else setCaptureError(errorText(err, 'photo'));
        return;
      }
      const requestId = newRequestId();
      const targetDate = todayRef.current;
      const createdAt = Date.now();
      try {
        await addPendingPhoto(scope, { requestId, targetDate, createdAt }, images.original, images.work);
      } catch {
        setCaptureError('没能保存这张照片，请重试');
        return;
      }
      setActionsOpen(false);
      setPendingOps((prev) => [
        ...prev.filter((o) => o.requestId !== requestId),
        { requestId, kind: 'photo', targetDate, createdAt, status: 'pending' },
      ]);
      const url = await getPendingOriginalUrl(scope, requestId).catch(() => null);
      setPendingUrls((prev) => ({ ...prev, [requestId]: url }));
      void runPhotoUpload(requestId, images.work);
    } finally {
      capturingRef.current = false;
      setCapturing(false);
    }
  };

  /* ------------------------------ 文字添加 ------------------------------ */
  const resetTextSheet = (): void => {
    textGenRef.current += 1;
    setTextOpen(false);
    setTextValue('');
    setTextErrorText(null);
    setTextSubmitting(false);
    textSubmittingRef.current = false;
    textAbortRef.current = null;
    textReqIdRef.current = null;
    textPrevReqRef.current = null;
    textSentRef.current = '';
  };

  const openTextSheet = (): void => {
    textGenRef.current += 1;
    setTextValue('');
    setTextErrorText(null);
    setTextSubmitting(false);
    textSubmittingRef.current = false;
    textAbortRef.current = null;
    textReqIdRef.current = null;
    textPrevReqRef.current = null;
    textSentRef.current = '';
    setTextOpen(true);
  };

  const handleTextChange = (v: string): void => {
    setTextValue(v);
    const trimmed = v.trim();
    if (textErrorText) setTextErrorText(null);
    if (textReqIdRef.current && trimmed.replace(/\s+/g, ' ') !== textSentRef.current) {
      textPrevReqRef.current = textReqIdRef.current;
      textReqIdRef.current = null;
    }
    if (trimmed.length > TEXT_MAX) setTextErrorText('描述不能超过 100 个字符');
  };

  const cancelText = (): void => {
    if (textSubmittingRef.current) {
      textAbortRef.current?.abort();
      resetTextSheet();
      return;
    }
    const id = textReqIdRef.current;
    const op = id ? pendingOps.find((o) => o.requestId === id) : undefined;
    resetTextSheet();
    if (op) void discardOp(op);
  };

  const submitText = async (): Promise<void> => {
    const scope = scopeRef.current;
    if (!scope || textSubmittingRef.current) return;
    const raw = textValue;
    const msg = validateFoodText(raw);
    if (msg) {
      setTextErrorText(msg);
      return;
    }
    const normalized = raw.trim().replace(/\s+/g, ' ');
    // 描述换了：先丢弃旧 pending（如服务端已有旧结果，会按成功合并，不重复）
    const prevId = textPrevReqRef.current;
    if (prevId) {
      const prevOp = pendingOps.find((o) => o.requestId === prevId);
      textPrevReqRef.current = null;
      if (prevOp) await discardOp(prevOp);
    }
    let requestId = textReqIdRef.current;
    if (!requestId) {
      const newId = newRequestId();
      const createdAt = Date.now();
      try {
        await addPendingText(scope, { requestId: newId, targetDate: todayRef.current, createdAt, text: normalized });
      } catch {
        setTextErrorText('没能保存这次输入，请重试');
        return;
      }
      requestId = newId;
      textReqIdRef.current = newId;
      textSentRef.current = normalized;
      setPendingOps((prev) => [
        ...prev.filter((o) => o.requestId !== newId),
        { requestId: newId, kind: 'text', text: normalized, targetDate: todayRef.current, createdAt, status: 'pending' },
      ]);
    }
    const gen = textGenRef.current;
    setTextErrorText(null);
    setTextSubmitting(true);
    textSubmittingRef.current = true;
    const ac = new AbortController();
    textAbortRef.current = ac;
    const result = await runTextUpload(requestId, normalized, ac.signal);
    if (textGenRef.current !== gen) return;
    textSubmittingRef.current = false;
    setTextSubmitting(false);
    textAbortRef.current = null;
    if (result.ok) {
      resetTextSheet();
      return;
    }
    if (result.code === 'ABORTED') {
      resetTextSheet();
      return;
    }
    if (result.code === 'UNAUTHORIZED') return;
    if (result.code === 'IDEMPOTENCY_GONE') {
      textReqIdRef.current = null;
      textSentRef.current = '';
    }
    setTextErrorText(
      result.code === 'IDEMPOTENCY_CONFLICT' ? '仍在识别，稍后重试' : errorText(result.error ?? new Error('unknown'), 'text'),
    );
  };

  /* ------------------------------ 待处理卡片动作 ------------------------------ */
  const retryPending = async (op: PendingOp): Promise<void> => {
    const scope = scopeRef.current;
    if (!scope || busyRef.current.has(op.requestId)) return;
    if (op.kind === 'photo') {
      const imgs = await readPendingImages(scope, op.requestId).catch(() => ({ original: null, work: null }));
      if (!imgs.work) {
        await removePending(scope, op.requestId).catch(() => {});
        setPendingOps((prev) => prev.filter((o) => o.requestId !== op.requestId));
        setPendingUrls((prev) => {
          if (!(op.requestId in prev)) return prev;
          const next = { ...prev };
          delete next[op.requestId];
          return next;
        });
        toastRef.current('这条记录无法恢复，请重新拍摄');
        return;
      }
      setPendingOps((prev) => prev.map((o) => (o.requestId === op.requestId ? { ...o, status: 'pending' as const, lastErrorCode: undefined } : o)));
      void runPhotoUpload(op.requestId, imgs.work);
      return;
    }
    if (!op.text) return;
    setPendingOps((prev) => prev.map((o) => (o.requestId === op.requestId ? { ...o, status: 'pending' as const, lastErrorCode: undefined } : o)));
    void runTextUpload(op.requestId, op.text);
  };

  const switchPhotoToText = (op: PendingOp): void => {
    const scope = scopeRef.current;
    if (scope) void removePending(scope, op.requestId).catch(() => {});
    setPendingOps((prev) => prev.filter((o) => o.requestId !== op.requestId));
    setPendingUrls((prev) => {
      if (!(op.requestId in prev)) return prev;
      const next = { ...prev };
      delete next[op.requestId];
      return next;
    });
    openTextSheet();
  };

  /* ------------------------------ 详情 / 修正 / 删除 ------------------------------ */
  const detailFood: Food | null = detailId ? foods.find((f) => f.id === detailId) ?? null : null;
  const editFood: Food | null = editId ? foods.find((f) => f.id === editId) ?? null : null;
  const deleteFood: Food | null = deleteId ? foods.find((f) => f.id === deleteId) ?? null : null;
  const canMutate = date === today && !readOnlyForDate;

  const openEdit = (food: Food): void => {
    setEditName(food.food_name);
    setEditCalories(String(food.calories_kcal));
    setEditError(null);
    setEditId(food.id);
  };

  const closeEdit = (): void => {
    if (editSaving) return;
    setEditId(null);
    setEditError(null);
  };

  const saveEdit = async (): Promise<void> => {
    if (editSaving || !editFood) return;
    const scopeNow = scopeRef.current;
    if (!scopeNow) return;
    const nameMsg = validateFoodName(editName);
    if (nameMsg) {
      setEditError(nameMsg);
      return;
    }
    const parsed = parseCaloriesInput(editCalories);
    if (!parsed.ok) {
      setEditError(parsed.message);
      return;
    }
    const name = editName.trim().replace(/\s+/g, ' ');
    // 本地优先：先乐观写入 + 入队，界面立即生效；后台重放，永久失败由本地层回滚
    const opId = localPatchFood(scopeNow, editFood.date, editFood.id, { food_name: name, calories_kcal: parsed.value });
    setEditId(null);
    setEditError(null);
    toastRef.current('已保存修改');
    if (!opId) return;
    void (async () => {
      const flush = await flushPendingOps(scopeNow, apiRef.current);
      const err = flush.errors.find((e) => e.opId === opId);
      if (err) toastRef.current(isErrorCode(err.code) ? ERROR_MESSAGES[err.code] : '保存失败，已恢复原内容');
    })();
  };

  const confirmDelete = async (): Promise<void> => {
    const food = deleteFood;
    if (!food || deleting) return;
    const scopeNow = scopeRef.current;
    if (!scopeNow) return;
    // 本地优先：先乐观删除 + 入队，界面立即生效；重放遇 404 视为成功，永久失败由本地层回滚
    const opId = localDeleteFood(scopeNow, food.date, food.id);
    if (food.image_id) dropMediaUrl(food.image_id);
    void deleteLocalPhoto(scopeNow, food.id).catch(() => {});
    setDeleteId(null);
    setDetailId(null);
    toastRef.current('已删除');
    if (!opId) return;
    void (async () => {
      const flush = await flushPendingOps(scopeNow, apiRef.current);
      const err = flush.errors.find((e) => e.opId === opId);
      if (err) toastRef.current(isErrorCode(err.code) ? ERROR_MESSAGES[err.code] : '删除失败，已恢复该记录');
    })();
  };

  /* ------------------------------ 下拉刷新 ------------------------------ */
  const touchActiveRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number; pulling: boolean }>({ x: 0, y: 0, pulling: false });

  const setPull = (v: number): void => {
    pullRef.current = v;
    setPullY(v);
  };

  const endPull = (trigger: boolean): void => {
    const s = touchStartRef.current;
    const wasPulling = touchActiveRef.current && s.pulling;
    touchActiveRef.current = false;
    s.pulling = false;
    const y = pullRef.current;
    setPull(0);
    if (trigger && wasPulling && y >= PULL_TRIGGER) void refresh();
  };

  const onTouchStart = (e: ReactTouchEvent<HTMLDivElement>): void => {
    if (textOpen || actionsOpen || detailId || editId || deleteId) return;
    if (status === 'loading') return;
    if (typeof window !== 'undefined' && window.scrollY > 0) return;
    const t = e.touches[0];
    if (!t) return;
    touchActiveRef.current = true;
    touchStartRef.current = { x: t.clientX, y: t.clientY, pulling: false };
  };

  const onTouchMove = (e: ReactTouchEvent<HTMLDivElement>): void => {
    if (!touchActiveRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const s = touchStartRef.current;
    const dy = t.clientY - s.y;
    const dx = Math.abs(t.clientX - s.x);
    if (!s.pulling) {
      if (dy > 10 && dy > dx * 1.4) {
        if (window.scrollY > 0) {
          touchActiveRef.current = false;
          return;
        }
        s.pulling = true;
      } else if (Math.abs(dy) > 10 && dx > dy) {
        touchActiveRef.current = false;
        return;
      } else {
        return;
      }
    }
    if (window.scrollY > 0) {
      touchActiveRef.current = false;
      setPull(0);
      return;
    }
    if (dy <= 0) {
      setPull(0);
      return;
    }
    setPull(Math.min(PULL_MAX, dy * 0.45));
  };

  /* ------------------------------ 渲染数据 ------------------------------ */
  const visiblePending = date === today ? pendingOps : [];
  const foodItems: HomeItem[] = [
    ...foods.map((food) => ({ key: `food-${food.id}`, kind: 'food' as const, food })),
    ...visiblePending.map((op) => ({ key: `pending-${op.requestId}`, kind: 'pending' as const, op })),
  ];
  // 今日体重卡：混入卡片流、默认第一张（m04144-4）；只有"今天"视图显示。
  const weightRecordedToday = weightGoal !== null && weightGoal.current_date === today;
  const weightItem: HomeItem | null =
    date === today && weightGoal !== null
      ? { key: 'weight', kind: 'weight', weightKg: weightGoal.current_weight_kg, recordedToday: weightRecordedToday }
      : null;
  const items: HomeItem[] = weightItem ? [weightItem, ...foodItems] : foodItems;
  const { left: leftCol, right: rightCol } = distributeColumns(items);
  const isEmpty = status === 'ready' && foodItems.length === 0;
  const anyBusy = Object.keys(busyIds).length > 0 || capturing;
  const showFab = date === today && status !== 'error';
  const pullText = pullY >= PULL_TRIGGER ? '松开刷新' : '下拉刷新';

  const renderItem = (item: HomeItem) => {
    if (item.kind === 'weight') {
      return (
        <WeightCard
          key={item.key}
          weightKg={item.weightKg}
          recordedToday={item.recordedToday}
          onEdit={openWeightSheet}
        />
      );
    }
    if (item.kind === 'food') {
      return <FoodCard key={item.key} food={item.food} api={session.api} scope={session.scope} onOpen={() => setDetailId(item.food.id)} />;
    }
    const op = item.op;
    return (
      <PendingCard
        key={item.key}
        op={op}
        photoUrl={pendingUrls[op.requestId] ?? null}
        busy={Boolean(busyIds[op.requestId])}
        old={Date.now() - op.createdAt > PENDING_OLD_MS || op.targetDate !== today}
        onRetry={() => void retryPending(op)}
        onUseText={() => switchPhotoToText(op)}
        onCancel={() => void discardOp(op)}
      />
    );
  };

  return (
    <div
      className="page page--paper page--tabbar home-page"
      data-testid="home-page"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={() => endPull(true)}
      onTouchCancel={() => endPull(false)}
    >
      <div className="page__content home-content">
        {pullY > 0 ? (
          <div className="home-pull" data-testid="home-pull" style={{ height: `${pullY}px` }} aria-live="polite">
            <span>{pullText}</span>
          </div>
        ) : null}

        <div className="home-head">
          <DateBar date={date} today={today} onChange={changeDate} variant="home" />
          <div className="home-head__tools">
            <button
              type="button"
              className="home-refresh"
              data-testid="home-refresh"
              aria-label="刷新"
              title="刷新"
              onClick={() => void refresh()}
              disabled={status === 'loading'}
            >
              <IconRefresh />
            </button>
          </div>
        </div>

        {status === 'loading' ? <HomeSkeleton /> : null}

        {status === 'error' ? (
          <StateView
            role="alert"
            testId="home-error"
            className="home-state"
            title="没能加载这一天的记录"
            text={errorText(loadError)}
            actions={
              <button type="button" className="btn btn--primary" data-testid="home-retry" onClick={() => void refresh()}>
                重试
              </button>
            }
          />
        ) : null}

        {status === 'ready' && isEmpty ? (
          <div className="home-empty">
            {weightItem ? (
              <WeightCard
                weightKg={weightItem.weightKg}
                recordedToday={weightItem.recordedToday}
                onEdit={openWeightSheet}
              />
            ) : null}
            <img className="home-empty__doodle" src={goodDayDecor} alt="" aria-hidden="true" />
            <StateView
              testId="home-empty"
              title={date === today ? '今天还没有记录' : '这一天没有记录'}
              text={date === today ? '拍一张，或写一句，让今天有迹可循' : '换个日期看看，或者回到今天记录一餐'}
              actions={
                date === today ? undefined : (
                  <button type="button" className="btn btn--soft" data-testid="empty-back-today" onClick={() => changeDate(today)}>
                    回到今天
                  </button>
                )
              }
            />
          </div>
        ) : null}

        {status === 'ready' && !isEmpty ? (
          <div className="home-canvas">
            <Doodles />
            <div className="home-cols">
              <div className="home-col home-col--left">{leftCol.map(renderItem)}</div>
              <div className="home-col home-col--right">{rightCol.map(renderItem)}</div>
            </div>
          </div>
        ) : null}
      </div>

      {showFab ? (
        <button
          type="button"
          className="home-fab"
          data-testid="home-fab"
          aria-label="添加食物"
          disabled={anyBusy}
          onClick={openAddSheet}
        >
          <IconPlus />
        </button>
      ) : null}

      {/* 添加动作表 */}
      <Sheet
        open={actionsOpen}
        onClose={closeAddSheet}
        title="添加食物"
        testId="add-sheet"
        dismissible={!capturing}
        actions={
          <>
            <button
              type="button"
              className="btn btn--primary btn--block"
              data-testid="add-photo"
              disabled={capturing || Object.keys(busyIds).length > 0}
              onClick={() => void handleAddPhoto()}
            >
              <IconCamera />
              {capturing ? '正在拍照…' : '拍照添加'}
            </button>
            <button
              type="button"
              className="btn btn--soft btn--block"
              data-testid="add-text"
              disabled={capturing}
              onClick={() => {
                setActionsOpen(false);
                setCaptureError(null);
                openTextSheet();
              }}
            >
              <IconEdit />
              文字添加
            </button>
            <button type="button" className="btn btn--ghost btn--block" data-testid="add-cancel" disabled={capturing} onClick={closeAddSheet}>
              取消
            </button>
          </>
        }
      >
        {captureError ? (
          <div className="home-capture-error" role="alert">
            <p className="field__error" data-testid="capture-error">
              {captureError}
            </p>
            <button type="button" className="btn btn--soft btn--sm" data-testid="capture-retry" disabled={capturing} onClick={() => void handleAddPhoto()}>
              重试
            </button>
          </div>
        ) : (
          <p className="home-sheet-note">拍一张食物照片，或写一句描述，让 AI 帮你估算热量。</p>
        )}
      </Sheet>

      {/* 文字添加弹层 */}
      <Sheet
        open={textOpen}
        onClose={() => {
          if (textSubmittingRef.current) textAbortRef.current?.abort();
          resetTextSheet();
        }}
        title="文字添加"
        testId="text-sheet"
        dismissible={false}
        actions={
          <>
            <button
              type="button"
              className="btn btn--primary btn--block"
              data-testid="text-submit"
              disabled={textSubmitting || textValue.trim() === '' || textValue.trim().length > TEXT_MAX}
              onClick={() => void submitText()}
            >
              {textSubmitting ? '正在估算…' : '估算热量'}
            </button>
            <button type="button" className="btn btn--ghost btn--block" data-testid="text-cancel" onClick={cancelText}>
              取消
            </button>
          </>
        }
      >
        <div className="text-form">
          <label className="field">
            <span className="field__label">吃了什么</span>
            <textarea
              className="input text-form__textarea"
              data-testid="text-input"
              rows={3}
              value={textValue}
              placeholder="例如：一碗牛肉面"
              autoComplete="off"
              aria-invalid={textErrorText ? true : undefined}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void submitText();
                }
              }}
            />
          </label>
          <p className="field__hint" data-testid="text-hint">
            简单描述即可，不用填重量或分量
          </p>
          {textErrorText ? (
            <p className="field__error" role="alert" data-testid="text-error">
              {textErrorText}
            </p>
          ) : null}
        </div>
      </Sheet>

      {/* 详情弹层 */}
      <Sheet
        open={detailFood !== null}
        onClose={() => setDetailId(null)}
        testId="detail-sheet"
        ariaLabel="记录详情"
        actions={
          detailFood ? (
            canMutate ? (
              <>
                <button type="button" className="btn btn--soft btn--block" data-testid="detail-edit" onClick={() => openEdit(detailFood)}>
                  <IconEdit />
                  修正
                </button>
                <button
                  type="button"
                  className="btn btn--danger-text btn--block"
                  data-testid="detail-delete"
                  onClick={() => setDeleteId(detailFood.id)}
                >
                  <IconTrash />
                  删除记录
                </button>
              </>
            ) : (
              <button type="button" className="btn btn--soft btn--block" data-testid="detail-close" onClick={() => setDetailId(null)}>
                关闭
              </button>
            )
          ) : undefined
        }
      >
        {detailFood ? (
          <div className="detail">
            {detailFood.image_id ? (
              <div className="detail-photo">
                <FoodImage food={detailFood} api={session.api} scope={session.scope} />
              </div>
            ) : (
              <div className="detail-note">
                <div className="detail-note__text hand">{detailFood.food_name}</div>
              </div>
            )}
            <div className="detail-head">
              <div className="detail-name" data-testid="detail-name">
                {detailFood.food_name}
              </div>
              <div className="detail-calories tabular" data-testid="detail-calories">
                {detailFood.calories_kcal} 大卡
              </div>
            </div>
            <div className="detail-rows">
              <div className="detail-row">
                <span className="detail-row__label">来源</span>
                <span className={`source source--${sourceKind(detailFood.source_label)}`} data-testid="detail-source">
                  {detailFood.source_label}
                </span>
              </div>
              {detailFood.basis ? (
                <div className="detail-row">
                  <span className="detail-row__label">识别依据</span>
                  <span className="detail-row__value" data-testid="detail-basis">
                    {detailFood.basis}
                  </span>
                </div>
              ) : null}
              {detailFood.raw_text ? (
                <div className="detail-row">
                  <span className="detail-row__label">原始描述</span>
                  <span className="detail-row__value" data-testid="detail-raw">
                    {detailFood.raw_text}
                  </span>
                </div>
              ) : null}
              <div className="detail-row">
                <span className="detail-row__label">记录时间</span>
                <span className="detail-row__value tabular" data-testid="detail-time">
                  {fmtTime(detailFood.created_at)}
                </span>
              </div>
            </div>
            {!canMutate ? (
              <p className="detail-readonly" data-testid="detail-readonly-note">
                历史记录只读
              </p>
            ) : null}
          </div>
        ) : null}
      </Sheet>

      {/* 修正弹层 */}
      <Sheet
        open={editFood !== null}
        onClose={closeEdit}
        title="修正记录"
        testId="edit-sheet"
        dismissible={!editSaving}
        actions={
          <>
            <button
              type="button"
              className="btn btn--primary btn--block"
              data-testid="edit-save"
              disabled={editSaving}
              onClick={() => void saveEdit()}
            >
              {editSaving ? '保存中…' : '保存'}
            </button>
            <button type="button" className="btn btn--ghost btn--block" data-testid="edit-cancel" disabled={editSaving} onClick={closeEdit}>
              取消
            </button>
          </>
        }
      >
        {editFood ? (
          <div className="edit-form">
            <label className="field">
              <span className="field__label">食物名称</span>
              <input
                className="input"
                data-testid="edit-name"
                type="text"
                value={editName}
                autoComplete="off"
                aria-invalid={editError ? true : undefined}
                onChange={(e) => {
                  setEditName(e.target.value);
                  setEditError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void saveEdit();
                  }
                }}
              />
            </label>
            <label className="field">
              <span className="field__label">热量（大卡）</span>
              <input
                className="input tabular"
                data-testid="edit-calories"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={editCalories}
                autoComplete="off"
                aria-invalid={editError ? true : undefined}
                onChange={(e) => {
                  setEditCalories(e.target.value);
                  setEditError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void saveEdit();
                  }
                }}
              />
            </label>
            <p className="field__hint" data-testid="edit-hint">
              保存后来源显示为‘手动修正’，原始识别依据仍会保留
            </p>
            {editError ? (
              <p className="field__error" role="alert" data-testid="edit-error">
                {editError}
              </p>
            ) : null}
          </div>
        ) : null}
      </Sheet>

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteFood !== null}
        title="删除这条记录？"
        description="删除后今天的热量会重新计算，且无法恢复。"
        confirmLabel="删除"
        cancelLabel="取消"
        danger
        busy={deleting}
        testId="delete-dialog"
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteId(null);
        }}
      />

      {/* 今日体重（m04144-4）：与体重页同一套输入/校验/文案 */}
      <Sheet
        open={weightSheetOpen}
        onClose={closeWeightSheet}
        dismissible={!weightSaving}
        title={weightRecordedToday ? '更新今日体重' : '记录今日体重'}
        testId="weight-sheet"
        actionsLayout="row"
        actions={
          <>
            <button
              type="button"
              className="btn btn--ghost"
              data-testid="weight-cancel"
              disabled={weightSaving}
              onClick={closeWeightSheet}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn--primary"
              data-testid="weight-save"
              disabled={weightSaving}
              onClick={() => void handleWeightSave()}
            >
              {weightSaving ? (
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
          <label className="field__label" htmlFor="home-weight-input">
            体重（kg）
          </label>
          <input
            id="home-weight-input"
            className="input"
            data-testid="weight-input"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="例如 68.5"
            maxLength={8}
            value={weightInput}
            autoFocus
            aria-invalid={weightError ? 'true' : undefined}
            aria-describedby={weightError ? 'home-weight-input-error' : 'home-weight-input-hint'}
            onChange={(e) => {
              setWeightInput(e.target.value);
              if (weightError) setWeightError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleWeightSave();
              }
            }}
          />
          {weightError ? (
            <div className="field__error" id="home-weight-input-error" role="alert" data-testid="weight-error">
              {weightError}
            </div>
          ) : null}
          <div className="field__hint" id="home-weight-input-hint">
            每天记录一次即可，同一天再次保存会更新今天
          </div>
        </div>
      </Sheet>
    </div>
  );
}
