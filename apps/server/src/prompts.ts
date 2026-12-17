import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 提示词文件（附录 B 抽取），启动时整文件读取为非空 system prompt。 */
export const PHOTO_PROMPT_FILE = 'food-photo.zh.md';
export const TEXT_PROMPT_FILE = 'food-text.zh.md';

/** 默认提示词目录：包内 config/prompts（src/prompts.ts 与 dist/prompts.js 均指向 apps/server/config/prompts）。 */
export const DEFAULT_PROMPT_DIR = fileURLToPath(new URL('../config/prompts/', import.meta.url));

export interface PromptSet {
  photo: string;
  text: string;
  dir: string;
  photoPath: string;
  textPath: string;
}

function readPromptFile(dir: string, file: string): string {
  const fullPath = path.join(dir, file);
  let content: string;
  try {
    content = fs.readFileSync(fullPath, 'utf8');
  } catch (error) {
    throw new Error(`提示词文件缺失或不可读：${fullPath}（${(error as Error).message}）`);
  }
  if (content.trim().length === 0) {
    throw new Error(`提示词文件为空：${fullPath}`);
  }
  return content;
}

/**
 * 启动时加载两份提示词并校验非空；文件缺失/为空时抛错（服务启动失败）。
 * promptDir 为 null 时使用包内默认目录。
 */
export function loadPrompts(promptDir?: string | null): PromptSet {
  let dir = DEFAULT_PROMPT_DIR;
  if (promptDir) {
    const configured = path.resolve(promptDir);
    // 配置目录存在则严格使用（缺文件即 fail fast）；不存在时回退包内默认目录
    // （兼容根 .env 里 PROMPT_DIR=./config/prompts 而进程 cwd 不是 apps/server 的情况）。
    if (fs.existsSync(configured)) {
      dir = configured;
    } else if (configured === path.resolve(DEFAULT_PROMPT_DIR)) {
      dir = DEFAULT_PROMPT_DIR;
    } else {
      dir = DEFAULT_PROMPT_DIR;
    }
  }
  const photoPath = path.join(dir, PHOTO_PROMPT_FILE);
  const textPath = path.join(dir, TEXT_PROMPT_FILE);
  const photo = readPromptFile(dir, PHOTO_PROMPT_FILE);
  const text = readPromptFile(dir, TEXT_PROMPT_FILE);
  return { photo, text, dir, photoPath, textPath };
}
