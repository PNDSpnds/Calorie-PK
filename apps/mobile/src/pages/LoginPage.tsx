/**
 * 登录页（§10.2）：
 * - 用户名 + 密码（可显示/隐藏），暖纸背景 + 品牌区「热量PK」；
 * - 登录成功 → 未完善资料去 /onboarding，否则 /home；
 * - 错误内联展示（固定文案，不整页跳转）；401 失效提示由 SessionContext 的 loginNotice 展示；
 * - 不提供「服务器设置」入口：服务器地址由构建默认值决定（见 lib/server.ts）。
 */
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import logo from '../assets/icon/logo.png';
import { errorText, isNetworkError } from '../lib/errors';
import { useSession } from '../state/SessionContext';
import { PasswordField, TextField } from './auth-parts';
import './auth.css';

const NETWORK_ERROR_TEXT = '连接不上服务器，请检查服务器地址或网络';

function loginErrorText(err: unknown): string {
  if (isNetworkError(err)) return NETWORK_ERROR_TEXT;
  return errorText(err, 'generic');
}

export default function LoginPage() {
  const s = useSession();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busyRef.current) return;
    const u = username.trim();
    if (!u) {
      setError('请输入用户名');
      return;
    }
    if (!password) {
      setError('请输入密码');
      return;
    }
    setError(null);
    busyRef.current = true;
    setBusy(true);
    try {
      const auth = await s.api.login(u, password);
      s.signIn(auth);
      navigate(auth.onboarding_required ? '/onboarding' : '/home', { replace: true });
    } catch (err) {
      setError(loginErrorText(err));
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="page page--center page--warm auth-page">
      <div className="auth-shell">
        <div className="auth-brand">
          <img className="auth-brand__logo" src={logo} alt="热量PK 图标" draggable={false} />
          <h1 className="auth-brand__title">热量PK</h1>
          <p className="auth-brand__tagline">两个人，一起吃出更好的自己</p>
          <p className="auth-eyebrow">账号密码登录</p>
        </div>

        {s.loginNotice ? (
          <div className="notice notice--danger auth-notice" role="alert" data-testid="login-notice">
            {s.loginNotice}
          </div>
        ) : null}

        <form className="auth-card" onSubmit={handleSubmit} noValidate>
          {error ? (
            <div className="notice notice--danger auth-form-error" role="alert" data-testid="login-error">
              {error}
            </div>
          ) : null}

          <TextField
            id="login-username"
            label="用户名"
            value={username}
            onChange={(v) => {
              setUsername(v);
              if (error) setError(null);
            }}
            placeholder="请输入用户名"
            autoComplete="username"
            testId="login-username"
            icon="user"
            autoCapitalize="off"
            autoFocus
          />

          <PasswordField
            id="login-password"
            label="密码"
            value={password}
            onChange={(v) => {
              setPassword(v);
              if (error) setError(null);
            }}
            placeholder="请输入密码"
            autoComplete="current-password"
            testId="login-password"
            toggleTestId="login-password-toggle"
          />

          <button
            type="submit"
            className="btn btn--primary btn--block auth-submit"
            disabled={busy}
            data-testid="login-submit"
          >
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                登录中…
              </>
            ) : (
              '登录'
            )}
          </button>
        </form>

        <div className="auth-switch">
          <span>还没有账号？</span>
          <Link to="/register" className="link" data-testid="login-to-register" onClick={() => s.setLoginNotice(null)}>
            去注册
          </Link>
        </div>
      </div>
    </div>
  );
}
