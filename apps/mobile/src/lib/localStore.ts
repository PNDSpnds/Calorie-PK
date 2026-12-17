/**
 * 本机私有存储：原图（foods/{foodId}.jpg）与 pending（待重试的工作图/原图/索引）。
 * 规则（提示词 §12.1 / §12.4 / §12.6）：
 * - 原生（APK）：Capacitor Filesystem `Directory.Data` 应用私有目录 + Preferences 索引；按 server+userId 隔离。
 * - 浏览器（开发预览 / E2E）：仅内存存储（刷新后回退服务端压缩图；不做离线模式）。
 * - 待重试项不长期堆积：超过 7 天的 pending 在读取时清理；丢弃/成功后删除文件与索引。
 * - 退出登录只清 pending，保留原图（按用户隔离，其他账号不可见）；
 * - 清理本机缓存 / 更换服务器时清除当前用户对应数据。
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { isNativeApp, serverKey } from './server';

export interface StoreScope {
  server: string;
  userId: string;
}

export interface LocalPhotoMeta {
  foodId: string;
  date: string;
  createdAt: string;
}

export interface PendingOp {
  requestId: string;
  kind: 'photo' | 'text';
  text?: string;
  targetDate: string;
  createdAt: number;
  status: 'pending' | 'failed';
  lastErrorCode?: string;
}

export const PENDING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const PENDING_OLD_MS = 24 * 60 * 60 * 1000;

function sanitizeServer(server: string): string {
  return serverKey(server).replace(/[^A-Za-z0-9_.-]/g, '_');
}

function scopeId(scope: StoreScope): string {
  return `${sanitizeServer(scope.server)}_${scope.userId}`;
}

function rootOf(scope: StoreScope): string {
  return `rp/${sanitizeServer(scope.server)}/${scope.userId}`;
}

function photoIndexKey(scope: StoreScope): string {
  return `rp.photos.${scopeId(scope)}`;
}

function pendingIndexKey(scope: StoreScope): string {
  return `rp.pending.${scopeId(scope)}`;
}

// ---------------------------------------------------------------------------
// Preferences helpers
// ---------------------------------------------------------------------------
async function prefGet<T>(key: string, fallback: T): Promise<T> {
  try {
    const { value } = await Preferences.get({ key });
    if (value === null || value === undefined || value === '') return fallback;
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

async function prefSet(key: string, value: unknown): Promise<void> {
  try {
    await Preferences.set({ key, value: JSON.stringify(value) });
  } catch {
    /* 存储失败不阻塞主流程（提示由调用方按返回值处理） */
  }
}

async function prefRemove(key: string): Promise<void> {
  try {
    await Preferences.remove({ key });
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Blob <-> base64
// ---------------------------------------------------------------------------
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read blob failed'));
    reader.onload = () => {
      const s = String(reader.result ?? '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlob(base64: string, type = 'image/jpeg'): Blob {
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// ---------------------------------------------------------------------------
// 原生文件底层
// ---------------------------------------------------------------------------
async function nativeWrite(path: string, blob: Blob): Promise<void> {
  const data = await blobToBase64(blob);
  await Filesystem.writeFile({ path, data, directory: Directory.Data, recursive: true });
}

async function nativeRead(path: string): Promise<Blob | null> {
  try {
    const res = await Filesystem.readFile({ path, directory: Directory.Data });
    if (typeof res.data === 'string') return base64ToBlob(res.data);
    if (res.data instanceof Blob) return res.data;
    return null;
  } catch {
    return null;
  }
}

async function nativeDelete(path: string): Promise<void> {
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  } catch {
    /* 不存在/失败忽略 */
  }
}

async function nativeUrl(path: string): Promise<string | null> {
  try {
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Data });
    return Capacitor.convertFileSrc(uri);
  } catch {
    return null;
  }
}

async function nativeMove(from: string, to: string): Promise<boolean> {
  try {
    await Filesystem.rename({ from, to, directory: Directory.Data, toDirectory: Directory.Data });
    return true;
  } catch {
    const blob = await nativeRead(from);
    if (!blob) return false;
    try {
      await nativeWrite(to, blob);
      await nativeDelete(from);
      return true;
    } catch {
      return false;
    }
  }
}

async function nativeRemoveDir(path: string): Promise<void> {
  try {
    await Filesystem.rmdir({ path, directory: Directory.Data, recursive: true });
  } catch {
    /* 不存在/失败忽略 */
  }
}

// ---------------------------------------------------------------------------
// 浏览器内存存储（仅开发预览 / E2E 会话内有效）
// ---------------------------------------------------------------------------
interface MemPhoto {
  url: string;
  meta: LocalPhotoMeta;
}

const memPhotos = new Map<string, MemPhoto>();
const memPending = new Map<string, PendingOp & { original?: Blob; work?: Blob; originalUrl?: string }>();

function memPendingKey(sid: string, requestId: string): string {
  return `${sid}:${requestId}`;
}

function revokeUrl(url: string | undefined): void {
  if (!url) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// 原图索引
// ---------------------------------------------------------------------------
async function readPhotoIndex(scope: StoreScope): Promise<Record<string, LocalPhotoMeta>> {
  return prefGet<Record<string, LocalPhotoMeta>>(photoIndexKey(scope), {});
}

async function writePhotoIndex(scope: StoreScope, index: Record<string, LocalPhotoMeta>): Promise<void> {
  await prefSet(photoIndexKey(scope), index);
}

// ---------------------------------------------------------------------------
// 原图：保存 / 读取 / 删除 / 清理
// ---------------------------------------------------------------------------

/** 保存本机原图（失败返回 false，不抛错；调用方可 toast“本机原图未保存”）。 */
export async function saveLocalPhoto(scope: StoreScope, foodId: string, original: Blob, meta: LocalPhotoMeta): Promise<boolean> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    const key = `${sid}:${foodId}`;
    const old = memPhotos.get(key);
    revokeUrl(old?.url);
    memPhotos.set(key, { url: URL.createObjectURL(original), meta });
    return true;
  }
  try {
    await nativeWrite(`${rootOf(scope)}/foods/${foodId}.jpg`, original);
    const index = await readPhotoIndex(scope);
    index[foodId] = { ...meta, foodId };
    await writePhotoIndex(scope, index);
    return true;
  } catch {
    return false;
  }
}

/** 取本机原图 URL（原生返回 convertFileSrc 的本地文件 URL；浏览器返回内存 objectURL）。 */
export async function getLocalPhotoUrl(scope: StoreScope, foodId: string): Promise<string | null> {
  const sid = scopeId(scope);
  if (!isNativeApp()) return memPhotos.get(`${sid}:${foodId}`)?.url ?? null;
  const index = await readPhotoIndex(scope);
  if (!index[foodId]) return null;
  return nativeUrl(`${rootOf(scope)}/foods/${foodId}.jpg`);
}

/** 删除某条记录的本机原图（删除食物 / 清理缓存时）。 */
export async function deleteLocalPhoto(scope: StoreScope, foodId: string): Promise<void> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    const key = `${sid}:${foodId}`;
    const entry = memPhotos.get(key);
    if (entry) {
      revokeUrl(entry.url);
      memPhotos.delete(key);
    }
    return;
  }
  await nativeDelete(`${rootOf(scope)}/foods/${foodId}.jpg`);
  const index = await readPhotoIndex(scope);
  if (index[foodId]) {
    delete index[foodId];
    await writePhotoIndex(scope, index);
  }
}

/** 清理当前用户的本机原图/缓存/pending（“清理本机缓存” / 更换服务器时）。服务端记录不受影响。 */
export async function clearLocalData(scope: StoreScope): Promise<void> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    for (const [k, v] of Array.from(memPhotos.entries())) {
      if (k.startsWith(`${sid}:`)) {
        revokeUrl(v.url);
        memPhotos.delete(k);
      }
    }
    for (const [k, v] of Array.from(memPending.entries())) {
      if (k.startsWith(`${sid}:`)) {
        revokeUrl(v.originalUrl);
        memPending.delete(k);
      }
    }
    return;
  }
  await clearPending(scope);
  for (const [k, v] of Array.from(memPhotos.entries())) {
    if (k.startsWith(`${sid}:`)) {
      revokeUrl(v.url);
      memPhotos.delete(k);
    }
  }
  await nativeRemoveDir(`${rootOf(scope)}/foods`);
  await nativeRemoveDir(`${rootOf(scope)}/pending`);
  await nativeRemoveDir(`${rootOf(scope)}/media`);
  await prefRemove(photoIndexKey(scope));
  await prefRemove(pendingIndexKey(scope));
}

// ---------------------------------------------------------------------------
// 服务端图片的持久缓存（v1.0.0 本地优先）：rp/<server>/<userId>/media/<variant>-<imageId>.jpg
// 原生写入应用私有目录；浏览器仅内存（会话内 URL 缓存由 media.ts 负责，这里不落盘）。
// ---------------------------------------------------------------------------
function mediaPathOf(scope: StoreScope, imageId: string, variant: string): string {
  const safeId = imageId.replace(/[^A-Za-z0-9_.-]/g, '_');
  return `${rootOf(scope)}/media/${variant}-${safeId}.jpg`;
}

/** 读取本机持久化的服务端图片（无则 null；原生 only，浏览器返回 null）。 */
export async function readLocalMedia(scope: StoreScope, imageId: string, variant: 'thumb' | 'display'): Promise<Blob | null> {
  if (!isNativeApp()) return null;
  return nativeRead(mediaPathOf(scope, imageId, variant));
}

/** 写入本机持久化的服务端图片（原生 only；失败忽略）。 */
export async function saveLocalMedia(scope: StoreScope, imageId: string, variant: 'thumb' | 'display', blob: Blob): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await nativeWrite(mediaPathOf(scope, imageId, variant), blob);
  } catch {
    /* 缓存失败不影响显示 */
  }
}

/** 清空当前账号的服务端图片持久缓存（退出登录/失效时调用；本机原图与数据保留）。 */
export async function clearLocalMedia(scope: StoreScope): Promise<void> {
  if (!isNativeApp()) return;
  await nativeRemoveDir(`${rootOf(scope)}/media`);
}

// ---------------------------------------------------------------------------
// pending 索引
// ---------------------------------------------------------------------------
async function readPendingIndex(scope: StoreScope): Promise<PendingOp[]> {
  return prefGet<PendingOp[]>(pendingIndexKey(scope), []);
}

async function writePendingIndex(scope: StoreScope, ops: PendingOp[]): Promise<void> {
  await prefSet(pendingIndexKey(scope), ops);
}

function pendingPaths(scope: StoreScope, requestId: string): { orig: string; work: string } {
  return {
    orig: `${rootOf(scope)}/pending/${requestId}.orig.jpg`,
    work: `${rootOf(scope)}/pending/${requestId}.work.jpg`,
  };
}

async function purgeOldPending(scope: StoreScope, ops: PendingOp[]): Promise<PendingOp[]> {
  const now = Date.now();
  const keep: PendingOp[] = [];
  let changed = false;
  for (const op of ops) {
    if (now - op.createdAt > PENDING_MAX_AGE_MS) {
      changed = true;
      if (isNativeApp()) {
        const p = pendingPaths(scope, op.requestId);
        await nativeDelete(p.orig);
        await nativeDelete(p.work);
      }
    } else {
      keep.push(op);
    }
  }
  if (changed) await writePendingIndex(scope, keep);
  return keep;
}

/** 全部 pending（按创建时间升序；顺带清理超过 7 天的旧项）。 */
export async function listPending(scope: StoreScope): Promise<PendingOp[]> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    const out: PendingOp[] = [];
    for (const [k, v] of memPending.entries()) {
      if (!k.startsWith(`${sid}:`)) continue;
      if (Date.now() - v.createdAt > PENDING_MAX_AGE_MS) {
        revokeUrl(v.originalUrl);
        memPending.delete(k);
        continue;
      }
      out.push({ ...v });
    }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  }
  const ops = await purgeOldPending(scope, await readPendingIndex(scope));
  return ops.slice().sort((a, b) => a.createdAt - b.createdAt);
}

export async function hasPending(scope: StoreScope): Promise<boolean> {
  return (await listPending(scope)).length > 0;
}

/** 记录/更新一条拍照 pending（含原图与工作图）。 */
export async function addPendingPhoto(
  scope: StoreScope,
  op: { requestId: string; targetDate: string; createdAt?: number },
  original: Blob,
  work: Blob,
): Promise<void> {
  const sid = scopeId(scope);
  const record: PendingOp = {
    requestId: op.requestId,
    kind: 'photo',
    targetDate: op.targetDate,
    createdAt: op.createdAt ?? Date.now(),
    status: 'pending',
  };
  if (!isNativeApp()) {
    const key = memPendingKey(sid, op.requestId);
    revokeUrl(memPending.get(key)?.originalUrl);
    memPending.set(key, { ...record, original, work, originalUrl: URL.createObjectURL(original) });
    return;
  }
  const paths = pendingPaths(scope, op.requestId);
  await nativeWrite(paths.orig, original);
  await nativeWrite(paths.work, work);
  const ops = await readPendingIndex(scope);
  const next = ops.filter((o) => o.requestId !== op.requestId);
  next.push(record);
  await writePendingIndex(scope, next);
}

/** 记录一条文字 pending。 */
export async function addPendingText(
  scope: StoreScope,
  op: { requestId: string; targetDate: string; createdAt?: number; text: string },
): Promise<void> {
  const sid = scopeId(scope);
  const record: PendingOp = {
    requestId: op.requestId,
    kind: 'text',
    text: op.text,
    targetDate: op.targetDate,
    createdAt: op.createdAt ?? Date.now(),
    status: 'pending',
  };
  if (!isNativeApp()) {
    memPending.set(memPendingKey(sid, op.requestId), record);
    return;
  }
  const ops = await readPendingIndex(scope);
  const next = ops.filter((o) => o.requestId !== op.requestId);
  next.push(record);
  await writePendingIndex(scope, next);
}

/** 更新 pending 状态/错误码。 */
export async function updatePending(
  scope: StoreScope,
  requestId: string,
  patch: Partial<Pick<PendingOp, 'status' | 'lastErrorCode'>>,
): Promise<void> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    const key = memPendingKey(sid, requestId);
    const cur = memPending.get(key);
    if (cur) memPending.set(key, { ...cur, ...patch });
    return;
  }
  const ops = await readPendingIndex(scope);
  const idx = ops.findIndex((o) => o.requestId === requestId);
  if (idx >= 0) {
    const cur = ops[idx]!;
    ops[idx] = { ...cur, ...patch };
    await writePendingIndex(scope, ops);
  }
}

/** 取 pending 的图片（工作图用于重发，原图用于展示）。 */
export async function readPendingImages(scope: StoreScope, requestId: string): Promise<{ original: Blob | null; work: Blob | null }> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    const e = memPending.get(memPendingKey(sid, requestId));
    return { original: e?.original ?? null, work: e?.work ?? null };
  }
  const p = pendingPaths(scope, requestId);
  const [original, work] = await Promise.all([nativeRead(p.orig), nativeRead(p.work)]);
  return { original, work };
}

/** pending 照片展示用 URL（原图）。 */
export async function getPendingOriginalUrl(scope: StoreScope, requestId: string): Promise<string | null> {
  const sid = scopeId(scope);
  if (!isNativeApp()) return memPending.get(memPendingKey(sid, requestId))?.originalUrl ?? null;
  return nativeUrl(pendingPaths(scope, requestId).orig);
}

/** 丢弃 pending：删除文件与索引（不删除服务端可能已提交的记录）。 */
export async function removePending(scope: StoreScope, requestId: string): Promise<void> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    const key = memPendingKey(sid, requestId);
    const e = memPending.get(key);
    if (e) {
      revokeUrl(e.originalUrl);
      memPending.delete(key);
    }
    return;
  }
  const p = pendingPaths(scope, requestId);
  await nativeDelete(p.orig);
  await nativeDelete(p.work);
  const ops = await readPendingIndex(scope);
  await writePendingIndex(scope, ops.filter((o) => o.requestId !== requestId));
}

/** 清空当前用户全部 pending（退出登录 / 切换账号前）。 */
export async function clearPending(scope: StoreScope): Promise<void> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    for (const [k, v] of Array.from(memPending.entries())) {
      if (k.startsWith(`${sid}:`)) {
        revokeUrl(v.originalUrl);
        memPending.delete(k);
      }
    }
    return;
  }
  const ops = await readPendingIndex(scope);
  for (const op of ops) {
    const p = pendingPaths(scope, op.requestId);
    await nativeDelete(p.orig);
    await nativeDelete(p.work);
  }
  await nativeRemoveDir(`${rootOf(scope)}/pending`);
  await prefRemove(pendingIndexKey(scope));
}

/**
 * 拍照成功后：把 pending 原图提升为 foods/{foodId}.jpg，写索引，清理工作图与 pending 索引。
 * 返回是否成功保存本机原图。
 */
export async function promotePendingPhoto(scope: StoreScope, requestId: string, foodId: string, meta: LocalPhotoMeta): Promise<boolean> {
  const sid = scopeId(scope);
  if (!isNativeApp()) {
    const key = memPendingKey(sid, requestId);
    const e = memPending.get(key);
    if (!e) return false;
    const photoKey = `${sid}:${foodId}`;
    const old = memPhotos.get(photoKey);
    if (old && old.url !== e.originalUrl) revokeUrl(old.url);
    if (e.originalUrl) memPhotos.set(photoKey, { url: e.originalUrl, meta: { ...meta, foodId } });
    // 不 revoke originalUrl：它已被原图索引复用
    memPending.delete(key);
    return Boolean(e.originalUrl);
  }
  const p = pendingPaths(scope, requestId);
  const dest = `${rootOf(scope)}/foods/${foodId}.jpg`;
  const moved = await nativeMove(p.orig, dest);
  await nativeDelete(p.work);
  if (moved) {
    const index = await readPhotoIndex(scope);
    index[foodId] = { ...meta, foodId };
    await writePhotoIndex(scope, index);
  }
  const ops = await readPendingIndex(scope);
  await writePendingIndex(scope, ops.filter((o) => o.requestId !== requestId));
  return moved;
}
