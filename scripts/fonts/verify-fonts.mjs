#!/usr/bin/env node
// 热量PK — 字体产物校验（woff2 合法性 + 字形覆盖 + 可选 Edge headless 渲染截图）
//
// 用法（仓库根目录）：
//   node scripts/fonts/verify-fonts.mjs                    # 魔数 + 解压 + 逐字覆盖 + 关键文案 + 写 verify-report.json（默认按一级模式）
//   node scripts/fonts/verify-fonts.mjs --full-gb2312      # 按「一级+二级」模式（与 build-fonts.mjs --full-gb2312 对应）校验
//   node scripts/fonts/verify-fonts.mjs --render out.png   # 额外用 Edge headless 加载真实 woff2 渲染样例并截图
//
// 校验原理：
//   1. 读文件前 4 字节必须是 `wOF2`（woff2 魔数）
//   2. wawoff2.decompress() 解回 SFNT（TTF）
//   3. opentype.js parse() 解析 cmap，对字符集里每个字符调用 charToGlyphIndex()，为 0 即缺字
//   4. 关键文案（「热量」「鸡胸肉沙拉」「绑定」「历史」「解绑」「卤牛肉」…）硬性要求全部命中
//   5. --render：起本地 HTTP 服务挂载真实 woff2，Edge headless 打开测试页截图；
//      测试页用 document.fonts.load() + document.fonts.check() 显示每个 @font-face 是否加载成功。
//
// 依赖（与 build-fonts.mjs 共用 C:\oc-build\fontwork）：subset-font（含 wawoff2）、opentype.js。

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { buildCharset, REPO_ROOT } from './charset.mjs';

function parseArgs(argv) {
  const opts = { l1Only: true, extraFiles: [], out: null, fontwork: null, render: null, edge: null, reportFile: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--l1' || a === '--l1-only') opts.l1Only = true;
    else if (a === '--l2' || a === '--full-gb2312') opts.l1Only = false;
    else if (a === '--extra-file') opts.extraFiles.push(argv[++i]);
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--fontwork') opts.fontwork = argv[++i];
    else if (a === '--render') opts.render = argv[++i];
    else if (a === '--edge') opts.edge = argv[++i];
    else if (a === '--report-file') opts.reportFile = argv[++i];
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 16).join('\n')); process.exit(0); }
    else { console.error(`未知参数：${a}`); process.exit(2); }
  }
  return opts;
}
const opts = parseArgs(process.argv.slice(2));
const FONTWORK = path.resolve(opts.fontwork || process.env.FONTWORK_DIR || 'C:/oc-build/fontwork');
const OUT_DIR = path.resolve(opts.out || path.join(REPO_ROOT, 'apps/mobile/src/assets/fonts'));
const REPORT_FILE = path.resolve(opts.reportFile || path.join(REPO_ROOT, 'scripts/fonts/verify-report.json'));

const FONTS = [
  { file: 'LXGWWenKai-Regular.woff2', family: 'LXGW WenKai', weight: 400 },
  { file: 'LXGWWenKai-Medium.woff2', family: 'LXGW WenKai', weight: 600 },
  { file: 'NotoSerifSC-Regular.woff2', family: 'Noto Serif SC', weight: 400 },
  { file: 'NotoSerifSC-Bold.woff2', family: 'Noto Serif SC', weight: 700 },
];

// 关键文案（硬性要求全部命中）：产品名、核心操作、Mock 菜品名、页面词
const KEY_WORDS = ['热量', '鸡胸肉沙拉', '卤牛肉', '酸奶水果燕麦碗', '绑定', '解绑', '历史', '房间', '今日', '便签', '减脂', '热量PK', 'Good Day!', 'Keep Going!'];

// 硬性要求必须覆盖的字符：ASCII、GB2312 全部、CJK 标点/全角、CJK 汉字；其余符号缺了只警告（回退系统字体）
function hardRequired(ch) {
  const cp = ch.codePointAt(0);
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0x3000 && cp <= 0x303f) return true;
  if (cp >= 0x3400 && cp <= 0x4dbf) return true;
  if (cp >= 0x4e00 && cp <= 0x9fff) return true;
  if (cp >= 0xff00 && cp <= 0xffef) return true;
  return false;
}

function edgePath(explicit) {
  const cands = [explicit, process.env.EDGE_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].filter(Boolean);
  return cands.find((p) => fs.existsSync(p)) || null;
}

function escHtml(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// ----------------------------------------------------------------------------- 测试页 HTML
function buildHtml({ charset, keyWords, allText, l2Sample, symbols }) {
  const fontFaces = FONTS.map((f) => `@font-face{font-family:'${f.family}';src:url('/fonts/${f.file}') format('woff2');font-weight:${f.weight === 600 ? '500 700' : f.weight === 700 ? '500 800' : f.weight};font-style:normal;font-display:block;}`).join('\n');
  const fontsToLoad = FONTS.map((f) => `${f.weight} 24px "${f.family}"`);
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>热量PK 字体校验</title>
<style>
${fontFaces}
*{box-sizing:border-box} body{margin:0;padding:28px 34px;background:#F6F5F1;color:#3E423B;font-family:system-ui,-apple-system,'Microsoft YaHei',sans-serif}
h2{font-family:'Noto Serif SC';font-weight:700;font-size:22px;margin:22px 0 8px;color:#4A5647}
h2 small{font-family:system-ui,'Microsoft YaHei';font-weight:400;font-size:12px;color:#8A8F86;margin-left:10px}
.box{background:#FCFBF8;border:1px solid #EAE4DA;border-radius:16px;padding:16px 20px;margin:8px 0 4px}
.serif{font-family:'Noto Serif SC';color:#33402F}
.hand{font-family:'LXGW WenKai';color:#33402F}
.sans{font-family:system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:#33402F}
.big{font-size:34px;line-height:1.35}
.mid{font-size:22px;line-height:1.7}
.small{font-size:14px;line-height:1.5;color:#7C8278}
.row{display:flex;flex-wrap:wrap;gap:10px 26px;align-items:baseline}
.tag{font-family:system-ui,'Microsoft YaHei';font-size:11px;color:#8A8F86;margin-bottom:4px;letter-spacing:.04em}
.status{font-family:ui-monospace,Consolas,monospace;font-size:13px;line-height:1.7;white-space:pre-wrap;word-break:break-all}
.ok{color:#4F7A46}.bad{color:#B5483C}
.wrap{max-width:1500px;margin:0 auto}
</style></head><body><div class="wrap">
<h2>热量PK · 字体渲染校验 <small>@font-face 直接引用 apps/mobile/src/assets/fonts/ 的 4 个 woff2（经本地 HTTP 加载，与 theme.css 权重声明一致）</small></h2>
<div class="box"><div class="tag">@font-face 实际加载状态（document.fonts.load / check）</div><div id="status" class="status">loading…</div></div>

<h2>① Noto Serif SC — 标题 / 页面大标题 / 房间标题 <small>衬线</small></h2>
<div class="box serif">
  <div class="tag">Regular 400 · 34px</div>
  <div class="big" style="font-weight:400">今天也要好好吃饭。<span style="font-size:22px">两个人的热量小屋 · 11 月 18 日</span></div>
  <div class="tag" style="margin-top:12px">Bold 700 · 34px</div>
  <div class="big" style="font-weight:700">今日已记录 1,240 kcal，继续加油</div>
  <div class="tag" style="margin-top:12px">Bold 700 · 22px：空状态 / 页面标题</div>
  <div class="mid" style="font-weight:700">还没有记录，先吃一顿好的吧 · 历史记录 · 邀请另一半</div>
  <div class="tag" style="margin-top:12px">Regular 400 · 22px：房间日期 / 副标题</div>
  <div class="mid" style="font-weight:400">2026 年 11 月 18 日 · 星期三 · 一起记录，一起变好</div>
</div>

<h2>② LXGW WenKai — 手写体：菜名 / 热量数字 / 便签 <small>Regular 400 + Medium(500–700)</small></h2>
<div class="box hand">
  <div class="tag">Medium（font-weight:600 → 命中 Medium 档）· 32px</div>
  <div class="big" style="font-weight:600">鸡胸肉沙拉　180 kcal　·　卤牛肉　268 kcal</div>
  <div class="big" style="font-weight:600;margin-top:6px">酸奶水果燕麦碗　210 kcal　·　牛肉面　480 kcal</div>
  <div class="tag" style="margin-top:12px">Regular 400 · 24px：菜品名 + 便签 + 手写英文</div>
  <div class="mid" style="font-weight:400">三明治 320 kcal　·　水果盘 120 kcal　·　薯片 150 kcal　·　牛奶 130 kcal</div>
  <div class="mid" style="font-weight:400">小美的今日便签：晚上少吃点，明天一起加油！</div>
  <div class="big" style="font-weight:400;margin-top:6px;color:#6E8A68">Good Day! :)　　Keep Going!</div>
</div>

<h2>③ 系统无衬线（不打包，回退栈）对照</h2>
<div class="box sans">
  <div class="mid">今天也要好好吃饭，慢慢来，比较快。慢慢记录，不用着急，两个人一起坚持更容易。</div>
  <div class="small">正文 14px：仅示意系统无衬线回退；正文不打包字体，Android 用系统 Noto Sans CJK / HarmonyOS Sans，iOS 用 PingFang SC。</div>
</div>

<h2>④ 关键文案 + 食物 / 人名常用字（WenKai / Serif 各一遍）</h2>
<div class="box">
  <div class="tag">WenKai Regular · 24px</div><div class="mid hand" style="font-weight:400">${escHtml(keyWords.join('　'))}</div>
  <div class="tag" style="margin-top:10px">Noto Serif SC Bold · 24px</div><div class="mid serif" style="font-weight:700">${escHtml(keyWords.join('　'))}</div>
  <div class="tag" style="margin-top:10px">WenKai Regular · 22px：食物 / 人名补充字</div><div class="mid hand" style="font-weight:400">${escHtml(l2Sample)}</div>
  <div class="tag" style="margin-top:10px">Noto Serif SC Regular · 22px：食物 / 人名补充字</div><div class="mid serif" style="font-weight:400">${escHtml(l2Sample)}</div>
</div>

<h2>⑤ 标点 / 符号 / 数字（WenKai / Serif）</h2>
<div class="box">
  <div class="tag">WenKai Regular · 22px</div><div class="mid hand" style="font-weight:400">${escHtml(symbols)}　0123456789 1,240 kcal 180/1500 78%</div>
  <div class="tag" style="margin-top:8px">Noto Serif SC Regular · 22px</div><div class="mid serif" style="font-weight:400">${escHtml(symbols)}　0123456789 1,240 kcal 180/1500 78%</div>
</div>

<h2>⑥ 全字符集密排（GB2312 一级+二级 + 文案扫描 + 标点；如出现 □/空白 即缺字）</h2>
<div class="box">
  <div class="tag">LXGW WenKai Regular · 18px</div><div class="hand" style="font-weight:400;font-size:18px;line-height:1.9;word-break:break-all">${escHtml(allText)}</div>
  <div class="tag" style="margin-top:12px">Noto Serif SC Regular · 18px</div><div class="serif" style="font-weight:400;font-size:18px;line-height:1.9;word-break:break-all">${escHtml(allText)}</div>
  <div class="tag" style="margin-top:12px">LXGW WenKai Medium · 18px</div><div class="hand" style="font-weight:600;font-size:18px;line-height:1.9;word-break:break-all">${escHtml(allText)}</div>
  <div class="tag" style="margin-top:12px">Noto Serif SC Bold · 18px</div><div class="serif" style="font-weight:700;font-size:18px;line-height:1.9;word-break:break-all">${escHtml(allText)}</div>
</div>
<div class="small" style="margin:10px 0 40px">字符集共 ${charset.total} 字；本页由 scripts/fonts/verify-fonts.mjs 自动生成，仅用于校验。</div>
</div>
<script>
(async () => {
  const wants = ${JSON.stringify(fontsToLoad)};
  const out = [];
  for (const w of wants) {
    try { const r = await document.fonts.load(w, '热量PK 鸡胸肉沙拉 卤牛肉 Good Day!'); out.push({ w, loaded: r.length > 0, check: document.fonts.check(w, '热量PK 鸡胸肉沙拉 卤牛肉') }); }
    catch (e) { out.push({ w, loaded: false, check: false, err: String(e) }); }
  }
  await document.fonts.ready;
  const ok = out.filter(o => o.loaded && o.check).length;
  document.getElementById('status').innerHTML = out.map(o => (o.loaded && o.check ? '<span class="ok">PASS</span>  ' : '<span class="bad">FAIL</span>  ') + o.w + '  (loaded=' + o.loaded + ', check=' + o.check + ')').join('\\n') + '\\n' + (ok === out.length ? '<span class="ok">ALL ' + ok + '/' + out.length + ' @font-face LOADED</span>' : '<span class="bad">ONLY ' + ok + '/' + out.length + ' LOADED</span>');
  document.title = 'fonts ' + ok + '/' + out.length;
})();
</script></body></html>`;
}

async function main() {
  const req = createRequire(path.join(FONTWORK, 'package.json'));
  const wawoff2 = req('wawoff2');
  const opentype = req('opentype.js');

  console.log('== 1/2 生成期望字符集 ==');
  const { text, stats } = buildCharset({ l1Only: opts.l1Only, extraFiles: opts.extraFiles });
  console.log(`  期望字符 ${stats.total} 个（一级 ${stats.gb2312Level1} / 二级 ${stats.gb2312Level2} / ASCII ${stats.ascii} / 标点符号 ${stats.symbols} / 补充+扫描 ${stats.commonExtras + stats.scanned}）`);

  console.log('== 2/2 逐文件校验 ==');
  const report = { generatedAt: new Date().toISOString(), mode: opts.l1Only ? 'gb2312-l1' : 'gb2312-full', expectedChars: stats.total, keyWords: KEY_WORDS, fonts: [], ok: true };
  let allOk = true;
  for (const f of FONTS) {
    const p = path.join(OUT_DIR, f.file);
    const row = { file: f.file, family: f.family, weight: f.weight, exists: false, bytes: 0, magic: null, sfntBytes: 0, glyphs: 0, missingHard: [], missingSoft: [], missingKey: [], internalFamily: null };
    if (!fs.existsSync(p)) { console.log(`  FAIL ${f.file}: 文件不存在`); row.exists = false; allOk = false; report.fonts.push(row); continue; }
    row.exists = true;
    const buf = fs.readFileSync(p);
    row.bytes = buf.length;
    row.magic = buf.subarray(0, 4).toString('latin1');
    if (row.magic !== 'wOF2') { console.log(`  FAIL ${f.file}: 魔数不是 wOF2（${JSON.stringify(row.magic)}）`); allOk = false; report.fonts.push(row); continue; }
    let sfnt;
    try { sfnt = await wawoff2.decompress(buf); } catch (e) { console.log(`  FAIL ${f.file}: wawoff2 解压失败 ${e.message}`); allOk = false; report.fonts.push(row); continue; }
    row.sfntBytes = sfnt.length;
    let font;
    try { font = opentype.parse(sfnt.buffer.slice(sfnt.byteOffset, sfnt.byteOffset + sfnt.byteLength)); } catch (e) { console.log(`  FAIL ${f.file}: opentype.js 解析失败 ${e.message}`); allOk = false; report.fonts.push(row); continue; }
    row.glyphs = font.glyphs.length;
    row.internalFamily = font.names?.fontFamily?.en || font.names?.fullName?.en || null;
    const missHard = [], missSoft = [];
    for (const ch of text) {
      if (font.charToGlyphIndex(ch) === 0) (hardRequired(ch) ? missHard : missSoft).push(ch);
    }
    const missKey = KEY_WORDS.filter((w) => [...w].some((ch) => ch !== ' ' && font.charToGlyphIndex(ch) === 0));
    row.missingHard = missHard; row.missingSoft = missSoft; row.missingKey = missKey;
    const pass = missHard.length === 0 && missKey.length === 0;
    if (!pass) allOk = false;
    console.log(`  ${pass ? 'PASS' : 'FAIL'} ${f.file.padEnd(28)} ${(row.bytes / 1024).toFixed(0).padStart(5)}KB  wOF2 ✓  解压 ${(row.sfntBytes / 1024).toFixed(0)}KB  ${row.glyphs} glyphs`);
    if (missHard.length) console.log(`       缺硬性字符 ${missHard.length} 个: ${missHard.join('')}`);
    if (missKey.length) console.log(`       关键文案缺字: ${missKey.join('、')}`);
    if (missSoft.length) console.log(`       装饰符号未收录（回退系统字体，可接受）: ${missSoft.join('')}`);
    report.fonts.push(row);
  }
  const totalBytes = report.fonts.reduce((s, r) => s + r.bytes, 0);
  report.totalBytes = totalBytes;
  report.ok = allOk;
  console.log(`  合计 ${(totalBytes / 1024).toFixed(0)} KB = ${(totalBytes / 1048576).toFixed(2)} MB；结论: ${allOk ? '全部通过 ✓' : '有失败项 ✗'}`);
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2) + '\n');
  console.log(`报告: ${path.relative(REPO_ROOT, REPORT_FILE).replace(/\\/g, '/')}`);

  // 可选：Edge headless 渲染截图
  if (opts.render) {
    const edge = edgePath(opts.edge);
    if (!edge) { console.error('未找到 msedge.exe，无法渲染截图（可用 --edge 指定路径）'); process.exitCode = allOk ? 1 : 1; return; }
    const outPng = path.resolve(opts.render);
    const workDir = path.join(FONTWORK, 'font-verify');
    fs.mkdirSync(workDir, { recursive: true });
    // 全字符集密排在两套字体下各排一遍会很长：随机取 2400 字（固定种子）+ 全部非 GB 字符，控制页面高度
    const allChars = [...text];
    const extraOnly = allChars.filter((ch) => { const cp = ch.codePointAt(0); return !(cp >= 0x4e00 && cp <= 0x9fff); });
    let seed = 20261118;
    const pick = [];
    const pool = allChars.filter((ch) => { const cp = ch.codePointAt(0); return cp >= 0x4e00 && cp <= 0x9fff; });
    const used = new Set();
    for (let k = 0; k < 2600 && pick.length < Math.min(2600, pool.length); k++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const i = seed % pool.length;
      if (!used.has(i)) { used.add(i); pick.push(pool[i]); }
    }
    const dense = pick.join('') + extraOnly.join('');
    const l2Sample = '藜荞莜薏苡黍稷藿芡荸荠芋艿藕莴苣芹韭薤薹蒜姜葱椒茄瓜瓠瓤梨桃杏梅李枣栗柿柚橘橙柑柠荔枇杷楂樱桃葡萄莓桑葚蓝靛榴莲芒果椰菠萝猕猴桃鳕鲈鳝鲫鲤鲳鲅鱿鲍蚝蛤蜊蚬蛏蟹虾鳖蛙鳅鳗鲶鳟鳜卤煮炖焖煨烩焯拌腌渍烤煎炸蒸炒爆熘涮烫煲熬酿醉糟鑫淼焱垚犇骉羴猋燚梓轩涵怡馨妍琪瑶萱诗雨晨阳悦可欣佳婷娜丽芳敏静磊强军洋勇艳杰娟涛明超秀霞平刚桂英华玉兰萍红玲梅琳宇浩媛婧璐璇';
    const symbols = '，。、；：？！“”‘’（）《》【】「」『』〈〉〔〕—…·～％‰℃￥×÷±°′″→←↑↓↔✓✔✕✖★☆♥♡•○●◎◇◆□■△▲▽▼※§¶†‡©®™';
    const html = buildHtml({ charset: stats, keyWords: KEY_WORDS, allText: dense, l2Sample, symbols });
    const htmlPath = path.join(workDir, 'font-verify.html');
    fs.writeFileSync(htmlPath, html, 'utf8');
    // 本地 HTTP 服务：/test.html + /fonts/*
    const server = http.createServer((req, res) => {
      try {
        const u = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
        if (u === '/' || u === '/test.html') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); return; }
        if (u.startsWith('/fonts/')) {
          const name = path.basename(u);
          const fp = path.join(OUT_DIR, name);
          if (!fs.existsSync(fp)) { res.writeHead(404); res.end('not found'); return; }
          res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'no-store' });
          res.end(fs.readFileSync(fp)); return;
        }
        res.writeHead(404); res.end('not found');
      } catch (e) { res.writeHead(500); res.end(String(e)); }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const profile = path.join(workDir, 'edge-profile');
    fs.rmSync(profile, { recursive: true, force: true });
    const args = [
      '--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--force-device-scale-factor=1', '--window-size=1500,5200', '--virtual-time-budget=12000',
      `--user-data-dir=${profile}`, `--screenshot=${outPng}`, `http://127.0.0.1:${port}/test.html`,
    ];
    console.log('== Edge headless 渲染 ==');
    // 注意：必须用异步 spawn——HTTP 服务跑在同一个事件循环里，spawnSync 会阻塞导致页面加载超时
    const r = await new Promise((resolve) => {
      const child = spawn(edge, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let stdout = '', stderr = '';
      const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } }, 120000);
      child.stdout.on('data', (d) => { stdout += d; });
      child.stderr.on('data', (d) => { stderr += d; });
      child.on('error', (e) => { clearTimeout(timer); resolve({ status: -1, stdout, stderr: stderr + '\n' + e.message }); });
      child.on('close', (code) => { clearTimeout(timer); resolve({ status: code, stdout, stderr }); });
    });
    await new Promise((resolve) => server.close(resolve));
    const written = /bytes written to file/.test(r.stderr || '');
    if (fs.existsSync(outPng) && written) console.log(`  截图: ${outPng} (${(fs.statSync(outPng).size / 1024).toFixed(0)} KB)  html: ${htmlPath}`);
    else { console.error(`  截图失败: exit=${r.status} written=${written} stderr=${(r.stderr || '').slice(0, 600)}`); process.exitCode = 1; }
  }
  if (!allOk) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
