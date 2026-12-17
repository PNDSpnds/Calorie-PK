/**
 * 进程内限流器（单实例内存计数）：
 *  - SlidingWindowLimiter：全局限流（每 IP 每分钟）与登录/注册失败尝试（每 IP 15 分钟）。
 *  - DailyCounter：AI 每日限额（每用户每自然日，按 APP_TIMEZONE）。
 * 测试通过 createApp({ config }) 注入低阈值即可覆盖。
 */

export interface LimitDecision {
  allowed: boolean;
  /** 被限流时建议的 Retry-After 秒数（向上取整，至少 1）。 */
  retryAfterSeconds: number;
}

const ALLOW: LimitDecision = { allowed: true, retryAfterSeconds: 0 };

function pruneOld(timestamps: number[], windowStart: number): number[] {
  let cut = 0;
  while (cut < timestamps.length && (timestamps[cut] as number) <= windowStart) cut += 1;
  return cut === 0 ? timestamps : timestamps.slice(cut);
}

/** 滑动窗口计数器：每次调用都会尝试记一次命中（超限时不记）。 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  get enabled(): boolean {
    return this.limit > 0;
  }

  consume(key: string, nowMs: number): LimitDecision {
    if (this.limit <= 0) return ALLOW;
    const windowStart = nowMs - this.windowMs;
    const existing = this.hits.get(key);
    const recent = existing ? pruneOld(existing, windowStart) : [];
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      const oldest = recent[0] as number;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000)),
      };
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    this.maybeSweep(nowMs);
    return ALLOW;
  }

  private maybeSweep(nowMs: number): void {
    if (this.hits.size <= 4096) return;
    const windowStart = nowMs - this.windowMs;
    for (const [key, timestamps] of this.hits) {
      const recent = pruneOld(timestamps, windowStart);
      if (recent.length === 0) this.hits.delete(key);
      else this.hits.set(key, recent);
    }
  }
}

/** 失败尝试窗口：check 只读，record 在失败后调用；成功不计。 */
export class FailureWindowLimiter {
  private readonly failures = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  get enabled(): boolean {
    return this.limit > 0;
  }

  check(key: string, nowMs: number): LimitDecision {
    if (this.limit <= 0) return ALLOW;
    const windowStart = nowMs - this.windowMs;
    const existing = this.failures.get(key);
    const recent = existing ? pruneOld(existing, windowStart) : [];
    if (existing) this.failures.set(key, recent);
    if (recent.length >= this.limit) {
      const oldest = recent[0] as number;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000)),
      };
    }
    return ALLOW;
  }

  record(key: string, nowMs: number): void {
    if (this.limit <= 0) return;
    const windowStart = nowMs - this.windowMs;
    const existing = this.failures.get(key) ?? [];
    const recent = pruneOld(existing, windowStart);
    recent.push(nowMs);
    this.failures.set(key, recent);
  }
}

/** 按天计数的配额（AI 每日次数）。key 由调用方拼成 `${localDate}:${userId}`（或 `${localDate}:${kind}:${userId}`）。 */
export class DailyCounter {
  private readonly counts = new Map<string, number>();

  /** 尝试占用一次配额；limit<=0 表示不限制（直接放行，不计数）。 */
  tryConsume(key: string, limit: number): boolean {
    if (limit <= 0) return true;
    const count = this.counts.get(key) ?? 0;
    if (count >= limit) return false;
    this.counts.set(key, count + 1);
    if (this.counts.size > 100000) this.sweep(key);
    return true;
  }

  /**
   * 一次性检查并占用多个配额（AI 每日：分类型 + 可选总上限）：
   * 任一受限 key 已达上限则全部不占用（不算失败次数）；limit<=0 的 key 仍计数（用于总上限）。
   */
  tryConsumeAll(entries: ReadonlyArray<{ key: string; limit: number }>): boolean {
    for (const entry of entries) {
      if (entry.limit > 0 && (this.counts.get(entry.key) ?? 0) >= entry.limit) return false;
    }
    for (const entry of entries) {
      this.counts.set(entry.key, (this.counts.get(entry.key) ?? 0) + 1);
    }
    if (this.counts.size > 100000) this.sweep(entries[0]?.key ?? '');
    return true;
  }

  count(key: string): number {
    return this.counts.get(key) ?? 0;
  }

  private sweep(keepKey: string): void {
    const sep = keepKey.indexOf(':');
    const keepDate = sep >= 0 ? keepKey.slice(0, sep) : keepKey;
    for (const key of this.counts.keys()) {
      if (key !== keepKey && !key.startsWith(`${keepDate}:`)) this.counts.delete(key);
    }
  }
}
