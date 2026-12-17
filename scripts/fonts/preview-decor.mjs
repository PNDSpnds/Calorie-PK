#!/usr/bin/env node
// 预览 / 验收手绘装饰 SVG：把 apps/mobile/src/assets/decor/*.svg 用 Edge headless 渲染成一张对照图。
// 同时验证两种用法：① 内联 <svg>；② <img src="data:image/svg+xml;base64,...">（固定内联配色，不依赖 currentColor）。
// 用法：
//   node scripts/fonts/preview-decor.mjs [--out DIR] [--edge PATH]
// 输出：<out>/decor-preview.png（默认 out=C:/oc-build/fontwork/decor-preview），以及 decor-preview.html
// 依赖：本机 Edge（Chromium headless），无需 npm 依赖。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DECOR_DIR = path.join(REPO_ROOT, 'apps/mobile/src/assets/decor');

function parseArgs(argv) {
  const args = { out: 'C:/oc-build/fontwork/decor-preview', edge: '' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') args.out = argv[++i];
    else if (argv[i] === '--edge') args.edge = argv[++i];
  }
  return args;
}

function findEdge(explicit) {
  const candidates = [
    explicit,
    process.env.DSH_EDGE_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('找不到 Edge/Chrome，可用 --edge 指定路径');
}

const order = [
  'leaf', 'leaf-branch', 'heart', 'cloud', 'smile', 'squiggle',
  'good-day', 'bowl', 'note', 'lettering-keep-going',
];
const files = fs.readdirSync(DECOR_DIR).filter((f) => f.endsWith('.svg'));
const names = [...new Set([...order.filter((n) => files.includes(`${n}.svg`)), ...files.map((f) => f.replace(/\.svg$/, ''))])];

const svgText = Object.fromEntries(names.map((n) => [n, fs.readFileSync(path.join(DECOR_DIR, `${n}.svg`), 'utf8')]));
const dataUri = (n) => `data:image/svg+xml;base64,${Buffer.from(svgText[n]).toString('base64')}`;

// 每个装饰在预览里的展示宽度（CSS px，页面用 2× 设备像素输出）
const dims = {
  leaf: [40, 40], 'leaf-branch': [96, 56], heart: [32, 32], cloud: [64, 44], smile: [32, 32],
  squiggle: [120, 16], 'good-day': [248, 74], bowl: [56, 52], note: [48, 48],
  'lettering-keep-going': [240, 68],
};
const sizeOf = (n) => dims[n] ?? [80, 80];

function cell(n, cellW = 170) {
  const [w, h] = sizeOf(n);
  return `<div class="cell" style="width:${cellW}px">
    <div class="stage" style="height:${Math.max(h * 2, 96)}px">${svgText[n]}</div>
    <div class="stage" style="height:${Math.max(h * 2, 96)}px"><img alt="${n}" width="${w}" height="${h}" src="${dataUri(n)}"></div>
    <div class="cap">${n}.svg · ${w}×${h}</div>
  </div>`;
}

const row = (label, bg, fg) => `<section style="background:${bg};color:${fg}">
  <h2 style="color:${fg}">${label}</h2>
  <div class="grid">${names.map((n) => cell(n)).join('')}</div>
</section>`;

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>decor preview</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px 28px 40px; background: #F6F5F1; color: #3E423B;
         font: 13px/1.5 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif; }
  h1 { font-size: 18px; margin: 0 0 4px; font-family: 'Noto Serif SC', 'Songti SC', 'SimSun', serif; }
  .sub { color: #6F7A6B; margin-bottom: 16px; }
  section { border-radius: 16px; padding: 14px 18px 18px; margin-bottom: 18px; }
  h2 { font-size: 13px; font-weight: 500; margin: 0 0 10px; opacity: .8; }
  .grid { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: flex-start; }
  .cell { padding: 8px 6px 6px; border-radius: 12px; background: rgba(255,255,255,.55); }
  section[data-dark] .cell { background: rgba(255,255,255,.08); }
  .stage { display: flex; align-items: center; justify-content: center; margin: 0 0 4px; }
  .stage svg, .stage img { max-width: 100%; height: auto; display: block; }
  .cap { font-size: 10.5px; text-align: center; opacity: .72; white-space: nowrap; }
  .big { display: flex; gap: 28px; align-items: center; flex-wrap: wrap; }
  .big .item { text-align: center; }
  .big img { display: block; height: auto; }
  .big .cap { margin-top: 6px; }
</style></head><body>
<h1>热量PK · 手绘装饰 SVG 预览</h1>
<div class="sub">每个装饰两遍：左＝内联 &lt;svg&gt;，右＝&lt;img src="data:image/svg+xml;base64,…"&gt;；固定内联配色（鼠尾草绿 #8FA98A / 蜜桃 #F4A98E / 奶油 #FFF8EC），透明底。设备像素比 2×。</div>
${row('① 纸面底 #F6F5F1（--bg）', '#F6F5F1', '#3E423B')}
${row('② 奶油底 #FAF3E9（--cream）', '#FAF3E9', '#3E423B')}
${row('③ 深色底 #3E423B（检查透明与浅色元素）', '#3E423B', '#F4EFE6')}
<section style="background:#F6F5F1">
  <h2>④ 手写英文实际摆放尺寸（Good Day! :)，200 / 248 / 300px 宽；Keep Going!，232px）</h2>
  <div class="big">
    <div class="item"><img src="${dataUri('good-day')}" width="200" height="60" alt="Good Day 200"><div class="cap">good-day 200px</div></div>
    <div class="item"><img src="${dataUri('good-day')}" width="248" height="74" alt="Good Day 248"><div class="cap">good-day 248px</div></div>
    <div class="item" style="background:#FFF8EC;padding:14px 18px;border-radius:14px"><img src="${dataUri('good-day')}" width="300" height="90" alt="Good Day 300"><div class="cap">good-day 300px on cream</div></div>
    <div class="item" style="background:#FFF8EC;padding:14px 18px;border-radius:14px"><img src="${dataUri('lettering-keep-going')}" width="220" height="62" alt="Keep Going"><div class="cap">keep-going 220px on cream</div></div>
  </div>
</section>
<section style="background:#F6F5F1">
  <h2>⑤ 小尺寸可辨性（16 / 20 / 24 / 32 / 40 px）</h2>
  <div class="big" id="small"></div>
</section>
<script>
  const small = ['leaf','heart','cloud','smile','bowl','note','leaf-branch'];
  const srcs = {};
  for (const el of document.querySelectorAll('.cell img')) srcs[el.alt] = el.src;
  const box = document.getElementById('small');
  for (const n of small) {
    const item = document.createElement('div'); item.className = 'item';
    for (const s of [16, 20, 24, 32, 40]) {
      const img = new Image(); img.src = srcs[n]; img.width = s; img.height = s;
      img.style.margin = '0 6px 4px 0'; img.style.verticalAlign = 'middle';
      item.appendChild(img);
    }
    const cap = document.createElement('div'); cap.className = 'cap'; cap.textContent = n; item.appendChild(cap);
    box.appendChild(item);
  }
</script>
</body></html>`;

const args = parseArgs(process.argv.slice(2));
const outDir = path.resolve(args.out);
fs.mkdirSync(outDir, { recursive: true });
const htmlPath = path.join(outDir, 'decor-preview.html');
const pngPath = path.join(outDir, 'decor-preview.png');
fs.writeFileSync(htmlPath, html, 'utf8');
const edge = findEdge(args.edge);
const profile = path.join(outDir, `edge-profile-${Date.now()}`);
const edgeArgs = [
  '--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--disable-extensions',
  '--force-device-scale-factor=2', '--window-size=1400,2860',
  '--virtual-time-budget=5000', `--user-data-dir=${profile}`,
  `--screenshot=${pngPath}`, 'file:///' + htmlPath.replace(/\\/g, '/'),
];
await new Promise((resolve, reject) => {
  const child = spawn(edge, edgeArgs, { stdio: 'ignore' });
  child.on('error', reject);
  child.on('exit', () => resolve());
});
console.log('html:', htmlPath);
console.log('png :', pngPath);
