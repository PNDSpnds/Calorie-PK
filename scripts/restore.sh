#!/usr/bin/env bash
# 热量PK 数据恢复脚本
# ---------------------------------------------------------------------------
# 用法：
#   scripts/restore.sh <备份目录> [--yes]
#   例：scripts/restore.sh backups/backup-20261216-104500
# 行为：
#   1. 校验备份目录内存在 app.db；可选 `--yes` 跳过确认；
#   2. 停止服务端后，把当前 data/app.db 与 data/uploads 改名备份（*.before-restore-<时间戳>）；
#   3. 复制备份的 app.db 与 uploads/ 到数据目录；
#   4. 校验数据库完整性（有 Node 22 内置 node:sqlite 时），打印后续操作。
# 说明：恢复后请检查图片引用与记录数量；用户手机上的原始照片不在备份内，无法找回；
#       temp/ 不备份也不恢复；服务端若正在运行，请先停止（或至少确认不再写入）。
# ---------------------------------------------------------------------------
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
DB_PATH="${DB_PATH:-$DATA_DIR/app.db}"
UPLOAD_DIR="${UPLOAD_DIR:-$DATA_DIR/uploads}"

log() { printf '[restore] %s\n' "$*"; }
fail() { printf '[restore] 错误：%s\n' "$*" >&2; exit 1; }

if [ "$#" -lt 1 ]; then
  echo "用法：$0 <备份目录> [--yes]" >&2
  exit 2
fi

SRC_DIR="$1"
ASSUME_YES=0
for arg in "${@:2}"; do
  case "$arg" in
    --yes|-y) ASSUME_YES=1 ;;
    *) fail "未知参数：$arg（用法：$0 <备份目录> [--yes]）" ;;
  esac
done

[ -d "$SRC_DIR" ] || fail "备份目录不存在：$SRC_DIR"
SRC_DIR="$(cd "$SRC_DIR" && pwd)"
[ -f "$SRC_DIR/app.db" ] || fail "备份目录内没有 app.db：$SRC_DIR"

log "备份来源：$SRC_DIR"
[ -f "$SRC_DIR/MANIFEST.txt" ] && sed 's/^/  /' "$SRC_DIR/MANIFEST.txt"

if [ "$ASSUME_YES" -ne 1 ]; then
  printf '[restore] 将把当前 %s 替换为备份内容（当前数据会改名留档）。继续？[y/N] ' "$DATA_DIR"
  read -r answer || true
  case "${answer:-}" in
    y|Y|yes|YES) ;;
    *) log "已取消"; exit 0 ;;
  esac
fi

mkdir -p "$DATA_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"

# 1) 当前数据改名留档
if [ -f "$DB_PATH" ]; then
  mv "$DB_PATH" "$DB_PATH.before-restore-$STAMP"
  log "已留档当前数据库：$DB_PATH.before-restore-$STAMP"
  [ -f "$DB_PATH-wal" ] && mv "$DB_PATH-wal" "$DB_PATH-wal.before-restore-$STAMP" || true
  [ -f "$DB_PATH-shm" ] && mv "$DB_PATH-shm" "$DB_PATH-shm.before-restore-$STAMP" || true
fi
if [ -d "$UPLOAD_DIR" ]; then
  mv "$UPLOAD_DIR" "$UPLOAD_DIR.before-restore-$STAMP"
  log "已留档当前图片目录：$UPLOAD_DIR.before-restore-$STAMP"
fi

# 2) 复制备份内容
cp -f "$SRC_DIR/app.db" "$DB_PATH"
log "已恢复数据库：$DB_PATH"
if [ -d "$SRC_DIR/uploads" ]; then
  cp -a "$SRC_DIR/uploads" "$UPLOAD_DIR"
  log "已恢复图片目录：$UPLOAD_DIR（$(find "$UPLOAD_DIR" -type f | wc -l | tr -d ' ') 个文件）"
else
  mkdir -p "$UPLOAD_DIR"
  log "备份中没有 uploads/，已创建空图片目录"
fi

# 3) 完整性校验
if SRC="$DB_PATH" node --disable-warning=ExperimentalWarning --input-type=module -e '
      import { DatabaseSync } from "node:sqlite";
      const db = new DatabaseSync(process.env.SRC, { readOnly: true });
      const row = db.prepare("PRAGMA integrity_check").get();
      const ok = row && Object.values(row)[0] === "ok";
      db.close();
      process.exit(ok ? 0 : 1);
    ' >/dev/null 2>&1; then
  log "数据库完整性校验通过（integrity_check = ok）"
else
  log "WARNING: 未能校验数据库完整性（缺少 node:sqlite？），请启动服务端后人工检查"
fi

cat <<EOF
[restore] 恢复完成。
  下一步：
    1) 启动服务端：pnpm --filter @reliang-pk/server start（或 docker compose up -d）
    2) 访问 GET /api/health 确认服务正常，并在 App 中抽查历史记录/房间数据/图片显示
    3) 如需回滚：把 $DB_PATH.before-restore-$STAMP 与 $UPLOAD_DIR.before-restore-$STAMP 改回原名
  注意：用户手机上的原始照片不在服务器备份中，无法从备份恢复；temp/ 不参与备份与恢复。
EOF
