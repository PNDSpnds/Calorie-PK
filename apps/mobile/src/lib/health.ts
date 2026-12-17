/**
 * 健康检查（登录页 / 设置页「测试连接」使用）。
 * 不抛异常，统一返回 { ok, health | error }，便于 UI 直接展示。
 */
import { apiBase } from './server';
import type { HealthResponse } from './types';

export type ProbeResult = { ok: true; health: HealthResponse } | { ok: false; error: string };

export const HEALTH_TIMEOUT_MS = 8000;

export async function probeHealth(server: string, timeoutMs: number = HEALTH_TIMEOUT_MS): Promise<ProbeResult> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const res = await fetch(`${apiBase(server)}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `服务器返回异常（HTTP ${res.status}），请确认地址是否正确` };
    }
    let data: Partial<HealthResponse> | null = null;
    try {
      data = (await res.json()) as Partial<HealthResponse>;
    } catch {
      data = null;
    }
    if (
      !data ||
      data.ok !== true ||
      typeof data.name !== 'string' ||
      typeof data.today !== 'string' ||
      typeof data.version !== 'string'
    ) {
      return { ok: false, error: '这个地址不是「热量PK」服务，请检查地址后重试' };
    }
    return { ok: true, health: data as HealthResponse };
  } catch {
    if (timedOut) return { ok: false, error: '连接超时，请检查服务器地址和网络' };
    return { ok: false, error: '连接不上服务器，请检查地址和网络' };
  } finally {
    clearTimeout(timer);
  }
}
