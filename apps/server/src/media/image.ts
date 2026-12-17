import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { AppError } from '../errors.js';
import { randomUuid } from '../lib/crypto.js';

/**
 * 图片管线（提示词 §12.2 / docs/API.md §3.4）：
 *  - 只接受 JPEG / PNG / WebP（按魔数 + sharp 解码双重校验；GIF 等一律 IMAGE_INVALID）；
 *  - 像素数超过 MAX_IMAGE_PIXELS → 413 IMAGE_TOO_LARGE（先读 header 判尺寸，避免解码炸弹）；
 *  - EXIF 自动旋转、重编码去除 EXIF/GPS 等元数据；
 *  - 新图 ID 由服务端生成（不信任客户端文件名/路径）；
 *  - 输出三份 JPEG：display(长边≤960, q80)、thumb(长边≤320, q70)、work(长边≤2048, q85，仅内存中供 AI 使用)；
 *  - 原图绝不落盘：全部在内存中处理（TEMP_DIR 仅用于孤儿清理兜底，正常流程不留临时文件）。
 */

export const DISPLAY_MAX_SIDE = 960;
export const THUMB_MAX_SIDE = 320;
export const WORK_MAX_SIDE = 2048;
const DISPLAY_QUALITY = 80;
const THUMB_QUALITY = 70;
const WORK_QUALITY = 85;

export type AcceptedImageFormat = 'jpeg' | 'png' | 'webp';

export interface ImageVariant {
  buffer: Buffer;
  width: number;
  height: number;
}

export interface ProcessedImage {
  display: ImageVariant;
  thumb: ImageVariant;
  work: ImageVariant;
  format: AcceptedImageFormat;
}

export interface ProcessImageOptions {
  maxPixels: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 仅按文件头识别常见图片格式；GIF（GIF8）等返回 null → IMAGE_INVALID。 */
export function detectImageFormat(buffer: Buffer): AcceptedImageFormat | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png';
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function mapSharpError(error: unknown): AppError {
  const message = error instanceof Error ? error.message : String(error);
  if (/pixel limit|exceeds.*pixel|too large|maximum/i.test(message)) {
    return new AppError('IMAGE_TOO_LARGE');
  }
  return new AppError('IMAGE_INVALID');
}

interface RenderOptions {
  maxSide: number;
  quality: number;
  maxPixels: number;
}

async function renderVariant(input: Buffer, options: RenderOptions): Promise<ImageVariant> {
  try {
    const { data, info } = await sharp(input, {
      limitInputPixels: options.maxPixels,
      failOn: 'error',
      sequentialRead: true,
    })
      .rotate() // 按 EXIF Orientation 自动旋转，随后重编码丢弃全部 EXIF/GPS
      .resize({ width: options.maxSide, height: options.maxSide, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }) // 透明 PNG/WebP 铺白底，输出统一 JPEG
      .jpeg({ quality: options.quality, chromaSubsampling: '4:2:0' })
      .toBuffer({ resolveWithObject: true });
    return { buffer: data, width: info.width, height: info.height };
  } catch (error) {
    throw mapSharpError(error);
  }
}

/**
 * 校验并处理上传图片。失败一律抛 AppError（IMAGE_INVALID / IMAGE_TOO_LARGE），不写任何文件。
 */
export async function processUploadedImage(buffer: Buffer, options: ProcessImageOptions): Promise<ProcessedImage> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('IMAGE_INVALID');
  }
  const detected = detectImageFormat(buffer);
  if (detected === null) {
    // 非图片字节、GIF、伪造扩展名（内容与扩展名无关，只看真实字节）都走这里。
    throw new AppError('IMAGE_INVALID');
  }

  let metadata: sharp.Metadata;
  try {
    // 先只读 header 判断真实格式与尺寸（不解码整图），避免超大/压缩炸弹消耗内存。
    metadata = await sharp(buffer, { limitInputPixels: false, failOn: 'error' }).metadata();
  } catch {
    throw new AppError('IMAGE_INVALID');
  }
  if (metadata.format !== 'jpeg' && metadata.format !== 'png' && metadata.format !== 'webp') {
    throw new AppError('IMAGE_INVALID');
  }
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width <= 0 || height <= 0) {
    throw new AppError('IMAGE_INVALID');
  }
  if (width * height > options.maxPixels) {
    throw new AppError('IMAGE_TOO_LARGE');
  }

  // 逐份重编码：display / thumb / work。每次都从原 buffer 出发，保证方向与比例一致。
  const display = await renderVariant(buffer, {
    maxSide: DISPLAY_MAX_SIDE,
    quality: DISPLAY_QUALITY,
    maxPixels: options.maxPixels,
  });
  const thumb = await renderVariant(buffer, {
    maxSide: THUMB_MAX_SIDE,
    quality: THUMB_QUALITY,
    maxPixels: options.maxPixels,
  });
  const work = await renderVariant(buffer, {
    maxSide: WORK_MAX_SIDE,
    quality: WORK_QUALITY,
    maxPixels: options.maxPixels,
  });
  return { display, thumb, work, format: detected };
}

/** 生成图片 ID 与相对 UPLOAD_DIR 的存储路径（不含用户输入）。 */
export function newImageId(): string {
  return randomUuid();
}

export function imageRelativePaths(imageId: string): { display: string; thumb: string } {
  // 仅允许服务端生成的 UUID 作为文件名，杜绝路径穿越。
  if (!/^[0-9a-f-]{36}$/i.test(imageId)) {
    throw new Error('非法 imageId');
  }
  return { display: `display/${imageId}.jpg`, thumb: `thumb/${imageId}.jpg` };
}

/** 写入 display/thumb 两个文件（在 DB 事务之前调用；事务失败由调用方清理）。 */
export async function writeImageFiles(uploadDir: string, imageId: string, processed: ProcessedImage): Promise<void> {
  const paths = imageRelativePaths(imageId);
  const displayAbs = path.join(uploadDir, paths.display);
  const thumbAbs = path.join(uploadDir, paths.thumb);
  await fs.mkdir(path.dirname(displayAbs), { recursive: true });
  await fs.mkdir(path.dirname(thumbAbs), { recursive: true });
  let displayWritten = false;
  try {
    await fs.writeFile(displayAbs, processed.display.buffer);
    displayWritten = true;
    await fs.writeFile(thumbAbs, processed.thumb.buffer);
  } catch (error) {
    // 写文件失败时清掉可能已写入的那一份，避免残留孤儿文件。
    if (displayWritten) {
      await fs.unlink(displayAbs).catch(() => undefined);
    }
    await fs.unlink(thumbAbs).catch(() => undefined);
    throw error;
  }
}

/** 尽量删除图片文件（不存在/失败都忽略；孤儿清理会兜底）。 */
export async function deleteImageFiles(uploadDir: string, imageId: string): Promise<void> {
  const paths = imageRelativePaths(imageId);
  await Promise.all([
    fs.unlink(path.join(uploadDir, paths.display)).catch(() => undefined),
    fs.unlink(path.join(uploadDir, paths.thumb)).catch(() => undefined),
  ]);
}

/** 把 DB 中的相对路径安全解析到 UPLOAD_DIR 下（防路径穿越；DB 值也做校验）。 */
export function resolveStoredImagePath(uploadDir: string, relativePath: string): string | null {
  const root = path.resolve(uploadDir);
  const resolved = path.resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}
