/**
 * 统一错误模型（提示词 §8.8 / docs/API.md §1）。
 * 错误响应体固定为：{ error: { code, message }, request_id }，request_id 同时写入响应头 X-Request-Id。
 * 客户端按 code 展示本地固定文案；服务端 message 使用下表的固定中文文案。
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
  | 'INTERNAL_ERROR';

export interface ErrorDefinition {
  status: number;
  message: string;
}

/** 错误码 → HTTP 状态 + 固定用户文案（与 docs/API.md §1 逐字一致）。 */
export const ERROR_DEFINITIONS: Record<ErrorCode, ErrorDefinition> = {
  VALIDATION_ERROR: { status: 400, message: '请检查填写内容' },
  USERNAME_TAKEN: { status: 409, message: '这个用户名已被使用，换一个试试' },
  INVALID_CREDENTIALS: { status: 401, message: '用户名或密码不正确' },
  UNAUTHORIZED: { status: 401, message: '登录已失效，请重新登录' },
  ONBOARDING_REQUIRED: { status: 403, message: '请先完成基础资料' },
  ONBOARDING_ALREADY_DONE: { status: 409, message: '基础资料已完成' },
  NOT_FOUND: { status: 404, message: '内容不存在或已删除' },
  PAST_READ_ONLY: { status: 409, message: '过去的记录只能查看，不能修改' },
  FUTURE_DATE: { status: 400, message: '不能查看未来的日期' },
  BEFORE_PAIRING: { status: 400, message: '配对前的日期没有共同 PK' },
  ALREADY_PAIRED: { status: 409, message: '你们已经是饭搭子了，无需重复配对' },
  NOT_PAIRED: { status: 409, message: '当前没有配对' },
  CODE_INVALID: { status: 400, message: '连接码无效或已失效，请核对后再试' },
  CODE_SELF: { status: 400, message: '不能和自己绑定' },
  IDEMPOTENCY_CONFLICT: { status: 409, message: '重复提交的内容不一致或仍在处理中，请稍后重试' },
  IDEMPOTENCY_GONE: { status: 404, message: '该记录已被删除，不会重新创建' },
  IMAGE_INVALID: { status: 400, message: '这张图片无法识别，请重新拍摄' },
  IMAGE_TOO_LARGE: { status: 413, message: '图片太大了，请重新拍摄' },
  AI_TIMEOUT: { status: 504, message: '识别超时了，请重试' },
  AI_UNAVAILABLE: { status: 503, message: '识别服务暂时不可用，请稍后重试' },
  AI_INVALID_RESPONSE: { status: 502, message: '识别结果异常，请重试' },
  FOOD_NOT_RECOGNIZED: { status: 422, message: '没认出这是什么食物，换一张清晰的照片，或改用文字描述试试' },
  RATE_LIMITED: { status: 429, message: '操作太频繁，请稍后再试' },
  INTERNAL_ERROR: { status: 500, message: '出了点小问题，请稍后再试' },
};

export interface AppErrorOptions {
  /** 覆盖默认文案（默认使用错误码表固定文案；RATE_LIMITED 等场景保持固定文案）。 */
  message?: string;
  /** 额外响应头（如 Retry-After）。 */
  headers?: Record<string, string>;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly headers: Record<string, string>;

  constructor(code: ErrorCode, options: AppErrorOptions = {}) {
    const def = ERROR_DEFINITIONS[code];
    super(options.message ?? def.message);
    this.name = 'AppError';
    this.code = code;
    this.status = def.status;
    this.headers = options.headers ?? {};
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** 便捷构造：VALIDATION_ERROR。 */
export function validationError(): AppError {
  return new AppError('VALIDATION_ERROR');
}

/** 便捷构造：带 Retry-After 的 RATE_LIMITED（固定文案）。 */
export function rateLimitedError(retryAfterSeconds: number): AppError {
  const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
  return new AppError('RATE_LIMITED', { headers: { 'Retry-After': String(seconds) } });
}
