import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type * as NodeSqlite from 'node:sqlite';

/**
 * 数据层：使用 Node 22 内置的 `node:sqlite`（DatabaseSync）。
 * 原因：本机无法编译原生模块且 GitHub 预编译包不可达，better-sqlite3 安装失败；
 * 内置 SQLite 无需编译、Docker 构建也更稳（详见 apps/server/NOTES.md）。
 * 这里提供一层极薄的同步查询辅助（get/all/run/事务），业务代码不直接碰 StatementSync。
 */

// 说明：`node:sqlite` 是仅带 `node:` 前缀的内置模块（不在 module.builtinModules 中），
// Vite 5 / Vitest 2 的静态分析会把它误解析为 npm 包 `sqlite` 而报错；用 createRequire 在运行时加载，
// 既避开打包器静态解析，又保持 Node 原生内置模块（无第三方依赖、无需编译）。
const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire('node:sqlite') as typeof NodeSqlite;

export type Db = NodeSqlite.DatabaseSync;
export type SqlParam = null | number | string;

/** 迁移目录固定在包根（src/db 与 dist/db 都向上两级）。 */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

const MIGRATION_FILE_RE = /^\d{3}_[a-z0-9_]+\.sql$/;

export function openDatabase(databasePath: string): Db {
  const isMemory = databasePath === ':memory:';
  if (!isMemory) {
    fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  }
  const db = new DatabaseSync(isMemory ? ':memory:' : path.resolve(databasePath));
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL');
  }
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = NORMAL');
  runMigrations(db, MIGRATIONS_DIR);
  return db;
}

export function closeDatabase(db: Db): void {
  if (db.isOpen) db.close();
}

export function runMigrations(db: Db, migrationsDir: string = MIGRATIONS_DIR): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const appliedRows = allRows<{ version: string }>(db, 'SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map((row) => row.version));

  let files: string[];
  try {
    files = fs.readdirSync(migrationsDir).filter((name) => MIGRATION_FILE_RE.test(name)).sort();
  } catch (error) {
    throw new Error(`无法读取迁移目录 ${migrationsDir}：${(error as Error).message}`);
  }

  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    if (sql.trim().length === 0) {
      throw new Error(`迁移文件为空：${file}`);
    }
    withTransaction(db, () => {
      db.exec(sql);
      runSql(db, 'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', file, new Date().toISOString());
    });
    newlyApplied.push(file);
  }
  return newlyApplied;
}

/** 同步事务（BEGIN IMMEDIATE）；回调抛错时回滚并重新抛出。不要在事务里 await。 */
export function withTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // 回滚失败时保留原始错误。
    }
    throw error;
  }
}

export function getRow<T>(db: Db, sql: string, ...params: SqlParam[]): T | undefined {
  const row = db.prepare(sql).get(...params);
  return row as unknown as T | undefined;
}

export function allRows<T>(db: Db, sql: string, ...params: SqlParam[]): T[] {
  return db.prepare(sql).all(...params) as unknown as T[];
}

export function runSql(
  db: Db,
  sql: string,
  ...params: SqlParam[]
): { changes: number; lastInsertRowid: number } {
  const result = db.prepare(sql).run(...params);
  return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
}

/** 是否 SQLite 唯一约束冲突（用于用户名重复、并发配对等竞态映射）。 */
export function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message ?? '';
  return (
    message.includes('UNIQUE constraint failed') ||
    message.includes('PRIMARY KEY') ||
    message.includes('constraint failed')
  );
}
