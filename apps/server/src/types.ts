/** 领域类型：DB 行、DTO 与常量（提示词 §7 / §8）。 */

export type ResultType = 'nutrition_label' | 'ai_estimate';
export type SourceLabel = '营养表' | 'AI 估算' | '手动修正';
export type AvatarKey = 'leaf' | 'sun' | 'cloud' | 'peach' | 'sprout' | 'moon' | 'star' | 'berry';
export type FoodKind = 'photo' | 'text';
export type IdempotencyState = 'processing' | 'succeeded' | 'failed' | 'deleted';
export type WeightStatus = 'over' | 'under' | 'reached';
export type AiStatus = 'mock' | 'configured' | 'unconfigured';

/* ------------------------------- DB 行 ------------------------------- */

export interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  nickname: string;
  avatar_key: AvatarKey;
  height_cm: number | null;
  initial_weight_kg: number | null;
  onboarding_completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
  last_used_at: string | null;
}

export interface WeightRow {
  id: string;
  user_id: string;
  date: string;
  weight_kg: number;
  created_at: string;
  updated_at: string;
}

export interface FoodRow {
  id: string;
  user_id: string;
  date: string;
  food_name: string;
  calories_kcal: number;
  result_type: ResultType;
  basis: string;
  raw_text: string | null;
  image_id: string | null;
  edited_by_user: number;
  client_request_id: string;
  created_at: string;
  updated_at: string;
}

export interface ImageRow {
  id: string;
  user_id: string;
  display_path: string;
  thumb_path: string;
  display_width: number;
  display_height: number;
  thumb_width: number;
  thumb_height: number;
  created_at: string;
}

export interface PairingCodeRow {
  user_id: string;
  code: string;
  updated_at: string;
}

export interface RoomRow {
  id: string;
  user_a_id: string;
  user_b_id: string;
  paired_date: string;
  paired_at: string;
  unbound_at: string | null;
  unbound_by: string | null;
  created_at: string;
}

export interface RoomMemberRow {
  room_id: string;
  user_id: string;
  role: 'a' | 'b';
  active: number;
}

export interface IdempotencyKeyRow {
  user_id: string;
  client_request_id: string;
  kind: FoodKind;
  fingerprint: string;
  state: IdempotencyState;
  food_id: string | null;
  error_code: string | null;
  http_status: number | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface DailyTotalsRow {
  user_id: string;
  date: string;
  total_calories: number;
  food_count: number;
  updated_at: string;
}

export interface PkDayRow {
  room_id: string;
  date: string;
  user_a_total: number;
  user_b_total: number;
  user_a_count: number;
  user_b_count: number;
  updated_at: string;
}

/* --------------------------------- DTO -------------------------------- */

export interface UserPublic {
  id: string;
  username: string;
  nickname: string;
  avatar_key: AvatarKey;
  height_cm: number | null;
  onboarding_completed: boolean;
  created_at: string;
}

export interface FoodDto {
  id: string;
  date: string;
  food_name: string;
  calories_kcal: number;
  source_label: SourceLabel;
  result_type: ResultType;
  basis: string;
  raw_text: string | null;
  image_id: string | null;
  edited_by_user: boolean;
  created_at: string;
  updated_at: string;
}

export interface WeightEntryDto {
  id: string;
  date: string;
  weight_kg: number;
  created_at: string;
  updated_at: string;
}

export interface WeightGoalDto {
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

export interface RoomFoodDto {
  id: string;
  food_name: string;
  calories_kcal: number;
  image_id: string | null;
  source_label: SourceLabel;
  edited_by_user: boolean;
  created_at: string;
}

export interface RoomUserDto {
  nickname: string;
  avatar_key: AvatarKey;
  total_calories: number;
  food_count: number;
  has_records: boolean;
  foods: RoomFoodDto[];
}

/** 一个饭搭子（活跃房间）在其配对日之后某天的对比数据。 */
export interface RoomBuddyDto {
  id: string;
  paired_date: string;
  paired_at: string;
  /** 该房间该日 pk_days.updated_at。 */
  updated_at: string;
  /** 对方（另一成员）的当日数据。 */
  other: RoomUserDto;
}

/** GET /api/room 已配对形状（多饭搭子）：调用方 + 全部覆盖该日期的活跃房间。 */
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

export type RoomResponseDto = PairedRoomResponseDto | UnpairedRoomDto;

/**
 * GET /api/pk 已配对形状：与 GET /api/room 完全同源，但**不含 me**。
 * 只返回配对元信息 + 对方数据（rooms[].other），绝不返回调用方自己的任何数据。
 * 注意：other 与 /api/room 一致，是对方当日数据（昵称/头像/合计/食物）；其中
 * foods[].image_id 仅用于换 thumb（display 授权仍只限本人，见 /api/media 授权规则）。
 */
export type PkPairedResponseDto = Omit<PairedRoomResponseDto, 'me'>;

/** GET /api/pk 响应：未配对形状与 /api/room 相同（无 rooms / me），已配对形状去掉 me。 */
export type PkResponseDto = PkPairedResponseDto | UnpairedRoomDto;

/**
 * GET /api/sync?date=：一次返回当前用户自己的「首页 / 我的 / 体重」所需数据，
 * 供 App 本地缓存 + 后台刷新；不含任何饭搭子/房间/对方数据（对方数据走 GET /api/pk）。
 */
export interface SyncResponseDto {
  today: string;
  date: string;
  read_only: boolean;
  user: UserPublic;
  onboarding_required: boolean;
  weight_goal: WeightGoalDto;
  weights: WeightEntryDto[];
  weights_has_more: boolean;
  foods: FoodDto[];
  total_calories: number;
  food_count: number;
  has_records: boolean;
}

/** DELETE /api/pairing/:roomId 响应。 */
export interface UnbindRoomResponseDto {
  room_id: string;
  today: string;
  remaining_rooms: number;
}

export interface HealthDto {
  ok: true;
  name: '热量PK';
  version: string;
  today: string;
  timezone: string;
  server_time: string;
  ai: AiStatus;
  admin_contact: string;
}

/** 已认证请求上的挂载信息（由 requireAuth 注入）。 */
export interface AuthInfo {
  userId: string;
  sessionId: string;
  tokenHash: string;
  user: UserRow;
}

/** AI 状态（health 用；不暴露 provider/base URL/key/模型名）。 */
export interface AiRuntimeInfo {
  provider: 'openai-compatible';
  mock: boolean;
  configured: boolean;
}
