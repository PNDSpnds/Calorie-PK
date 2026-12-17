/**
 * 客户端错误映射单元测试（对应提示词 §8.8 / §10.8 与 docs/API.md §1）。
 * 重点：固定文案表、按 code 的本地文案、流程覆盖（文字识别/配对限流/超时）、网络错误判定。
 */
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  ERROR_MESSAGES,
  errorCodeOf,
  errorText,
  isApiError,
  isErrorCode,
  isNetworkError,
} from './errors';

describe('固定文案表（ERROR_MESSAGES）', () => {
  it('每个错误码都有非空中文文案', () => {
    for (const [code, msg] of Object.entries(ERROR_MESSAGES)) {
      expect(msg, code).toBeTruthy();
      expect(msg.length, code).toBeGreaterThanOrEqual(2);
    }
  });

  it('与契约一致的逐字文案', () => {
    expect(ERROR_MESSAGES.INVALID_CREDENTIALS).toBe('用户名或密码不正确');
    expect(ERROR_MESSAGES.UNAUTHORIZED).toBe('登录已失效，请重新登录');
    expect(ERROR_MESSAGES.CODE_INVALID).toBe('连接码无效或已失效，请核对后再试');
    expect(ERROR_MESSAGES.CODE_SELF).toBe('不能和自己绑定');
    expect(ERROR_MESSAGES.ALREADY_PAIRED).toBe('你们已经是饭搭子了，无需重复配对');
    expect(ERROR_MESSAGES.NOT_PAIRED).toBe('当前没有配对');
    expect(ERROR_MESSAGES.IDEMPOTENCY_GONE).toBe('该记录已被删除，不会重新创建');
    expect(ERROR_MESSAGES.PAST_READ_ONLY).toBe('过去的记录只能查看，不能修改');
    expect(ERROR_MESSAGES.FUTURE_DATE).toBe('不能查看未来的日期');
    expect(ERROR_MESSAGES.BEFORE_PAIRING).toBe('配对前的日期没有共同 PK');
    expect(ERROR_MESSAGES.IMAGE_INVALID).toBe('这张图片无法识别，请重新拍摄');
    expect(ERROR_MESSAGES.RATE_LIMITED).toBe('操作太频繁，请稍后再试');
    expect(ERROR_MESSAGES.NETWORK_ERROR).toBe('网络开小差了，请稍后重试');
    expect(ERROR_MESSAGES.TIMEOUT).toBe('网络开小差了，请稍后重试');
    expect(ERROR_MESSAGES.FOOD_NOT_RECOGNIZED).toBe('没认出这是什么食物，换一张清晰的照片，或改用文字描述试试');
  });
});

describe('errorText：按流程覆盖文案', () => {
  it('文字流程 FOOD_NOT_RECOGNIZED → 文字专用文案', () => {
    expect(errorText(new ApiError('FOOD_NOT_RECOGNIZED', 422), 'text')).toBe('没估算出来，换个说法再试试');
    expect(errorText(new ApiError('FOOD_NOT_RECOGNIZED', 422))).toBe(ERROR_MESSAGES.FOOD_NOT_RECOGNIZED);
    expect(errorText(new ApiError('FOOD_NOT_RECOGNIZED', 422), 'photo')).toBe(ERROR_MESSAGES.FOOD_NOT_RECOGNIZED);
  });

  it('配对流程 RATE_LIMITED → 尝试次数过多', () => {
    expect(errorText(new ApiError('RATE_LIMITED', 429), 'pair')).toBe('尝试次数过多，请稍后再试');
    expect(errorText(new ApiError('RATE_LIMITED', 429), 'generic')).toBe(ERROR_MESSAGES.RATE_LIMITED);
  });

  it('照片/文字流程 TIMEOUT → 识别超时；通用流程 → 网络文案', () => {
    expect(errorText(new ApiError('TIMEOUT', 0), 'photo')).toBe(ERROR_MESSAGES.AI_TIMEOUT);
    expect(errorText(new ApiError('TIMEOUT', 0), 'text')).toBe(ERROR_MESSAGES.AI_TIMEOUT);
    expect(errorText(new ApiError('TIMEOUT', 0), 'generic')).toBe(ERROR_MESSAGES.NETWORK_ERROR);
    expect(errorText(new ApiError('NETWORK_ERROR', 0), 'text')).toBe(ERROR_MESSAGES.NETWORK_ERROR);
  });

  it('普通 Error / 未知值 → 通用失败文案（不透传底层 message）', () => {
    expect(errorText(new Error('ECONNRESET: socket hang up'))).toBe(ERROR_MESSAGES.UNKNOWN);
    expect(errorText('boom')).toBe(ERROR_MESSAGES.UNKNOWN);
    expect(errorText(null)).toBe(ERROR_MESSAGES.UNKNOWN);
    expect(errorText(undefined, 'text')).toBe(ERROR_MESSAGES.UNKNOWN);
  });

  it('每个已知错误码都映射到固定文案本身', () => {
    for (const code of Object.keys(ERROR_MESSAGES) as Array<keyof typeof ERROR_MESSAGES>) {
      expect(errorText(new ApiError(code, 400)), code).toBe(ERROR_MESSAGES[code]);
    }
  });
});

describe('ApiError 与判定辅助', () => {
  it('携带 code/status/requestId/retryAfterSeconds', () => {
    const err = new ApiError('RATE_LIMITED', 429, { requestId: 'req-1', retryAfterSeconds: 30 });
    expect(err.name).toBe('ApiError');
    expect(err.message).toBe(ERROR_MESSAGES.RATE_LIMITED);
    expect(err.code).toBe('RATE_LIMITED');
    expect(err.status).toBe(429);
    expect(err.requestId).toBe('req-1');
    expect(err.retryAfterSeconds).toBe(30);
  });

  it('isApiError / errorCodeOf', () => {
    const err = new ApiError('CODE_INVALID', 400);
    expect(isApiError(err)).toBe(true);
    expect(isApiError(new Error('x'))).toBe(false);
    expect(errorCodeOf(err)).toBe('CODE_INVALID');
    expect(errorCodeOf(new Error('x'))).toBe('UNKNOWN');
    expect(errorCodeOf({ code: 'NOT_FOUND' })).toBe('UNKNOWN'); // 非 ApiError 不认
  });

  it('isErrorCode 仅接受文案表内的 code', () => {
    expect(isErrorCode('NOT_FOUND')).toBe(true);
    expect(isErrorCode('FOOD_NOT_RECOGNIZED')).toBe(true);
    // 多饭搭子后已删除的旧错误码不再被接受（服务端 409 仍可能回旧码时按 UNKNOWN 兜底）
    expect(isErrorCode('PARTNER_ALREADY_PAIRED')).toBe(false);
    expect(isErrorCode('SOMETHING_ELSE')).toBe(false);
    expect(isErrorCode('toString')).toBe(false);
    expect(isErrorCode(42)).toBe(false);
    expect(isErrorCode(null)).toBe(false);
  });

  it('isNetworkError：NETWORK_ERROR / TIMEOUT 为真，其余为假', () => {
    expect(isNetworkError(new ApiError('NETWORK_ERROR', 0))).toBe(true);
    expect(isNetworkError(new ApiError('TIMEOUT', 0))).toBe(true);
    expect(isNetworkError(new ApiError('AI_TIMEOUT', 504))).toBe(false);
    expect(isNetworkError(new ApiError('INTERNAL_ERROR', 500))).toBe(false);
    expect(isNetworkError(new Error('network'))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});
