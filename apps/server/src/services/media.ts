import type { AppContext } from '../context.js';
import { getRow } from '../db/index.js';
import { AppError } from '../errors.js';
import { resolveStoredImagePath } from '../media/image.js';
import type { ImageRow } from '../types.js';
import { listActiveRooms } from './room-data.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type MediaVariant = 'thumb' | 'display';

export interface ResolvedMedia {
  absolutePath: string;
  variant: MediaVariant;
}

/**
 * 媒体读取鉴权（API.md §3.6 / 提示词 §12.4）：
 *  - 登录用户均可请求自己的图片（thumb + display，任意时间）；
 *  - 多饭搭子：遍历调用方全部活跃房间；只要存在某个活跃房间满足「图片 owner 是该房间的对方
 *    （另一成员）、variant=thumb、且该 owner 存在引用该图（image_id）且 date >= 该房间.paired_date
 *    的食物记录」即可读 thumb；display 仅本人可读；
 *  - 其他情况（含图片不存在、文件不存在）统一 404 NOT_FOUND，不泄露图片是否存在/归属。
 *  - 图片被删除（food 删除时 images 行同事务删除）后即不可读。
 */
export function resolveMediaFile(
  ctx: AppContext,
  userId: string,
  imageIdRaw: unknown,
  variantRaw: unknown,
): ResolvedMedia {
  const imageId = typeof imageIdRaw === 'string' && UUID_RE.test(imageIdRaw) ? imageIdRaw : null;
  if (!imageId) throw new AppError('NOT_FOUND');

  let variant: MediaVariant;
  if (variantRaw === undefined) variant = 'display';
  else if (variantRaw === 'thumb' || variantRaw === 'display') variant = variantRaw;
  else throw new AppError('NOT_FOUND');

  const image = getRow<ImageRow>(ctx.db, 'SELECT * FROM images WHERE id = ?', imageId);
  if (!image) throw new AppError('NOT_FOUND');

  let allowed = false;
  if (image.user_id === userId) {
    allowed = true;
  } else if (variant === 'thumb') {
    for (const room of listActiveRooms(ctx.db, userId)) {
      const partnerId = room.user_a_id === userId ? room.user_b_id : room.user_a_id;
      if (image.user_id !== partnerId) continue;
      // 仅当图片被该房间对方的一条“该房间配对日后（含当日）”的食物引用时才授权。
      const referenced = getRow<{ ok: number }>(
        ctx.db,
        'SELECT 1 AS ok FROM food_entries WHERE user_id = ? AND image_id = ? AND date >= ? LIMIT 1',
        partnerId,
        imageId,
        room.paired_date,
      );
      if (referenced) {
        allowed = true;
        break;
      }
    }
  }
  if (!allowed) throw new AppError('NOT_FOUND');

  const relativePath = variant === 'thumb' ? image.thumb_path : image.display_path;
  const absolutePath = resolveStoredImagePath(ctx.config.uploadDir, relativePath);
  if (!absolutePath) throw new AppError('NOT_FOUND');
  return { absolutePath, variant };
}
