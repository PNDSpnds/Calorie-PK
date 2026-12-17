/**
 * 会话状态（提示词 §10.1；v1.0.0 本地优先）：
 * - 本地保存 token（localStorage：rp.token）；服务器地址固定取构建默认值（不再读取/写入 rp.server）。
 * - 启动：有 token → 先用「上次账号的本地缓存（rp.lastUser.<server> + rp.data.<scope>）」立即进入 App（离线可用），
 *   同时在后台 GET /me 校验：成功 → 刷新用户；401 → 清 token 回登录；网络错误 → 保持本地数据、标记 offline。
 *   没有本地缓存时沿用旧行为：GET /me 失败（网络/5xx）→ 展示「连接不上服务器」页（可重试）。
 * - 登录态失效（任意已登录请求 401）：清 token + 媒体缓存 + pending，给明确提示；保留本机原图与本地数据。
 * - 退出登录：尽力调 POST /auth/logout，清 token + pending + 媒体缓存 + 上次账号标记，保留本机原图与本地数据。
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiClient } from '../lib/api';
import { isApiError } from '../lib/errors';
import { clearMediaCache } from '../lib/media';
import { cacheUser, clearLocalPending, readLocal, useLocalData } from '../lib/localData';
import { clearLocalMedia, clearPending, type StoreScope } from '../lib/localStore';
import { defaultServer, serverKey } from '../lib/server';
import type { AuthResponse, User } from '../lib/types';

export const SERVER_STORAGE_KEY = 'rp.server';
export const TOKEN_STORAGE_KEY = 'rp.token';
export const LAST_USER_KEY_PREFIX = 'rp.lastUser.';

export const UNAUTHORIZED_NOTICE = '登录已失效，请重新登录';

/**
 * 服务器地址固定取构建默认值（原生：http://127.0.0.1:13579 或 VITE_DEFAULT_SERVER；Web：同源代理）。
 * 旧版本写入的 localStorage `rp.server` 一律忽略，避免用户被历史缓存带到旧端口。
 */
function readStoredServer(): string {
  return defaultServer();
}

function readStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    /* 忽略存储失败：本次会话仍可继续 */
  }
}

/** 上次成功进入 App 的账号 id（按服务器隔离；离线启动用）。 */
function readLastUserId(server: string): string | null {
  try {
    return localStorage.getItem(`${LAST_USER_KEY_PREFIX}${serverKey(server)}`) || null;
  } catch {
    return null;
  }
}

function writeLastUserId(server: string, userId: string | null): void {
  try {
    const key = `${LAST_USER_KEY_PREFIX}${serverKey(server)}`;
    if (userId) localStorage.setItem(key, userId);
    else localStorage.removeItem(key);
  } catch {
    /* 忽略 */
  }
}

/**
 * 本地优先启动：用上次账号的本地缓存恢复用户（仅当存在缓存数据时）。
 * 返回 null 表示无缓存，沿用「启动检查失败 → 连接失败页」的旧行为。
 */
function restoreCachedUser(server: string): User | null {
  const userId = readLastUserId(server);
  if (!userId) return null;
  try {
    const data = readLocal(scopeOf(server, userId));
    return data.user;
  } catch {
    return null;
  }
}

function scopeOf(server: string, userId: string): StoreScope {
  return { server: serverKey(server), userId };
}

export interface SessionValue {
  /** 启动检查是否完成（false 时展示启动占位）。 */
  ready: boolean;
  server: string;
  token: string | null;
  user: User | null;
  onboardingRequired: boolean;
  /** 启动时 GET /me 的网络/服务端错误（此时保留 token，展示连接失败页）。 */
  bootError: unknown | null;
  /** 本地优先：本次启动先用本地缓存进入、尚未拿到服务端确认（或 /me 网络失败）。false 表示已联网确认。 */
  offlineBoot: boolean;
  api: ApiClient;
  /** 本机存储隔离 scope（未登录为 null）。 */
  scope: StoreScope | null;
  /** 登录页 / 注册页的一次性提示（如“登录已失效”/“已切换服务器”）。 */
  loginNotice: string | null;
  setLoginNotice: (msg: string | null) => void;
  signIn: (auth: AuthResponse) => void;
  updateUser: (user: User) => void;
  completeOnboarding: (user: User) => void;
  /** 重试启动检查（连接失败页 / 引导页用）。 */
  retryBootstrap: () => void;
  /** 退出登录（尽力通知服务端；失败也清本地会话）。 */
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [server, setServer] = useState<string>(() => readStoredServer());
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [user, setUser] = useState<User | null>(null);
  const [onboardingRequired, setOnboardingRequired] = useState(false);
  const [bootError, setBootError] = useState<unknown | null>(null);
  const [offlineBoot, setOfflineBoot] = useState(false);
  const [ready, setReady] = useState(false);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [bootNonce, setBootNonce] = useState(0);

  const serverRef = useRef(server);
  serverRef.current = server;
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const userRef = useRef(user);
  userRef.current = user;

  /** 401 处理入口（供 ApiClient 调用，始终指向最新实现）。 */
  const onUnauthorizedRef = useRef<() => void>(() => {});

  const apiRef = useRef<ApiClient | null>(null);
  if (!apiRef.current) {
    apiRef.current = new ApiClient(() => ({
      server: serverRef.current,
      token: tokenRef.current,
      onUnauthorized: () => onUnauthorizedRef.current(),
    }));
  }
  const api = apiRef.current;

  /** 登录态失效：清会话 + 媒体缓存 + pending，保留本机原图。 */
  const handleUnauthorized = useCallback(() => {
    if (!tokenRef.current) return; // 并发 401 只处理一次
    const uid = userRef.current?.id;
    const srv = serverRef.current;
    tokenRef.current = null;
    userRef.current = null;
    writeStoredToken(null);
    setToken(null);
    setUser(null);
    setOnboardingRequired(false);
    setBootError(null);
    setOfflineBoot(false);
    setLoginNotice(UNAUTHORIZED_NOTICE);
    clearMediaCache();
    if (uid) {
      const scope = scopeOf(srv, uid);
      void clearPending(scope).catch(() => {});
      void clearLocalMedia(scope).catch(() => {});
      clearLocalPending(scope);
    }
  }, []);
  onUnauthorizedRef.current = handleUnauthorized;

  // ---- 启动检查 ----
  useEffect(() => {
    let cancelled = false;
    const storedToken = readStoredToken();
    tokenRef.current = storedToken;
    setToken(storedToken);

    if (!storedToken) {
      userRef.current = null;
      setUser(null);
      setOnboardingRequired(false);
      setBootError(null);
      setOfflineBoot(false);
      setReady(true);
      return;
    }

    setBootError(null);
    // 本地优先：有上次账号的本地缓存 → 立即进入 App（不等网络）；无缓存则沿用启动占位。
    const cached = restoreCachedUser(serverRef.current);
    if (cached) {
      userRef.current = cached;
      setUser(cached);
      setOnboardingRequired(false);
      setOfflineBoot(true);
      setReady(true);
    } else {
      setReady(false);
    }
    (async () => {
      try {
        const me = await api.me();
        if (cancelled) return;
        userRef.current = me.user;
        setUser(me.user);
        setOnboardingRequired(me.onboarding_required);
        setBootError(null);
        setOfflineBoot(false);
        writeLastUserId(serverRef.current, me.user.id);
        cacheUser(scopeOf(serverRef.current, me.user.id), me.user);
        setReady(true);
      } catch (err) {
        if (cancelled) return;
        // 401：onUnauthorized 已清会话（setLoginNotice 为“登录已失效”），直接落到登录页。
        if (isApiError(err) && (err.code === 'UNAUTHORIZED' || err.status === 401)) {
          if (tokenRef.current) handleUnauthorized();
          setBootError(null);
          setOfflineBoot(false);
          setReady(true);
          return;
        }
        // 本地优先：已有缓存时保持离线可用，由页面向用户提示离线/稍后重试。
        if (cached) {
          setBootError(null);
          setOfflineBoot(true);
          setReady(true);
          return;
        }
        // 网络/5xx：保留 token，展示“连接不上服务器”页。
        setBootError(err);
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, bootNonce, handleUnauthorized]);

  const signIn = useCallback((auth: AuthResponse) => {
    writeStoredToken(auth.token);
    writeLastUserId(serverRef.current, auth.user.id);
    cacheUser(scopeOf(serverRef.current, auth.user.id), auth.user);
    tokenRef.current = auth.token;
    userRef.current = auth.user;
    setToken(auth.token);
    setUser(auth.user);
    setOnboardingRequired(auth.onboarding_required);
    setBootError(null);
    setOfflineBoot(false);
    setLoginNotice(null);
    setReady(true);
  }, []);

  const updateUser = useCallback((next: User) => {
    userRef.current = next;
    setUser(next);
    const srv = serverRef.current;
    if (scopeOf(srv, next.id)) {
      try {
        cacheUser(scopeOf(srv, next.id), next);
      } catch {
        /* 忽略缓存失败 */
      }
    }
  }, []);

  const completeOnboarding = useCallback((next: User) => {
    userRef.current = next;
    setUser(next);
    setOnboardingRequired(false);
    setBootError(null);
    setOfflineBoot(false);
    writeLastUserId(serverRef.current, next.id);
    cacheUser(scopeOf(serverRef.current, next.id), next);
  }, []);

  const retryBootstrap = useCallback(() => {
    setBootError(null);
    setBootNonce((n) => n + 1);
  }, []);

  const signOut = useCallback(async () => {
    const uid = userRef.current?.id;
    const srv = serverRef.current;
    try {
      await api.logout();
    } catch {
      /* 登出失败也继续清本地会话（§10.6） */
    }
    tokenRef.current = null;
    userRef.current = null;
    writeStoredToken(null);
    writeLastUserId(serverRef.current, null);
    setToken(null);
    setUser(null);
    setOnboardingRequired(false);
    setBootError(null);
    setOfflineBoot(false);
    setLoginNotice(null);
    clearMediaCache();
    if (uid) {
      const scope = scopeOf(srv, uid);
      try {
        await clearPending(scope);
      } catch {
        /* 忽略 */
      }
      void clearLocalMedia(scope).catch(() => {});
      clearLocalPending(scope);
    }
    setReady(true);
  }, [api]);

  const scope = useMemo<StoreScope | null>(
    () => (user ? scopeOf(server, user.id) : null),
    [server, user],
  );

  /**
   * 本地优先：会话用户以本地数据为准（资料乐观更新/失败回滚会直接改 local.user），
   * 本地暂无用户时回退到状态里的 user，保证登录/启动瞬间不闪空。
   */
  const local = useLocalData(scope);
  const effectiveUser = local.user ?? user;

  const value = useMemo<SessionValue>(
    () => ({
      ready,
      server,
      token,
      user: effectiveUser,
      onboardingRequired,
      bootError,
      offlineBoot,
      api,
      scope,
      loginNotice,
      setLoginNotice,
      signIn,
      updateUser,
      completeOnboarding,
      retryBootstrap,
      signOut,
    }),
    [
      ready,
      server,
      token,
      effectiveUser,
      onboardingRequired,
      bootError,
      offlineBoot,
      api,
      scope,
      loginNotice,
      signIn,
      updateUser,
      completeOnboarding,
      retryBootstrap,
      signOut,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used within <SessionProvider>');
  return ctx;
}
