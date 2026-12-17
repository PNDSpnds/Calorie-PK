/**
 * 路由与全局外壳（§10.1）：
 * - HashRouter（静态 WebView / 任意静态托管都可用）；路由表固定；
 * - 启动流程：读 server/token → GET /me；401 清会话回登录；网络错误保留 token 展示连接失败页；
 * - 守卫：无 token → /login；已登录未引导 → /onboarding；已引导访问 /onboarding 或 /login|/register → /home；
 * - Android 返回键：先关弹层（overlay 栈），Tab 根退出应用，子页面回父页面；
 * - 底部导航（TabBar）由壳层统一渲染：仅 /home、/room、/me 显示；键盘弹出时隐藏（用户反馈 m04144-3/9）；
 * - 路由切换动画：前进右入、返回左入、Tab 间淡入上浮、replace 淡入（用户反馈 m04144-9）。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { App as CapacitorApp } from '@capacitor/app';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BootSplash, ConnectionError } from './components/BootScreens';
import { TabBar } from './components/TabBar';
import { ToastProvider } from './components/Toast';
import { closeTopOverlay } from './lib/overlay';
import { isNativeApp } from './lib/server';
import { SessionProvider, useSession } from './state/SessionContext';
import AboutPage from './pages/AboutPage';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import MePage from './pages/MePage';
import OnboardingPage from './pages/OnboardingPage';
import PrivacyPage from './pages/PrivacyPage';
import ProfilePage from './pages/ProfilePage';
import RegisterPage from './pages/RegisterPage';
import RoomPage from './pages/RoomPage';
import SettingsPage from './pages/SettingsPage';
import WeightHistoryPage from './pages/WeightHistoryPage';
import WeightPage from './pages/WeightPage';

const TAB_ROOTS = new Set(['/home', '/room', '/me']);
const AUTH_ROOTS = new Set(['/login', '/register', '/onboarding']);

/** 子页面 → 硬件返回键应回到的父页面（与视觉返回按钮一致）。 */
const SUBPAGE_PARENT: Record<string, string> = {
  '/me/weight': '/me',
  '/me/weight-history': '/me',
  '/me/profile': '/me',
  '/me/settings': '/me',
  '/me/privacy': '/me',
  '/me/about': '/me',
};

type RouteDir = 'forward' | 'back' | 'fade' | 'tab';

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el.isContentEditable === true;
}

function RequireSession({ children }: { children: ReactNode }) {
  const session = useSession();
  if (!session.token) return <Navigate to="/login" replace />;
  if (session.onboardingRequired) return <Navigate to="/onboarding" replace />;
  return <>{children}</>;
}

function OnboardingGate({ children }: { children: ReactNode }) {
  const session = useSession();
  if (!session.token) return <Navigate to="/login" replace />;
  if (!session.onboardingRequired) return <Navigate to="/home" replace />;
  return <>{children}</>;
}

function RedirectIfAuthed({ children }: { children: ReactNode }) {
  const session = useSession();
  if (session.token) {
    return <Navigate to={session.onboardingRequired ? '/onboarding' : '/home'} replace />;
  }
  return <>{children}</>;
}

function AppRoutes() {
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const navType = useNavigationType();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const locationRef = useRef(location);
  locationRef.current = location;

  const [routeState, setRouteState] = useState<{ path: string; dir: RouteDir }>({
    path: location.pathname,
    dir: 'fade',
  });
  const prevPath = routeState.path;
  const routeDir: RouteDir =
    prevPath === location.pathname
      ? routeState.dir
      : TAB_ROOTS.has(prevPath) && TAB_ROOTS.has(location.pathname)
        ? 'tab'
        : navType === 'POP'
          ? 'back'
          : navType === 'PUSH'
            ? 'forward'
            : 'fade';

  // Android 硬件返回键
  useEffect(() => {
    if (!isNativeApp()) return;
    let cancelled = false;
    let remove: (() => void) | null = null;
    void (async () => {
      try {
        const handle = await CapacitorApp.addListener('backButton', () => {
          if (closeTopOverlay()) return;
          const path = locationRef.current.pathname;
          if (TAB_ROOTS.has(path) || AUTH_ROOTS.has(path)) {
            void CapacitorApp.exitApp();
            return;
          }
          const parent = SUBPAGE_PARENT[path] ?? '/home';
          navigateRef.current(parent, { replace: true });
        });
        const detach = () => {
          void handle.remove();
        };
        if (cancelled) detach();
        else remove = detach;
      } catch {
        /* 原生插件不可用时忽略：Web 环境或旧 WebView */
      }
    })();
    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);

  // 切换页面时回到顶部（保留同一页面内的滚动）
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // 记录进入方向，供 keyed 路由包裹层选择动画
  useEffect(() => {
    if (routeState.path === location.pathname) return;
    setRouteState({ path: location.pathname, dir: routeDir });
  }, [location.pathname, routeDir, routeState.path]);

  // 软键盘弹出时给 <html> 加 keyboard-open：隐藏底部 TabBar，避免它被顶到键盘上方（m04144-3）
  useEffect(() => {
    const root = document.documentElement;
    let lastHeight = window.innerHeight;
    const sync = () => {
      if (isEditableTarget(document.activeElement)) root.classList.add('keyboard-open');
      else root.classList.remove('keyboard-open');
    };
    const onFocusIn = (e: FocusEvent) => {
      if (isEditableTarget(e.target)) root.classList.add('keyboard-open');
    };
    const onFocusOut = () => {
      // 等待焦点落定（例如从一个输入框切到另一个输入框时不要闪一下）
      window.setTimeout(sync, 80);
    };
    const onResize = () => {
      const h = window.innerHeight;
      // 键盘收起（可视高度明显变大）且焦点不在输入框：恢复 TabBar
      if (h > lastHeight + 80 && !isEditableTarget(document.activeElement)) {
        root.classList.remove('keyboard-open');
      }
      lastHeight = h;
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('resize', onResize);
      root.classList.remove('keyboard-open');
    };
  }, []);

  if (!session.ready) return <BootSplash />;
  if (session.bootError) return <ConnectionError />;
  if (session.onboardingRequired && !session.user) return <BootSplash />;

  const showTabbar = TAB_ROOTS.has(location.pathname);

  return (
    <div className="app-shell">
      <div key={location.pathname} className={`route-view route-view--${routeDir}`}>
        <Routes location={location}>
          <Route path="/" element={<Navigate to="/home" replace />} />
          <Route
            path="/login"
            element={
              <RedirectIfAuthed>
                <LoginPage />
              </RedirectIfAuthed>
            }
          />
          <Route
            path="/register"
            element={
              <RedirectIfAuthed>
                <RegisterPage />
              </RedirectIfAuthed>
            }
          />
          <Route
            path="/onboarding"
            element={
              <OnboardingGate>
                <OnboardingPage />
              </OnboardingGate>
            }
          />
          <Route
            path="/home"
            element={
              <RequireSession>
                <HomePage />
              </RequireSession>
            }
          />
          <Route
            path="/room"
            element={
              <RequireSession>
                <RoomPage />
              </RequireSession>
            }
          />
          <Route
            path="/me"
            element={
              <RequireSession>
                <MePage />
              </RequireSession>
            }
          />
          <Route
            path="/me/weight"
            element={
              <RequireSession>
                <WeightPage />
              </RequireSession>
            }
          />
          <Route
            path="/me/weight-history"
            element={
              <RequireSession>
                <WeightHistoryPage />
              </RequireSession>
            }
          />
          <Route
            path="/me/profile"
            element={
              <RequireSession>
                <ProfilePage />
              </RequireSession>
            }
          />
          <Route
            path="/me/settings"
            element={
              <RequireSession>
                <SettingsPage />
              </RequireSession>
            }
          />
          <Route
            path="/me/privacy"
            element={
              <RequireSession>
                <PrivacyPage />
              </RequireSession>
            }
          />
          <Route
            path="/me/about"
            element={
              <RequireSession>
                <AboutPage />
              </RequireSession>
            }
          />
          <Route path="*" element={<Navigate to="/home" replace />} />
        </Routes>
      </div>
      {showTabbar ? <TabBar /> : null}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <SessionProvider>
          <HashRouter>
            <AppRoutes />
          </HashRouter>
        </SessionProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
