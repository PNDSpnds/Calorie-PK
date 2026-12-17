#!/usr/bin/env bash
# 热量PK 数据备份脚本
# ---------------------------------------------------------------------------
# 备份内容：
#   - SQLite 数据库（一致性快照：VACUUM INTO；服务运行中也可安全执行）
#   - uploads/ 目录（服务端保存的压缩图 display/thumb；不含临时文件 temp/）
# 不备份：temp/ 临时文件、AI 密钥（.env 请另行妥善保管）、用户手机上的原始照片（原图不在服务器，无法从备份恢复）。
#
# 用法（在仓库根目录或任意位置均可）：
#   scripts/backup.sh
#   DATA_DIR=/opt/reliang/data BACKUP_DIR=/opt/reliang/backups scripts/backup.sh
# 环境变量：
#   DATA_DIR     数据目录（默认：<仓库>/data）；DB_PATH/UPLOAD_DIR 可由 DATA_DIR 派生，也可单独覆盖
#   DB_PATH      SQLite 文件路径（默认：$DATA_DIR/app.db）
#   UPLOAD_DIR   图片目录（默认：$DATA_DIR/uploads）
#   BACKUP_DIR   备份输出目录（默认：<仓库>/backups）
#   KEEP_LAST    仅保留最近 N 份备份（默认 0 = 不清理）
# ---------------------------------------------------------------------------
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
DB_PATH="${DB_PATH:-$DATA_DIR/app.db}"
UPLOAD_DIR="${UPLOAD_DIR:-$DATA_DIR/uploads}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
KEEP_LAST="${KEEP_LAST:-0}"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/backup-$STAMP"

log() { printf '[backup] %s\n' "$*"; }
fail() { printf '[backup] 错误：%s\n' "$*" >&2; exit 1; }

# 优先用 sqlite3 CLI 的 .backup；否则用 Node 22 内置 node:sqlite 执行 VACUUM INTO；都不可用时退回文件复制（提示停服）
snapshot_db() {
  local src="$1" dst="$2"
  if command -v sqlite3 >/dev/null 2>&1; then
    if sqlite3 "$src" ".backup '$dst'" >/dev/null 2>&1; then
      log "数据库快照完成（sqlite3 .backup）"
      return 0
    fi
    log "sqlite3 .backup 失败，尝试其它方式…"
  fi
  if SRC="$src" DST="$dst" node --disable-warning=ExperimentalWarning --input-type=module -e '
      import { DatabaseSync } from "node:sqlite";
      const db = new DatabaseSync(process.env.SRC);
      const dst = process.env.DST.replaceAll("\u0027", "\u0027\u0027");
      db.exec("VACUUM INTO \u0027" + dst + "\u0027");
      db.close();
    ' >/dev/null 2>&1; then
    log "数据库快照完成（VACUUM INTO，一致性快照）"
    return 0
  fi
  log "WARNING: 无法通过 sqlite3/node:sqlite 做一致性快照，改为直接复制文件。"
  log "WARNING: 直接复制在服务写入时可能不一致；建议先停止服务端再备份。"
  cp -f "$src" "$dst"
  # 顺带复制 WAL/SHM（若存在），尽量保证副本可恢复
  [ -f "$src-wal" ] && cp -f "$src-wal" "$dst-wal" || true
  [ -f "$src-shm" ] && cp -f "$src-shm" "$dst-shm" || true
  return 0
}

[ -f "$DB_PATH" ] || fail "找不到数据库文件：$DB_PATH（服务端是否已初始化？请先启动一次服务端，或检查 DATA_DIR/DB_PATH）"

mkdir -p "$OUT"
log "开始备份：$DB_PATH -> $OUT/app.db"
snapshot_db "$DB_PATH" "$OUT/app.db"

# 校验快照可读（有 node:sqlite 时）
if SRC="$OUT/app.db" node --disable-warning=ExperimentalWarning --input-type=module -e '
      import { DatabaseSync } from "node:sqlite";
      const db = new DatabaseSync(process.env.SRC, { readOnly: true });
      const row = db.prepare("PRAGMA integrity_check").get();
      const ok = row && Object.values(row)[0] === "ok";
      db.close();
      process.exit(ok ? 0 : 1);
    ' >/dev/null 2>&1; then
  log "数据库快照校验通过（integrity_check = ok）"
else
  log "WARNING: 未能校验快照完整性（缺少 node:sqlite 或快照异常），请人工确认"
fi

if [ -d "$UPLOAD_DIR" ]; then
  log "复制图片目录：$UPLOAD_DIR -> $OUT/uploads"
  cp -a "$UPLOAD_DIR" "$OUT/uploads"
else
  log "提示：未找到图片目录 $UPLOAD_DIR（可能尚未有照片记录），跳过"
fi

# 写清单，便于恢复时核对
{
  echo "热量PK 数据备份清单"
  echo "时间：$(date '+%Y-%m-%d %H:%M:%S %z')"
  echo "主机：$(hostname 2>/dev/null || echo unknown)"
  echo "数据目录：$DATA_DIR"
  echo "数据库快照：app.db（$(wc -c < "$OUT/app.db" | tr -d ' ') 字节）"
  if [ -d "$OUT/uploads" ]; then
    echo "图片文件数：$(find "$OUT/uploads" -type f | wc -l | tr -d ' ')"
  else
    echo "图片文件数：0（未复制 uploads/）"
  fi
  echo "注意：用户手机上的原始照片不在本备份中；AI 密钥（.env）不在此备份中；temp/ 不备份。"
  echo "恢复：scripts/restore.sh $OUT"
} > "$OUT/MANIFEST.txt"

# 可选：仅保留最近 KEEP_LAST 份备份
if [ "$KEEP_LAST" -gt 0 ] 2>/dev/null; then
  count=0
  while IFS= read -r dir; do
    count=$((count + 1))
    if [ "$count" -gt "$KEEP_LAST" ]; then
      log "清理旧备份：$dir"
      rm -rf -- "$dir"
    fi
  done < <(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name 'backup-*' | sort -r)
fi

log "备份完成：$OUT"
log "恢复示例：scripts/restore.sh \"$OUT\"（建议先停止服务端）"
