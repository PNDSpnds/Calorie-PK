import fs from 'node:fs/promises';
import path from 'node:path';
import { allRows, getRow, runSql, type Db } from '../db/index.js';
import { toIso } from '../lib/time.js';
import type { AppConfig } from '../config.js';

/**
 * 孤儿清理任务（提示词 §12.3 / docs/API.md §6）：
 *  1. 图片行无任何 food_entries 引用、且创建时间早于 now - grace → 删除行 + 两个文件；
 *  2. UPLOAD_DIR/display、UPLOAD_DIR/thumb 下无对应 images 行的孤儿文件、且 mtime 早于 grace → 删除；
 *  3. TEMP_DIR 下超过 grace 的残留临时文件/目录 → 删除（正常流程不落临时文件，仅兜底）；
 *  4. 过期会话、过期幂等键（含墓碑）→ 删除；
 *  5. 超时仍停留在 processing 的幂等键 → 置 failed/INTERNAL_ERROR/500（允许同 ID 重试）。
 *
 * 文件年龄统一用 mtime 对比 effectiveNow = max(注入的 now, 真实当前时间)：
 *  - 正常运行时 now≈真实时间，刚写入的文件不会因清理与事务的竞态被误删；
 *  - 测试注入未来时间可验证“超过 grace 的被删 / grace 内保留”。
 */

export interface CleanupResult {
  orphanImages: number;
  orphanFiles: number;
  tempEntries: number;
  expiredSessions: number;
  expiredIdempotency: number;
  staleProcessing: number;
}

interface ImagePathRow {
  id: string;
  display_path: string;
  thumb_path: string;
}

async function removePath(target: string): Promise<boolean> {
  try {
    const stat = await fs.lstat(target);
    if (stat.isDirectory()) {
      await fs.rm(target, { recursive: true, force: true });
    } else {
      await fs.unlink(target);
    }
    return true;
  } catch {
    return false;
  }
}

async function cleanOrphanFiles(dir: string, knownImageIds: Set<string>, cutoffMs: number): Promise<number> {
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    if (!/^[0-9a-f-]{36}\.jpg$/i.test(entry)) continue;
    const imageId = entry.slice(0, -4);
    if (knownImageIds.has(imageId)) continue;
    const fullPath = path.join(dir, entry);
    try {
      const stat = await fs.stat(fullPath);
      if (stat.mtimeMs < cutoffMs) {
        if (await removePath(fullPath)) removed += 1;
      }
    } catch {
      // 文件已消失/不可读：忽略。
    }
  }
  return removed;
}

async function cleanTempDir(tempDir: string, cutoffMs: number): Promise<number> {
  let entries: string[];
  try {
    entries = await fs.readdir(tempDir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    const fullPath = path.join(tempDir, entry);
    try {
      const stat = await fs.lstat(fullPath);
      if (stat.mtimeMs < cutoffMs) {
        if (await removePath(fullPath)) removed += 1;
      }
    } catch {
      // 忽略。
    }
  }
  return removed;
}

export async function runCleanup(db: Db, config: AppConfig, now: Date): Promise<CleanupResult> {
  const nowMs = now.getTime();
  const graceMs = Math.max(0, config.mediaOrphanGraceMs);
  const effectiveNowMs = Math.max(nowMs, Date.now());
  const fileCutoffMs = effectiveNowMs - graceMs;
  const dbCutoffIso = toIso(new Date(nowMs - graceMs));
  const nowIso = toIso(now);

  const result: CleanupResult = {
    orphanImages: 0,
    orphanFiles: 0,
    tempEntries: 0,
    expiredSessions: 0,
    expiredIdempotency: 0,
    staleProcessing: 0,
  };

  // 5) 超时 processing → failed（先做，避免随后被“过期清理”直接删掉而丢失可重试语义）。
  const staleCutoffIso = toIso(new Date(nowMs - config.idempotencyProcessingStaleMs));
  const stale = runSql(
    db,
    `UPDATE idempotency_keys
        SET state = 'failed', error_code = 'INTERNAL_ERROR', http_status = 500, updated_at = ?
      WHERE state = 'processing' AND updated_at < ?`,
    nowIso,
    staleCutoffIso,
  );
  result.staleProcessing = stale.changes;

  // 4) 过期会话 / 过期幂等键（含墓碑）。
  const sessions = runSql(db, 'DELETE FROM sessions WHERE expires_at < ?', nowIso);
  result.expiredSessions = sessions.changes;
  const idem = runSql(db, 'DELETE FROM idempotency_keys WHERE expires_at < ?', nowIso);
  result.expiredIdempotency = idem.changes;

  // 1) 无引用图片行（按 created_at 超过 grace）→ 删行 + 文件。
  const orphanRows = allRows<ImagePathRow>(
    db,
    `SELECT i.id AS id, i.display_path AS display_path, i.thumb_path AS thumb_path
       FROM images i
      WHERE i.created_at < ?
        AND NOT EXISTS (SELECT 1 FROM food_entries f WHERE f.image_id = i.id)`,
    dbCutoffIso,
  );
  for (const row of orphanRows) {
    const deleted = runSql(db, 'DELETE FROM images WHERE id = ?', row.id);
    if (deleted.changes > 0) {
      result.orphanImages += 1;
      await removePath(path.join(config.uploadDir, row.display_path));
      await removePath(path.join(config.uploadDir, row.thumb_path));
    }
  }

  // 2) 孤儿文件（没有任何 images 行；lib 中已含刚删掉的行）。
  const knownIds = new Set(
    allRows<{ id: string }>(db, 'SELECT id FROM images').map((row) => row.id),
  );
  result.orphanFiles += await cleanOrphanFiles(path.join(config.uploadDir, 'display'), knownIds, fileCutoffMs);
  result.orphanFiles += await cleanOrphanFiles(path.join(config.uploadDir, 'thumb'), knownIds, fileCutoffMs);

  // 3) 残留临时文件（TEMP_DIR）。
  result.tempEntries = await cleanTempDir(config.tempDir, fileCutoffMs);

  return result;
}

/** 供测试/诊断：当前 images 行数与文件数统计。 */
export async function inspectStorage(db: Db, uploadDir: string): Promise<{ imageRows: number; displayFiles: number; thumbFiles: number }> {
  const row = getRow<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM images');
  const countFiles = async (dir: string): Promise<number> => {
    try {
      return (await fs.readdir(dir)).filter((name) => name.endsWith('.jpg')).length;
    } catch {
      return 0;
    }
  };
  return {
    imageRows: row?.n ?? 0,
    displayFiles: await countFiles(path.join(uploadDir, 'display')),
    thumbFiles: await countFiles(path.join(uploadDir, 'thumb')),
  };
}
