/**
 * 图片处理（提示词 §12.2）：
 * - 上传工作图：长边 ≤2048、JPEG q≈0.85、≤5MB（超限降 q 到 0.75；仍超限 → 客户端提示靠近重拍）。
 * - 客户端重绘 = 重新编码，天然剥离 EXIF/GPS/设备信息。
 * - 本机原图：保留相机原始文件（≤15MB 原样保存）；超大则高质量 JPEG（长边 ≤4096）替代。
 * - 解码失败 → ApiError('IMAGE_INVALID')。
 */
import { ApiError } from './errors';

export const WORK_MAX_EDGE = 2048;
export const WORK_MAX_BYTES = 5 * 1024 * 1024;
export const ORIGINAL_MAX_BYTES = 15 * 1024 * 1024;
export const ORIGINAL_MAX_EDGE = 4096;

/** 客户端侧“图片仍太大”错误：文案按 §12.2。 */
export class ImageTooLargeError extends Error {
  readonly code = 'IMAGE_TOO_LARGE' as const;
  constructor() {
    super('图片太大了，请靠近一点重拍');
    this.name = 'ImageTooLargeError';
  }
}

interface Decoded {
  width: number;
  height: number;
  src: CanvasImageSource;
  close: () => void;
}

async function decodeImage(blob: Blob): Promise<Decoded> {
  // 优先 createImageBitmap（按 EXIF 方向解码）；失败回退 <img>
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { width: bmp.width, height: bmp.height, src: bmp, close: () => bmp.close() };
    } catch {
      /* 回退 img */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      src: img,
      close: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new ApiError('IMAGE_INVALID', 0);
  }
}

function renderJpeg(dec: Decoded, maxEdge: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, maxEdge / Math.max(dec.width, dec.height));
  const w = Math.max(1, Math.round(dec.width * scale));
  const h = Math.max(1, Math.round(dec.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new ApiError('IMAGE_INVALID', 0));
  // JPEG 无透明通道：先铺白底，避免 PNG 透明区变黑
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(dec.src, 0, 0, w, h);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new ApiError('IMAGE_INVALID', 0));
      },
      'image/jpeg',
      quality,
    );
  });
}

export interface PreparedImages {
  /** 本机原图（原始文件或高质量 JPEG 版本）。 */
  original: Blob;
  /** 上传工作图（长边 ≤2048 JPEG ≤5MB）。 */
  work: Blob;
}

/**
 * 将相机/文件得到的原始图片转成 { original, work }。
 * 解码失败抛 ApiError('IMAGE_INVALID')；工作图仍超 5MB 抛 ImageTooLargeError。
 */
export async function prepareImages(raw: Blob): Promise<PreparedImages> {
  let dec: Decoded;
  try {
    dec = await decodeImage(raw);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('IMAGE_INVALID', 0);
  }
  try {
    if (dec.width < 16 || dec.height < 16) throw new ApiError('IMAGE_INVALID', 0);
    // 工作图：先 q=0.85，仍 >5MB 再 q=0.75
    let work: Blob | null = null;
    for (const q of [0.85, 0.75]) {
      const candidate = await renderJpeg(dec, WORK_MAX_EDGE, q);
      if (candidate.size <= WORK_MAX_BYTES) {
        work = candidate;
        break;
      }
    }
    if (!work) throw new ImageTooLargeError();

    // 原图：≤15MB 保留原始字节；否则高质量重编码（≤4096 长边）
    let original: Blob;
    if (raw.size <= ORIGINAL_MAX_BYTES) {
      original = raw;
    } else {
      original = await renderJpeg(dec, ORIGINAL_MAX_EDGE, 0.92);
    }
    return { original, work };
  } finally {
    dec.close();
  }
}
