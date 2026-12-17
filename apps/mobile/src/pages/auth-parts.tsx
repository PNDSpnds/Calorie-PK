/**
 * 登录 / 注册 / 完善资料共用的小部件（眼睛按钮、密码输入、数字解析）。
 */
import { useState } from 'react';
import { IconLock, IconUser } from '../components/Icons';

function EyeIcon({ open }: { open: boolean }) {
  return open ? (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12S6 5.6 12 5.6 21.5 12 21.5 12 18 18.4 12 18.4 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3.1" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 4l16 16" />
      <path d="M9.7 5.9A9.4 9.4 0 0 1 12 5.6c6 0 9.5 6.4 9.5 6.4a16.7 16.7 0 0 1-2.6 3.4" />
      <path d="M6.3 7.5A16.3 16.3 0 0 0 2.5 12S6 18.4 12 18.4a9.3 9.3 0 0 0 3.1-.5" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}

export interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  testId: string;
  toggleTestId: string;
  error?: string | null;
  /** 给错误文案加 testid（如主错误区域的 reg-error / ob-error）。 */
  errorTestId?: string;
  hint?: string;
  autoFocus?: boolean;
  /** 是否总是渲染 hint（有 error 时仍保留输入提示）。 */
  keepHint?: boolean;
}

/** 带显示/隐藏切换的密码输入。 */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete = 'current-password',
  testId,
  toggleTestId,
  error,
  errorTestId,
  hint,
  autoFocus,
  keepHint = false,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const descId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="auth-input-wrap">
        <span className="auth-input-wrap__icon" aria-hidden="true">
          <IconLock size={17} />
        </span>
        <input
          id={id}
          className="input auth-input auth-input--password"
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={descId}
          data-testid={testId}
        />
        <button
          type="button"
          className="auth-eye"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? '隐藏密码' : '显示密码'}
          aria-pressed={visible}
          data-testid={toggleTestId}
        >
          <EyeIcon open={visible} />
        </button>
      </div>
      {error ? (
        <div className="field__error" id={`${id}-error`} role="alert" data-testid={errorTestId}>
          {error}
        </div>
      ) : hint ? (
        <div className="field__hint" id={`${id}-hint`}>
          {hint}
        </div>
      ) : null}
      {error && keepHint && hint ? (
        <div className="field__hint" id={`${id}-hint`}>
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  testId: string;
  icon?: 'user' | 'none';
  error?: string | null;
  /** 给错误文案加 testid（如主错误区域的 reg-error / ob-error）。 */
  errorTestId?: string;
  hint?: string;
  autoFocus?: boolean;
  inputMode?: 'text' | 'numeric' | 'decimal';
  type?: string;
  autoCapitalize?: string;
  maxLength?: number;
  /** 是否总是渲染 hint（有 error 时仍保留输入提示）。 */
  keepHint?: boolean;
}

/** 带图标/错误提示的文本输入。 */
export function TextField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete = 'off',
  testId,
  icon = 'none',
  error,
  errorTestId,
  hint,
  autoFocus,
  inputMode,
  type = 'text',
  autoCapitalize = 'off',
  maxLength,
  keepHint = false,
}: TextFieldProps) {
  const descId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="auth-input-wrap">
        {icon === 'user' ? (
          <span className="auth-input-wrap__icon" aria-hidden="true">
            <IconUser size={17} />
          </span>
        ) : null}
        <input
          id={id}
          className={`input auth-input${icon === 'user' ? '' : ' auth-input--plain'}`}
          type={type}
          inputMode={inputMode}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize}
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          maxLength={maxLength}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={descId}
          data-testid={testId}
        />
      </div>
      {error ? (
        <div className="field__error" id={`${id}-error`} role="alert" data-testid={errorTestId}>
          {error}
        </div>
      ) : hint ? (
        <div className="field__hint" id={`${id}-hint`}>
          {hint}
        </div>
      ) : null}
      {error && keepHint && hint ? (
        <div className="field__hint" id={`${id}-hint`}>
          {hint}
        </div>
      ) : null}
    </div>
  );
}

/** 解析用户输入的数字：空 → null；非法 → NaN；否则数值。 */
export function parseNumberInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return Number.NaN;
  return Number(trimmed);
}
