#!/usr/bin/env node
/**
 * 构建「热量PK 后端 · Windows 便携版」。
 *
 * 产物：artifacts/deploy/reliang-pk-backend-portable/（目录）与 artifacts/deploy/reliang-pk-backend-portable.zip
 * 用途：把后端整体拷到另一台 Windows 机器（例如跑 LoliaFrp 内网穿透的家里电脑），无需安装 Node/pnpm：
 *   解压 → 双击「启动后端.cmd」→ 手机装「公网版 APK」（默认地址 https://pk.example.com）。
 *   注意：App 内已无服务器地址设置；公网访问需用 `VITE_DEFAULT_SERVER=https://pk.example.com` 重新构建 APK
 *   （产物见 artifacts/apk/reliang-pk-1.0.0-public.apk）；USB 调试用 default APK（默认 http://127.0.0.1:13579）。
 *
 * 便携包内容：
 *   - apps/server/            服务端「hoisted（扁平、无符号链接）」生产依赖 + dist + config + migrations
 *   - node/node.exe           Node 22（自带，约 87MB）
 *   - scripts/start-backend.mjs、启动后端.cmd、配置AI.cmd   一键启动 / 配置向导
 *   - .env                    当前本机配置（可能含真实 AI Key，请勿外传）
 *   - data/                   当前账号/食物/体重/图片数据（可删掉以全新开始）
 *   - artifacts/apk/…         手机安装包（可选）
 *   - 使用说明.txt
 *
 * 用法：node scripts/build-portable.mjs [--no-zip] [--no-data]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'artifacts', 'deploy');
const BUNDLE_NAME = 'reliang-pk-backend-portable';
const BUNDLE_DIR = path.join(OUT_DIR, BUNDLE_NAME);
const ZIP_FILE = path.join(OUT_DIR, `${BUNDLE_NAME}.zip`);
const NODE_DIR_CANDIDATES = [
  process.env.NODE22_DIR,
  'C:\\oc-build\\node-v22.24.0-win-x64',
  process.env.NODE22_EXE ? path.dirname(process.env.NODE22_EXE) : null,
  path.dirname(process.execPath),
].filter(Boolean);

const args = new Set(process.argv.slice(2));
const noZip = args.has('--no-zip');
const noData = args.has('--no-data');

function log(msg) {
  process.stdout.write(`${msg}\n`);
}
function fail(msg) {
  process.stderr.write(`[错误] ${msg}\n`);
  process.exit(1);
}
function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(p);
    else if (entry.isFile()) total += fs.statSync(p).size;
  }
  return total;
}
/**
 * 递归拷贝目录/文件。
 * 注意：不能用 fs.cpSync —— 实测 Node 22.24 在 Windows 上目标路径含中文时 cpSync 会静默不拷贝
 * （本仓库路径「双人每日热量减肥app」含中文）；用 mkdir/copyFile/readdir 自己递归则正常。
 */
function copyTree(src, dst) {
  const st = fs.lstatSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) copyTree(path.join(src, entry), path.join(dst, entry));
  } else if (st.isSymbolicLink()) {
    fail(`拷贝源中存在符号链接/联接点：${src}`);
  } else {
    fs.copyFileSync(src, dst);
  }
}
function run(cmd, cmdArgs, cwd = ROOT) {
  log(`$ ${cmd} ${cmdArgs.join(' ')}`);
  // Windows 上 .cmd/.bat 必须经 cmd.exe 执行（直接 spawn 会 EINVAL）。
  let r;
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd)) {
    const quote = (s) => (/[\s"&|<>^()]/.test(String(s)) ? `"${String(s).replace(/"/g, '\\"')}"` : String(s));
    // cmd /s /c 的经典写法：整体再包一层引号 + windowsVerbatimArguments 避免 Node 二次转义。
    const line = `""${cmd}" ${cmdArgs.map(quote).join(' ')}"`;
    r = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], {
      cwd,
      stdio: 'inherit',
      windowsVerbatimArguments: true,
    });
  } else {
    r = spawnSync(cmd, cmdArgs, { cwd, stdio: 'inherit' });
  }
  if (r.status !== 0) fail(`命令失败（exit=${r.status}）：${cmd} ${cmdArgs.join(' ')}`);
}

function findNodeDir() {
  for (const d of NODE_DIR_CANDIDATES) {
    if (fs.existsSync(path.join(d, 'node.exe'))) return d;
  }
  fail('找不到 Node 22 的 node.exe（可用环境变量 NODE22_DIR / NODE22_EXE 指定）。');
}
function findPnpm() {
  const candidates = [
    process.env.PNPM_EXE,
    path.join(path.dirname(process.execPath), process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'),
    process.platform === 'win32' ? path.join(process.env.APPDATA ?? '', 'npm', 'pnpm.cmd') : null,
    '/usr/local/bin/pnpm',
    '/opt/homebrew/bin/pnpm',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  const probe = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['pnpm'], { encoding: 'utf8' });
  if (probe.status === 0 && probe.stdout.trim()) {
    const first = probe.stdout.trim().split(/\r?\n/)[0].trim();
    if (first && fs.existsSync(first)) return first;
  }
  fail('找不到 pnpm（构建便携包需要 pnpm 9；可用环境变量 PNPM_EXE 指定）。');
}

/** 确认便携包里没有符号链接 / 联接点（换机器后绝对路径链接会失效）。 */
function assertNoLinks(dir) {
  const bad = [];
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink()) {
        bad.push(p);
        continue;
      }
      if (st.isDirectory()) walk(p);
    }
  };
  walk(dir);
  if (bad.length > 0) fail(`便携包内存在符号链接/联接点（换机器会失效）：\n  ${bad.slice(0, 5).join('\n  ')}`);
}

const USAGE_TXT = `热量PK 后端 · 便携版（Windows，自带 Node 22，无需安装任何软件）
=====================================================================
这个文件夹就是「后端服务」：把它放到能运行 LoliaFrp 内网穿透的那台 Windows 电脑上，
手机安装「公网版 APK」即可直接连你的公网地址（App 内不再有服务器地址设置）：
  公网版 APK：artifacts/apk/reliang-pk-1.0.0-public.apk   （默认服务器 https://pk.example.com）
  USB 调试版 APK：artifacts/apk/reliang-pk-1.0.0-debug.apk （默认服务器 http://127.0.0.1:13579，需 USB 线 + 电脑执行 adb reverse tcp:13579 tcp:13579）

一、放到家里电脑上并启动
1. 把压缩包整体解压到任意目录（不要删改里面的文件）。
2. 确认 LoliaFrp 里「热量PK」隧道：
     类型：HTTPS     本地地址：127.0.0.1:13579     远程域名：pk.example.com
   （本地端口必须与 .env 里的 PORT 一致，当前是 13579；如改了端口，两处要一起改。）
3. 双击「启动后端.cmd」。
   - 首次运行会询问是否添加 Windows 防火墙规则（放行端口 13579）：输入 Y 回车（会弹一次管理员确认）。
   - 看到「热量PK 后端已启动」与「健康检查：http://127.0.0.1:13579/api/health」即成功。
   - 保持这个黑色窗口开着；关掉窗口 = 停止后端。窗口里会显示手机该填的地址。
4. 验证公网链路：手机用流量（不要连家里 Wi-Fi）在浏览器打开
      https://pk.example.com/api/health
   能看到 {"ok":true,...} 就说明公网通了；然后在手机上安装本包里的
      artifacts/apk/reliang-pk-1.0.0-public.apk
   打开 App 即可直接登录/注册（默认就连 https://pk.example.com，无需填地址）。
   若你之前装过旧版 APK（或在别处构建过），请先卸载旧版再装，确保用的是公网版。

二、配置 / 修改 AI（可选）
- 双击「配置AI.cmd」：可改 AI 服务商 / API Key / 模型 / 端口 / 管理员联系方式，保存后自动启动。
- 当前 .env 已配好 DeepSeek（AI_MOCK=0）。想临时不调 AI、改用内置 Mock：
  双击「配置AI.cmd」选「改用 Mock 模式启动」，或把 .env 里 AI_MOCK 改成 1；改回真实 AI 把 AI_MOCK 改回 0。
- 真实 AI 的 Key 在 .env 里——请勿把本文件夹 / 压缩包发给别人。换 Key 用「配置AI.cmd」重填。

三、本机验证（可选）
- 家里这台电脑上打开：http://127.0.0.1:13579/api/health
- 手机流量打不开 https://pk.example.com/api/health 时，依次检查：
  1) 后端窗口是否还开着；
  2) LoliaFrp 里「热量PK」隧道是否「运行中」、本地地址是否 127.0.0.1:13579、远程域名是否 pk.example.com；
  3) 域名 DNS 里 pk → jp-1.node.example.com 的 CNAME 是否启用（TTL 10 分钟生效）；
  4) 家里电脑防火墙是否放行了 13579（上次点了 N 的话，重新双击「启动后端.cmd」并输入 Y）。

四、常见问题
- 13579 被占用：双击「配置AI.cmd」→「修改端口」改成别的（如 13580），同时把 LoliaFrp 隧道的本地地址改成 127.0.0.1:13580。
- 同一 Wi-Fi 下想直连（不走公网）：App 没有地址设置，需要用你电脑的局域网地址重新构建 APK
    VITE_DEFAULT_SERVER=http://<电脑局域网IP>:13579 pnpm --filter @reliang-pk/mobile build → cap sync android → 重打 APK
  （或直接用公网版 APK 走 https://pk.example.com）。
- 改了端口/域名：后端 .env 与 Lolia 隧道本地地址改完后，公网版 APK 也要用新的 VITE_DEFAULT_SERVER=https://<新域名> 重打
  （MANUAL §9 有完整命令）；否则 App 仍连旧地址。
- 数据：账号 / 食物 / 体重 / 图片都在本文件夹 data/ 里；整个文件夹拷走即可搬家。
  想全新开始：停掉后端后删掉 data 目录（会清空账号，需要重新注册）。
- 停止后端：关掉「启动后端.cmd」的窗口，或在窗口内按 Ctrl+C。
- 开机自动启动：给「启动后端.cmd」建快捷方式，放到 Win+R → shell:startup 打开的文件夹里。
- 本包已自带 node\\node.exe（Node 22），电脑上已有的 Node / pnpm 都不需要。

（版本 1.0.0）
`;

function main() {
  if (process.platform !== 'win32') fail('便携包目前仅支持在 Windows 上构建（产物是 Windows 便携版）。');
  const nodeDir = findNodeDir();
  const pnpm = findPnpm();
  log(`仓库：${ROOT}`);
  log(`Node：${nodeDir}`);

  fs.rmSync(BUNDLE_DIR, { recursive: true, force: true });
  fs.rmSync(ZIP_FILE, { force: true });
  fs.mkdirSync(path.join(BUNDLE_DIR, 'apps'), { recursive: true });

  // 1) 生产依赖（hoisted：扁平 node_modules，无任何符号链接，可直接拷贝/压缩）
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reliang-pk-portable-'));
  try {
    run(pnpm, ['--filter', '@reliang-pk/server', 'deploy', '--prod', '--config.node-linker=hoisted', tmp]);
    copyTree(tmp, path.join(BUNDLE_DIR, 'apps', 'server'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const serverOut = path.join(BUNDLE_DIR, 'apps', 'server');
  for (const extra of ['src', 'tests', 'tsconfig.json', 'vitest.config.ts', '.env.example', 'Dockerfile', 'node_modules/.pnpm']) {
    fs.rmSync(path.join(serverOut, extra), { recursive: true, force: true });
  }
  for (const required of ['dist/index.js', 'package.json', 'node_modules/sharp', 'node_modules/@node-rs/argon2']) {
    if (!fs.existsSync(path.join(serverOut, required))) fail(`便携包缺少服务端文件：apps/server/${required}`);
  }

  // 2) 自带 Node 22
  fs.mkdirSync(path.join(BUNDLE_DIR, 'node'), { recursive: true });
  fs.copyFileSync(path.join(nodeDir, 'node.exe'), path.join(BUNDLE_DIR, 'node', 'node.exe'));

  // 3) 启动脚本 / 批处理
  fs.mkdirSync(path.join(BUNDLE_DIR, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'scripts', 'start-backend.mjs'), path.join(BUNDLE_DIR, 'scripts', 'start-backend.mjs'));
  for (const name of ['启动后端.cmd', '配置AI.cmd']) {
    if (!fs.existsSync(path.join(ROOT, name))) fail(`缺少 ${name}`);
    fs.copyFileSync(path.join(ROOT, name), path.join(BUNDLE_DIR, name));
  }

  // 4) 配置（含真实 AI 配置；缺失则跳过并提示用 配置AI.cmd 首配）
  if (fs.existsSync(path.join(ROOT, '.env'))) {
    fs.copyFileSync(path.join(ROOT, '.env'), path.join(BUNDLE_DIR, '.env'));
  } else {
    log('提示：仓库根没有 .env（便携包首次启动时用「配置AI.cmd」或「启动后端.cmd」生成）。');
  }

  // 5) 数据（账号 / 食物 / 体重 / 图片；WAL 为空时只拷 app.db）
  const dataSrc = path.join(ROOT, 'data');
  if (!noData && fs.existsSync(path.join(dataSrc, 'app.db'))) {
    const dataDst = path.join(BUNDLE_DIR, 'data');
    fs.mkdirSync(dataDst, { recursive: true });
    fs.copyFileSync(path.join(dataSrc, 'app.db'), path.join(dataDst, 'app.db'));
    const wal = path.join(dataSrc, 'app.db-wal');
    if (fs.existsSync(wal) && fs.statSync(wal).size > 0) {
      log('提示：data/app.db-wal 非空（后端可能仍在运行）。请先停掉后端再重新构建，或忽略此提示（可能丢最近写入）。');
      fs.copyFileSync(wal, path.join(dataDst, 'app.db-wal'));
    }
    if (fs.existsSync(path.join(dataSrc, 'uploads'))) {
      copyTree(path.join(dataSrc, 'uploads'), path.join(dataDst, 'uploads'));
    }
  } else {
    log('提示：未包含 data/（仓库根没有 data/app.db，或传了 --no-data）；便携包首次启动会新建空数据库。');
  }

  // 6) 手机安装包（公网版 + USB 调试版，方便在新手机安装）
  const apkDst = path.join(BUNDLE_DIR, 'artifacts', 'apk');
  for (const name of ['reliang-pk-1.0.0-public.apk', 'reliang-pk-1.0.0-debug.apk']) {
    const apk = path.join(ROOT, 'artifacts', 'apk', name);
    if (!fs.existsSync(apk)) {
      log(`提示：未找到 ${name}（可选；${name === 'reliang-pk-1.0.0-public.apk' ? '公网版需用 VITE_DEFAULT_SERVER=https://pk.example.com 构建' : 'USB 调试版按 MANUAL §9 构建'}）`);
      continue;
    }
    fs.mkdirSync(apkDst, { recursive: true });
    fs.copyFileSync(apk, path.join(apkDst, name));
  }

  // 7) 使用说明
  fs.writeFileSync(path.join(BUNDLE_DIR, '使用说明.txt'), `\uFEFF${USAGE_TXT}`, 'utf8');

  // 8) 校验并打包
  assertNoLinks(path.join(BUNDLE_DIR, 'apps', 'server', 'node_modules'));
  const size = dirSize(BUNDLE_DIR);
  log(`便携包目录：${BUNDLE_DIR}（${mb(size)}）`);
  if (noZip) return;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  run('tar.exe', ['-a', '-c', '-f', ZIP_FILE, '-C', OUT_DIR, BUNDLE_NAME], OUT_DIR);
  log(`便携包压缩文件：${ZIP_FILE}（${mb(fs.statSync(ZIP_FILE).size)}）`);
  log('完成。把 zip 拷到目标 Windows 机器解压 → 双击「启动后端.cmd」即可。');
}

main();
