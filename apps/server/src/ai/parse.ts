import { isValidBasis, isValidFoodName } from '../lib/text.js';
import type { ResultType } from '../types.js';
import { AiError, type AiFoodResult, type FoodKind } from './types.js';

/**
 * 解析并白名单校验 AI 返回的 content（docs/API.md §8）：
 *  - 容忍 ```json 代码围栏与前后多余文字；
 *  - `{"error":"FOOD_NOT_RECOGNIZED"}` → FOOD_NOT_RECOGNIZED；
 *  - 其余非法 JSON / 缺字段 / 类型错误 / 越界 / 文字请求返回 nutrition_label → AI_INVALID_RESPONSE；
 *  - 未知字段忽略；food_name/basis 做 trim 后入库。
 */
export function parseAiContent(content: string, kind: FoodKind): AiFoodResult {
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new AiError('AI_INVALID_RESPONSE', 'empty content');
  }
  const jsonText = extractJsonCandidate(content);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new AiError('AI_INVALID_RESPONSE', 'content is not valid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AiError('AI_INVALID_RESPONSE', 'content is not a JSON object');
  }
  const obj = parsed as Record<string, unknown>;

  if (Object.prototype.hasOwnProperty.call(obj, 'error')) {
    if (obj.error === 'FOOD_NOT_RECOGNIZED') {
      throw new AiError('FOOD_NOT_RECOGNIZED');
    }
    throw new AiError('AI_INVALID_RESPONSE', 'unknown error shape');
  }

  const resultType = obj.result_type;
  if (resultType !== 'nutrition_label' && resultType !== 'ai_estimate') {
    throw new AiError('AI_INVALID_RESPONSE', 'bad result_type');
  }
  if (kind === 'text' && resultType !== 'ai_estimate') {
    throw new AiError('AI_INVALID_RESPONSE', 'text request must be ai_estimate');
  }

  const foodNameRaw = obj.food_name;
  if (typeof foodNameRaw !== 'string') {
    throw new AiError('AI_INVALID_RESPONSE', 'bad food_name');
  }
  const foodName = foodNameRaw.trim();
  if (!isValidFoodName(foodName)) {
    throw new AiError('AI_INVALID_RESPONSE', 'food_name out of whitelist');
  }

  // 白名单：整数 0–10000；0 大卡是合法估算（如白水/零卡饮品），必须仍落一条记录。
  const calories = obj.calories_kcal;
  if (typeof calories !== 'number' || !Number.isInteger(calories) || calories < 0 || calories > 10000) {
    throw new AiError('AI_INVALID_RESPONSE', 'bad calories_kcal');
  }

  const basisRaw = obj.basis;
  if (typeof basisRaw !== 'string') {
    throw new AiError('AI_INVALID_RESPONSE', 'bad basis');
  }
  const basis = basisRaw.trim();
  if (!isValidBasis(basis)) {
    throw new AiError('AI_INVALID_RESPONSE', 'basis out of whitelist');
  }

  return {
    food_name: foodName,
    calories_kcal: calories,
    basis,
    result_type: resultType as ResultType,
  };
}

/** 从模型文本中提取 JSON 文本：剥离围栏；失败时尝试截取首个 `{` 到末个 `}`。 */
export function extractJsonCandidate(raw: string): string {
  let text = raw.trim();
  const fence = /^```[A-Za-z0-9_-]*\s*\r?\n?([\s\S]*?)\r?\n?```\s*$/.exec(text);
  if (fence && fence[1] !== undefined) {
    text = fence[1].trim();
  }
  if (isJsonParsable(text)) return text;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return text.slice(start, end + 1);
  }
  return text;
}

function isJsonParsable(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
