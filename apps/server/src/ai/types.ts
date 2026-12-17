import type { ResultType } from '../types.js';

export type AiErrorCode = 'FOOD_NOT_RECOGNIZED' | 'AI_TIMEOUT' | 'AI_UNAVAILABLE' | 'AI_INVALID_RESPONSE';

/** AI 适配层的领域错误；由业务层映射为 API 错误码（422/504/503/502）。 */
export interface AiErrorOptions {
  /** 真实 provider 是否可重试（网络/超时/429/5xx/非法输出）。 */
  retryable?: boolean;
  /** 模型不支持 response_format=json_object，应降级后重试一次。 */
  downgradeResponseFormat?: boolean;
}

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly retryable: boolean;
  readonly downgradeResponseFormat: boolean;

  constructor(code: AiErrorCode, message?: string, options: AiErrorOptions = {}) {
    super(message ?? code);
    this.name = 'AiError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.downgradeResponseFormat = options.downgradeResponseFormat ?? false;
  }
}

/** 经过白名单校验后的 AI 识别结果。 */
export interface AiFoodResult {
  food_name: string;
  calories_kcal: number;
  basis: string;
  result_type: ResultType;
}

export type FoodKind = 'photo' | 'text';

export interface PhotoAiInput {
  /** 工作图（JPEG，已旋转/缩放），不是用户原图。 */
  image: Buffer;
  mime: string;
  filename: string | null;
  /** X-Mock-Scenario 头；真实 provider 忽略。 */
  scenario: string | null;
  requestId: string;
  userId: string;
}

export interface TextAiInput {
  text: string;
  /** X-Mock-Scenario 头；真实 provider 忽略。 */
  scenario: string | null;
  requestId: string;
  userId: string;
}

export interface AiProvider {
  estimatePhoto(input: PhotoAiInput): Promise<AiFoodResult>;
  estimateText(input: TextAiInput): Promise<AiFoodResult>;
}

/** AI 调用日志：只含元数据，不含 key / 提示词 / 图片字节 / 用户文本。 */
export interface AiLogEntry {
  kind: FoodKind;
  requestId: string;
  userId: string;
  model: string;
  latencyMs: number;
  outcome: string;
  attempts: number;
}

export type AiLogger = (entry: AiLogEntry) => void;
