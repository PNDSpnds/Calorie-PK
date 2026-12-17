import type { AvatarKey } from './lib/crypto.js';
import type {
  FoodDto,
  FoodRow,
  RoomFoodDto,
  RoomUserDto,
  SourceLabel,
  UserPublic,
  UserRow,
  WeightEntryDto,
  WeightRow,
} from './types.js';

/** source_label 派生规则（API.md §2）：手动修正 > 营养表 > AI 估算。 */
export function sourceLabelOf(row: Pick<FoodRow, 'edited_by_user' | 'result_type'>): SourceLabel {
  if (row.edited_by_user) return '手动修正';
  return row.result_type === 'nutrition_label' ? '营养表' : 'AI 估算';
}

export function toUserPublic(row: UserRow): UserPublic {
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname,
    avatar_key: row.avatar_key as AvatarKey,
    height_cm: row.height_cm ?? null,
    onboarding_completed: row.onboarding_completed_at !== null,
    created_at: row.created_at,
  };
}

export function toWeightEntry(row: WeightRow): WeightEntryDto {
  return {
    id: row.id,
    date: row.date,
    weight_kg: row.weight_kg,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function toFoodDto(row: FoodRow): FoodDto {
  return {
    id: row.id,
    date: row.date,
    food_name: row.food_name,
    calories_kcal: row.calories_kcal,
    source_label: sourceLabelOf(row),
    result_type: row.result_type,
    basis: row.basis,
    raw_text: row.raw_text ?? null,
    image_id: row.image_id ?? null,
    edited_by_user: row.edited_by_user !== 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** 房间里的食物卡片：不含 basis/raw_text/date/user_id（隐私最小化，API.md §2/§3.5）。 */
export function toRoomFoodDto(row: FoodRow): RoomFoodDto {
  return {
    id: row.id,
    food_name: row.food_name,
    calories_kcal: row.calories_kcal,
    image_id: row.image_id ?? null,
    source_label: sourceLabelOf(row),
    edited_by_user: row.edited_by_user !== 0,
    created_at: row.created_at,
  };
}

export function buildRoomUser(
  user: Pick<UserRow, 'nickname' | 'avatar_key'>,
  foods: FoodRow[],
): RoomUserDto {
  const total = foods.reduce((sum, food) => sum + food.calories_kcal, 0);
  return {
    nickname: user.nickname,
    avatar_key: user.avatar_key as AvatarKey,
    total_calories: total,
    food_count: foods.length,
    has_records: foods.length > 0,
    foods: foods.map(toRoomFoodDto),
  };
}
