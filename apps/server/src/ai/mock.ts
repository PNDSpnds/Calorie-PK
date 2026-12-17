import { normalizeWhitespace } from '../lib/text.js';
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
 * 内置 Mock AI（AI_MOCK=1；默认在 development/test 生效，production 禁止）。
 *
 * 触发优先级（docs/API.md §8.6）：
 *   1. X-Mock-Scenario 头（仅 Mock 生效）：estimate | label | not_food | timeout | invalid_json | missing_field | unavailable
 *   2. 照片：上传文件名（小写）包含 label / nofood / timeout / invalid-json / no-field / unavailable
 *   3. 文字：内容规则（见下）
 * 照片默认 → 一碗牛肉面 520 ai_estimate；文件名含 label → 薯片 520 nutrition_label。
 * 文字永不返回 nutrition_label（返回了视为 AI_INVALID_RESPONSE）。
 * `timeout` 场景直接走超时错误路径（504 AI_TIMEOUT），不真的等待 AI_TIMEOUT_MS。
 */

export interface MockAiOptions {
  photoTimeoutMs: number;
  textTimeoutMs: number;
  log?: AiLogger;
}

type Scenario =
  | 'estimate'
  | 'label'
  | 'not_food'
  | 'timeout'
  | 'invalid_json'
  | 'missing_field'
  | 'unavailable';

const SCENARIOS: readonly Scenario[] = [
  'estimate',
  'label',
  'not_food',
  'timeout',
  'invalid_json',
  'missing_field',
  'unavailable',
];

const SCENARIO_ALIASES: Record<string, Scenario> = {
  estimate: 'estimate',
  label: 'label',
  not_food: 'not_food',
  'not-food': 'not_food',
  notfood: 'not_food',
  timeout: 'timeout',
  invalid_json: 'invalid_json',
  'invalid-json': 'invalid_json',
  invalidjson: 'invalid_json',
  missing_field: 'missing_field',
  'missing-field': 'missing_field',
  missingfield: 'missing_field',
  unavailable: 'unavailable',
};

function normalizeScenario(raw: string | null | undefined): Scenario | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  if (key === '') return null;
  return SCENARIO_ALIASES[key] ?? null;
}

/** 照片文件名规则（小写包含）。顺序有意义：label 优先。 */
function scenarioFromFilename(filename: string | null): Scenario | null {
  if (typeof filename !== 'string' || filename === '') return null;
  const lower = filename.toLowerCase();
  if (lower.includes('label')) return 'label';
  if (lower.includes('nofood')) return 'not_food';
  if (lower.includes('timeout')) return 'timeout';
  if (lower.includes('invalid-json')) return 'invalid_json';
  if (lower.includes('no-field')) return 'missing_field';
  if (lower.includes('unavailable')) return 'unavailable';
  return null;
}

/* ------------------------------ 固定 fixture ------------------------------ */

interface Fixture {
  food_name: string;
  calories_kcal: number;
  result_type: 'ai_estimate' | 'nutrition_label';
  basis: string;
}

const PHOTO_DEFAULT: Fixture = {
  food_name: '一碗牛肉面',
  calories_kcal: 520,
  result_type: 'ai_estimate',
  basis: 'Mock 估算：一碗牛肉面（约 400 克）按常见做法约 520 大卡（AI_MOCK=1，仅供联调与测试）。',
};

const PHOTO_LABEL: Fixture = {
  food_name: '薯片',
  calories_kcal: 520,
  result_type: 'nutrition_label',
  basis: 'Mock 读取：包装营养成分表标注每 100 克 520 大卡，本份按 100 克计（AI_MOCK=1，仅供联调与测试）。',
};

/* ------------------------------ 文字内容规则 ------------------------------ */

const NOT_FOOD_PHRASES = ['非食物', '不是食物', '不是吃的', '不是食品', 'not food', 'notfood', 'hello'];
// 过于模糊的描述（提示词 B.2 例 3：“午饭”“随便吃点”）。
const NOT_FOOD_VAGUE = ['不知道', '随便', '猜', '午饭', '晚饭', '早餐', '夜宵'];
const ZERO_CALORIE_RE =
  /(零卡|0\s*卡|零度|零糖|无糖|白开水|矿泉水|纯净水|苏打水|气泡水|温水|热水|冰水|喝水|一杯水|一瓶水|一口水)/;

/** 剥离 `<>` 与控制字符，压缩空白；空则回退默认名。 */
function sanitizeFoodName(raw: string, fallback = '文字记录'): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[<>]/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned === '') return fallback;
  const chars = Array.from(cleaned);
  return chars.length > 60 ? chars.slice(0, 60).join('').trim() : cleaned;
}

interface TextRuleResult {
  food_name: string;
  calories_kcal: number;
  basis: string;
}

function ruleText(text: string): { notFood: true } | { notFood: false; result: TextRuleResult } {
  const normalized = normalizeWhitespace(text);
  const lower = normalized.toLowerCase();
  const compact = normalized.replace(/\s+/g, '');

  // 1) 明确的非食物输入。
  if (NOT_FOOD_PHRASES.some((phrase) => lower.includes(phrase))) return { notFood: true };

  // 2) 具体食物关键词（先于“水/零卡”判断，避免“水煮…”等误判）。
  if (normalized.includes('牛肉面')) {
    return { notFood: false, result: { food_name: sanitizeFoodName(normalized), calories_kcal: 520, basis: 'Mock 估算：按常见一碗牛肉面约 520 大卡（AI_MOCK=1，仅供联调与测试）。' } };
  }
  if (normalized.includes('鸡蛋') && normalized.includes('牛奶')) {
    return { notFood: false, result: { food_name: '鸡蛋配牛奶', calories_kcal: 280, basis: 'Mock 估算：鸡蛋约 70 大卡 + 牛奶约 210 大卡，合计约 280 大卡（AI_MOCK=1，仅供联调与测试）。' } };
  }
  if (normalized.includes('薯片')) {
    return { notFood: false, result: { food_name: sanitizeFoodName(normalized), calories_kcal: 368, basis: 'Mock 估算：一包薯片约 368 大卡（AI_MOCK=1，仅供联调与测试）。' } };
  }
  if (normalized.includes('沙拉')) {
    return { notFood: false, result: { food_name: sanitizeFoodName(normalized), calories_kcal: 180, basis: 'Mock 估算：一份蔬菜沙拉约 180 大卡（AI_MOCK=1，仅供联调与测试）。' } };
  }
  if (normalized.includes('饺子')) {
    return { notFood: false, result: { food_name: sanitizeFoodName(normalized), calories_kcal: 300, basis: 'Mock 估算：一份饺子约 300 大卡（AI_MOCK=1，仅供联调与测试）。' } };
  }

  // 3) 水 / 零卡饮品：0 大卡但仍落一条记录（单个“水”字也算；先于极短判定）。
  if (ZERO_CALORIE_RE.test(normalized) || compact === '水') {
    return { notFood: false, result: { food_name: sanitizeFoodName(normalized), calories_kcal: 0, basis: 'Mock 估算：白水/零卡饮品按 0 大卡记录（AI_MOCK=1，仅供联调与测试）。' } };
  }

  // 4) 极短 / 过于模糊：无法判断为食物。
  if (Array.from(compact).length < 2) return { notFood: true };
  if (NOT_FOOD_VAGUE.some((phrase) => normalized.includes(phrase))) return { notFood: true };

  // 5) 其余：按常见一人份 350 大卡估算。
  return {
    notFood: false,
    result: {
      food_name: sanitizeFoodName(normalized),
      calories_kcal: 350,
      basis: 'Mock 估算：按常见一人份约 350 大卡估算（AI_MOCK=1，仅供联调与测试）。',
    },
  };
}

/* ------------------------------ 内容构造 ------------------------------ */

function fixtureContent(fixture: Fixture): string {
  return JSON.stringify({
    result_type: fixture.result_type,
    food_name: fixture.food_name,
    calories_kcal: fixture.calories_kcal,
    basis: fixture.basis,
  });
}

function textContent(result: TextRuleResult): string {
  return JSON.stringify({
    result_type: 'ai_estimate',
    food_name: result.food_name,
    calories_kcal: result.calories_kcal,
    basis: result.basis,
  });
}

function errorContent(scenario: 'not_food' | 'invalid_json' | 'missing_field'): string {
  switch (scenario) {
    case 'not_food':
      return JSON.stringify({ error: 'FOOD_NOT_RECOGNIZED', message: '画面里没有可识别的食物' });
    case 'invalid_json':
      return '这不是 JSON（Mock 模拟模型输出非法内容）';
    case 'missing_field':
      return JSON.stringify({ result_type: 'ai_estimate', food_name: '测试食物', basis: '缺少 calories_kcal 字段（Mock）' });
  }
}

/** 把 Mock 的原始文本交给统一的解析/白名单层：保证 Mock 与真实 provider 走同一套校验。 */
function finalize(kind: FoodKind, rawContent: string): AiFoodResult {
  return parseAiContent(rawContent, kind);
}

export function createMockAiProvider(options: MockAiOptions): AiProvider {
  const { log } = options;

  function logCall(kind: FoodKind, input: { requestId: string; userId: string }, startedAt: number, outcome: string): void {
    if (!log) return;
    try {
      log({
        kind,
        requestId: input.requestId,
        userId: input.userId,
        model: 'mock',
        latencyMs: Date.now() - startedAt,
        outcome,
        attempts: 1,
      });
    } catch {
      // 日志失败不影响业务。
    }
  }

  function scenarioError(scenario: Scenario, kind: FoodKind, input: { requestId: string; userId: string }, startedAt: number): never {
    switch (scenario) {
      case 'timeout':
        logCall(kind, input, startedAt, 'AI_TIMEOUT');
        throw new AiError('AI_TIMEOUT', 'Mock 模拟超时');
      case 'unavailable':
        logCall(kind, input, startedAt, 'AI_UNAVAILABLE');
        throw new AiError('AI_UNAVAILABLE', 'Mock 模拟 AI 服务不可用');
      case 'not_food':
      case 'invalid_json':
      case 'missing_field':
        throw new AiError('AI_UNAVAILABLE', 'unreachable');
      default:
        throw new AiError('AI_UNAVAILABLE', 'unreachable');
    }
  }

  function estimatePhoto(input: PhotoAiInput): Promise<AiFoodResult> {
    const startedAt = Date.now();
    try {
      const scenario = normalizeScenario(input.scenario) ?? scenarioFromFilename(input.filename) ?? 'estimate';
      if (scenario === 'timeout' || scenario === 'unavailable') {
        scenarioError(scenario, 'photo', input, startedAt);
      }
      let content: string;
      switch (scenario) {
        case 'label':
          content = fixtureContent(PHOTO_LABEL);
          break;
        case 'not_food':
        case 'invalid_json':
        case 'missing_field':
          content = errorContent(scenario);
          break;
        default:
          content = fixtureContent(PHOTO_DEFAULT);
          break;
      }
      const result = finalize('photo', content);
      logCall('photo', input, startedAt, 'ok');
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof AiError) {
        if (error.code !== 'AI_TIMEOUT' && error.code !== 'AI_UNAVAILABLE') {
          logCall('photo', input, startedAt, error.code);
        }
        return Promise.reject(error);
      }
      logCall('photo', input, startedAt, 'AI_UNAVAILABLE');
      return Promise.reject(new AiError('AI_UNAVAILABLE', 'Mock 出现未知错误'));
    }
  }

  function estimateText(input: TextAiInput): Promise<AiFoodResult> {
    const startedAt = Date.now();
    try {
      const headerScenario = normalizeScenario(input.scenario);
      // 文字的 estimate/label 场景忽略，按内容规则；错误类场景生效。
      const scenario: Scenario | null =
        headerScenario && headerScenario !== 'estimate' && headerScenario !== 'label' ? headerScenario : null;
      if (scenario === 'timeout' || scenario === 'unavailable') {
        scenarioError(scenario, 'text', input, startedAt);
      }
      let content: string;
      if (scenario === 'not_food' || scenario === 'invalid_json' || scenario === 'missing_field') {
        content = errorContent(scenario);
      } else {
        const ruled = ruleText(input.text);
        content = ruled.notFood ? errorContent('not_food') : textContent(ruled.result);
      }
      const result = finalize('text', content);
      logCall('text', input, startedAt, 'ok');
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof AiError) {
        if (error.code !== 'AI_TIMEOUT' && error.code !== 'AI_UNAVAILABLE') {
          logCall('text', input, startedAt, error.code);
        }
        return Promise.reject(error);
      }
      logCall('text', input, startedAt, 'AI_UNAVAILABLE');
      return Promise.reject(new AiError('AI_UNAVAILABLE', 'Mock 出现未知错误'));
    }
  }

  return { estimatePhoto, estimateText };
}
