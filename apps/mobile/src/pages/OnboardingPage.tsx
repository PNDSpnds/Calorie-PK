/**
 * 完善资料（§10.3）：
 * - 必填：身高（100–250，1 位小数）、体重（20–300，1 位小数）；单位后缀；
 * - 可选：昵称（1–20 字，默认用户名占位）、8 个预设头像（默认按用户 id 确定性/用户当前头像选中）；
 * - 说明卡：BMI 22 估算、仅参考、不构成医疗建议；不询问性别/年龄/生日/活动量/目标体重/减重速度；
 * - 无「跳过」；右上「退出登录」二次确认；成功 → /home。
 */
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AVATAR_KEYS,
  AVATAR_LABELS,
  isAvatarKey,
  validateHeightCm,
  validateNickname,
  validateWeightKg,
  type AvatarKey,
} from '@reliang-pk/shared';
import logo from '../assets/icon/logo.png';
import { Avatar } from '../components/Avatar';
import { IconLogout } from '../components/Icons';
import { ConfirmDialog } from '../components/Sheet';
import { errorText, isApiError, isNetworkError } from '../lib/errors';
import { useSession } from '../state/SessionContext';
import { TextField, parseNumberInput } from './auth-parts';
import './auth.css';

const NETWORK_ERROR_TEXT = '连接不上服务器，请检查服务器地址或网络';

function onboardingErrorText(err: unknown): string {
  if (isNetworkError(err)) return NETWORK_ERROR_TEXT;
  if (isApiError(err) && err.code === 'VALIDATION_ERROR') return '请检查填写内容';
  return errorText(err, 'generic');
}

/** 按用户 id 确定性选一个默认头像（与后端 D15 思路一致；用户已选过则优先用户当前头像）。 */
function defaultAvatarFor(userId: string): AvatarKey {
  let h = 0;
  for (let i = 0; i < userId.length; i += 1) {
    h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return AVATAR_KEYS[h % AVATAR_KEYS.length];
}

type FieldName = 'height' | 'weight' | 'nickname';
type FieldErrors = Partial<Record<FieldName, string>>;

export default function OnboardingPage() {
  const s = useSession();
  const navigate = useNavigate();

  const [height, setHeight] = useState(() => {
    const v = s.user?.height_cm;
    return typeof v === 'number' ? String(v) : '';
  });
  const [weight, setWeight] = useState('');
  const [nickname, setNickname] = useState('');
  const [avatarKey, setAvatarKey] = useState<AvatarKey>(() => {
    if (s.user && isAvatarKey(s.user.avatar_key)) return s.user.avatar_key;
    return defaultAvatarFor(s.user?.id ?? '');
  });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const busyRef = useRef(false);

  /** 主错误（ob-error）：height → weight → nickname；否则服务端错误。 */
  const primaryField: FieldName | null = fieldErrors.height
    ? 'height'
    : fieldErrors.weight
      ? 'weight'
      : fieldErrors.nickname
        ? 'nickname'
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

  const validate = (): { errors: FieldErrors; heightCm: number | null; weightKg: number | null } => {
    const errors: FieldErrors = {};
    const h = parseNumberInput(height);
    let heightCm: number | null = null;
    if (h === null) errors.height = '请输入身高';
    else if (Number.isNaN(h)) errors.height = '请输入数字';
    else {
      const msg = validateHeightCm(h);
      if (msg) errors.height = msg;
      else heightCm = h;
    }
    const w = parseNumberInput(weight);
    let weightKg: number | null = null;
    if (w === null) errors.weight = '请输入体重';
    else if (Number.isNaN(w)) errors.weight = '请输入数字';
    else {
      const msg = validateWeightKg(w);
      if (msg) errors.weight = msg;
      else weightKg = w;
    }
    if (nickname.trim()) {
      const msg = validateNickname(nickname);
      if (msg) errors.nickname = msg;
    }
    return { errors, heightCm, weightKg };
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busyRef.current) return;
    const { errors, heightCm, weightKg } = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setServerError(null);
      return;
    }
    if (heightCm === null || weightKg === null) return;
    setFieldErrors({});
    setServerError(null);
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await s.api.onboarding({
        height_cm: heightCm,
        weight_kg: weightKg,
        nickname: nickname.trim() || undefined,
        avatar_key: avatarKey,
      });
      s.completeOnboarding(res.user);
      navigate('/home', { replace: true });
    } catch (err) {
      if (isApiError(err) && err.code === 'ONBOARDING_ALREADY_DONE') {
        try {
          const me = await s.api.me();
          s.completeOnboarding(me.user);
          navigate('/home', { replace: true });
          return;
        } catch {
          /* 继续走通用错误提示 */
        }
      }
      setServerError(onboardingErrorText(err));
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await s.signOut();
    } finally {
      setLoggingOut(false);
      setConfirmLogout(false);
    }
  };

  return (
    <div className="page page--warm auth-page">
      <div className="auth-shell">
        <div className="ob-top">
          <button
            type="button"
            className="btn btn--text ob-logout"
            data-testid="ob-logout"
            onClick={() => setConfirmLogout(true)}
          >
            <IconLogout size={15} />
            退出登录
          </button>
        </div>

        <div className="ob-head">
          <img
            className="auth-brand__logo"
            src={logo}
            alt="热量PK 图标"
            draggable={false}
            width={54}
            height={54}
          />
          <h1 className="ob-title">先认识一下你</h1>
          <p className="ob-sub">用来估算你的参考目标体重，只保存在你的账号里</p>
        </div>

        <form className="ob-form" onSubmit={handleSubmit} noValidate>
          {serverError ? (
            <div className="notice notice--danger ob-error" role="alert" data-testid="ob-error">
              {serverError}
            </div>
          ) : null}

          <div className="ob-row">
            <div className="field">
              <label className="field__label" htmlFor="ob-height">
                身高
              </label>
              <div className="ob-unit">
                <input
                  id="ob-height"
                  className="input"
                  type="text"
                  inputMode="decimal"
                  value={height}
                  onChange={(e) => {
                    setHeight(e.target.value);
                    clearFieldError('height');
                  }}
                  placeholder="例如 170"
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={fieldErrors.height ? 'true' : undefined}
                  aria-describedby={fieldErrors.height ? 'ob-height-error' : undefined}
                  data-testid="ob-height"
                />
                <span className="ob-unit__suffix" aria-hidden="true">
                  cm
                </span>
              </div>
              {fieldErrors.height ? (
                <div
                  className="field__error"
                  id="ob-height-error"
                  role="alert"
                  data-testid={primaryField === 'height' ? 'ob-error' : undefined}
                >
                  {fieldErrors.height}
                </div>
              ) : null}
            </div>

            <div className="field">
              <label className="field__label" htmlFor="ob-weight">
                体重
              </label>
              <div className="ob-unit">
                <input
                  id="ob-weight"
                  className="input"
                  type="text"
                  inputMode="decimal"
                  value={weight}
                  onChange={(e) => {
                    setWeight(e.target.value);
                    clearFieldError('weight');
                  }}
                  placeholder="例如 65"
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={fieldErrors.weight ? 'true' : undefined}
                  aria-describedby={fieldErrors.weight ? 'ob-weight-error' : undefined}
                  data-testid="ob-weight"
                />
                <span className="ob-unit__suffix" aria-hidden="true">
                  kg
                </span>
              </div>
              {fieldErrors.weight ? (
                <div
                  className="field__error"
                  id="ob-weight-error"
                  role="alert"
                  data-testid={primaryField === 'weight' ? 'ob-error' : undefined}
                >
                  {fieldErrors.weight}
                </div>
              ) : null}
            </div>
          </div>

          <TextField
            id="ob-nickname"
            label="怎么称呼你（选填）"
            value={nickname}
            onChange={(v) => {
              setNickname(v);
              clearFieldError('nickname');
            }}
            placeholder={s.user?.username ?? '例如：小明'}
            autoComplete="nickname"
            testId="ob-nickname"
            maxLength={20}
            error={fieldErrors.nickname ?? null}
            errorTestId={primaryField === 'nickname' ? 'ob-error' : undefined}
          />

          <div className="field">
            <div className="field__label" id="ob-avatar-label">
              选择头像（可选）
            </div>
            <div className="ob-avatars" role="group" aria-labelledby="ob-avatar-label">
              {AVATAR_KEYS.map((key) => {
                const selected = key === avatarKey;
                return (
                  <button
                    key={key}
                    type="button"
                    className="ob-avatar"
                    aria-pressed={selected}
                    aria-label={`选择头像：${AVATAR_LABELS[key]}`}
                    data-testid={`ob-avatar-${key}`}
                    onClick={() => setAvatarKey(key)}
                  >
                    <Avatar avatarKey={key} size={42} ring={selected ? 'selected' : 'none'} alt={AVATAR_LABELS[key]} />
                    <span>{AVATAR_LABELS[key]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ob-note">
            目标体重会按 BMI 22 × 身高² 估算，仅作参考，不构成医疗建议；之后可在“我的”里修改身高。
          </div>

          <button
            type="submit"
            className="btn btn--primary btn--block ob-submit"
            disabled={busy}
            data-testid="ob-submit"
          >
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                保存中…
              </>
            ) : (
              '开始记录'
            )}
          </button>
        </form>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        title="退出登录？"
        description="退出后本机登录状态会被清除，需要重新登录。本地原始照片仍保留在本机（按账号隔离）。"
        confirmLabel="退出登录"
        cancelLabel="取消"
        danger
        busy={loggingOut}
        onConfirm={() => void handleLogout()}
        onCancel={() => {
          if (!loggingOut) setConfirmLogout(false);
        }}
        testId="ob-logout-dialog"
      />
    </div>
  );
}
