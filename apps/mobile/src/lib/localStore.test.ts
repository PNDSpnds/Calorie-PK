/**
 * 本机私有存储单元测试（提示词 §12.1 / §12.4 / §12.6）。
 * 运行环境为 node（无 Capacitor 原生层），localStore 走「浏览器内存」分支：
 * 验证 pending 生命周期、原图提升、7 天清理、按 server+user 隔离、退出清 pending 保留原图。
 */
import { describe, expect, it } from 'vitest';
import {
  addPendingPhoto,
  addPendingText,
  base64ToBlob,
  clearLocalData,
  clearPending,
  deleteLocalPhoto,
  getLocalPhotoUrl,
  getPendingOriginalUrl,
  hasPending,
  listPending,
  PENDING_MAX_AGE_MS,
  PENDING_OLD_MS,
  promotePendingPhoto,
  readPendingImages,
  removePending,
  saveLocalPhoto,
  updatePending,
  type StoreScope,
} from './localStore';

const scopeA: StoreScope = { server: 'http://home.test:8787', userId: 'user-a' };
const scopeB: StoreScope = { server: 'http://home.test:8787', userId: 'user-b' };
const scopeOtherServer: StoreScope = { server: 'http://other.test:8787', userId: 'user-a' };

const blobOf = (text: string) => new Blob([text], { type: 'image/jpeg' });

describe('pending：文字记录生命周期', () => {
  it('新增 → 列出 → 更新状态 → 移除', async () => {
    await addPendingText(scopeA, { requestId: 'req-text-1', targetDate: '2026-12-16', text: '一碗牛肉面' });
    let ops = await listPending(scopeA);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({
      requestId: 'req-text-1',
      kind: 'text',
      text: '一碗牛肉面',
      targetDate: '2026-12-16',
      status: 'pending',
    });
    expect(await hasPending(scopeA)).toBe(true);

    await updatePending(scopeA, 'req-text-1', { status: 'failed', lastErrorCode: 'AI_TIMEOUT' });
    ops = await listPending(scopeA);
    expect(ops[0]!.status).toBe('failed');
    expect(ops[0]!.lastErrorCode).toBe('AI_TIMEOUT');

    await removePending(scopeA, 'req-text-1');
    expect(await listPending(scopeA)).toEqual([]);
    expect(await hasPending(scopeA)).toBe(false);
  });

  it('重复 requestId 覆盖原记录；按 createdAt 升序返回', async () => {
    const base = Date.now() - 60_000;
    await addPendingText(scopeA, { requestId: 'req-a', targetDate: '2026-12-16', text: '苹果', createdAt: base + 2000 });
    await addPendingText(scopeA, { requestId: 'req-b', targetDate: '2026-12-16', text: '沙拉', createdAt: base + 1000 });
    await addPendingText(scopeA, { requestId: 'req-a', targetDate: '2026-12-16', text: '苹果（改）', createdAt: base + 2000 });
    const ops = await listPending(scopeA);
    expect(ops.map((o) => o.requestId)).toEqual(['req-b', 'req-a']);
    expect(ops[1]!.text).toBe('苹果（改）');
    await removePending(scopeA, 'req-a');
    await removePending(scopeA, 'req-b');
  });

  it('超过 7 天的 pending 读取时被清理；24h~7 天的仍保留（用于“上次未完成的记录”提示）', async () => {
    const now = Date.now();
    await addPendingText(scopeA, { requestId: 'old-8d', targetDate: '2026-12-08', text: '旧记录', createdAt: now - PENDING_MAX_AGE_MS - 5000 });
    await addPendingText(scopeA, { requestId: 'old-2d', targetDate: '2026-12-14', text: '未完成', createdAt: now - PENDING_OLD_MS - 5000 });
    await addPendingText(scopeA, { requestId: 'fresh', targetDate: '2026-12-16', text: '新记录', createdAt: now });
    const ops = await listPending(scopeA);
    expect(ops.map((o) => o.requestId)).toEqual(['old-2d', 'fresh']);
    expect(PENDING_OLD_MS).toBe(24 * 60 * 60 * 1000);
    await clearPending(scopeA);
  });
});

describe('pending：照片记录与提升为本机原图', () => {
  it('保存原图/工作图、读取、提升后原图可查且 pending 清理', async () => {
    const original = blobOf('original-bytes');
    const work = blobOf('work-bytes');
    await addPendingPhoto(scopeA, { requestId: 'req-photo-1', targetDate: '2026-12-16' }, original, work);

    const list = await listPending(scopeA);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ requestId: 'req-photo-1', kind: 'photo', status: 'pending' });
    const imgs = await readPendingImages(scopeA, 'req-photo-1');
    expect(await imgs.original!.text()).toBe('original-bytes');
    expect(await imgs.work!.text()).toBe('work-bytes');
    expect(await getPendingOriginalUrl(scopeA, 'req-photo-1')).toBeTruthy();

    const promoted = await promotePendingPhoto(scopeA, 'req-photo-1', 'food-1', {
      foodId: 'food-1',
      date: '2026-12-16',
      createdAt: '2026-12-16T01:00:00Z',
    });
    expect(promoted).toBe(true);
    expect(await listPending(scopeA)).toEqual([]);
    expect(await readPendingImages(scopeA, 'req-photo-1')).toEqual({ original: null, work: null });
    // 原图已进入 foods 索引
    const url = await getLocalPhotoUrl(scopeA, 'food-1');
    expect(url).toBeTruthy();
  });

  it('提升不存在的 pending 返回 false', async () => {
    const ok = await promotePendingPhoto(scopeA, 'missing', 'food-x', { foodId: 'food-x', date: '2026-12-16', createdAt: 'now' });
    expect(ok).toBe(false);
  });
});

describe('原图存储：保存 / 查询 / 删除 / 清理', () => {
  it('saveLocalPhoto → getLocalPhotoUrl → deleteLocalPhoto', async () => {
    const saved = await saveLocalPhoto(scopeA, 'food-2', blobOf('orig-2'), { foodId: 'food-2', date: '2026-12-16', createdAt: 'now' });
    expect(saved).toBe(true);
    expect(await getLocalPhotoUrl(scopeA, 'food-2')).toBeTruthy();
    expect(await getLocalPhotoUrl(scopeA, 'food-unknown')).toBeNull();
    await deleteLocalPhoto(scopeA, 'food-2');
    expect(await getLocalPhotoUrl(scopeA, 'food-2')).toBeNull();
  });

  it('退出登录/切换账号只清 pending，保留本机原图', async () => {
    await saveLocalPhoto(scopeA, 'food-keep', blobOf('orig-keep'), { foodId: 'food-keep', date: '2026-12-16', createdAt: 'now' });
    await addPendingText(scopeA, { requestId: 'req-clear', targetDate: '2026-12-16', text: '沙拉' });
    await clearPending(scopeA);
    expect(await listPending(scopeA)).toEqual([]);
    expect(await getLocalPhotoUrl(scopeA, 'food-keep')).toBeTruthy();
    await deleteLocalPhoto(scopeA, 'food-keep');
  });

  it('clearLocalData 清除当前用户原图与 pending，不影响其他用户/服务器', async () => {
    await saveLocalPhoto(scopeA, 'food-a', blobOf('a'), { foodId: 'food-a', date: '2026-12-16', createdAt: 'now' });
    await addPendingText(scopeA, { requestId: 'req-a', targetDate: '2026-12-16', text: 'A 的待办' });
    await saveLocalPhoto(scopeB, 'food-b', blobOf('b'), { foodId: 'food-b', date: '2026-12-16', createdAt: 'now' });
    await addPendingText(scopeB, { requestId: 'req-b', targetDate: '2026-12-16', text: 'B 的待办' });
    await saveLocalPhoto(scopeOtherServer, 'food-o', blobOf('o'), { foodId: 'food-o', date: '2026-12-16', createdAt: 'now' });

    await clearLocalData(scopeA);
    expect(await getLocalPhotoUrl(scopeA, 'food-a')).toBeNull();
    expect(await listPending(scopeA)).toEqual([]);
    // 其他用户保留
    expect(await getLocalPhotoUrl(scopeB, 'food-b')).toBeTruthy();
    expect((await listPending(scopeB)).map((o) => o.requestId)).toEqual(['req-b']);
    // 同用户不同服务器保留（按服务器隔离）
    expect(await getLocalPhotoUrl(scopeOtherServer, 'food-o')).toBeTruthy();

    await clearLocalData(scopeB);
    await clearLocalData(scopeOtherServer);
  });
});

describe('作用域隔离：按「服务器地址 + 用户」隔离', () => {
  it('pending 与本地原图互不可见', async () => {
    await addPendingText(scopeA, { requestId: 'iso-1', targetDate: '2026-12-16', text: '仅 A 可见' });
    await saveLocalPhoto(scopeA, 'iso-food', blobOf('iso'), { foodId: 'iso-food', date: '2026-12-16', createdAt: 'now' });

    expect((await listPending(scopeB)).length).toBe(0);
    expect((await listPending(scopeOtherServer)).length).toBe(0);
    expect(await getLocalPhotoUrl(scopeB, 'iso-food')).toBeNull();
    expect(await getLocalPhotoUrl(scopeOtherServer, 'iso-food')).toBeNull();

    await removePending(scopeA, 'iso-1');
    await deleteLocalPhoto(scopeA, 'iso-food');
  });
});

describe('base64ToBlob', () => {
  it('解码 base64 为 Blob（jpeg 默认）', async () => {
    const blob = base64ToBlob('aGVsbG8=');
    expect(blob.type).toBe('image/jpeg');
    expect(await blob.text()).toBe('hello');
  });
});
