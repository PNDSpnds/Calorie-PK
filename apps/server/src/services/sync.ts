import type { AppContext } from '../context.js';
import type { SyncResponseDto, UserRow } from '../types.js';
import { getMe } from './accounts.js';
import { listFoods } from './foods.js';
import { getWeightGoal, listWeights } from './weights.js';

/** /api/sync 的体重条数上限：与 GET /api/weights 的 limit 上限一致（365）。 */
const SYNC_WEIGHTS_LIMIT = 365;

/**
 * GET /api/sync?date=：一次返回当前用户自己的「首页 / 我的 / 体重」所需数据（本地缓存 + 后台刷新用）。
 *  - date 规则与 GET /api/foods 完全一致：缺省今天；非法 VALIDATION_ERROR；未来 FUTURE_DATE；
 *    read_only = date < today；foods/total_calories/food_count/has_records 是该日数据；
 *  - user/onboarding_required 复用 getMe；weight_goal 复用 getWeightGoal（auth.user）；
 *  - weights 复用 listWeights(limit=365, before=undefined)：date DESC，weights_has_more 取其 has_more；
 *  - 只返回调用方自己的数据，不含任何饭搭子/房间/对方信息（对方数据走 GET /api/pk）。
 */
export function getSyncView(ctx: AppContext, user: UserRow, dateRaw: unknown): SyncResponseDto {
  // 先校验 date 并取当日食物（非法/未来日期在此抛错，不产生多余查询）。
  const foodsView = listFoods(ctx, user.id, dateRaw);
  const me = getMe(ctx, user.id);
  const weightGoal = getWeightGoal(ctx, user);
  // listWeights 的第 3 参是原始 query 值（parseLimitQuery 只接受字符串），这里固定传 '365'（上限）。
  const weightsView = listWeights(ctx, user.id, String(SYNC_WEIGHTS_LIMIT), undefined);

  return {
    today: foodsView.today,
    date: foodsView.date,
    read_only: foodsView.read_only,
    user: me.user,
    onboarding_required: me.onboarding_required,
    weight_goal: weightGoal,
    weights: weightsView.weights,
    weights_has_more: weightsView.has_more,
    foods: foodsView.foods,
    total_calories: foodsView.total_calories,
    food_count: foodsView.food_count,
    has_records: foodsView.has_records,
  };
}
