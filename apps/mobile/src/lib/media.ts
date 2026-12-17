/**
 * 服务端媒体（缩略图/展示图）的 Bearer 拉取 + 两级缓存（v1.0.0 本地优先）：
 * - 内存：imageId+variant+账号 → objectURL（会话内去重、同时只 inflight 一次）；
 * - 持久（原生）：rp/<server>/<userId>/media/<variant>-<imageId>.jpg（localStore 管理；浏览器无持久层）；
 * - 任一命中即返回，不触网；退出登录/失效清内存 + 持久缓存（由 SessionContext 调用 clearLocalMedia）。
 * - 失败返回 null，由调用方回退占位或本机原图；绝不把 token 拼进 URL。
 * - 兼容旧调用：`getMediaUrl(api, imageId, variant, signal?)`（无 scope 时仅内存缓存）。
 */
import type { ApiClient } from './api';
import { readLocalMedia, saveLocalMedia, type StoreScope } from './localStore';
import type { MediaVariant } from './types';

interface CacheEntry {
  url: string;
  revoke: boolean;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string | null>>();

function keyOf(imageId: string, variant: MediaVariant, scope?: StoreScope | null): string {
  return scope ? `${scope.server}|${scope.userId}|${imageId}|${variant}` : `${imageId}|${variant}`;
}

/** 同步读取已缓存的图片 URL（无则 null；scope 可选）。 */
export function peekMediaUrl(imageId: string, variant: MediaVariant, scope?: StoreScope | null): string | null {
  return cache.get(keyOf(imageId, variant, scope))?.url ?? null;
}

/**
 * 拉取（或复用缓存）服务端图片 URL；失败返回 null（不抛错）。
 * 传 scope 时启用本机持久缓存（原生）：先本机文件 → 再网络，网络成功写入本机文件。
 */
export async function getMediaUrl(
  api: ApiClient,
  imageId: string,
  variant: MediaVariant,
  signal?: AbortSignal,
  scope?: StoreScope | null,
): Promise<string | null> {
  const k = keyOf(imageId, variant, scope);
  const cached = cache.get(k);
  if (cached) return cached.url;
  const running = inflight.get(k);
  if (running) return running;
  const p = (async () => {
    try {
      // 1) 本机持久缓存（原生）：文件 → blob URL
      if (scope) {
        const local = await readLocalMedia(scope, imageId, variant);
        if (local) {
          const url = URL.createObjectURL(local);
          const existing = cache.get(k);
          if (existing) {
            URL.revokeObjectURL(url);
            return existing.url;
          }
          cache.set(k, { url, revoke: true });
          return url;
        }
      }
      // 2) 网络拉取 → blob URL，并在原生端同时写入持久缓存
      const blob = await api.fetchMedia(imageId, variant, signal);
      if (scope) await saveLocalMedia(scope, imageId, variant, blob);
      const url = URL.createObjectURL(blob);
      const existing = cache.get(k);
      if (existing) {
        URL.revokeObjectURL(url);
        return existing.url;
      }
      cache.set(k, { url, revoke: true });
      return url;
    } catch {
      return null;
    } finally {
      inflight.delete(k);
    }
  })();
  inflight.set(k, p);
  return p;
}

/** 清空全部内存媒体缓存并 revoke（退出登录 / 换账号 / 更换服务器时调用；持久层由 clearLocalMedia 清）。 */
export function clearMediaCache(): void {
  for (const entry of cache.values()) {
    if (!entry.revoke) continue;
    try {
      URL.revokeObjectURL(entry.url);
    } catch {
      /* ignore */
    }
  }
  cache.clear();
  inflight.clear();
}

/** 只移除某张图的缓存（删除食物时）。 */
export function dropMediaUrl(imageId: string): void {
  for (const [k, entry] of Array.from(cache.entries())) {
    if (!k.includes(`|${imageId}|`)) continue;
    if (entry.revoke) {
      try {
        URL.revokeObjectURL(entry.url);
      } catch {
        /* ignore */
      }
    }
    cache.delete(k);
  }
}

/** 供测试/调试：缓存条目数。 */
export function mediaCacheSize(): number {
  return cache.size;
}
