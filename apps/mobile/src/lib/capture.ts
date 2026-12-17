/**
 * 拍照入口（提示词 §12.2）：
 * - 原生 APK：Capacitor Camera，`source: CameraSource.Camera`，不提供相册入口、不保存到相册。
 * - 浏览器预览：使用带 `capture="environment"` 的 file input 模拟系统相机（便于开发/E2E；取消可检测）。
 * 返回原始图片 Blob；用户取消返回 null；权限/不可用抛出 CaptureError（由页面给出引导文案）。
 */
import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { isNativeApp } from './server';

export type CaptureReason = 'cancelled' | 'denied' | 'unavailable' | 'failed';

export class CaptureError extends Error {
  reason: CaptureReason;
  constructor(reason: CaptureReason, message: string) {
    super(message);
    this.name = 'CaptureError';
    this.reason = reason;
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head ?? '')?.[1] ?? 'image/jpeg';
  const bin = atob(b64 ?? '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function classifyCameraError(err: unknown): CaptureReason {
  const msg = String((err as { message?: string } | null)?.message ?? err ?? '').toLowerCase();
  if (/cancel|取消|abort|dismiss/.test(msg)) return 'cancelled';
  if (/permission|denied|not authorized|not allowed|权限|拒绝|user denied/.test(msg)) return 'denied';
  if (/not available|no camera|unavailable|not supported|没有相机|不支持/.test(msg)) return 'unavailable';
  return 'failed';
}

/** 原生：Capacitor Camera 拍照。 */
async function captureNative(): Promise<Blob | null> {
  try {
    const photo = await Camera.getPhoto({
      source: CameraSource.Camera,
      resultType: CameraResultType.DataUrl,
      quality: 100,
      allowEditing: false,
      saveToGallery: false,
      correctOrientation: true,
    });
    if (photo.dataUrl) return dataUrlToBlob(photo.dataUrl);
    if (photo.webPath) {
      const res = await fetch(photo.webPath);
      return await res.blob();
    }
    if (photo.path) {
      const res = await fetch(Capacitor.convertFileSrc(photo.path));
      return await res.blob();
    }
    throw new CaptureError('failed', '没能读取照片，请重试');
  } catch (err) {
    if (err instanceof CaptureError) throw err;
    const reason = classifyCameraError(err);
    if (reason === 'cancelled') return null;
    if (reason === 'denied') throw new CaptureError('denied', '相机权限未开启，请在系统设置中允许访问相机');
    if (reason === 'unavailable') throw new CaptureError('unavailable', '相机不可用，可以改用文字添加');
    throw new CaptureError('failed', '没能打开相机，请重试或改用文字添加');
  }
}

/** 浏览器：file input（capture=environment）模拟拍照；取消返回 null。 */
function captureWeb(): Promise<Blob | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '0';
    input.style.opacity = '0';
    input.setAttribute('aria-hidden', 'true');
    document.body.appendChild(input);

    let settled = false;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (focusTimer) clearTimeout(focusTimer);
      window.removeEventListener('focus', onFocus);
      input.remove();
    };
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(blob);
    };
    const onFocus = () => {
      // 用户从系统文件/相机选择器返回：若 change 未触发且没有文件 → 视为取消
      if (focusTimer) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        const file = input.files?.[0] ?? null;
        finish(file);
      }, 450);
    };
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) finish(file);
      else finish(null);
    });
    input.addEventListener('cancel', () => finish(null));
    window.addEventListener('focus', onFocus, { once: true });
    input.click();
  });
}

/** 拍照并返回原始图 Blob；用户取消返回 null；失败抛 CaptureError。 */
export async function captureFoodPhoto(): Promise<Blob | null> {
  if (isNativeApp()) return captureNative();
  return captureWeb();
}

export { dataUrlToBlob };
