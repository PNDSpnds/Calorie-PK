/**
 * 注册页（§10.2）：
 * - 用户名（4–20 位字母/数字/下划线）、密码（8–72）、确认密码；
 * - 客户端用 shared 校验，字段错误就地提示；服务端错误内联（reg-error）；
 * - 注册成功直接进入 /onboarding（不要求再登录一次）；
 * - 不提供「服务器设置」入口：服务器地址由构建默认值决定。
 */
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import logo from '../assets/icon/logo.png';
import { validatePassword, validateUsername } from '@reliang-pk/shared';
import { errorText, isNetworkError, isApiError } from '../lib/errors';
import { useSession } from '../state/SessionContext';
import { PasswordField, TextField } from './auth-parts';
import './auth.css';

const NETWORK_ERROR_TEXT = '连接不上服务器，请检查服务器地址或网络';

function registerErrorText(err: unknown): string {
  if (isNetworkError(err)) return NETWORK_ERROR_TEXT;
  if (isApiError(err) && err.code === 'VALIDATION_ERROR') return '请检查填写内容';
  return errorText(err, 'generic');
}

type FieldName = 'username' | 'password' | 'password2';
type FieldErrors = Partial<Record<FieldName, string>>;

export default function RegisterPage() {
  const s = useSession();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  /** 主错误：字段错误优先 username → password → password2；否则服务端错误。 */
  const primaryField: FieldName | null = fieldErrors.username
    ? 'username'
    : fieldErrors.password
      ? 'password'
      : fieldErrors.password2
        ? 'password2'
        : null;

  const clearFieldError = (name: FieldName) => {
    setFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
    if (serverError) setServerError(null);
  };

  const validate = (): FieldErrors => {
    const errs: FieldErrors = {};
    const uErr = validateUsername(username);
    if (uErr) errs.username = uErr;
    const pErr = validatePassword(password);
    if (pErr) errs.password = pErr;
    if (!password2) errs.password2 = '请再次输入密码';
    else if (password2 !== password) errs.password2 = '两次输入的密码不一致';
    return errs;
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busyRef.current) return;
    const errs = validate();
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setServerError(null);
      return;
    }
    setFieldErrors({});
    setServerError(null);
    busyRef.current = true;
    setBusy(true);
    try {
      const auth = await s.api.register(username.trim(), password);
      s.signIn(auth);
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setServerError(registerErrorText(err));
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
          <p className="auth-eyebrow">创建账号</p>
        </div>

        {s.loginNotice ? (
          <div className="notice notice--danger auth-notice" role="alert" data-testid="reg-notice">
            {s.loginNotice}
          </div>
        ) : null}

        <form className="auth-card" onSubmit={handleSubmit} noValidate>
          {serverError ? (
            <div className="notice notice--danger auth-form-error" role="alert" data-testid="reg-error">
              {serverError}
            </div>
          ) : null}

          <TextField
            id="reg-username"
            label="用户名"
            value={username}
            onChange={(v) => {
              setUsername(v);
              clearFieldError('username');
            }}
            placeholder="4–20 位字母、数字或下划线"
            autoComplete="username"
            testId="reg-username"
            icon="user"
            error={fieldErrors.username ?? null}
            errorTestId={primaryField === 'username' ? 'reg-error' : undefined}
            hint="登录用，注册后不可改"
            keepHint
            autoFocus
          />

          <PasswordField
            id="reg-password"
            label="密码"
            value={password}
            onChange={(v) => {
              setPassword(v);
              clearFieldError('password');
            }}
            placeholder="至少 8 位"
            autoComplete="new-password"
            testId="reg-password"
            toggleTestId="reg-password-toggle"
            error={fieldErrors.password ?? null}
            errorTestId={primaryField === 'password' ? 'reg-error' : undefined}
            hint="至少 8 位"
            keepHint
          />

          <PasswordField
            id="reg-password2"
            label="确认密码"
            value={password2}
            onChange={(v) => {
              setPassword2(v);
              clearFieldError('password2');
            }}
            placeholder="再输入一次密码"
            autoComplete="new-password"
            testId="reg-password2"
            toggleTestId="reg-password2-toggle"
            error={fieldErrors.password2 ?? null}
            errorTestId={primaryField === 'password2' ? 'reg-error' : undefined}
          />

          <button
            type="submit"
            className="btn btn--primary btn--block auth-submit"
            disabled={busy}
            data-testid="reg-submit"
          >
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                注册中…
              </>
            ) : (
              '注册并继续'
            )}
          </button>
        </form>

        <div className="auth-switch">
          <span>已有账号？</span>
          <Link to="/login" className="link" data-testid="reg-to-login" onClick={() => s.setLoginNotice(null)}>
            去登录
          </Link>
        </div>

      </div>
    </div>
  );
}
