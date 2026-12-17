/**
 * 服务器地址解析单元测试（提示词 §10.2 / D30；docs/MOBILE_UI_CONTRACT.md §4.1 服务器设置）。
 * 说明：node 环境下 Capacitor.isNativePlatform() === false，因此 resolveServerInput('') 走浏览器同源分支。
 */
import { describe, expect, it } from 'vitest';
import {
  apiBase,
  defaultServer,
  DEV_NATIVE_PLACEHOLDER,
  isNativeApp,
  normalizeServerUrl,
  resolveServerInput,
  serverDisplay,
  serverHost,
  serverKey,
} from './server';

describe('normalizeServerUrl：合法地址规范化', () => {
  it('完整 http/https 地址保持原样（去末尾斜杠）', () => {
    expect(normalizeServerUrl('http://192.168.1.10:8787')).toEqual({ ok: true, server: 'http://192.168.1.10:8787' });
    expect(normalizeServerUrl('http://192.168.1.10:8787/')).toEqual({ ok: true, server: 'http://192.168.1.10:8787' });
    expect(normalizeServerUrl('https://diet.example.com/')).toEqual({ ok: true, server: 'https://diet.example.com' });
    expect(normalizeServerUrl('  https://diet.example.com  ')).toEqual({ ok: true, server: 'https://diet.example.com' });
  });

  it('允许省略协议：自动补 http://', () => {
    expect(normalizeServerUrl('192.168.1.10:8787')).toEqual({ ok: true, server: 'http://192.168.1.10:8787' });
    expect(normalizeServerUrl('diet.example.com')).toEqual({ ok: true, server: 'http://diet.example.com' });
  });

  it('去掉末尾 /api（大小写不敏感）与多余斜杠', () => {
    expect(normalizeServerUrl('http://host:8787/api')).toEqual({ ok: true, server: 'http://host:8787' });
    expect(normalizeServerUrl('http://host:8787/api/')).toEqual({ ok: true, server: 'http://host:8787' });
    expect(normalizeServerUrl('http://host:8787/API/')).toEqual({ ok: true, server: 'http://host:8787' });
    expect(normalizeServerUrl('http://host:8787/diet/api')).toEqual({ ok: true, server: 'http://host:8787/diet' });
  });

  it('保留子路径前缀', () => {
    expect(normalizeServerUrl('https://example.com/diet/')).toEqual({ ok: true, server: 'https://example.com/diet' });
  });
});

describe('normalizeServerUrl：非法输入内联报错', () => {
  it('空输入提示填写地址', () => {
    const r = normalizeServerUrl('');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('请输入服务器地址');
  });

  it('非 http/https 协议被拒绝', () => {
    for (const raw of ['ftp://host:8787', 'file:///tmp/x', 'javascript:alert(1)', 'ws://host:8787']) {
      const r = normalizeServerUrl(raw);
      expect(r.ok, raw).toBe(false);
    }
    const ftp = normalizeServerUrl('ftp://bad');
    expect(ftp.ok).toBe(false);
    if (!ftp.ok) expect(ftp.error).toContain('http:// 或 https://');
  });

  it('不允许内嵌账号密码', () => {
    const r = normalizeServerUrl('http://user:pass@host:8787');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('账号密码');
  });

  it('不允许 query 或 hash', () => {
    for (const raw of ['http://host:8787/?a=1', 'http://host:8787/#x']) {
      const r = normalizeServerUrl(raw);
      expect(r.ok, raw).toBe(false);
      if (!r.ok) expect(r.error).toContain('? 或 #');
    }
  });

  it('无法解析的地址给出格式错误', () => {
    const r = normalizeServerUrl('http://');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('格式不正确');
  });
});

describe('resolveServerInput：浏览器同源分支', () => {
  it('node 环境不是原生 App', () => {
    expect(isNativeApp()).toBe(false);
  });

  it('留空 = 同源代理（server === ""）', () => {
    expect(resolveServerInput('')).toEqual({ ok: true, server: '' });
    expect(resolveServerInput('   ')).toEqual({ ok: true, server: '' });
  });

  it('非空输入按 normalizeServerUrl 解析', () => {
    expect(resolveServerInput('http://127.0.0.1:8791')).toEqual({ ok: true, server: 'http://127.0.0.1:8791' });
    expect(resolveServerInput('ftp://bad').ok).toBe(false);
  });
});

describe('展示与派生辅助', () => {
  it('serverDisplay：同源给出提示，否则原样', () => {
    expect(serverDisplay('')).toBe('当前站点（开发代理）');
    expect(serverDisplay('http://192.168.1.10:8787')).toBe('http://192.168.1.10:8787');
  });

  it('apiBase：同源 `/api`，否则 `${server}/api`', () => {
    expect(apiBase('')).toBe('/api');
    expect(apiBase('http://host:8787')).toBe('http://host:8787/api');
    expect(apiBase('http://host:8787/')).toBe('http://host:8787/api');
  });

  it('serverKey：同源用 same-origin，供本机存储隔离', () => {
    expect(serverKey('')).toBe('same-origin');
    expect(serverKey('http://host:8787')).toBe('http://host:8787');
  });

  it('serverHost：取 host；同源显示「当前站点」', () => {
    expect(serverHost('')).toBe('当前站点');
    expect(serverHost('http://192.168.1.10:8787')).toBe('192.168.1.10:8787');
    expect(serverHost('https://diet.example.com/base')).toBe('diet.example.com');
    expect(serverHost('not a url')).toBe('not a url');
  });

  it('默认服务器：node 环境返回空串（同源代理）；原生默认指向本机后端 13579', () => {
    expect(defaultServer()).toBe('');
    // 用户确认（m04173）：端口 13579；内网穿透/本机服务都以 127.0.0.1:13579 为入口
    expect(DEV_NATIVE_PLACEHOLDER).toBe('http://127.0.0.1:13579');
  });
});
