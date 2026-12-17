#!/usr/bin/env node
/**
 * 热量PK · 对比度审计脚本（提示词 §14.3 视觉商品 17 / 11.1 色彩 token）
 *
 * 作用：直接从 `apps/mobile/src/theme.css` 的 `:root` 读取颜色 token，按 WCAG 2.1
 * 相对亮度公式计算前景/背景对比度，输出 `docs/evidence/contrast-report.md`，
 * 并在有配对低于门槛时以退出码 1 结束（可直接接入 CI）。
 *
 * 门槛：普通文本（含 10~13px 的小字）≥ 4.5:1；非文本 UI（进度/PK 条、图标、胶囊内图形）≥ 3.0:1。
 * 房间页背景是纵向渐变，凡文字落在渐变上的，按三个渐变色标中**最差**的一档取比值。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const themePath = path.join(root, 'apps/mobile/src/theme.css');
const reportPath = path.join(root, 'docs/evidence/contrast-report.md');

const theme = readFileSync(themePath, 'utf8');
const tokens = {};
for (const m of theme.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
  tokens[m[1]] = m[2].toLowerCase();
}

function token(name) {
  const v = tokens[name];
  if (!v) throw new Error(`theme.css 缺少颜色 token: --${name}`);
  return v;
}

function channel(c) {
  const srgb = c / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

const ROOM_GRADIENT = ['room-cream', 'room-sage', 'room-base'];

/**
 * fg / bg 是 token 名或十六进制色值；bg 传数组时按渐变多端点取最差值。
 * min：门槛；kind：text=普通文本，ui=非文本 UI/图标，ref=仅记录不设门槛。
 */
const PAIRS = [
  // ---------- 文本：正文与卡片 ----------
  { label: '正文（ink-1）在纸面 paper 上', fg: 'ink-1', bg: 'paper', min: 4.5, kind: 'text' },
  { label: '正文（ink-1）在卡片 surface 上（设置行/弹层）', fg: 'ink-1', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '主页菜名（ink-1）在卡片 card-home 上', fg: 'ink-1', bg: 'card-home', min: 4.5, kind: 'text' },
  { label: '次要正文（ink-2）在 paper 上', fg: 'ink-2', bg: 'paper', min: 4.5, kind: 'text' },
  { label: '次要正文（ink-2）在 surface 上', fg: 'ink-2', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '提示/说明小字（ink-3）在 paper 上', fg: 'ink-3', bg: 'paper', min: 4.5, kind: 'text' },
  { label: '提示/说明小字（ink-3）在 surface 上（表单 hint、详情行）', fg: 'ink-3', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '提示/说明小字（ink-3）在 card-home 上（第二行来源）', fg: 'ink-3', bg: 'card-home', min: 4.5, kind: 'text' },
  { label: '「未记录」胶囊文字（ink-3）在 surface-warm 上', fg: 'ink-3', bg: 'surface-warm', min: 4.5, kind: 'text' },
  { label: '文字记录缩略图「文字」标签（ink-3）在 sage-50 上', fg: 'ink-3', bg: 'sage-50', min: 4.5, kind: 'text' },
  // ---------- 文本：房间渐变上的字 ----------
  { label: '房间副标题 / 历史提示 / 页脚（ink-3）在房间渐变上（取最差色标）', fg: 'ink-3', bg: ROOM_GRADIENT, min: 4.5, kind: 'text' },
  // ---------- 文本：来源 10px 小字 ----------
  { label: '来源·手动标签（source-label）在 card-home 上', fg: 'source-label', bg: 'card-home', min: 4.5, kind: 'text' },
  { label: '来源·AI 估算（source-ai）在 card-home 上', fg: 'source-ai', bg: 'card-home', min: 4.5, kind: 'text' },
  { label: '来源·手动修正（source-manual）在 card-home 上', fg: 'source-manual', bg: 'card-home', min: 4.5, kind: 'text' },
  { label: '来源·手动标签（source-label）在 surface 上（详情/编辑弹层）', fg: 'source-label', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '来源·AI 估算（source-ai）在 surface 上', fg: 'source-ai', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '来源·手动修正（source-manual）在 surface 上', fg: 'source-manual', bg: 'surface', min: 4.5, kind: 'text' },
  // ---------- 文本：错误态 ----------
  { label: '错误文字（danger）在 paper 上', fg: 'danger', bg: 'paper', min: 4.5, kind: 'text' },
  { label: '错误文字（danger）在 surface 上（field error）', fg: 'danger', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '错误文字（danger）在错误底 danger-bg 上', fg: 'danger', bg: 'danger-bg', min: 4.5, kind: 'text' },
  // ---------- 文本：Tab 栏与胶囊 ----------
  { label: '未选中 Tab 标签（ink-3）在 tabbar 的 surface 上', fg: 'ink-3', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '选中 Tab 标签（tab-selected-text）在 surface 上', fg: 'tab-selected-text', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '已配对胶囊（on-sage）在 sage-100 上', fg: 'on-sage', bg: 'sage-100', min: 4.5, kind: 'text' },
  { label: '用户 A 胶囊（capsule-a-text）在 capsule-a 上', fg: 'capsule-a-text', bg: 'capsule-a', min: 4.5, kind: 'text' },
  { label: '用户 B / 对方胶囊（capsule-b-text）在 partner-100 上', fg: 'capsule-b-text', bg: 'partner-100', min: 4.5, kind: 'text' },
  { label: '中性胶囊（capsule-b-text）在 capsule-b 上', fg: 'capsule-b-text', bg: 'capsule-b', min: 4.5, kind: 'text' },
  // ---------- 文本：本轮新增 UI（月历选日 / 主页今日体重卡，m04144-1/4） ----------
  { label: '月历选中日期文字（#fff）在 sage-600 上', fg: '#ffffff', bg: 'sage-600', min: 4.5, kind: 'text' },
  { label: '月历「今天」文字（sage-600）在 surface 上', fg: 'sage-600', bg: 'surface', min: 4.5, kind: 'text' },
  { label: '主页体重卡「更新」文字（sage-700）在 sage-50 上', fg: 'sage-700', bg: 'sage-50', min: 4.5, kind: 'text' },
  { label: '主页体重卡数值单位（ink-2）在 card-home 上', fg: 'ink-2', bg: 'card-home', min: 4.5, kind: 'text' },
  // ---------- 文本：按钮 / FAB / VS ----------
  { label: '主按钮文字（ink-1）在按钮渐变亮端 btn-primary-from 上', fg: 'ink-1', bg: 'btn-primary-from', min: 4.5, kind: 'text' },
  { label: '主按钮文字（ink-1）在按钮渐变暗端 btn-primary-to 上', fg: 'ink-1', bg: 'btn-primary-to', min: 4.5, kind: 'text' },
  { label: 'VS 圆点文字（ink-1）在 vs-bg 上', fg: 'ink-1', bg: 'vs-bg', min: 4.5, kind: 'text' },
  { label: 'PK 数值（ink-1）在 surface 上', fg: 'ink-1', bg: 'surface', min: 4.5, kind: 'text' },
  { label: 'PK 小标「今日热量」（ink-3）在 surface 上', fg: 'ink-3', bg: 'surface', min: 4.5, kind: 'text' },
  // ---------- 非文本 UI（≥3:1） ----------
  { label: 'FAB 加号（fab-plus）在 FAB 渐变亮端 fab-from 上', fg: 'fab-plus', bg: 'fab-from', min: 3.0, kind: 'ui' },
  { label: 'FAB 加号（fab-plus）在 FAB 渐变暗端 fab-to 上', fg: 'fab-plus', bg: 'fab-to', min: 3.0, kind: 'ui' },
  { label: 'PK 条·我方填充亮端（pk-me-from）对轨道 track', fg: 'pk-me-from', bg: 'track', min: 3.0, kind: 'ui' },
  { label: 'PK 条·我方填充暗端（pk-me-to）对轨道 track', fg: 'pk-me-to', bg: 'track', min: 3.0, kind: 'ui' },
  { label: 'PK 条·对方填充亮端（pk-other-from）对轨道 track', fg: 'pk-other-from', bg: 'track', min: 3.0, kind: 'ui' },
  { label: 'PK 条·对方填充暗端（pk-other-to）对轨道 track', fg: 'pk-other-to', bg: 'track', min: 3.0, kind: 'ui' },
  { label: '体重进度填充·起始（progress-from）对轨道 track', fg: 'progress-from', bg: 'track', min: 3.0, kind: 'ui' },
  { label: '体重进度填充·末端（progress-to）对轨道 track', fg: 'progress-to', bg: 'track', min: 3.0, kind: 'ui' },
  { label: '已配对胶囊对勾（on-sage）在 sage-400 圆底上', fg: 'on-sage', bg: 'sage-400', min: 3.0, kind: 'ui' },
  { label: '主页体重卡图标（sage-700）在 card-home 上', fg: 'sage-700', bg: 'card-home', min: 3.0, kind: 'ui' },
  { label: '输入框/卡片描边（line）对 surface（边界可见度参考）', fg: 'line', bg: 'surface', min: 1.0, kind: 'ref' },
  { label: '占位/装饰文字（ink-4）在 surface 上（仅记录，不用于关键信息）', fg: 'ink-4', bg: 'surface', min: 3.0, kind: 'ref' },
];

const resolve = (spec) => (spec.startsWith('#') ? spec.toLowerCase() : token(spec));

function evaluate(pair) {
  const fgHex = resolve(pair.fg);
  const bgs = Array.isArray(pair.bg) ? pair.bg : [pair.bg];
  let worst = null;
  for (const bgName of bgs) {
    const bgHex = resolve(bgName);
    const r = ratio(fgHex, bgHex);
    if (!worst || r < worst.r) worst = { r, bgName, bgHex };
  }
  const pass = pair.kind === 'ref' ? null : worst.r >= pair.min;
  return { ...pair, fgHex, ...worst, pass };
}

const rows = PAIRS.map(evaluate);
const fails = rows.filter((r) => r.pass === false);

const kindTitle = { text: '文本（WCAG AA 普通文本 ≥ 4.5:1）', ui: '非文本 UI（图形/进度/图标 ≥ 3.0:1）', ref: '参考项（不设阻断门槛）' };
const fmt = (n) => n.toFixed(2);

const lines = [];
lines.push('# 对比度审计报告（自动生成，勿手改）');
lines.push('');
lines.push(`- 生成时间：${new Date().toISOString()}`);
lines.push('- 生成脚本：`scripts/contrast-check.mjs`（`node scripts/contrast-check.mjs` 可复跑）');
lines.push('- 数据来源：`apps/mobile/src/theme.css` 的 `:root` 颜色 token（与运行页面同源）');
lines.push('- 算法：WCAG 2.1 相对亮度对比度 `(L1 + 0.05) / (L2 + 0.05)`');
lines.push('- 口径：来源文案为 10px 小字、Tab 标签 11px、错误/提示 12~13.5px，一律按「普通文本 4.5:1」要求；房间页背景为纵向渐变（`--room-cream → --room-sage → --room-base`），落在渐变上的文字取三个色标中**最差**比值；非文本 UI（PK 条、体重进度、FAB 加号、胶囊对勾）按 3:1。');
lines.push('');
for (const kind of ['text', 'ui', 'ref']) {
  const group = rows.filter((r) => r.kind === kind);
  lines.push(`## ${kindTitle[kind]}`);
  lines.push('');
  lines.push('| 用途 | 前景 | 背景 | 比值 | 门槛 | 结果 |');
  lines.push('| --- | --- | --- | ---: | ---: | --- |');
  for (const r of group) {
    const bgLabel = Array.isArray(r.bg) ? `${r.bgName.replace(/-/g, ' ')}（渐变最差）` : r.bg;
    const result = r.pass === null ? '仅记录' : r.pass ? '通过' : '**未通过**';
    lines.push(`| ${r.label} | \`${r.fg}\` ${r.fgHex} | \`${bgLabel}\` ${r.bgHex} | **${fmt(r.r)}:1** | ≥ ${r.min.toFixed(1)}:1 | ${result} |`);
  }
  lines.push('');
}
const textRows = rows.filter((r) => r.kind === 'text');
const uiRows = rows.filter((r) => r.kind === 'ui');
lines.push('## 结论');
lines.push('');
lines.push(`- 文本配对 ${textRows.length} 项：最低 ${fmt(Math.min(...textRows.map((r) => r.r)))}:1（${textRows.reduce((a, b) => (a.r < b.r ? a : b)).label}）；${fails.filter((f) => f.kind === 'text').length} 项未通过。`);
lines.push(`- 非文本 UI 配对 ${uiRows.length} 项：最低 ${fmt(Math.min(...uiRows.map((r) => r.r)))}:1；${fails.filter((f) => f.kind === 'ui').length} 项未通过。`);
lines.push(`- 总体：${fails.length === 0 ? '全部通过 ✅' : `${fails.length} 项未通过 ❌`}`);
lines.push('');
if (fails.length) {
  lines.push('### 未通过明细');
  lines.push('');
  for (const f of fails) lines.push(`- ${f.label}：${fmt(f.r)}:1 < ${f.min.toFixed(1)}:1`);
  lines.push('');
}
lines.push('> 说明：本报告验证的是主题 token 层的静态色彩配对；真实渲染中的透明度叠加、图片遮罩与设备屏幕差异不在脚本计算范围内，由 `e2e/06-visual-360.spec.ts` 的 360px 截图人工复核。');
lines.push('');

mkdirSync(path.dirname(reportPath), { recursive: true });
writeFileSync(reportPath, lines.join('\n'), 'utf8');

console.log(`对比度审计：文本 ${textRows.length} 项 / 非文本 ${uiRows.length} 项 / 参考 ${rows.filter((r) => r.kind === 'ref').length} 项`);
for (const r of rows) {
  if (r.kind === 'ref') continue;
  console.log(`${r.pass ? 'PASS' : 'FAIL'} ${fmt(r.r)}:1 (≥${r.min.toFixed(1)}:1)  ${r.label}  [${r.fg} on ${Array.isArray(r.bg) ? r.bg.join('/') : r.bg}]`);
}
console.log(`已写入 ${path.relative(root, reportPath)}`);
if (fails.length) {
  console.error(`\n${fails.length} 项对比度未达标`);
  process.exit(1);
}
