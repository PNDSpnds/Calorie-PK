import { isAiConfigured, resolveModels, type AppConfig } from '../config.js';
import type { PromptSet } from '../prompts.js';
import { createMockAiProvider } from './mock.js';
import { createOpenAiProvider } from './openai.js';
import { AiError, type AiLogger, type AiProvider } from './types.js';

export interface AiFactoryOptions {
  config: AppConfig;
  prompts: PromptSet;
  log?: AiLogger;
  /** 测试注入的 fetch 实现（仅真实 provider 使用）。 */
  fetchImpl?: typeof fetch;
  /** 测试注入的退避等待。 */
  sleepImpl?: (ms: number) => Promise<void>;
}

/**
 * 依据配置创建 AI provider：
 * - AI_MOCK=1 → 内置 Mock（绝不发起外部网络请求；生产环境已在配置校验阶段拒绝）；
 * - AI_MOCK=0 且配置完整 → OpenAI 兼容适配层；
 * - AI_MOCK=0 但配置不完整（仅非 production 可启动）→ 所有 AI 调用统一 503 AI_UNAVAILABLE（health 显示 unconfigured）。
 */
export function createAiProvider(options: AiFactoryOptions): AiProvider {
  const { config, prompts, log } = options;
  if (config.aiMock) {
    return createMockAiProvider({
      photoTimeoutMs: config.aiTimeoutMs,
      textTimeoutMs: config.aiTextTimeoutMs,
      log,
    });
  }

  if (!isAiConfigured(config)) {
    const unavailable = (kind: 'photo' | 'text', input: { requestId: string; userId: string }): Promise<never> => {
      try {
        log?.({
          kind,
          requestId: input.requestId,
          userId: input.userId,
          model: '(unconfigured)',
          latencyMs: 0,
          outcome: 'AI_UNAVAILABLE',
          attempts: 0,
        });
      } catch {
        // 日志失败不影响业务。
      }
      return Promise.reject(new AiError('AI_UNAVAILABLE', 'AI 未配置完整', { retryable: false }));
    };
    return {
      estimatePhoto: (input) => unavailable('photo', input),
      estimateText: (input) => unavailable('text', input),
    };
  }

  const { visionModel, textModel } = resolveModels(config);
  return createOpenAiProvider({
    baseUrl: config.aiBaseUrl,
    apiKey: config.aiApiKey,
    visionModel,
    textModel,
    photoTimeoutMs: config.aiTimeoutMs,
    textTimeoutMs: config.aiTextTimeoutMs,
    maxTokens: config.aiMaxTokens,
    temperature: config.aiTemperature,
    extraBody: config.aiExtraBody,
    maxRetries: config.aiMaxRetries,
    responseFormat: config.aiJsonMode ? 'json_object' : 'none',
    prompts,
    log,
    fetchImpl: options.fetchImpl,
    sleepImpl: options.sleepImpl,
  });
}
