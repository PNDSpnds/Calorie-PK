#!/usr/bin/env node
/**
 * 热量PK 后端一键启动器（Windows 批处理「启动后端.cmd」的引擎；macOS/Linux 也可直接 `node scripts/start-backend.mjs`）。
 *
 * 它做这些事：
 *  1) 首次运行：引导配置（Mock 模式 / 真实 AI 服务商 / 端口等），写入仓库根目录 `.env`（已被 .gitignore 忽略）；
 *  2) 后续运行：读取 `.env` 直接启动（幂等；检测到已在运行则复用并提示）；
 *  3) 自动准备：缺依赖时 `pnpm install`；dist 缺失/过期时自动构建服务端；
 *  4) 自动打通手机连接：检测局域网 IP、已连接的 USB 设备（adb reverse）、Windows 防火墙放行（可交互确认）；
 *  5) 打印「手机 App 连哪里、AI 当前是什么模式、数据放哪里」与停止方式。
 *
 * 用法：
 *   node scripts/start-backend.mjs                 # 有配置则直接启动；无配置则交互配置
 *   node scripts/start-backend.mjs --setup         # 强制进入配置菜单（改 AI / 端口 / 管理员联系方式）
 *   node scripts/start-backend.mjs --mock          # 用 Mock 模式写配置并启动（不调用真实 AI）
 *   node scripts/start-backend.mjs --port 8790     # 修改端口并启动
 *   node scripts/start-backend.mjs --no-prompt     # 非交互：不询问防火墙/回车
 *   node scripts/start-backend.mjs --no-firewall   # 不处理防火墙（只打印手动命令）
 *   node scripts/start-backend.mjs --no-adb        # 不自动执行 adb reverse
 *   node scripts/start-backend.mjs --rebuild       # 强制重新构建服务端
 *   node scripts/start-backend.mjs --help
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline/promises';

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '..');
const ENV_FILE = path.join(ROOT, '.env');
const SERVER_DIR = path.join(ROOT, 'apps', 'server');
const DIST_INDEX = path.join(SERVER_DIR, 'dist', 'index.js');
const APK_FILE = path.join(ROOT, 'artifacts', 'apk', 'reliang-pk-1.0.0-debug.apk');

const DEFAULT_PORT = 8787;
const DEFAULT_HOST = '0.0.0.0';
const DEFAULT_TIMEZONE = 'Asia/Shanghai';

/** 本机一键启动固定使用 development（生产部署见 MANUAL §7：Docker / systemd）。 */
const LOCAL_BASE = {
  NODE_ENV: 'development',
  HOST: DEFAULT_HOST,
  APP_TIMEZONE: DEFAULT_TIMEZONE,
  LOG_LEVEL: 'warn',
  DATABASE_PATH: './data/app.db',
  UPLOAD_DIR: './data/uploads',
  TEMP_DIR: './data/tmp',
};

const AI_KEYS = ['AI_MOCK', 'AI_PROVIDER', 'AI_BASE_URL', 'AI_API_KEY', 'AI_MODEL', 'AI_VISION_MODEL', 'AI_TEXT_MODEL', 'AI_JSON_MODE'];
const MANAGED_KEYS = [...Object.keys(LOCAL_BASE), 'PORT', 'ADMIN_CONTACT', ...AI_KEYS];

const PRESETS = [
  { key: 'openai', name: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini', hint: '官方接口；需网络可访问' },
  { key: 'dashscope', name: '通义千问 · 阿里云百炼', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-vl-plus', hint: '阿里云百炼控制台创建 API Key；视觉模型如 qwen-vl-plus / qwen-vl-max' },
  { key: 'zhipu', name: '智谱 BigModel', url: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-4v-flash', hint: 'glm-4v-flash 支持图片；模型名以智谱控制台为准' },
  { key: 'siliconflow', name: '硅基流动 SiliconFlow', url: 'https://api.siliconflow.cn/v1/chat/completions', model: 'Qwen/Qwen2.5-VL-72B-Instruct', hint: '国产聚合；视觉模型如 Qwen/Qwen2.5-VL-72B-Instruct / Qwen/Qwen2.5-VL-7B-Instruct' },
  { key: 'kimi', name: 'Kimi · 月之暗面', url: 'https://api.moonshot.cn/v1/chat/completions', model: 'kimi-k3.1-pro', hint: '模型名以 Kimi 控制台为准（需支持图片输入）' },
  { key: 'openrouter', name: 'OpenRouter', url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini', hint: '聚合平台；可换成任意支持图片的模型' },
];

// ───────────────────────────── 小工具 ─────────────────────────────

function c(text) {
  return text;
}
function line(text = '') {
  console.log(text);
}
function rule() {
  line('─'.repeat(60));
}
function banner(title) {
  line('');
  line('═'.repeat(60));
  line(`  ${title}`);
  line('═'.repeat(60));
}
function maskKey(key) {
  if (!key) return '(未设置)';
  const k = String(key);
  if (k.length <= 8) return '****';
  return `${k.slice(0, 3)}…${k.slice(-4)}`;
}
function isPlaceholder(value) {
  if (!value) return false;
  return /replace-with|your-key|example\.com|sk-xxx/i.test(value);
}
function parseEnvText(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}
function formatEnvValue(value) {
  const v = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (v === '') return '';
  if (/[\s#"'\\]/.test(v)) return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return v;
}
/** 合并写入 .env：保留已有注释/未知键，只更新给定键。 */
function upsertEnvText(existingText, updates) {
  const lines = existingText ? existingText.replace(/\r\n/g, '\n').split('\n') : [];
  const pending = new Map(Object.entries(updates));
  const out = [];
  for (const ln of lines) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(ln);
    if (m && pending.has(m[1])) {
      const key = m[1];
      out.push(`${key}=${formatEnvValue(pending.get(key))}`);
      pending.delete(key);
    } else {
      out.push(ln);
    }
  }
  // 去掉末尾多余空行
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  if (pending.size) {
    if (out.length) out.push('');
    for (const [k, v] of pending) out.push(`${k}=${formatEnvValue(v)}`);
  }
  return `${out.join('\n')}\n`;
}
function freshEnvHeader() {
  return [
    '# ============================================================',
    '# 热量PK 本机后端配置（由「启动后端.cmd / 配置AI.cmd」生成，可手动编辑）',
    '#  - 本文件已被 .gitignore 忽略，包含 API Key，请勿提交或外传；换机器重新配置即可。',
    '#  - 本机一键启动固定 NODE_ENV=development；生产/Docker 部署请使用 .env.example 模板（见 MANUAL §7）。',
    '#  - 数据默认放在仓库根目录 data/ 下（相对启动时的工作目录；启动器固定以仓库根为工作目录）。',
    '# ============================================================',
    '',
  ].join('\n');
}
function readEnvFile() {
  try {
    return parseEnvText(fs.readFileSync(ENV_FILE, 'utf8'));
  } catch {
    return null;
  }
}
/** 把 .env 值映射成本机运行配置（固定 development + 本地数据目录）。 */
function toLocalConfig(env) {
  const e = env ?? {};
  return {
    NODE_ENV: 'development',
    PORT: /^\d+$/.test(String(e.PORT ?? '')) ? String(e.PORT) : String(DEFAULT_PORT),
    HOST: e.HOST && e.HOST.trim() ? e.HOST.trim() : DEFAULT_HOST,
    APP_TIMEZONE: e.APP_TIMEZONE && e.APP_TIMEZONE.trim() ? e.APP_TIMEZONE.trim() : DEFAULT_TIMEZONE,
    LOG_LEVEL: 'warn',
    DATABASE_PATH: e.DATABASE_PATH && !/^\/app\//.test(e.DATABASE_PATH) ? e.DATABASE_PATH : './data/app.db',
    UPLOAD_DIR: e.UPLOAD_DIR && !/^\/app\//.test(e.UPLOAD_DIR) ? e.UPLOAD_DIR : './data/uploads',
    TEMP_DIR: e.TEMP_DIR && !/^\/app\//.test(e.TEMP_DIR) ? e.TEMP_DIR : './data/tmp',
    ADMIN_CONTACT: e.ADMIN_CONTACT ?? '',
    // 与后端 config.ts 口径一致：development 下未显式写 AI_MOCK 时默认 Mock；显式 AI_MOCK=0 才走真实 AI。
    AI_MOCK: e.AI_MOCK === '0' ? '0' : '1',
    AI_PROVIDER: 'openai-compatible',
    AI_BASE_URL: (e.AI_BASE_URL ?? '').trim(),
    AI_API_KEY: (e.AI_API_KEY ?? '').trim(),
    AI_MODEL: (e.AI_MODEL ?? '').trim(),
    AI_VISION_MODEL: (e.AI_VISION_MODEL ?? '').trim(),
    AI_TEXT_MODEL: (e.AI_TEXT_MODEL ?? '').trim(),
    AI_JSON_MODE: e.AI_JSON_MODE === '0' ? '0' : '1',
  };
}
function localUpdates(cfg) {
  return {
    ...LOCAL_BASE,
    PORT: cfg.PORT,
    HOST: cfg.HOST,
    APP_TIMEZONE: cfg.APP_TIMEZONE,
    ADMIN_CONTACT: cfg.ADMIN_CONTACT ?? '',
    AI_MOCK: cfg.AI_MOCK,
    AI_PROVIDER: 'openai-compatible',
    AI_BASE_URL: cfg.AI_BASE_URL ?? '',
    AI_API_KEY: cfg.AI_API_KEY ?? '',
    AI_MODEL: cfg.AI_MODEL ?? '',
    AI_VISION_MODEL: cfg.AI_VISION_MODEL ?? '',
    AI_TEXT_MODEL: cfg.AI_TEXT_MODEL ?? '',
    AI_JSON_MODE: cfg.AI_JSON_MODE ?? '1',
  };
}
/**
 * 判断 AI 配置是否可用（与 apps/server/src/config.ts 的 AI 校验口径一致；只关心本机 development 模式）。
 * 返回 { ok, mode: 'mock'|'real', reason? }。
 */
function aiState(cfg) {
  if (cfg.AI_MOCK === '1') return { ok: true, mode: 'mock' };
  const missing = [];
  if (!cfg.AI_BASE_URL) missing.push('AI_BASE_URL');
  if (!cfg.AI_API_KEY) missing.push('AI_API_KEY');
  if (!cfg.AI_MODEL && !(cfg.AI_VISION_MODEL && cfg.AI_TEXT_MODEL)) missing.push('AI_MODEL（或同时填 AI_VISION_MODEL 与 AI_TEXT_MODEL）');
  if (missing.length) return { ok: false, mode: 'real', reason: `真实 AI 配置不完整，缺少：${missing.join('、')}` };
  if (isPlaceholder(cfg.AI_BASE_URL) || isPlaceholder(cfg.AI_API_KEY)) {
    return { ok: false, mode: 'real', reason: '检测到 .env 仍是模板示例值（请运行「配置AI.cmd」填写真实地址与 Key）' };
  }
  if (!/^https?:\/\//i.test(cfg.AI_BASE_URL)) return { ok: false, mode: 'real', reason: 'AI_BASE_URL 需以 http:// 或 https:// 开头' };
  return { ok: true, mode: 'real' };
}
function describeAi(cfg) {
  const state = aiState(cfg);
  if (state.mode === 'mock') return 'Mock 模拟识别（不调用真实 AI）';
  const preset = PRESETS.find((p) => cfg.AI_BASE_URL.startsWith(p.url.replace('/chat/completions', '')));
  const provider = preset ? preset.name : '自定义服务商';
  const model = cfg.AI_MODEL || `${cfg.AI_VISION_MODEL}（照片）/ ${cfg.AI_TEXT_MODEL}（文字）`;
  return `真实 AI：${provider} · 模型 ${model} · Key ${maskKey(cfg.AI_API_KEY)}`;
}
function saveConfig(cfg) {
  const existing = (() => {
    try {
      return fs.readFileSync(ENV_FILE, 'utf8');
    } catch {
      return '';
    }
  })();
  const text = existing.trim() ? upsertEnvText(existing, localUpdates(cfg)) : `${freshEnvHeader()}${upsertEnvText('', localUpdates(cfg))}`;
  fs.writeFileSync(ENV_FILE, text, 'utf8');
}

// ───────────────────────────── Node / 依赖 / 构建 ─────────────────────────────

function nodeMajor() {
  return Number(process.versions.node.split('.')[0]);
}
function findNode22() {
  const candidates = [
    process.env.RELIANG_PK_NODE,
    process.env.NODE22_EXE,
    path.join(ROOT, 'node', 'node.exe'),
    path.join(ROOT, 'runtime', 'node.exe'),
    'C:\\oc-build\\node-v22.24.0-win-x64\\node.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'nodejs', 'node.exe'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (candidate !== process.execPath && fs.existsSync(candidate)) return candidate;
    } catch {
      /* ignore */
    }
  }
  return null;
}
/** 如果当前不是 Node 22 且本机另有 Node 22，则自动换用 Node 22 重新执行自身（依赖是按 Node 22 安装的原生模块）。 */
async function ensureNodeVersion() {
  const major = nodeMajor();
  if (major === 22 || process.env.RELIANG_PK_NODE_REEXEC === '1') return;
  const alt = findNode22();
  if (alt) {
    line(`提示：当前 Node ${process.version} 不是 Node 22，正在自动改用 ${alt} 启动…`);
    const result = spawnSync(alt, [SELF, ...process.argv.slice(2)], {
      stdio: 'inherit',
      env: { ...process.env, RELIANG_PK_NODE_REEXEC: '1' },
    });
    process.exit(result.status ?? 1);
  }
  if (major < 22) {
    line(`[错误] 需要 Node 22 或更高版本（当前 ${process.version}）；服务端使用内置 node:sqlite。`);
    line(isPortableBundle() ? '       便携包请直接双击解压目录里的「启动后端.cmd」（自带 node\\node.exe）。' : '       请安装 Node 22 LTS，或设置环境变量 NODE22_EXE 指向 node.exe 的完整路径后重试。');
    process.exit(1);
  }
  line(`提示：当前 Node ${process.version} 不是 Node 22；已安装的原生依赖（sharp / argon2）可能与之不兼容。`);
  line('       若启动失败，请安装 Node 22 LTS，或设置 NODE22_EXE 后重试。');
}
function findPnpm() {
  const candidates = [
    process.env.PNPM_EXE,
    path.join(path.dirname(process.execPath), process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'),
    process.platform === 'win32' ? path.join(process.env.APPDATA ?? '', 'npm', 'pnpm.cmd') : null,
    '/usr/local/bin/pnpm',
    '/opt/homebrew/bin/pnpm',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  const probe = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['pnpm'], { encoding: 'utf8' });
  if (probe.status === 0 && probe.stdout.trim()) {
    const first = probe.stdout.trim().split(/\r?\n/)[0].trim();
    if (first && fs.existsSync(first)) return first;
  }
  return null;
}
function quoteForCmd(arg) {
  const s = String(arg);
  return /[\s"&|<>^()]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}
/** 运行 pnpm（Windows 上是 .cmd，需要经 cmd.exe 执行）。 */
function runPnpm(pnpm, args, cwd = ROOT) {
  line(`$ pnpm ${args.join(' ')}`);
  if (process.platform === 'win32') {
    // cmd /s /c 的经典写法：整体再包一层引号 + windowsVerbatimArguments 避免 Node 二次转义。
    const cmdline = `""${pnpm}" ${args.map(quoteForCmd).join(' ')}"`;
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', cmdline], {
      cwd,
      stdio: 'inherit',
      windowsVerbatimArguments: true,
    });
  }
  return spawnSync(pnpm, args, { cwd, stdio: 'inherit' });
}
function ensureDeps() {
  // 便携包（仓库根无 node_modules，依赖随 apps/server/node_modules 分发）：已带齐依赖，无需 pnpm install。
  if (isPortableBundle()) return;
  const serverHasModules = fs.existsSync(path.join(SERVER_DIR, 'node_modules'));
  const rootHasModules = fs.existsSync(path.join(ROOT, 'node_modules'));
  if (serverHasModules && rootHasModules && fs.existsSync(path.join(ROOT, 'node_modules', 'typescript'))) return;
  line('• 首次运行：检测到依赖尚未安装，正在执行 pnpm install（需要联网，约 1–2 分钟）…');
  const pnpm = findPnpm();
  if (!pnpm) {
    line('[错误] 未找到 pnpm。请先安装 pnpm 9（`npm i -g pnpm@9` 或 `corepack enable`），或直接运行 `pnpm install` 后再试。');
    process.exit(1);
  }
  const result = runPnpm(pnpm, ['install', '--frozen-lockfile']);
  if (result.status !== 0) {
    line('[错误] 依赖安装失败；请检查网络后重试，或手动在仓库根目录运行 `pnpm install`。');
    process.exit(1);
  }
}
function walkNewestMtime(target, newest = { t: 0, file: '' }) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return newest;
  }
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) {
      if (entry === 'node_modules' || entry === 'dist' || entry.startsWith('.')) continue;
      walkNewestMtime(path.join(target, entry), newest);
    }
  } else if (stat.mtimeMs > newest.t) {
    newest.t = stat.mtimeMs;
    newest.file = target;
  }
  return newest;
}
/** 便携包判定：解压目录里没有仓库根 node_modules，但 apps/server/node_modules 随包提供（无源码/构建工具/pnpm）。 */
function isPortableBundle() {
  return !fs.existsSync(path.join(ROOT, 'node_modules')) && fs.existsSync(path.join(SERVER_DIR, 'node_modules'));
}
function buildIsStale() {
  if (isPortableBundle()) return false; // 便携包无源码与构建工具，dist 随包提供
  if (!fs.existsSync(DIST_INDEX)) return true;
  let distMtime = 0;
  try {
    distMtime = fs.statSync(DIST_INDEX).mtimeMs;
  } catch {
    return true;
  }
  // 入口文件可能被拆成多个 chunk：取 dist 下最新文件的 mtime 作为构建时间
  try {
    for (const f of fs.readdirSync(path.join(SERVER_DIR, 'dist'))) {
      const t = fs.statSync(path.join(SERVER_DIR, 'dist', f)).mtimeMs;
      if (t > distMtime) distMtime = t;
    }
  } catch {
    /* ignore */
  }
  const sources = [
    path.join(SERVER_DIR, 'src'),
    path.join(SERVER_DIR, 'migrations'),
    path.join(SERVER_DIR, 'config'),
    path.join(SERVER_DIR, 'package.json'),
    path.join(SERVER_DIR, 'tsconfig.json'),
  ];
  let newest = 0;
  for (const s of sources) newest = Math.max(newest, walkNewestMtime(s).t);
  return newest > distMtime;
}
function ensureBuild(forceRebuild) {
  if (isPortableBundle()) {
    if (!fs.existsSync(DIST_INDEX)) {
      line('[错误] 便携包缺少服务端构建产物 apps/server/dist/index.js，请重新解压完整压缩包。');
      process.exit(1);
    }
    if (forceRebuild) line('提示：便携包模式已包含构建产物，跳过 --rebuild。');
    return;
  }
  if (!forceRebuild && !buildIsStale()) return;
  line(forceRebuild ? '• 正在重新构建服务端（--rebuild）…' : '• 检测到服务端源码有更新 / 尚未构建，正在构建 apps/server …');
  const pnpm = findPnpm();
  let ok = false;
  if (pnpm) {
    const r = runPnpm(pnpm, ['--filter', '@reliang-pk/server', 'build']);
    ok = r.status === 0;
  }
  if (!ok) {
    const tscJs = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
    if (fs.existsSync(tscJs)) {
      line('$ node node_modules/typescript/bin/tsc -p tsconfig.json  (apps/server)');
      const r = spawnSync(process.execPath, [tscJs, '-p', 'tsconfig.json'], { cwd: SERVER_DIR, stdio: 'inherit' });
      ok = r.status === 0;
    }
  }
  if (!ok || !fs.existsSync(DIST_INDEX)) {
    line('[错误] 服务端构建失败。可在仓库根手动运行：pnpm --filter @reliang-pk/server build');
    process.exit(1);
  }
  line('• 服务端构建完成。');
}
/** 在 Node 版本与已安装依赖不匹配时给出可读错误（原生模块 sharp / argon2 是按 Node 22 ABI 安装的）。 */
function preflightNativeModules() {
  const require = createRequire(path.join(SERVER_DIR, 'package.json'));
  // 服务端实际用到的原生/内置依赖：sharp（图片处理）、@node-rs/argon2（密码哈希）、node:sqlite（Node 22.5+ 内置）。
  // 注意：不要 require('node:sqlite')，否则会在启动器进程里触发 ExperimentalWarning；按版本号判断即可。
  const [nodeMajorVer, nodeMinorVer] = process.versions.node.split('.').map(Number);
  const hasSqlite = nodeMajorVer > 22 || (nodeMajorVer === 22 && nodeMinorVer >= 5);
  if (!hasSqlite) {
    line(`[错误] 当前 Node ${process.version} 不支持内置 node:sqlite，需要 Node 22.5 或更新的 22 LTS。`);
    line('       请用 Node 22 LTS 启动（「启动后端.cmd」会优先使用 C:\\oc-build\\node-v22.24.0-win-x64\\node.exe），');
    line('       或设置环境变量 NODE22_EXE 指向 Node 22 的 node.exe 后重试。');
    process.exit(1);
  }
  for (const mod of ['sharp', '@node-rs/argon2']) {
    try {
      require(mod);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (/NODE_MODULE_VERSION|different Node\.js version|was compiled against/i.test(msg)) {
        line(`[错误] 当前 Node ${process.version} 与已安装的原生依赖（${mod}）不兼容：依赖是为 Node 22 安装的。`);
        line('       请用 Node 22 启动（「启动后端.cmd」会优先使用 C:\\oc-build\\node-v22.24.0-win-x64\\node.exe），');
        line('       或设置环境变量 NODE22_EXE 指向 Node 22 的 node.exe 后重试。');
        process.exit(1);
      }
      line(`[错误] 无法加载服务端依赖 ${mod}：${msg}`);
      line(isPortableBundle() ? '       便携包请重新解压完整压缩包（apps/server/node_modules 缺失或损坏）。' : '       请在仓库根运行 `pnpm install` 后重试。');
      process.exit(1);
    }
  }
}

// ───────────────────────────── 网络 / 端口 / 防火墙 / adb ─────────────────────────────

function lanIps() {
  const result = [];
  const ifaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;
      result.push({ name, address: a.address });
    }
  }
  const rank = (ip) => {
    if (/^192\.168\./.test(ip)) return 0;
    if (/^10\./.test(ip)) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    return 3;
  };
  result.sort((x, y) => rank(x.address) - rank(y.address));
  return result;
}
function isPortOpen(port, host = '127.0.0.1', timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    let settled = false;
    const done = (v) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(v);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}
async function healthCheck(port, timeoutMs = 1500) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    if (json && json.name === '热量PK') return json;
    return null;
  } catch {
    return null;
  }
}
function findAdb() {
  const candidates = [
    process.env.ADB_EXE,
    process.env.ANDROID_HOME ? path.join(process.env.ANDROID_HOME, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb') : null,
    process.env.ANDROID_SDK_ROOT ? path.join(process.env.ANDROID_SDK_ROOT, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb') : null,
    process.platform === 'win32' ? 'C:\\oc-build\\android-sdk\\platform-tools\\adb.exe' : null,
    process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk', 'platform-tools', 'adb.exe') : null,
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  const probe = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['adb'], { encoding: 'utf8' });
  if (probe.status === 0 && probe.stdout.trim()) {
    const first = probe.stdout.trim().split(/\r?\n/)[0].trim();
    if (first && fs.existsSync(first)) return first;
  }
  return null;
}
/** 为已连接的 USB 设备执行 adb reverse（手机上的 127.0.0.1:PORT 转发到本机后端）。返回设备列表。 */
function setupAdbReverse(port) {
  const adb = findAdb();
  if (!adb) return { available: false, devices: [] };
  const list = spawnSync(adb, ['devices'], { encoding: 'utf8' });
  if (list.status !== 0) return { available: true, devices: [] };
  const devices = list.stdout
    .split(/\r?\n/)
    .map((l) => /^(\S+)\tdevice\s*$/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => m[1]);
  if (!devices.length) return { available: true, devices: [] };
  for (const serial of devices) {
    const r = spawnSync(adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], { encoding: 'utf8' });
    if (r.status !== 0) {
      line(`  （adb reverse 失败：${(r.stderr || r.stdout || '').trim() || '未知错误'}；如用 USB 连接请手动执行 adb reverse tcp:${port} tcp:${port}）`);
    }
  }
  return { available: true, devices };
}
function firewallRuleName(port) {
  return `ReliangPK-Backend-${port}`;
}
function firewallRuleExists(port) {
  if (process.platform !== 'win32') return true;
  const name = firewallRuleName(port);
  const r = spawnSync('netsh.exe', ['advfirewall', 'firewall', 'show', 'rule', `name=${name}`], { encoding: 'utf8', windowsHide: true });
  return r.status === 0;
}
function firewallManualCommand(port) {
  const name = firewallRuleName(port);
  return `netsh advfirewall firewall add rule name="${name}" dir=in action=allow protocol=TCP localport=${port} profile=private`;
}
async function setupFirewall(port, { interactive, noFirewall }) {
  if (process.platform !== 'win32') return;
  if (firewallRuleExists(port)) {
    line(`• Windows 防火墙：已存在放行规则 ${firewallRuleName(port)}`);
    return;
  }
  if (noFirewall) {
    line(`• Windows 防火墙：未放行端口 ${port}（已跳过）。若手机 Wi-Fi 连不上，请以管理员身份运行：`);
    line(`    ${firewallManualCommand(port)}`);
    return;
  }
  line('');
  line(`• 尚未放行 Windows 防火墙端口 ${port}：手机通过 Wi-Fi 连接时可能被拦截。`);
  if (!interactive) {
    line(`  如需 Wi-Fi 直连，请以管理员身份运行：`);
    line(`    ${firewallManualCommand(port)}`);
    line('  或让手机改用 USB 连接（脚本会自动 adb reverse）。');
    return;
  }
  const answer = (await askRaw(`  是否自动添加防火墙入站规则（仅专用网络；会弹出管理员授权）？[Y/n] `)).trim().toLowerCase();
  if (answer === 'n' || answer === 'no') {
    line(`  已跳过。之后可手动以管理员身份运行：${firewallManualCommand(port)}`);
    return;
  }
  line('  正在请求管理员授权，请在弹出的窗口中点击「是」…');
  const name = firewallRuleName(port);
  const ps = `Start-Process -FilePath netsh.exe -ArgumentList @('advfirewall','firewall','add','rule','name=${name}','dir=in','action=allow','protocol=TCP','localport=${port}','profile=private') -Verb RunAs -Wait -WindowStyle Hidden`;
  spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { stdio: 'inherit' });
  if (firewallRuleExists(port)) {
    line(`  ✓ 防火墙已放行端口 ${port}（规则 ${name}）`);
  } else {
    line('  ✗ 未能添加防火墙规则（可能取消了管理员授权）。若 Wi-Fi 连不上，请手动以管理员身份运行：');
    line(`    ${firewallManualCommand(port)}`);
  }
}

// ───────────────────────────── 交互输入 ─────────────────────────────

let rl = null;
let pipedLines = null;
let pipedIndex = 0;
function nextPipedLine(question) {
  // 非交互（管道/重定向）：整段读入 stdin 后逐行消费；避免 readline 在无待答问题时丢弃后续行。
  if (pipedLines === null) {
    try {
      pipedLines = fs.readFileSync(0, 'utf8').split(/\r?\n/);
    } catch {
      pipedLines = [];
    }
  }
  if (question) process.stdout.write(question);
  const raw = pipedLines[pipedIndex] ?? '';
  pipedIndex += 1;
  return raw;
}
function ensureRl() {
  if (!rl) rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return rl;
}
async function askRaw(question) {
  if (!process.stdin.isTTY) return nextPipedLine(question);
  try {
    return await ensureRl().question(question);
  } catch {
    return '';
  }
}
function closeRl() {
  if (rl) {
    rl.close();
    rl = null;
  }
}
async function ask(question, def = '') {
  const suffix = def !== '' ? ` [${def}]` : '';
  const prompt = `${question}${suffix}: `;
  let raw;
  if (!process.stdin.isTTY) {
    raw = nextPipedLine(prompt);
  } else {
    try {
      raw = await ensureRl().question(prompt);
    } catch {
      raw = '';
    }
  }
  const v = String(raw ?? '').trim();
  return v === '' ? def : v;
}
function pressEnterOrSkip(interactive) {
  if (!interactive) return Promise.resolve();
  return askRaw('按回车关闭本窗口（后端继续运行）…');
}

// ───────────────────────────── 配置向导 ─────────────────────────────

function printCurrentSummary(cfg) {
  rule();
  line(`  当前配置：${aiState(cfg).ok ? describeAi(cfg) : '（未配置完整）'}`);
  if (!aiState(cfg).ok) line(`    ↳ ${aiState(cfg).reason}`);
  line(`  端口：${cfg.PORT}    监听：${cfg.HOST}    时区：${cfg.APP_TIMEZONE}`);
  line(`  数据：${path.resolve(ROOT, cfg.DATABASE_PATH)}`);
  line(`  配置：${ENV_FILE}`);
  rule();
}

async function configureAiMenu(cfg) {
  banner('配置真实 AI 服务商（OpenAI 兼容 chat/completions 接口）');
  line('  说明：AI 只在后端调用；App 不接触密钥。换供应商/模型只需改这里并重启后端（无需重装 App）。');
  line('  照片会以压缩工作图（长边 ≤2048、已去 EXIF）发给所选服务商；文字描述也会发给它。');
  line('');
  PRESETS.forEach((p, i) => {
    line(`  ${i + 1}) ${p.name}`);
    line(`      ${p.url}`);
    line(`      默认模型 ${p.model}（${p.hint}）`);
  });
  line(`  ${PRESETS.length + 1}) 自定义（手动输入地址与模型）`);
  line('  0) 返回上级菜单');
  line('');
  const choice = (await ask('请选择服务商', '0')).trim();
  const idx = Number(choice);
  if (!Number.isInteger(idx) || idx < 0 || idx > PRESETS.length + 1) {
    line('输入无效，已返回。');
    return null;
  }
  if (idx === 0) return null;
  let baseUrl;
  let defaultModel;
  let label;
  if (idx >= 1 && idx <= PRESETS.length) {
    const p = PRESETS[idx - 1];
    label = p.name;
    baseUrl = (await ask('接口地址（完整 chat/completions 地址，回车用默认）', p.url)).trim();
    defaultModel = p.model;
  } else {
    label = '自定义服务商';
    baseUrl = (await ask('接口地址（完整 chat/completions 地址，如 https://host/v1/chat/completions）', '')).trim();
    defaultModel = '';
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    line('✗ 接口地址需以 http:// 或 https:// 开头，已取消。');
    return null;
  }
  if (!/\/chat\/completions\/?$/i.test(baseUrl)) {
    const ok = (await ask('该地址不是以 /chat/completions 结尾，仍要使用吗？(y/N)', 'N')).trim().toLowerCase();
    if (ok !== 'y' && ok !== 'yes') {
      line('已取消。');
      return null;
    }
  }
  let apiKey = (await ask('API Key（仅保存在本机 .env；输入内容会显示）', '')).trim();
  if (!apiKey) {
    line('✗ 未填写 API Key，已取消。');
    return null;
  }
  if (isPlaceholder(apiKey)) {
    line('✗ 这看起来是模板示例值，请填写真实 API Key，已取消。');
    return null;
  }
  const modelQuestion = defaultModel ? `模型名称（需支持图片输入；回车用 ${defaultModel}）` : '模型名称（需支持图片输入，必填）';
  let model = (await ask(modelQuestion, defaultModel)).trim();
  if (!model) {
    line('✗ 未填写模型名称，已取消。');
    return null;
  }
  let visionModel = '';
  let textModel = '';
  const sep = (await ask('是否分别指定「照片识别模型」与「文字识别模型」？(y/N)', 'N')).trim().toLowerCase();
  if (sep === 'y' || sep === 'yes') {
    visionModel = (await ask('照片识别模型（回车用统一模型）', model)).trim();
    textModel = (await ask('文字识别模型（回车用统一模型）', model)).trim();
    if (!visionModel || !textModel) {
      line('✗ 模型名称不能为空，已取消。');
      return null;
    }
  }
  const adminContact = (await ask('管理员联系方式（可选；展示在 App 隐私说明，供用户申请删除数据）', cfg.ADMIN_CONTACT ?? '')).trim();
  const next = {
    ...cfg,
    AI_MOCK: '0',
    AI_BASE_URL: baseUrl,
    AI_API_KEY: apiKey,
    AI_MODEL: model,
    AI_VISION_MODEL: visionModel,
    AI_TEXT_MODEL: textModel,
    AI_JSON_MODE: '1',
    ADMIN_CONTACT: adminContact,
  };
  saveConfig(next);
  line('');
  line(`✓ 已保存：${describeAi(next)}`);
  line(`  服务商：${label}；接口：${baseUrl}`);
  if (sep === 'y' || sep === 'yes') line(`  照片模型：${visionModel || model}；文字模型：${textModel || model}`);
  line('  提示：AI_JSON_MODE=1 要求返回 JSON 对象；若供应商不支持，后端会自动降级重试一次。');
  return next;
}

async function configureNetworkMenu(cfg) {
  banner('修改端口 / 网络 / 管理员联系方式');
  let portRaw = await ask('监听端口（1–65535）', cfg.PORT);
  while (!/^\d+$/.test(portRaw) || Number(portRaw) < 1 || Number(portRaw) > 65535) {
    line('端口需为 1–65535 的整数，请重新输入。');
    portRaw = await ask('监听端口（1–65535）', cfg.PORT);
  }
  line('监听地址：0.0.0.0 = 允许手机通过局域网/USB 访问（推荐）；127.0.0.1 = 仅本机（手机连不上，除非 adb reverse）。');
  const host = (await ask('监听地址（回车保持 0.0.0.0）', DEFAULT_HOST)).trim() || DEFAULT_HOST;
  const adminContact = (await ask('管理员联系方式（可选；展示在 App 隐私说明，供用户申请删除数据）', cfg.ADMIN_CONTACT ?? '')).trim();
  const next = { ...cfg, PORT: portRaw, HOST: host, ADMIN_CONTACT: adminContact };
  saveConfig(next);
  line('');
  line(`✓ 已保存：端口 ${next.PORT}、监听 ${next.HOST}${next.ADMIN_CONTACT ? `、管理员联系方式 ${next.ADMIN_CONTACT}` : ''}`);
  return next;
}

async function wizard(initialCfg) {
  let cfg = initialCfg;
  banner('热量PK 后端 · 配置菜单');
  while (true) {
    printCurrentSummary(cfg);
    const state = aiState(cfg);
    line('  请选择：');
    if (state.ok) line('   1) 使用当前配置启动');
    line('   2) 配置真实 AI 服务商并启动（需要 API Key）');
    line('   3) 改用 Mock 模式启动（不调用真实 AI，推荐先跑通连接）');
    line('   4) 修改端口 / 管理员联系方式');
    line('   0) 退出');
    line('');
    const choice = (await ask('请输入序号', '0')).trim();
    if (choice === '1') {
      if (!state.ok) {
        line(`  当前配置不可用：${state.reason}`);
        continue;
      }
      return cfg;
    }
    if (choice === '2') {
      const next = await configureAiMenu(cfg);
      if (next) return next;
      continue;
    }
    if (choice === '3') {
      const next = { ...cfg, AI_MOCK: '1' };
      saveConfig(next);
      line('');
      line(`✓ 已切换为 Mock 模式（AI_MOCK=1）；真实 AI 配置已保留在 .env 中，随时可用「配置AI.cmd」切回。`);
      return next;
    }
    if (choice === '4') {
      cfg = await configureNetworkMenu(cfg);
      line('');
      continue;
    }
    if (choice === '0') {
      line('已退出，未启动后端。');
      return null;
    }
    line('输入无效，请输入 0–4。');
  }
}

// ───────────────────────────── 启动 ─────────────────────────────

function printPanel({ cfg, port, existing, adbInfo, lan }) {
  const ai = describeAi(cfg);
  const dataDir = path.resolve(ROOT, cfg.DATABASE_PATH);
  line('');
  line('═'.repeat(60));
  line(existing ? '  热量PK 后端已在运行（复用现有进程）' : '  热量PK 后端已启动');
  line('═'.repeat(60));
  line(`  健康检查：http://127.0.0.1:${port}/api/health`);
  line(`  AI 识别： ${ai}`);
  if (aiState(cfg).mode === 'mock') line('            想用真实 AI：关闭本窗口后双击「配置AI.cmd」填写 API Key；可随时切回 Mock。');
  line(`  数据目录：${dataDir}`);
  if (!existing) line('  停止后端：在此窗口按 Ctrl+C 或直接关闭窗口；数据已落盘，下次启动继续使用。');
  line('');
  const APP_DEFAULT_PORT = 13579;
  line(`  ── 手机 App 连接（App 内置默认地址 http://127.0.0.1:${APP_DEFAULT_PORT}，App 内不再提供服务器地址设置）──`);
  if (port === APP_DEFAULT_PORT) {
    line('  · USB 数据线（推荐，本机联调）：App 默认地址就是本机地址，无需任何设置；');
    if (adbInfo && adbInfo.devices.length) {
      line(`    检测到 ${adbInfo.devices.length} 台设备，已自动执行 adb reverse tcp:${port} tcp:${port}；打开 App 即可连接（保持数据线连接）。`);
    } else {
      line('    本次未检测到设备：连上手机（开启 USB 调试）后重跑「启动后端.cmd」会自动执行 adb reverse；');
      line(`    或手动执行 adb reverse tcp:${port} tcp:${port} 后打开 App。`);
    }
  } else {
    line(`  · USB 数据线：当前端口 ${port} ≠ App 默认 ${APP_DEFAULT_PORT}，App 默认地址连不上；`);
    line(`    请用 VITE_DEFAULT_SERVER=http://127.0.0.1:${port} 重新构建 App，或改回 13579（启动后端.cmd --port 13579）。`);
  }
  if (lan.length) {
    line('  · 同一 Wi-Fi / 公网域名：需在构建 App 时指定地址（App 内不可改）：');
    line(`      VITE_DEFAULT_SERVER=http://${lan[0].address}:${port} pnpm --filter @reliang-pk/mobile build`);
    line('      然后 cap sync + 重新打 APK（MANUAL §9）；公网请配 HTTPS / 内网穿透（MANUAL §7.4）。');
    if (lan.length > 1) line(`      （本机其他网卡：${lan.slice(1).map((i) => i.address).join('、')}）`);
    line('      局域网直连需放行 Windows 防火墙（首次启动会询问是否自动添加「仅专用网络」规则）。');
  } else {
    line('  · 未检测到局域网 IP：请确认电脑已连接 Wi-Fi 或网线后重试，或使用 USB 方式。');
  }
  line('  · 手机用流量 / 与电脑不在同一网络时，USB 与局域网地址都连不上：请用公网域名构建 App（MANUAL §7.4）；');
  line('    把后端放到跑内网穿透的那台电脑可用便携包（MANUAL §7.5）。');
  line('');
  line('  首次使用：连上后在 App 里注册账号 → 完成建档 → 首页添加食物；另一位好友用同一服务器注册，');
  line('  在「房间」互加饭搭子即可开始 PK。');
  if (fs.existsSync(APK_FILE)) line(`  手机安装包：${APK_FILE}`);
  line('═'.repeat(60));
}

function spawnServer(cfg, port) {
  const childEnv = { ...process.env };
  for (const key of MANAGED_KEYS) delete childEnv[key];
  // 显式注入本机运行值（不依赖 .env 的解析细节；与 .env 已保存内容一致）
  const env = {
    ...childEnv,
    NODE_ENV: cfg.NODE_ENV,
    PORT: String(port),
    HOST: cfg.HOST,
    APP_TIMEZONE: cfg.APP_TIMEZONE,
    LOG_LEVEL: cfg.LOG_LEVEL,
    DATABASE_PATH: cfg.DATABASE_PATH,
    UPLOAD_DIR: cfg.UPLOAD_DIR,
    TEMP_DIR: cfg.TEMP_DIR,
    AI_MOCK: cfg.AI_MOCK,
    AI_PROVIDER: 'openai-compatible',
    AI_BASE_URL: cfg.AI_BASE_URL,
    AI_API_KEY: cfg.AI_API_KEY,
    AI_MODEL: cfg.AI_MODEL,
    AI_VISION_MODEL: cfg.AI_VISION_MODEL,
    AI_TEXT_MODEL: cfg.AI_TEXT_MODEL,
    AI_JSON_MODE: cfg.AI_JSON_MODE,
  };
  if (cfg.ADMIN_CONTACT) env.ADMIN_CONTACT = cfg.ADMIN_CONTACT;
  else delete env.ADMIN_CONTACT;
  // 日志级别用 warn 保持窗口清爽（需要排查时可改 .env 的 LOG_LEVEL=info 或 debug）
  return spawn(process.execPath, ['--disable-warning=ExperimentalWarning', DIST_INDEX], {
    cwd: ROOT,
    env,
    stdio: 'inherit',
    windowsHide: false,
  });
}

async function main() {
  try {
    process.title = '热量PK 后端';
  } catch {
    /* 忽略：个别终端不支持改标题 */
  }
  const argv = process.argv.slice(2);
  const flags = {
    setup: false,
    mock: false,
    noPrompt: false,
    noFirewall: false,
    noAdb: false,
    rebuild: false,
    help: false,
  };
  let portFlag = null;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--setup' || a === '-s') flags.setup = true;
    else if (a === '--mock') flags.mock = true;
    else if (a === '--no-prompt' || a === '-y') flags.noPrompt = true;
    else if (a === '--no-firewall') flags.noFirewall = true;
    else if (a === '--no-adb') flags.noAdb = true;
    else if (a === '--rebuild') flags.rebuild = true;
    else if (a === '--help' || a === '-h' || a === '/?') flags.help = true;
    else if (a === '--port' || a === '-p') {
      portFlag = argv[i + 1] ?? '';
      i += 1;
    } else {
      line(`[错误] 未知参数：${a}（用 --help 查看用法）`);
      process.exit(2);
    }
  }
  if (flags.help) {
    printHelp();
    return;
  }
  await ensureNodeVersion();
  if (!fs.existsSync(path.join(SERVER_DIR, 'package.json'))) {
    line(`[错误] 未找到服务端工程（${SERVER_DIR}）；请在完整的仓库里运行本脚本。`);
    process.exit(1);
  }

  // 1) 读取 / 生成配置
  let rawEnv = readEnvFile();
  let cfg = toLocalConfig(rawEnv);
  const interactive = process.stdin.isTTY && !flags.noPrompt;
  let shouldStart = true;
  let didWrite = false;

  if (flags.mock) {
    cfg = { ...cfg, AI_MOCK: '1' };
    saveConfig(cfg);
    didWrite = true;
    line('已写入 Mock 模式配置（AI_MOCK=1）。');
  } else if (flags.setup || !rawEnv || !aiState(cfg).ok) {
    if (interactive || flags.setup || flags.mock) {
      if (!rawEnv) {
        line('未找到 .env，进入首次配置…');
      } else if (!aiState(cfg).ok) {
        line(`提示：${aiState(cfg).reason}`);
      }
      closeRl();
      const result = await wizard(cfg);
      closeRl();
      if (!result) {
        process.exit(0);
      }
      cfg = result;
      didWrite = true;
    } else {
      line('尚未配置后端（未找到可用的 .env）。请在终端里运行「启动后端.cmd」完成首次配置，');
      line('或运行：node scripts/start-backend.mjs --mock   /   --setup');
      process.exit(1);
    }
  }
  if (portFlag !== null) {
    if (!/^\d+$/.test(String(portFlag)) || Number(portFlag) < 1 || Number(portFlag) > 65535) {
      line(`[错误] --port 需要 1–65535 的整数，收到：${portFlag}`);
      process.exit(2);
    }
    cfg = { ...cfg, PORT: String(portFlag) };
    saveConfig(cfg);
    didWrite = true;
    line(`已把端口改为 ${portFlag} 并保存到 .env。`);
  }
  // 与磁盘同步一次（保证 .env 与本机运行值一致；例如旧的 .env 里是 /app/... 路径或生产 NODE_ENV）
  if (!didWrite || rawEnv) {
    const finalCfg = toLocalConfig(readEnvFile() ?? {});
    // 保留向导里刚写入的字段为准
    if (!didWrite) cfg = finalCfg;
  }
  // 无论如何把实际生效的本机运行值落盘（幂等；不会覆盖 AI 字段）
  {
    const onDisk = readEnvFile() ?? {};
    const merged = { ...cfg };
    // 以磁盘上的 AI 字段为准（用户可能手动改过 .env）
    for (const k of AI_KEYS) {
      if (onDisk[k] !== undefined) merged[k] = onDisk[k];
    }
    merged.ADMIN_CONTACT = onDisk.ADMIN_CONTACT ?? merged.ADMIN_CONTACT ?? '';
    cfg = { ...merged, AI_MOCK: merged.AI_MOCK === '1' ? '1' : '0' };
    if (aiState(cfg).mode === 'mock') cfg.AI_MOCK = '1';
  }
  if (!aiState(cfg).ok) {
    line(`[错误] ${aiState(cfg).reason}`);
    line('       请运行「配置AI.cmd」或 `node scripts/start-backend.mjs --setup` 修正后重试。');
    process.exit(1);
  }
  const port = Number(cfg.PORT);
  if (!/^\d+$/.test(cfg.PORT) || port < 1 || port > 65535) {
    line(`[错误] .env 里的 PORT 无效：${cfg.PORT}`);
    process.exit(1);
  }
  // 确保 .env 存在且与本机运行值一致（首次向导/--mock/--port 已写过；其余情况补写一次，保留用户手动键）
  if (!fs.existsSync(ENV_FILE)) saveConfig(cfg);

  // 2) 环境准备
  ensureDeps();
  preflightNativeModules();
  ensureBuild(flags.rebuild);

  // 3) 端口冲突 / 复用检测
  const existingHealth = await healthCheck(port);
  if (existingHealth) {
    line(`• 检测到端口 ${port} 上已有热量PK后端在运行（AI=${existingHealth.ai}），直接复用，不重复启动。`);
    const lan = lanIps();
    let adbInfo = null;
    if (!flags.noAdb) adbInfo = setupAdbReverse(port);
    printPanel({ cfg, port, existing: true, adbInfo, lan });
    await pressEnterOrSkip(interactive);
    closeRl();
    return;
  }
  if (await isPortOpen(port)) {
    line(`[错误] 端口 ${port} 已被其他程序占用，无法启动后端。`);
    line('       可改用其他端口：双击「配置AI.cmd」→ 修改端口，或运行 `启动后端.cmd --port 8788`；');
    line('       也可能是上一次的后端窗口没关：关掉旧窗口后再试。');
    process.exit(1);
  }

  // 4) 防火墙（仅 Windows；交互确认，失败不阻塞）
  await setupFirewall(port, { interactive, noFirewall: flags.noFirewall || flags.noPrompt });
  closeRl();

  // 5) 启动并等待健康检查
  line('');
  line(`正在启动后端（端口 ${port}，数据目录 ${path.resolve(ROOT, cfg.DATABASE_PATH)}）…`);
  const child = spawnServer(cfg, port);
  let exited = false;
  let exitInfo = { code: 0, signal: null };
  child.on('exit', (code, signal) => {
    exited = true;
    exitInfo = { code: code ?? 0, signal };
  });

  const deadline = Date.now() + 20_000;
  let health = null;
  while (Date.now() < deadline && !exited) {
    health = await healthCheck(port, 900);
    if (health) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  if (!health) {
    if (exited) {
      line(`[错误] 后端启动失败或提前退出（code=${exitInfo.code}${exitInfo.signal ? `, signal=${exitInfo.signal}` : ''}）。请查看上方输出。`);
      process.exit(exitInfo.code || 1);
    }
    line('[错误] 20 秒内未等到后端健康检查通过。请查看上方输出；常见原因：端口被占用、.env 配置错误、原生依赖与 Node 版本不匹配。');
    try {
      child.kill();
    } catch {
      /* ignore */
    }
    process.exit(1);
  }
  const lan = lanIps();
  let adbInfo = null;
  if (!flags.noAdb) adbInfo = setupAdbReverse(port);
  line(`• 健康检查通过：AI=${health.ai}，日期=${health.today}，时区=${health.timezone}`);
  printPanel({ cfg, port, existing: false, adbInfo, lan });
  if (exited) process.exit(exitInfo.code || 0);

  // 6) 等待进程退出（Ctrl+C 由子进程优雅关闭；父进程跟随退出）
  await new Promise((resolve) => {
    child.once('exit', resolve);
    const onSignal = () => {
      // 同一控制台下子进程也会收到信号；给它几秒优雅退出
      setTimeout(() => {
        try {
          child.kill();
        } catch {
          /* ignore */
        }
        resolve();
      }, 4000).unref();
    };
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
  });
  closeRl();
  process.exit(exitInfo.code || 0);
}

function printHelp() {
  line('热量PK 后端一键启动器');
  line('');
  line('用法：');
  line('  node scripts/start-backend.mjs                 有 .env 配置则直接启动；否则进入配置向导');
  line('  node scripts/start-backend.mjs --setup         强制进入配置菜单（改 AI / 端口 / 管理员联系方式）');
  line('  node scripts/start-backend.mjs --mock          用 Mock 模式写配置并启动（不调用真实 AI）');
  line('  node scripts/start-backend.mjs --port 8790     修改端口并保存到 .env 后启动');
  line('  node scripts/start-backend.mjs --rebuild       强制重新构建服务端');
  line('  node scripts/start-backend.mjs --no-prompt     非交互（不询问防火墙/回车）');
  line('  node scripts/start-backend.mjs --no-firewall   不处理 Windows 防火墙（只打印手动命令）');
  line('  node scripts/start-backend.mjs --no-adb        不自动执行 adb reverse');
  line('  node scripts/start-backend.mjs --help          显示本帮助');
  line('');
  line('Windows 下推荐直接双击仓库根目录的「启动后端.cmd」；配置/修改 AI 用「配置AI.cmd」。');
  line('配置文件：仓库根 .env（自动生成，已 gitignore）；数据默认在仓库根 data/ 下。');
}

main().catch((error) => {
  line(`[错误] ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  closeRl();
  process.exit(1);
});
