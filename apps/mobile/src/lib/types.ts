/**
 * 移动端 API 类型 — 与 docs/API.md 保持一致（snake_case 字段直接来自服务端）。
 */
import type { AvatarKey } from '@reliang-pk/shared';

export type { AvatarKey };

export interface User {
  id: string;
  username: string;
  nickname: string;
  avatar_key: AvatarKey;
  height_cm: number | null;
  onboarding_completed: boolean;
  created_at: string;
}

export type SourceLabel = '营养表' | 'AI 估算' | '手动修正';
export type ResultType = 'nutrition_label' | 'ai_estimate';

export interface Food {
  id: string;
  date: string;
  food_name: string;
  calories_kcal: number;
  source_label: SourceLabel;
  result_type: ResultType;
  basis: string | null;
  raw_text: string | null;
  image_id: string | null;
  edited_by_user: boolean;
  created_at: string;
  updated_at: string;
}

export interface WeightEntry {
  id: string;
  date: string;
  weight_kg: number;
  created_at: string;
  updated_at: string;
}

export type WeightStatus = 'over' | 'under' | 'reached';

export interface WeightGoal {
  height_cm: number;
  initial_weight_kg: number;
  current_weight_kg: number;
  target_weight_kg: number;
  diff_kg: number;
  status: WeightStatus;
  progress: number;
  progress_percent: number;
  status_text: string;
  target_note: string;
  current_date: string;
}

export interface WeightsResponse {
  today: string;
  weights: WeightEntry[];
  has_more: boolean;
}

export interface AddWeightResponse {
  weight: WeightEntry;
  weight_goal: WeightGoal;
  created: boolean;
}

export interface FoodsResponse {
  date: string;
  today: string;
  read_only: boolean;
  foods: Food[];
  total_calories: number;
  food_count: number;
  has_records: boolean;
}

export interface FoodWriteResponse {
  food: Food;
  total_calories: number;
  food_count: number;
}

export interface DeleteFoodResponse {
  deleted: true;
  total_calories: number;
  food_count: number;
}

/**
 * 房间里的食物卡片（docs/API.md §2）。
 * 注：多饭搭子需求下服务端最小化字段为 id/food_name/calories_kcal/image_id；
 * source_label/edited_by_user/created_at 保留自旧契约（可选，客户端不依赖）。
 */
export interface RoomFoodDto {
  id: string;
  food_name: string;
  calories_kcal: number;
  image_id: string | null;
  source_label?: SourceLabel;
  edited_by_user?: boolean;
  created_at?: string;
}

export interface RoomUserDto {
  nickname: string;
  avatar_key: AvatarKey;
  total_calories: number;
  food_count: number;
  has_records: boolean;
  foods: RoomFoodDto[];
}

/** 一个饭搭子（房间）的对比数据。 */
export interface RoomBuddyDto {
  /** 房间 id：字符串 UUID（服务端 rooms.id 为 TEXT UUID）。 */
  id: string;
  paired_date: string;
  paired_at: string;
  updated_at: string;
  other: RoomUserDto;
}

/** 已配对：me 恒为当前用户；rooms 为当前日期可见的全部饭搭子（paired_date <= date，按 paired_at、id 升序）。 */
export interface PairedRoomResponseDto {
  paired: true;
  today: string;
  date: string;
  read_only: boolean;
  my_code: string;
  my_code_updated_at: string;
  me: RoomUserDto;
  rooms: RoomBuddyDto[];
}

export interface UnpairedRoomDto {
  paired: false;
  today: string;
  my_code: string;
  my_code_updated_at: string;
}

export type RoomResponseDto = UnpairedRoomDto | PairedRoomResponseDto;

export interface HealthResponse {
  ok: boolean;
  name: string;
  version: string;
  today: string;
  timezone: string;
  server_time: string;
  ai: 'mock' | 'configured' | 'unconfigured';
  admin_contact?: string;
}

export interface AuthResponse {
  token: string;
  user: User;
  onboarding_required: boolean;
}

export interface MeResponse {
  user: User;
  onboarding_required: boolean;
}

export interface PairPreviewResponse {
  partner: { nickname: string; avatar_key: AvatarKey };
}

export interface PairCodeResponse {
  my_code: string;
  my_code_updated_at: string;
}

export interface UnpairResponseDto {
  room_id: string;
  today: string;
  remaining_rooms: number;
}

export interface OnboardingResponse {
  user: User;
}

export interface PatchMeResponse {
  user: User;
}

export type MediaVariant = 'thumb' | 'display';

/**
 * GET /api/pk?date= 响应（v1.0.0 本地优先）：只含「对方」的数据 + 配对元信息；
 * 自己的数据（昵称/头像/食物/合计）由客户端从本地缓存渲染，不再随房间接口下发。
 */
export interface PkUnpairedResponseDto {
  paired: false;
  today: string;
  my_code: string;
  my_code_updated_at: string;
}

export interface PkPairedResponseDto {
  paired: true;
  today: string;
  date: string;
  read_only: boolean;
  my_code: string;
  my_code_updated_at: string;
  rooms: RoomBuddyDto[];
}

export type PkResponse = PkUnpairedResponseDto | PkPairedResponseDto;

/**
 * GET /api/sync?date= 响应（v1.0.0 本地优先）：一次返回当前用户自己所需的全部数据
 * （资料 / 体重目标 / 体重记录 / 当日食物），供客户端本地缓存 + 后台刷新。
 */
export interface SyncResponse {
  today: string;
  date: string;
  read_only: boolean;
  user: User;
  onboarding_required: boolean;
  weight_goal: WeightGoal;
  weights: WeightEntry[];
  weights_has_more: boolean;
  foods: Food[];
  total_calories: number;
  food_count: number;
  has_records: boolean;
}
