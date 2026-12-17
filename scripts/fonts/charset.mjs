// 热量PK — 字体子集字符集生成（build-fonts.mjs 与 verify-fonts.mjs 共用）
//
// 组成：
//   1. GB2312 一级常用汉字（3755 字，默认）；二级汉字（3008 字）仅在 --full-gb2312 / --l2 时收录
//   2. ASCII 全部可打印字符（0x20–0x7E）
//   3. 常用中文标点 / 全角符号 / 箭头 / 几何图形等
//   4. 从 App 实际文案来源提取的全部非 ASCII 字符：
//        - 热量PK_APP_开发提示词.md（§10.8 文案表、§12 文案规范等）
//        - apps/mobile 源码（*.ts/tsx/js/jsx/html/json/css，排除 assets/node_modules/dist/android）
//        - apps/server 源码与 mock/seed 数据（菜品名、昵称等会显示在 App 里）
//        - packages 共享包（如有）
//   5. 常见食物 / 人称 / 单位用字补充（保证「界面文案 + 食物/人名」全覆盖）
//
// 只接受「字体里可能有」的码位范围；emoji / 变体选择符 / 控制字符会被过滤掉
// （emoji 交给系统 emoji 字体渲染，不进入子集，也不会被校验当作缺字）。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** GB2312 一级汉字：区 0xB0–0xD7，共 3755 字（0xD7 行只到 0xF9） */
export function gb2312Level1() {
  return decodeGbRows(0xb0, 0xd7, 0xd7, 0xf9);
}

/** GB2312 二级汉字：区 0xD8–0xF7，共 3008 字 */
export function gb2312Level2() {
  return decodeGbRows(0xd8, 0xf7, 0xf7, 0xfe);
}

function decodeGbRows(a0, a1, lastA, lastB) {
  // Node 自带完整 ICU：TextDecoder('gbk') 可解 GB2312；0xD7 行 0xFA–0xFE 是 GBK 扩展，排除
  const td = new TextDecoder('gbk');
  let out = '';
  for (let a = a0; a <= a1; a++) {
    for (let b = 0xa1; b <= (a === lastA ? lastB : 0xfe); b++) {
      const ch = td.decode(Uint8Array.from([a, b]));
      if (ch && ch !== '\uFFFD' && ch.length === 1 && !out.includes(ch)) out += ch;
    }
  }
  return out;
}

/** ASCII 可打印字符 0x20–0x7E */
export function asciiPrintable() {
  let out = '';
  for (let c = 0x20; c <= 0x7e; c++) out += String.fromCharCode(c);
  return out;
}

/** 常用中文标点 / 符号（App 里可能直接写进文案的那些） */
export const BASE_SYMBOLS = [
  // 中文标点
  '，。、；：？！“”‘’（）《》【】「」『』〈〉〔〕〖〗—…·～',
  // 符号 / 单位 / 趣味图形
  '％‰℃￥×÷±°′″→←↑↓↔✓✔✕✖★☆♥♡•‧○●◎◇◆□■△▲▽▼※§¶†‡©®™€£¥',
  // 全角数字 / 字母（用户可能用全角输入）
  '０１２３４５６７８９ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ',
].join('');

/**
 * 常见食物 / 人称 / 单位用字补充。
 * 大多已被 GB2312 收录；这里显式再放一份，保证 --l1（只收一级字）时
 * 「食物名 + 人名」依然全覆盖，同时补齐少量 GB2312 之外的食物字（如 藜、荞、鳕…）。
 */
export const COMMON_EXTRAS = [
  // 食材 / 菜名
  '鸡胸肉沙拉酸奶水果三明治牛肉面鸡蛋牛奶薯片米饭面包苹果香蕉橙子草莓蓝莓猕猴桃葡萄燕麦玉米番茄黄瓜生菜牛油果火腿培根豆腐菠菜西兰花胡萝卜土豆红薯紫薯鸡腿鸡翅牛排猪肉羊肉鱼虾仁三文鱼金枪鱼沙拉酱全麦吐司贝果饭团寿司拉面饺子包子豆浆咖啡奶茶可乐果汁坚果杏仁核桃花生瓜子葡萄干红枣枸杞蜂蜜奶酪芝士黄油橄榄油黑胡椒小葱大蒜生姜辣椒酱油醋料酒食盐白糖淀粉面粉',
  // 常见食物字（含 GB2312 二级 / 少量表外字）
  '藜荞莜薏苡黍稷藿芡荸荠芋艿藕莴苣芹韭薤薹蒜姜葱椒茄瓜瓠瓤梨桃杏梅李枣栗柿柚橘橙柑柠荔枇杷楂樱桃葡萄莓桑葚蓝靛榴莲芒果椰菠萝猕猴桃柠檬柚',
  '鳕鲈鳝鲫鲤鲳鲅鱿鲍蚝蛤蜊蚬蛏蟹虾鳖蛙鳅鳗鲶鳟鳜鲍鱼虾仁蟹柳鱼丸',
  '卤煮炖焖煨烩焯拌腌渍烤煎炸蒸炒爆熘涮烫煲熬酿醉糟拌饭粥羹汤面饼糕粽馍馕饺馄饨酪酥',
  // 常见人名用字（昵称）
  '鑫淼焱垚犇骉羴猋燚梓轩涵怡馨妍琪瑶萱诗雨晨阳悦可欣佳婷娜丽芳敏静磊强军洋勇艳杰娟涛明超秀霞平刚桂英华玉兰萍红玲梅琳宇浩媛婧璐璇小大阿宝',
  // 量词 / 单位 / 常用词
  '千焦千卡卡路里大卡克毫升级份碗盘杯个只根片块颗勺适量约早午晚餐加餐今日目标剩余超标达成记录历史绑定解绑房间邀请',
].join('');

/** 字体可能覆盖的码位范围；范围外的字符（emoji 等）不进入子集 */
export function isAllowedChar(ch) {
  const cp = ch.codePointAt(0);
  if (cp >= 0x20 && cp <= 0x7e) return true; // ASCII
  if (cp >= 0xa0 && cp <= 0xff) return true; // Latin-1：· × ÷ ° ± © ®
  if (cp >= 0x2000 && cp <= 0x206f) return true; // 通用标点：— … ‘ ’ “ ”
  if (cp >= 0x2100 && cp <= 0x214f) return true; // ℃ ™ №
  if (cp >= 0x2190 && cp <= 0x21ff) return true; // 箭头
  if (cp >= 0x2200 && cp <= 0x22ff) return true; // 数学符号
  if (cp >= 0x2300 && cp <= 0x23ff) return true; // 杂项技术符号
  if (cp >= 0x25a0 && cp <= 0x27bf) return true; // 几何图形 + 杂项符号 + 装饰符号
  if (cp >= 0x3000 && cp <= 0x303f) return true; // 中文标点
  if (cp >= 0x3040 && cp <= 0x30ff) return true; // 假名（若文案里有）
  if (cp >= 0x3400 && cp <= 0x4dbf) return true; // CJK 扩展 A
  if (cp >= 0x4e00 && cp <= 0x9fff) return true; // CJK 基本区
  if (cp >= 0xff00 && cp <= 0xffef) return true; // 全角字符
  return false;
}

const SCAN_EXT = new Set(['.md', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.html', '.css', '.scss', '.vue', '.sql', '.yml', '.yaml', '.txt']);
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'android', 'ios', '.gradle', '.idea', '.vscode', 'assets', 'playwright-report', 'test-results']);
const SKIP_FILE = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'charset-report.json', 'verify-report.json']);
const MAX_BYTES = 400 * 1024;

/**
 * 从仓库实际文案来源扫描非 ASCII 字符。
 * 返回 { chars:Set<string>, files:[{file, chars:number, newChars:number}] }
 */
export function scanRepoChars({ root = REPO_ROOT, extraFiles = [], log = () => {} } = {}) {
  const targets = [];
  const addFile = (p) => {
    try {
      if (fs.statSync(p).isFile() && !SKIP_FILE.has(path.basename(p))) targets.push(p);
    } catch { /* ignore */ }
  };
  // 提示词（文案表 / 验收文案的来源）
  addFile(path.join(root, '热量PK_APP_开发提示词.md'));
  // App 源码 + 服务端（mock 菜品/昵称会显示在 App）+ 共享包
  for (const dir of ['apps/mobile', 'apps/server', 'packages']) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) continue;
    const walk = (d) => {
      let entries = [];
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.isDirectory()) {
          if (SKIP_DIR.has(e.name)) continue;
          // Android/iOS 原生工程不进扫描
          if (e.name === 'android' || e.name === 'ios') continue;
          walk(path.join(d, e.name));
        } else if (e.isFile()) {
          const ext = path.extname(e.name).toLowerCase();
          if (!SCAN_EXT.has(ext)) continue;
          if (e.name.startsWith('.env')) continue;
          addFile(path.join(d, e.name));
        }
      }
    };
    walk(abs);
  }
  // 额外字符文件（--extra-file，用于收尾时增量补字）
  for (const f of extraFiles) addFile(path.resolve(f));

  const all = new Set();
  const perFile = [];
  for (const file of targets) {
    let text;
    try {
      const st = fs.statSync(file);
      if (st.size > MAX_BYTES) { log(`  skip (large ${(st.size / 1024).toFixed(0)}KB): ${path.relative(root, file)}`); continue; }
      text = fs.readFileSync(file, 'utf8');
    } catch { continue; }
    const found = new Set();
    for (const ch of text) {
      if (ch.codePointAt(0) < 0x80) continue;
      if (!isAllowedChar(ch)) continue;
      found.add(ch);
    }
    let fresh = 0;
    for (const ch of found) {
      if (!all.has(ch)) { all.add(ch); fresh++; }
    }
    if (found.size) perFile.push({ file: path.relative(root, file).replace(/\\/g, '/'), chars: found.size, newChars: fresh });
  }
  perFile.sort((a, b) => b.newChars - a.newChars || a.file.localeCompare(b.file));
  return { chars: all, files: perFile };
}

/**
 * 组装最终字符集。
 * @param {{l1Only?: boolean, root?: string, extraFiles?: string[], log?: Function}} opts
 * @returns {{text:string, stats:object}}
 */
export function buildCharset({ l1Only = true, root = REPO_ROOT, extraFiles = [], log = () => {} } = {}) {
  const l1 = gb2312Level1();
  const l2 = gb2312Level2();
  const ascii = asciiPrintable();
  const symbols = [...new Set(BASE_SYMBOLS)].join('');
  const extrasSrc = [...new Set(COMMON_EXTRAS)].join('');
  const scan = scanRepoChars({ root, extraFiles, log });

  const set = new Set();
  const add = (s) => { for (const ch of s) if (isAllowedChar(ch)) set.add(ch); };
  add(l1);
  if (!l1Only) add(l2);
  add(ascii);
  add(symbols);
  add(extrasSrc);
  add([...scan.chars].join(''));

  // 分类统计
  const inL1 = new Set(l1);
  const inL2 = new Set(l2);
  const inAscii = new Set(ascii);
  const inSymbols = new Set(symbols);
  const inExtras = new Set(extrasSrc);
  const notInGb = [...set].filter((ch) => !inL1.has(ch) && !inL2.has(ch) && !inAscii.has(ch)).sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
  const missingL1 = [...inL1].filter((ch) => !set.has(ch));
  const missingL2 = l1Only ? [] : [...inL2].filter((ch) => !set.has(ch));
  const chars = [...set].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));

  const stats = {
    total: chars.length,
    gb2312Level1: chars.filter((c) => inL1.has(c)).length,
    gb2312Level2: chars.filter((c) => inL2.has(c)).length,
    ascii: chars.filter((c) => inAscii.has(c)).length,
    symbols: chars.filter((c) => inSymbols.has(c) && !inL1.has(c) && !inL2.has(c) && !inAscii.has(c)).length,
    commonExtras: chars.filter((c) => inExtras.has(c) && !inL1.has(c) && !inL2.has(c) && !inAscii.has(c)).length,
    scanned: chars.filter((c) => scan.chars.has(c) && !inL1.has(c) && !inL2.has(c) && !inAscii.has(c)).length,
    scannedTotal: scan.chars.size,
    notInGb2312: notInGb.length,
    notInGb2312List: notInGb.join(''),
    missingL1,
    missingL2,
    l1Only,
    scanFiles: scan.files,
    scanFilesCount: scan.files.length,
  };
  return { text: chars.join(''), stats };
}

/** 供 README / 报告使用的采样：按码位排序取前 n 个非 GB 字符 */
export function sampleChars(stats, n = 120) {
  const arr = [...(stats.notInGb2312List || '')];
  return arr.slice(0, n).join('');
}
