#!/usr/bin/env node
// 热量PK — 自托管字体子集构建脚本（可重跑 / 增量）
//
// 作用：把 LXGW WenKai GB（Regular/Medium）与 Noto Serif SC（变量字体，钉 400/700）
//       子集化为 4 个 woff2，输出到 apps/mobile/src/assets/fonts/。
//
// 用法（在仓库根目录执行）：
//   node scripts/fonts/build-fonts.mjs              # 默认：GB2312 一级(3755) + ASCII + 标点 + 文案扫描 + 食物/人名补充（约 3.2MB）
//   node scripts/fonts/build-fonts.mjs --full-gb2312  # 加收 GB2312 二级（共 6763 字，约 5.6MB；用户手输生僻字也能显示）
//   node scripts/fonts/build-fonts.mjs --extra-file new-copy.txt   # 增量补字：额外文件里的所有非 ASCII 字符
//   node scripts/fonts/build-fonts.mjs --download   # 源字体缺失时自动下载（GitHub 镜像：ghfast.top / ghproxy.net / 直连）
//
// 依赖（不进仓库）：C:\oc-build\fontwork 下 `npm i subset-font`；源字体放 C:\oc-build\fontwork\src\
// 可用 --fontwork / --src / --out 或环境变量 FONTWORK_DIR 覆盖路径。
// 构建完成后请跑：node scripts/fonts/verify-fonts.mjs（覆盖校验 + Edge headless 渲染截图）。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { buildCharset, REPO_ROOT } from './charset.mjs';

// ----------------------------------------------------------------------------- CLI
function parseArgs(argv) {
  const opts = { l1Only: true, download: false, report: true, extraFiles: [], out: null, src: null, fontwork: null, reportFile: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--l1' || a === '--l1-only') opts.l1Only = true;
    else if (a === '--l2' || a === '--full-gb2312') opts.l1Only = false;
    else if (a === '--download') opts.download = true;
    else if (a === '--no-report') opts.report = false;
    else if (a === '--extra-file') opts.extraFiles.push(argv[++i]);
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--src') opts.src = argv[++i];
    else if (a === '--fontwork') opts.fontwork = argv[++i];
    else if (a === '--report-file') opts.reportFile = argv[++i];
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 22).join('\n')); process.exit(0); }
    else { console.error(`未知参数：${a}（--help 查看用法）`); process.exit(2); }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const FONTWORK = path.resolve(opts.fontwork || process.env.FONTWORK_DIR || 'C:/oc-build/fontwork');
const SRC_DIR = path.resolve(opts.src || path.join(FONTWORK, 'src'));
const OUT_DIR = path.resolve(opts.out || path.join(REPO_ROOT, 'apps/mobile/src/assets/fonts'));
const REPORT_FILE = path.resolve(opts.reportFile || path.join(REPO_ROOT, 'scripts/fonts/charset-report.json'));

// ----------------------------------------------------------------------------- 字体清单（与 theme.css 的 @font-face 一一对应）
const FONTS = [
  {
    file: 'LXGWWenKai-Regular.woff2', source: 'LXGWWenKaiGB-Regular.ttf', family: 'LXGW WenKai', weight: 400,
    desc: '手写体 Regular（对应 CSS font-weight: 400）',
  },
  {
    file: 'LXGWWenKai-Medium.woff2', source: 'LXGWWenKaiGB-Medium.ttf', family: 'LXGW WenKai', weight: 500,
    desc: '手写体 Medium（theme.css 声明为字重 500–700，同时充当 Bold 档）',
  },
  {
    file: 'NotoSerifSC-Regular.woff2', source: 'NotoSerifSC-VF.ttf', family: 'Noto Serif SC', weight: 400, variationAxes: { wght: 400 },
    desc: '衬线体 Regular（变量字体钉 wght=400）',
  },
  {
    file: 'NotoSerifSC-Bold.woff2', source: 'NotoSerifSC-VF.ttf', family: 'Noto Serif SC', weight: 700, variationAxes: { wght: 700 },
    desc: '衬线体 Bold（变量字体钉 wght=700；theme.css 声明为字重 500–800）',
  },
];

// 源文件从哪里下（--download 时按顺序尝试；镜像可达性随时间变化，可自行增删）
const MIRRORS = [
  (u) => `https://ghfast.top/${u}`,
  (u) => `https://ghproxy.net/${u}`,
  (u) => `https://gh-proxy.com/${u}`,
  (u) => u,
];
const GH = 'https://github.com/lxgw/LxgwWenkaiGB/releases/download/v1.530';
const GF = 'https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc';
const SOURCE_URLS = {
  'LXGWWenKaiGB-Regular.ttf': [`${GH}/LXGWWenKaiGB-Regular.ttf`],
  'LXGWWenKaiGB-Medium.ttf': [`${GH}/LXGWWenKaiGB-Medium.ttf`],
  'NotoSerifSC-VF.ttf': [`${GF}/NotoSerifSC%5Bwght%5D.ttf`],
};
const LICENSE_FILES = [
  { file: 'LICENSE-LXGWWenKai.txt', urls: ['https://raw.githubusercontent.com/lxgw/LxgwWenkaiGB/main/OFL.txt'], fallback: path.join(SRC_DIR, 'LICENSE-LXGWWenKai.txt') },
  { file: 'LICENSE-NotoSerifSC.txt', urls: [`${GF}/OFL.txt`], fallback: path.join(SRC_DIR, 'LICENSE-NotoSerifSC.txt') },
];
const MIN_FONT_BYTES = 5 * 1024 * 1024; // 源字体都在 20MB+，防止把错误页当字体

// ----------------------------------------------------------------------------- 下载（可选）
async function fetchToFile(url, dest, minBytes, timeoutMs = 240000) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'Mozilla/5.0 (font-subset-build)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < minBytes) throw new Error(`too small: ${buf.length} bytes`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return buf.length;
}

async function ensureSources() {
  fs.mkdirSync(SRC_DIR, { recursive: true });
  for (const f of FONTS) {
    const dest = path.join(SRC_DIR, f.source);
    if (fs.existsSync(dest) && fs.statSync(dest).size >= MIN_FONT_BYTES) continue;
    if (!opts.download) {
      console.error(`缺少源字体：${dest}\n请先下载（见 apps/mobile/src/assets/fonts/README.md「如何重建」），或加 --download 自动下载。`);
      process.exit(1);
    }
    console.log(`下载 ${f.source} …`);
    let ok = false;
    for (const mk of MIRRORS) {
      const url = mk(SOURCE_URLS[f.source][0]);
      try {
        const n = await fetchToFile(url, dest + '.part', MIN_FONT_BYTES);
        fs.renameSync(dest + '.part', dest);
        console.log(`  OK ${(n / 1048576).toFixed(2)}MB  <= ${url}`);
        ok = true;
        break;
      } catch (e) {
        console.log(`  fail (${e.message})  <= ${url}`);
        try { fs.rmSync(dest + '.part', { force: true }); } catch { /* ignore */ }
      }
    }
    if (!ok) { console.error(`下载失败：${f.source}`); process.exit(1); }
  }
}

// ----------------------------------------------------------------------------- 主流程
async function main() {
  const log = (s) => console.log(s);
  const subsetFont = createRequire(path.join(FONTWORK, 'package.json'))('subset-font');

  // 1) 字符集
  log('== 1/3 生成字符集 ==');
  const { text, stats } = buildCharset({ l1Only: opts.l1Only, extraFiles: opts.extraFiles, log });
  log(`  模式: ${opts.l1Only ? 'GB2312 一级 + 补充/扫描（默认）' : 'GB2312 一级+二级 + 补充/扫描（--full-gb2312）'}`);
  log(`  总字符: ${stats.total}  | 一级 ${stats.gb2312Level1}/3755  | 二级 ${stats.gb2312Level2}/3008  | ASCII ${stats.ascii} | 标点符号 ${stats.symbols} | 食物/人名补充 ${stats.commonExtras} | 文案扫描新增 ${stats.scanned}（扫描 ${stats.scanFilesCount} 个文件）`);
  log(`  GB2312 之外字符（${stats.notInGb2312} 个）: ${[...stats.notInGb2312List].slice(0, 80).join('')}${stats.notInGb2312 > 80 ? ' …' : ''}`);
  if (stats.scanFiles.length) {
    log('  文案扫描来源（按新增字符数）：');
    for (const f of stats.scanFiles.slice(0, 12)) log(`    ${String(f.newChars).padStart(4)} 新增 / ${String(f.chars).padStart(4)} 含中文  ${f.file}`);
    if (stats.scanFiles.length > 12) log(`    … 其余 ${stats.scanFiles.length - 12} 个文件见 report`);
  }

  // 2) 源字体
  await ensureSources();

  // 3) 子集化
  log('== 2/3 子集化 → woff2 ==');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const results = [];
  for (const f of FONTS) {
    const srcPath = path.join(SRC_DIR, f.source);
    const srcBuf = fs.readFileSync(srcPath);
    const t0 = Date.now();
    const out = await subsetFont(srcBuf, text, {
      targetFormat: 'woff2',
      ...(f.variationAxes ? { variationAxes: f.variationAxes } : {}),
    });
    const outPath = path.join(OUT_DIR, f.file);
    fs.writeFileSync(outPath, out);
    const kb = out.length / 1024;
    results.push({ file: f.file, family: f.family, weight: f.weight, desc: f.desc, bytes: out.length, kb: +kb.toFixed(1) });
    log(`  ${f.file.padEnd(28)} ${String(kb.toFixed(0)).padStart(5)} KB  ${f.desc}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  const totalKb = results.reduce((s, r) => s + r.kb, 0);
  log(`  合计: ${results.length} 个 woff2, ${(totalKb / 1024).toFixed(2)} MB`);

  // 4) 许可证
  log('== 3/3 许可证 ==');
  for (const lic of LICENSE_FILES) {
    const dest = path.join(OUT_DIR, lic.file);
    let from = null;
    for (const fallback of [lic.fallback, path.join(SRC_DIR, lic.file)]) {
      if (fs.existsSync(fallback) && fs.statSync(fallback).size > 1000) { from = fallback; break; }
    }
    if (from) {
      fs.copyFileSync(from, dest);
      log(`  ${lic.file}  <= ${path.relative(REPO_ROOT, from).replace(/\\/g, '/')}  (${(fs.statSync(dest).size / 1024).toFixed(1)} KB)`);
    } else if (opts.download) {
      for (const u of lic.urls) {
        for (const mk of MIRRORS) {
          try { const n = await fetchToFile(mk(u), dest, 1000, 30000); log(`  ${lic.file}  <= ${mk(u)}  (${(n / 1024).toFixed(1)} KB)`); from = dest; break; } catch { /* next */ }
        }
        if (from) break;
      }
      if (!from) log(`  !! 未能获取 ${lic.file}，请手动从上游仓库复制 OFL 原文（README 已记录来源）`);
    } else {
      log(`  !! 缺少 ${lic.file}（源目录 ${SRC_DIR}）；可加 --download 或手动复制 OFL 原文`);
    }
  }

  // 5) 报告
  if (opts.report) {
    const report = {
      generatedAt: new Date().toISOString(),
      mode: opts.l1Only ? 'gb2312-l1' : 'gb2312-full',
      repoRoot: REPO_ROOT,
      charset: { sha256: crypto.createHash('sha256').update(text).digest('hex'), ...stats },
      fonts: results,
      totalBytes: results.reduce((s, r) => s + r.bytes, 0),
    };
    fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2) + '\n');
    log(`报告: ${path.relative(REPO_ROOT, REPORT_FILE).replace(/\\/g, '/')}`);
  }
  log('完成。校验请运行：node scripts/fonts/verify-fonts.mjs');
}

main().catch((e) => { console.error(e); process.exit(1); });
