#!/usr/bin/env node
/**
 * 热量PK 管理员脚本：删除一个账号及其全部服务端数据（V1 无自助注销；由部署者按用户申请执行）。
 *
 * 删除内容：
 *   - 账号本身、会话（token 立即失效）、体重记录、身高/初始体重、体重目标、配对码、已退役码、食物记录、幂等键、每日合计；
 *   - 该用户参与的全部房间（不论是否已解绑，含共享 PK 历史 pk_days）→ 对方自动失去与该用户的饭搭子关系
 *     （对方自己的食物/体重等数据、与其他饭搭子的房间均不受影响；对方若因此没有活跃房间，会回到未配对状态）；
 *   - 服务端保存的 display/thumb 图片文件（用户手机上的本地原图不归服务器管，无法也不应从服务器删除）。
 *
 * 不删除：对方的数据；.env（配置/密钥）；temp/ 临时文件（自动清理）；备份目录（历史备份需自行按需清理）。
 * 建议：先备份（scripts/backup.sh），并尽量在低峰/停服时执行；脚本使用同一 SQLite 事务。
 *
 * 用法（仓库根目录或任意位置）：
 *   node scripts/delete-user.mjs <用户名> [--yes] [--data <数据目录>] [--db <数据库路径>] [--uploads <图片目录>]
 *   例：node scripts/delete-user.mjs xiaomei --yes
 *       DATA_DIR=/opt/reliang/data node scripts/delete-user.mjs xiaomei
 *
 * 可用环境变量：DATA_DIR、DB_PATH、UPLOAD_DIR（命令行参数优先）。默认数据目录 <仓库>/data。
 */
import { DatabaseSync } from 'node:sqlite';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opts = { username: '', yes: false, data: '', db: '', uploads: '' };
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === '--yes' || a === '-y') opts.yes = true;
  else if (a === '--data') opts.data = argv[++i] ?? '';
  else if (a === '--db') opts.db = argv[++i] ?? '';
  else if (a === '--uploads') opts.uploads = argv[++i] ?? '';
  else if (a === '--help' || a === '-h') {
    console.log('用法：node scripts/delete-user.mjs <用户名> [--yes] [--data <数据目录>] [--db <数据库路径>] [--uploads <图片目录>]');
    process.exit(0);
  } else if (!a.startsWith('-') && !opts.username) opts.username = a;
  else {
    console.error(`未知参数：${a}`);
    process.exit(2);
  }
}
if (!opts.username) {
  console.error('用法：node scripts/delete-user.mjs <用户名> [--yes] [--data <数据目录>] [--db <数据库路径>] [--uploads <图片目录>]');
  process.exit(2);
}

const DATA_DIR = opts.data || process.env.DATA_DIR || path.join(root, 'data');
const DB_PATH = opts.db || process.env.DB_PATH || path.join(DATA_DIR, 'app.db');
const UPLOAD_DIR = opts.uploads || process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');

const log = (m) => console.log(`[delete-user] ${m}`);
const fail = (m) => {
  console.error(`[delete-user] 错误：${m}`);
  process.exit(1);
};

if (!existsSync(DB_PATH)) fail(`找不到数据库文件：${DB_PATH}（用 --db/--data 指定，或先启动一次服务端）`);

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 5000');

const user = db.prepare('SELECT id, username, nickname FROM users WHERE username = ?').get(opts.username);
if (!user) {
  db.close();
  fail(`找不到用户：${opts.username}（用户名不区分大小写；请确认拼写，或用 --db 指定正确的数据库文件）`);
}

const images = db.prepare('SELECT display_path, thumb_path FROM images WHERE user_id = ?').all(user.id);
const rooms = db.prepare('SELECT id, user_a_id, user_b_id, unbound_at FROM rooms WHERE user_a_id = ? OR user_b_id = ?').all(user.id, user.id);
const activeRooms = rooms.filter((r) => r.unbound_at === null);
const partners = new Set();
for (const r of activeRooms) partners.add(r.user_a_id === user.id ? r.user_b_id : r.user_a_id);
const partnerNames = [...partners].map((id) => db.prepare('SELECT username FROM users WHERE id = ?').get(id)?.username ?? id);

log(`将永久删除用户 @${user.username}（昵称：${user.nickname}）的全部服务端数据：`);
log(`  - 会话 / 体重 / 身高与初始体重 / 配对码 / 食物记录 / 幂等键 / 每日合计：全部`);
log(`  - 服务端图片（display+thumb）：${images.length} 张`);
log(`  - 参与的房间 ${rooms.length} 个（其中活跃 ${activeRooms.length} 个）` + (partnerNames.length ? `；对方 ${partnerNames.map((n) => '@' + n).join('、')} 将失去与该用户的饭搭子关系（其他房间不受影响）` : ''));
log(`  - 数据库：${DB_PATH}`);

if (!opts.yes) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question('此操作不可恢复。继续？[y/N] ')).trim().toLowerCase();
  rl.close();
  if (answer !== 'y' && answer !== 'yes') {
    log('已取消');
    db.close();
    process.exit(0);
  }
}

// 事务内：先删无级联的外键引用（retired_codes、rooms），再删用户（其余表 ON DELETE CASCADE）。
db.exec('BEGIN IMMEDIATE');
try {
  const retired = db.prepare('DELETE FROM retired_codes WHERE user_id = ?').run(user.id).changes;
  // 删除用户参与的房间：级联删 room_members 与 pk_days；对方的活跃房间关系随之解除。
  db.prepare('DELETE FROM rooms WHERE user_a_id = ? OR user_b_id = ?').run(user.id, user.id);
  db.prepare('DELETE FROM room_members WHERE user_id = ?').run(user.id); // 防御性兜底
  const removedUser = db.prepare('DELETE FROM users WHERE id = ?').run(user.id).changes;
  db.exec('COMMIT');
  log(`数据库删除完成：用户 ${removedUser} 行、房间 ${rooms.length} 行、退役码 ${retired} 行；其余数据随外键级联删除`);
} catch (err) {
  try {
    db.exec('ROLLBACK');
  } catch {
    /* ignore */
  }
  db.close();
  fail(`删除失败，已回滚：${err instanceof Error ? err.message : String(err)}`);
}
db.close();

// 提交后再删图片文件（文件删除失败不影响数据库一致性，脚本会列出残留）。
const uploadsRoot = path.resolve(UPLOAD_DIR);
let filesRemoved = 0;
let filesFailed = 0;
for (const img of images) {
  for (const rel of [img.display_path, img.thumb_path]) {
    if (!rel) continue;
    const abs = path.resolve(uploadsRoot, rel);
    if (!abs.startsWith(uploadsRoot + path.sep)) {
      log(`跳过可疑路径（不在 UPLOAD_DIR 内）：${rel}`);
      filesFailed += 1;
      continue;
    }
    try {
      rmSync(abs, { force: true });
      filesRemoved += 1;
    } catch {
      filesFailed += 1;
    }
  }
}
log(`图片文件已删除 ${filesRemoved} 个` + (filesFailed ? `，${filesFailed} 个未删除（请检查 UPLOAD_DIR=${uploadsRoot}，稍后由孤儿清理兜底）` : ''));

log('完成。提示：');
log('  - 对方若仍打开着房间页，刷新后将看不到与该用户的房间；若仍有其他饭搭子则保留，全部解绑后回到未配对；');
log('  - 用户手机本地原图不会被本脚本删除（也不在服务器上）；');
log('  - 旧备份中仍可能包含该用户数据，如需彻底清除请按备份保留策略处理旧备份；');
log('  - 如服务端仍在运行，无需重启（数据库为同一文件，WAL 模式下已提交）。');
