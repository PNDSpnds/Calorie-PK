/**
 * 服务器地址解析与默认值。
 * - 原生（APK）：服务器地址由构建时默认值决定（默认本机/内网穿透地址 http://127.0.0.1:13579），
 *   可用 `VITE_DEFAULT_SERVER` 覆盖（如 https://pk.example.com）；App 内不再提供「服务器设置」入口。
 * - 浏览器开发预览：未设置时使用相对路径 `/api`（由 Vite 代理到本机 8787），即 server === ''。
 */
import { Capacitor } from '@capacitor/core';

export const DEFAULT_APP_VERSION = '1.0.0';
export const DEV_NATIVE_PLACEHOLDER = 'http://127.0.0.1:13579';

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** 未保存地址时的默认值（server 字符串，'' 表示同源代理）。 */
export function defaultServer(): string {
  const envDefault = String(import.meta.env.VITE_DEFAULT_SERVER ?? '').trim();
  if (envDefault) {
    const r = normalizeServerUrl(envDefault);
    if (r.ok) return r.server;
  }
  if (isNativeApp()) return DEV_NATIVE_PLACEHOLDER;
  return '';
}

export type NormalizeResult = { ok: true; server: string } | { ok: false; error: string };

/**
 * 规范化用户输入/存储的服务器地址：
 * - 允许省略协议（自动补 http://）
 * - 仅 http/https；去掉末尾 `/` 与末尾 `/api`
 * - 不允许 query / hash / 内嵌账号密码
 * 返回 `http://host:port[/base]` 形式；空串表示“同源代理”。
 */
export function normalizeServerUrl(raw: string): NormalizeResult {
  let v = String(raw ?? '').trim();
  if (!v) return { ok: false, error: '请输入服务器地址，例如 http://192.168.1.10:8787' };
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(v)) v = `http://${v}`;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return { ok: false, error: '服务器地址格式不正确，请填写类似 http://192.168.1.10:8787 的地址' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: '服务器地址需以 http:// 或 https:// 开头' };
  }
  if (url.username || url.password) return { ok: false, error: '服务器地址不能包含账号密码' };
  if (url.search || url.hash) return { ok: false, error: '服务器地址不能包含 ? 或 # 参数' };
  if (!url.hostname) return { ok: false, error: '服务器地址缺少主机名' };
  let path = url.pathname.replace(/\/+$/, '');
  if (path.toLowerCase().endsWith('/api')) path = path.slice(0, -4).replace(/\/+$/, '');
  const server = `${url.protocol}//${url.host}${path}`;
  return { ok: true, server };
}

/**
 * 解析「服务器地址」输入框内容：
 * - 浏览器开发预览：留空 = 使用同源代理（server === ''）；
 * - 原生 APK：必须填写，留空报错（默认值仅作占位提示）。
 */
export function resolveServerInput(raw: string): NormalizeResult {
  const v = String(raw ?? '').trim();
  if (!v) {
    if (isNativeApp()) return { ok: false, error: '请输入服务器地址，例如 http://192.168.1.10:8787' };
    return { ok: true, server: '' };
  }
  return normalizeServerUrl(v);
}

/** 给用户看的地址文本（同源代理时给出提示）。 */
export function serverDisplay(server: string): string {
  if (!server) return '当前站点（开发代理）';
  return server;
}

/** 生成 API base：`${server}/api` 或 `/api`。 */
export function apiBase(server: string): string {
  const s = (server || '').replace(/\/+$/, '');
  return s ? `${s}/api` : '/api';
}

/** 供本地存储隔离使用的 server key。 */
export function serverKey(server: string): string {
  return server || 'same-origin';
}

/** 页面标题里的服务器名（host）。 */
export function serverHost(server: string): string {
  if (!server) return '当前站点';
  try {
    return new URL(server).host;
  } catch {
    return server;
  }
}
