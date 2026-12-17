/**
 * API 客户端 — 唯一调用入口（契约见 docs/API.md）。
 * - 统一错误：非 2xx → ApiError（code 来自服务端 error.code；无则 UNKNOWN）。
 * - 401（已登录请求）→ 触发 onUnauthorized（清会话回登录）。
 * - 超时：普通请求 20s；照片 110s；文字 75s；媒体 30s。
 * - 绝不把 token 拼进 URL；媒体用 fetch + Authorization + blob。
 */
import { apiBase } from './server';
import { ApiError, isErrorCode } from './errors';
import type {
  AddWeightResponse,
  AuthResponse,
  DeleteFoodResponse,
  FoodWriteResponse,
  FoodsResponse,
  HealthResponse,
  MediaVariant,
  MeResponse,
  OnboardingResponse,
  PairCodeResponse,
  PairPreviewResponse,
  PairedRoomResponseDto,
  PatchMeResponse,
  PkResponse,
  RoomResponseDto,
  SyncResponse,
  UnpairResponseDto,
  User,
  WeightGoal,
  WeightsResponse,
} from './types';

export interface ApiConfig {
  server: string;
  token: string | null;
  onUnauthorized?: () => void;
}

export type ApiConfigGetter = () => ApiConfig;

export const TIMEOUT_DEFAULT_MS = 20_000;
export const TIMEOUT_PHOTO_MS = 110_000;
export const TIMEOUT_TEXT_MS = 75_000;
export const TIMEOUT_MEDIA_MS = 30_000;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  json?: unknown;
  form?: FormData;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** 是否带 Authorization（默认 true）。 */
  auth?: boolean;
  /** 401 时是否抑制 onUnauthorized（登录/注册/登出用）。 */
  suppressUnauthorized?: boolean;
}

function parseRetryAfter(res: Response): number | undefined {
  const raw = res.headers.get('Retry-After');
  if (!raw) return undefined;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0) return n;
  return undefined;
}

async function toApiError(res: Response): Promise<ApiError> {
  let code: ApiError['code'] = 'UNKNOWN';
  let requestId = res.headers.get('X-Request-Id') ?? undefined;
  try {
    const data = (await res.json()) as { error?: { code?: string }; request_id?: string };
    if (data && data.error && isErrorCode(data.error.code)) code = data.error.code;
    else if (data && data.error && typeof data.error.code === 'string') code = 'UNKNOWN';
    if (data?.request_id) requestId = data.request_id;
  } catch {
    /* 非 JSON 错误响应 */
  }
  return new ApiError(code, res.status, { requestId, retryAfterSeconds: parseRetryAfter(res) });
}

export class ApiClient {
  private getConfig: ApiConfigGetter;

  constructor(getConfig: ApiConfigGetter) {
    this.getConfig = getConfig;
  }

  // ------------------------------------------------------------------ 底层
  private async request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const cfg = this.getConfig();
    const { method = 'GET', timeoutMs = TIMEOUT_DEFAULT_MS, auth = true, signal, suppressUnauthorized = false } = opts;
    const form = opts.form;
    const json = opts.json;

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (auth && cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
    let body: BodyInit | undefined;
    if (form) {
      body = form;
    } else if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    }

    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    let res: Response;
    try {
      res = await fetch(`${apiBase(cfg.server)}${path}`, {
        method,
        headers,
        body,
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch (err) {
      finish();
      if (signal?.aborted && !timedOut) throw new ApiError('ABORTED', 0, { cause: err });
      if (timedOut) throw new ApiError('TIMEOUT', 0, { cause: err });
      throw new ApiError('NETWORK_ERROR', 0, { cause: err });
    }

    if (res.status === 204) {
      finish();
      return undefined as T;
    }

    if (!res.ok) {
      const apiErr = await toApiError(res);
      finish();
      if (res.status === 401 && auth && !suppressUnauthorized) cfg.onUnauthorized?.();
      throw apiErr;
    }

    let data: T;
    try {
      data = (await res.json()) as T;
    } catch (err) {
      finish();
      throw new ApiError('UNKNOWN', res.status, { cause: err });
    }
    finish();
    return data;
  }

  // ------------------------------------------------------------------ 健康检查
  health(signal?: AbortSignal): Promise<HealthResponse> {
    return this.request<HealthResponse>('/health', { auth: false, signal, timeoutMs: 10_000 });
  }

  // ------------------------------------------------------------------ 账号
  register(username: string, password: string): Promise<AuthResponse> {
    return this.request<AuthResponse>('/auth/register', {
      method: 'POST',
      json: { username, password },
      auth: false,
      suppressUnauthorized: true,
    });
  }

  login(username: string, password: string): Promise<AuthResponse> {
    return this.request<AuthResponse>('/auth/login', {
      method: 'POST',
      json: { username, password },
      auth: false,
      suppressUnauthorized: true,
    });
  }

  async logout(): Promise<void> {
    await this.request<void>('/auth/logout', { method: 'POST', suppressUnauthorized: true });
  }

  me(signal?: AbortSignal): Promise<MeResponse> {
    return this.request<MeResponse>('/me', { signal });
  }

  patchMe(patch: { nickname?: string; avatar_key?: string; height_cm?: number }): Promise<PatchMeResponse> {
    return this.request<PatchMeResponse>('/me', { method: 'PATCH', json: patch });
  }

  onboarding(input: { height_cm: number; weight_kg: number; nickname?: string; avatar_key?: string }): Promise<OnboardingResponse> {
    return this.request<OnboardingResponse>('/onboarding', { method: 'POST', json: input });
  }

  // ------------------------------------------------------------------ 体重
  weightGoal(signal?: AbortSignal): Promise<WeightGoal> {
    return this.request<WeightGoal>('/weight-goal', { signal });
  }

  weights(params: { limit?: number; before?: string } = {}, signal?: AbortSignal): Promise<WeightsResponse> {
    const q = new URLSearchParams();
    if (params.limit !== undefined) q.set('limit', String(params.limit));
    if (params.before) q.set('before', params.before);
    const qs = q.toString();
    return this.request<WeightsResponse>(`/weights${qs ? `?${qs}` : ''}`, { signal });
  }

  addWeight(weight_kg: number): Promise<AddWeightResponse> {
    return this.request<AddWeightResponse>('/weights', { method: 'POST', json: { weight_kg } });
  }

  // ------------------------------------------------------------------ 首页 / 食物
  foods(date?: string, signal?: AbortSignal): Promise<FoodsResponse> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.request<FoodsResponse>(`/foods${qs}`, { signal });
  }

  addFoodPhoto(image: Blob, clientRequestId: string, signal?: AbortSignal): Promise<FoodWriteResponse> {
    const form = new FormData();
    form.append('image', image, 'food.jpg');
    form.append('client_request_id', clientRequestId);
    return this.request<FoodWriteResponse>('/foods/photo', {
      method: 'POST',
      form,
      timeoutMs: TIMEOUT_PHOTO_MS,
      signal,
    });
  }

  addFoodText(text: string, clientRequestId: string, signal?: AbortSignal): Promise<FoodWriteResponse> {
    return this.request<FoodWriteResponse>('/foods/text', {
      method: 'POST',
      json: { text, client_request_id: clientRequestId },
      timeoutMs: TIMEOUT_TEXT_MS,
      signal,
    });
  }

  patchFood(id: string, patch: { food_name?: string; calories_kcal?: number }): Promise<FoodWriteResponse> {
    return this.request<FoodWriteResponse>(`/foods/${encodeURIComponent(id)}`, { method: 'PATCH', json: patch });
  }

  deleteFood(id: string): Promise<DeleteFoodResponse> {
    return this.request<DeleteFoodResponse>(`/foods/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ------------------------------------------------------------------ 同步 / 轻量 PK（v1.0.0 本地优先）
  /**
   * 一次拉取「我自己的」全部数据（资料/目标/体重/当日食物）；旧后端（404）时由 localSync 回退到旧接口。
   */
  sync(date?: string, signal?: AbortSignal): Promise<SyncResponse> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.request<SyncResponse>(`/sync${qs}`, { signal });
  }

  /**
   * 只拉取对方数据 + 配对元信息（/api/pk）；旧后端（404）时由 localSync 回退到 GET /room。
   */
  pk(date?: string, signal?: AbortSignal): Promise<PkResponse> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.request<PkResponse>(`/pk${qs}`, { signal });
  }

  // ------------------------------------------------------------------ 房间 / 配对
  room(date?: string, signal?: AbortSignal): Promise<RoomResponseDto> {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.request<RoomResponseDto>(`/room${qs}`, { signal });
  }

  pairPreview(code: string): Promise<PairPreviewResponse> {
    return this.request<PairPreviewResponse>('/pairing/preview', { method: 'POST', json: { code } });
  }

  /** 确认配对（201）：返回调用方当天完整 PairedRoom（可含多个饭搭子）。 */
  pairConfirm(code: string): Promise<PairedRoomResponseDto> {
    return this.request<PairedRoomResponseDto>('/pairing/confirm', { method: 'POST', json: { code } });
  }

  refreshPairCode(): Promise<PairCodeResponse> {
    return this.request<PairCodeResponse>('/pairing/code/refresh', { method: 'POST' });
  }

  /** 只解绑该饭搭子（房间）；无此活跃房间 → 409 NOT_PAIRED。 */
  unpair(roomId: string): Promise<UnpairResponseDto> {
    return this.request<UnpairResponseDto>(`/pairing/${encodeURIComponent(roomId)}`, { method: 'DELETE' });
  }

  // ------------------------------------------------------------------ 媒体
  /** 以 Bearer 拉取图片二进制（thumb/display）。失败抛 ApiError。 */
  async fetchMedia(imageId: string, variant: MediaVariant, signal?: AbortSignal): Promise<Blob> {
    const cfg = this.getConfig();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, TIMEOUT_MEDIA_MS);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const headers: Record<string, string> = { Accept: 'image/jpeg,image/*' };
    if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
    let res: Response;
    try {
      res = await fetch(`${apiBase(cfg.server)}/media/${encodeURIComponent(imageId)}?variant=${variant}`, {
        headers,
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch (err) {
      finish();
      if (signal?.aborted && !timedOut) throw new ApiError('ABORTED', 0, { cause: err });
      if (timedOut) throw new ApiError('TIMEOUT', 0, { cause: err });
      throw new ApiError('NETWORK_ERROR', 0, { cause: err });
    }
    if (!res.ok) {
      const apiErr = await toApiError(res);
      finish();
      if (res.status === 401) cfg.onUnauthorized?.();
      throw apiErr;
    }
    let blob: Blob;
    try {
      blob = await res.blob();
    } catch (err) {
      finish();
      throw new ApiError('NETWORK_ERROR', 0, { cause: err });
    }
    finish();
    return blob;
  }
}

/** 便捷：从 /api/me 结果里取用户。 */
export function userFromAuth(auth: AuthResponse): User {
  return auth.user;
}
