/**
 * 客户端错误与固定文案（docs/API.md §1、提示词 §8.8 / §10.8）。
 * 原则：服务端 message 不直接展示；按 code 用本地固定文案；未知 code 用通用失败文案。
 */

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'USERNAME_TAKEN'
  | 'INVALID_CREDENTIALS'
  | 'UNAUTHORIZED'
  | 'ONBOARDING_REQUIRED'
  | 'ONBOARDING_ALREADY_DONE'
  | 'NOT_FOUND'
  | 'PAST_READ_ONLY'
  | 'FUTURE_DATE'
  | 'BEFORE_PAIRING'
  | 'ALREADY_PAIRED'
  | 'NOT_PAIRED'
  | 'CODE_INVALID'
  | 'CODE_SELF'
  | 'IDEMPOTENCY_CONFLICT'
  | 'IDEMPOTENCY_GONE'
  | 'IMAGE_INVALID'
  | 'IMAGE_TOO_LARGE'
  | 'AI_TIMEOUT'
  | 'AI_UNAVAILABLE'
  | 'AI_INVALID_RESPONSE'
  | 'FOOD_NOT_RECOGNIZED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'UNKNOWN';

/** 固定文案表（docs/API.md §1）。 */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION_ERROR: '请检查填写内容',
  USERNAME_TAKEN: '这个用户名已被使用，换一个试试',
  INVALID_CREDENTIALS: '用户名或密码不正确',
  UNAUTHORIZED: '登录已失效，请重新登录',
  ONBOARDING_REQUIRED: '请先完成基础资料',
  ONBOARDING_ALREADY_DONE: '基础资料已完成',
  NOT_FOUND: '内容不存在或已删除',
  PAST_READ_ONLY: '过去的记录只能查看，不能修改',
  FUTURE_DATE: '不能查看未来的日期',
  BEFORE_PAIRING: '配对前的日期没有共同 PK',
  ALREADY_PAIRED: '你们已经是饭搭子了，无需重复配对',
  NOT_PAIRED: '当前没有配对',
  CODE_INVALID: '连接码无效或已失效，请核对后再试',
  CODE_SELF: '不能和自己绑定',
  IDEMPOTENCY_CONFLICT: '重复提交的内容不一致或仍在处理中，请稍后重试',
  IDEMPOTENCY_GONE: '该记录已被删除，不会重新创建',
  IMAGE_INVALID: '这张图片无法识别，请重新拍摄',
  IMAGE_TOO_LARGE: '图片太大了，请重新拍摄',
  AI_TIMEOUT: '识别超时了，请重试',
  AI_UNAVAILABLE: '识别服务暂时不可用，请稍后重试',
  AI_INVALID_RESPONSE: '识别结果异常，请重试',
  FOOD_NOT_RECOGNIZED: '没认出这是什么食物，换一张清晰的照片，或改用文字描述试试',
  RATE_LIMITED: '操作太频繁，请稍后再试',
  INTERNAL_ERROR: '出了点小问题，请稍后再试',
  NETWORK_ERROR: '网络开小差了，请稍后重试',
  TIMEOUT: '网络开小差了，请稍后重试',
  ABORTED: '已取消',
  UNKNOWN: '出了点小问题，请稍后再试',
};

export type FlowKind = 'generic' | 'photo' | 'text' | 'pair' | 'weight';

/** 文本流程对 FOOD_NOT_RECOGNIZED 的覆盖文案。 */
const TEXT_NOT_RECOGNIZED = '没估算出来，换个说法再试试';
/** 配对流程的限流文案（§10.5：尝试次数过多）。 */
const PAIR_RATE_LIMITED = '尝试次数过多，请稍后再试';

export function isErrorCode(v: unknown): v is ErrorCode {
  // 用 hasOwn 而不是 `in`：避免 "toString"/"constructor" 等原型链属性被误判为合法错误码
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, v);
}

export class ApiError extends Error {
  code: ErrorCode;
  status: number;
  requestId?: string;
  retryAfterSeconds?: number;

  constructor(code: ErrorCode, status = 0, opts: { requestId?: string; retryAfterSeconds?: number; cause?: unknown } = {}) {
    super(ERROR_MESSAGES[code] ?? ERROR_MESSAGES.UNKNOWN);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = opts.requestId;
    this.retryAfterSeconds = opts.retryAfterSeconds;
    if (opts.cause !== undefined) (this as { cause?: unknown }).cause = opts.cause;
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError;
}

export function errorCodeOf(err: unknown): ErrorCode {
  if (err instanceof ApiError) return err.code;
  return 'UNKNOWN';
}

/**
 * 把任意错误转成用户可见文案。
 * flow 用于覆盖个别场景（文字识别、配对限流）。
 */
export function errorText(err: unknown, flow: FlowKind = 'generic'): string {
  const code = errorCodeOf(err);
  if (code === 'FOOD_NOT_RECOGNIZED' && flow === 'text') return TEXT_NOT_RECOGNIZED;
  if (code === 'RATE_LIMITED' && flow === 'pair') return PAIR_RATE_LIMITED;
  if (code === 'TIMEOUT' && (flow === 'photo' || flow === 'text')) return ERROR_MESSAGES.AI_TIMEOUT;
  return ERROR_MESSAGES[code] ?? ERROR_MESSAGES.UNKNOWN;
}

/** 是否属于“网络层”错误（可重试、保留 pending）。 */
export function isNetworkError(err: unknown): boolean {
  const code = errorCodeOf(err);
  return code === 'NETWORK_ERROR' || code === 'TIMEOUT';
}
