import type { PromptSet } from '../prompts.js';
import { parseAiContent } from './parse.js';
import {
  AiError,
  type AiFoodResult,
  type AiLogger,
  type AiProvider,
  type FoodKind,
  type PhotoAiInput,
  type TextAiInput,
} from './types.js';

/**
 * OpenAI 兼容的真实 AI 适配层（提示词 §9.3 / docs/API.md §8.3）。
 *
 * - 请求：POST {AI_BASE_URL}，Bearer 鉴权，chat/completions 结构；
 *   system = 提示词文件全文；user = 图片 data URL（照片）或 `用户描述：<原文>`（文字）。
 * - 超时：照片 / 文字各自的单次预算（AbortController），默认 45s / 30s。
 * - 重试：网络错误、超时、429、5xx、非法输出/校验失败最多重试 AI_MAX_RETRIES 次（默认 1）；
 *   401/403/400（配置类错误）不重试，直接映射 AI_UNAVAILABLE。
 * - `response_format: {type:"json_object"}` 为可选能力：若 400 且响应提示不支持，则去掉该字段再试一次。
 * - 不读取、不记录、不返回 AI 的 reasoning / 思考内容，只取 `choices[0].message.content`。
 * - 日志只记录元数据（kind/request_id/user_id/model/latency/outcome/attempts）。
 */

export interface OpenAiProviderOptions {
  baseUrl: string | null;
  apiKey: string | null;
  visionModel: string | null;
  textModel: string | null;
  photoTimeoutMs: number;
  textTimeoutMs: number;
  maxTokens: number;
  temperature: number;
  /** 合并进请求体的额外字段（AI_EXTRA_BODY_JSON）；不覆盖 model/messages/response_format。 */
  extraBody: Record<string, unknown>;
  maxRetries: number;
  responseFormat: 'json_object' | 'none';
  prompts: PromptSet;
  log?: AiLogger;
  fetchImpl?: typeof fetch;
  /** 测试可注入的退避等待（默认真实 setTimeout）。 */
  sleepImpl?: (ms: number) => Promise<void>;
}

const RETRY_BACKOFF_MS = 150;

/**
 * AI_BASE_URL 约定为 chat completions 的完整 URL（例：https://api.example.com/v1/chat/completions）。
 * 为兼容“只填 base”的写法：若 URL 路径不以 /chat/completions 结尾，则自动补全该后缀；
 * 已以 /chat/completions 结尾则原样使用。
 */
export function resolveChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortLike(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'AbortError' || error.name === 'TimeoutError' || /aborted|timeout/i.test(error.message);
}

function looksLikeResponseFormatRejection(responseText: string): boolean {
  const lower = responseText.toLowerCase();
  return (
    lower.includes('response_format') ||
    lower.includes('json_object') ||
    lower.includes('json object') ||
    lower.includes('response format')
  );
}

function buildPhotoUserContent(image: Buffer, mime: string): unknown[] {
  return [
    { type: 'text', text: '请识别这张图片里的食物与热量，并只输出约定的 JSON。' },
    { type: 'image_url', image_url: { url: `data:${mime};base64,${image.toString('base64')}` } },
  ];
}

export function createOpenAiProvider(options: OpenAiProviderOptions): AiProvider {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const sleep = options.sleepImpl ?? realSleep;

  function logCall(entry: {
    kind: FoodKind;
    requestId: string;
    userId: string;
    model: string;
    startedAt: number;
    outcome: string;
    attempts: number;
  }): void {
    if (!options.log) return;
    try {
      options.log({
        kind: entry.kind,
        requestId: entry.requestId,
        userId: entry.userId,
        model: entry.model,
        latencyMs: Date.now() - entry.startedAt,
        outcome: entry.outcome,
        attempts: entry.attempts,
      });
    } catch {
      // 日志失败不影响业务。
    }
  }

  async function attemptOnce(args: {
    kind: FoodKind;
    url: string;
    apiKey: string;
    model: string;
    systemPrompt: string;
    userContent: unknown;
    timeoutMs: number;
    useResponseFormat: boolean;
  }): Promise<AiFoodResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), args.timeoutMs);
    const requestBody: Record<string, unknown> = {
      temperature: options.temperature,
      stream: false,
      ...options.extraBody,
      model: args.model,
      messages: [
        { role: 'system', content: args.systemPrompt },
        { role: 'user', content: args.userContent },
      ],
      max_tokens: options.maxTokens,
    };
    if (args.useResponseFormat) {
      requestBody.response_format = { type: 'json_object' };
    }

    let response: Response;
    let responseText: string;
    try {
      response = await fetchImpl(args.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${args.apiKey}`,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
      responseText = await response.text();
    } catch (error) {
      if (controller.signal.aborted || isAbortLike(error)) {
        throw new AiError('AI_TIMEOUT', `AI 请求超时（${args.timeoutMs}ms）`, { retryable: true });
      }
      throw new AiError('AI_UNAVAILABLE', `AI 网络请求失败（${error instanceof Error ? error.name : 'unknown'}）`, {
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 200) {
      let payload: unknown;
      try {
        payload = JSON.parse(responseText);
      } catch {
        throw new AiError('AI_INVALID_RESPONSE', 'AI 响应体不是合法 JSON', { retryable: true });
      }
      // 只读 choices[0].message.content；绝不读取 reasoning / reasoning_content 等字段。
      const choices = (payload as { choices?: unknown })?.choices;
      const first = Array.isArray(choices) ? (choices[0] as { message?: { content?: unknown } } | undefined) : undefined;
      const content = first?.message?.content;
      if (typeof content !== 'string' || content.trim() === '') {
        throw new AiError('AI_INVALID_RESPONSE', 'AI 响应缺少 choices[0].message.content', { retryable: true });
      }
      // parseAiContent 抛出的 FOOD_NOT_RECOGNIZED 是有效语义结果（不重试）；
      // AI_INVALID_RESPONSE 视为校验失败，由外层按可重试处理。
      return parseAiContent(content, args.kind);
    }

    if (response.status === 400 && args.useResponseFormat && looksLikeResponseFormatRejection(responseText)) {
      throw new AiError('AI_UNAVAILABLE', '模型不支持 response_format=json_object', {
        downgradeResponseFormat: true,
      });
    }
    if (response.status === 429 || response.status >= 500) {
      throw new AiError('AI_UNAVAILABLE', `AI 服务返回 HTTP ${response.status}`, { retryable: true });
    }
    // 401/403/400 及其他 4xx：配置/请求错误，不重试。
    throw new AiError('AI_UNAVAILABLE', `AI 服务返回 HTTP ${response.status}（配置类错误，不重试）`, {
      retryable: false,
    });
  }

  async function run(
    kind: FoodKind,
    input: PhotoAiInput | TextAiInput,
    systemPrompt: string,
    userContent: unknown,
    model: string | null,
    timeoutMs: number,
  ): Promise<AiFoodResult> {
    const startedAt = Date.now();
    const modelName = model ?? '(unconfigured)';
    if (!options.baseUrl || !options.apiKey || !model) {
      logCall({ kind, requestId: input.requestId, userId: input.userId, model: modelName, startedAt, outcome: 'AI_UNAVAILABLE', attempts: 0 });
      throw new AiError('AI_UNAVAILABLE', 'AI 未配置完整（AI_BASE_URL / AI_API_KEY / 模型）', { retryable: false });
    }

    const maxRetries = Math.max(0, options.maxRetries);
    const url = resolveChatCompletionsUrl(options.baseUrl);
    let retriesUsed = 0;
    let attempts = 0;
    let useResponseFormat = options.responseFormat === 'json_object';
    let lastError: AiError = new AiError('AI_UNAVAILABLE', 'AI 调用失败', { retryable: false });

    for (;;) {
      attempts += 1;
      try {
        const result = await attemptOnce({
          kind,
          url,
          apiKey: options.apiKey,
          model,
          systemPrompt,
          userContent,
          timeoutMs,
          useResponseFormat,
        });
        logCall({ kind, requestId: input.requestId, userId: input.userId, model: modelName, startedAt, outcome: 'ok', attempts });
        return result;
      } catch (raw) {
        const error = raw instanceof AiError ? raw : new AiError('AI_UNAVAILABLE', 'AI 调用出现未知错误', { retryable: true });
        lastError = error;

        // 可选能力降级：response_format 不被支持时去掉后重试（不消耗普通重试次数）。
        if (error.downgradeResponseFormat && useResponseFormat) {
          useResponseFormat = false;
          continue;
        }

        // 有效语义结果（识别为非食物）不重试；其余非法输出/校验失败按可重试处理。
        const retryable =
          error.code === 'AI_INVALID_RESPONSE' || error.code === 'AI_TIMEOUT'
            ? true
            : error.code === 'AI_UNAVAILABLE'
              ? error.retryable
              : false;
        if (!retryable || retriesUsed >= maxRetries) {
          break;
        }
        retriesUsed += 1;
        try {
          await sleep(RETRY_BACKOFF_MS * retriesUsed);
        } catch {
          // 忽略退避等待异常。
        }
      }
    }

    logCall({
      kind,
      requestId: input.requestId,
      userId: input.userId,
      model: modelName,
      startedAt,
      outcome: lastError.code,
      attempts,
    });
    throw lastError;
  }

  return {
    estimatePhoto(input: PhotoAiInput): Promise<AiFoodResult> {
      return run('photo', input, options.prompts.photo, buildPhotoUserContent(input.image, input.mime), options.visionModel, options.photoTimeoutMs);
    },
    estimateText(input: TextAiInput): Promise<AiFoodResult> {
      return run('text', input, options.prompts.text, `用户描述：${input.text}`, options.textModel, options.textTimeoutMs);
    },
  };
}
