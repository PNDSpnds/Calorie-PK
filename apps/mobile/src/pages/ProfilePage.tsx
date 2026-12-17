/**
 * 个人信息页（§10.7）：用户名只读；昵称（1–20 字）、头像预设 8 个、身高（100–250 cm，最多 1 位小数）。
 * 本地优先：展示的用户资料来自本机（session.user 随 local.user 更新）；
 * 保存只提交实际变化的字段：先乐观改本地（身高变化时重算目标）+ 入队，立即 toast「已保存」并返回 /me；
 * 后台重放队列，永久失败由本地层自动回滚 user/goal 并 toast 错误；网络失败保留队列稍后自动重试。
 * 不采集性别/年龄，不提供修改密码/绑定手机。
 */
import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AVATAR_KEYS,
  AVATAR_LABELS,
  validateHeightCm,
  validateNickname,
  type AvatarKey,
} from '@reliang-pk/shared';
import { TopBar } from '../components/TopBar';
import { Avatar } from '../components/Avatar';
import { useToast } from '../components/Toast';
import { IconCheck } from '../components/Icons';
import { ERROR_MESSAGES, isErrorCode } from '../lib/errors';
import { localPatchProfile } from '../lib/localData';
import { flushPendingOps } from '../lib/localSync';
import { useSession } from '../state/SessionContext';
import '../styles/me.css';

function parseHeightInput(raw: string): { ok: true; value: number } | { ok: false; message: string } {
  const trimmed = raw.trim().replace(/，/g, '.');
  if (trimmed === '') return { ok: false, message: '请输入身高' };
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return { ok: false, message: '请输入数字' };
  const n = Number(trimmed);
  const msg = validateHeightCm(n);
  if (msg) return { ok: false, message: msg };
  return { ok: true, value: n };
}

export default function ProfilePage() {
  const s = useSession();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [nickname, setNickname] = useState(s.user?.nickname ?? '');
  const [height, setHeight] = useState(s.user?.height_cm != null ? String(s.user.height_cm) : '');
  const [avatarKey, setAvatarKey] = useState<AvatarKey>(s.user?.avatar_key ?? 'leaf');
  const [nicknameError, setNicknameError] = useState<string | null>(null);
  const [heightError, setHeightError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const scopeRef = useRef(s.scope);
  scopeRef.current = s.scope;
  const apiRef = useRef(s.api);
  apiRef.current = s.api;
  const userRef = useRef(s.user);
  userRef.current = s.user;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const handleSave = useCallback((): void => {
    if (savingRef.current) return;
    let firstError = false;
    const trimmedNickname = nickname.trim();
    const nickMsg = validateNickname(trimmedNickname);
    setNicknameError(nickMsg);
    if (nickMsg) firstError = true;

    const parsedHeight = parseHeightInput(height);
    if (!parsedHeight.ok) {
      setHeightError(parsedHeight.message);
      firstError = true;
    } else {
      setHeightError(null);
    }
    setFormError(null);
    if (firstError || !parsedHeight.ok) return;

    const scopeNow = scopeRef.current;
    if (!scopeNow) {
      setFormError('保存失败，请稍后重试');
      return;
    }

    // 仅提交实际变化的字段（与本地当前用户比较；未变化则不入队、不发请求）。
    const prev = userRef.current;
    const patch: { nickname?: string; avatar_key?: AvatarKey; height_cm?: number } = {};
    if (!prev || trimmedNickname !== prev.nickname) patch.nickname = trimmedNickname;
    if (!prev || avatarKey !== prev.avatar_key) patch.avatar_key = avatarKey;
    if (!prev || prev.height_cm == null || parsedHeight.value !== prev.height_cm) {
      patch.height_cm = parsedHeight.value;
    }

    savingRef.current = true;
    setSaving(true);

    if (Object.keys(patch).length === 0) {
      // 没有任何变化：无需请求，直接提示并返回。
      toastRef.current('已保存');
      navigate('/me', { replace: true });
      return;
    }

    // 乐观改本地（user 立即生效；身高变化时目标同步重算）+ 入队；session.user 跟随本地自动更新。
    const opId = localPatchProfile(scopeNow, patch);
    if (!opId) {
      savingRef.current = false;
      setSaving(false);
      setFormError('保存失败，请稍后重试');
      return;
    }
    toastRef.current('已保存');
    navigate('/me', { replace: true });

    // 后台重放队列：成功由 applyProfileResult 校准；永久失败自动回滚 user/goal 并提示；网络失败保留待重试。
    void (async () => {
      const flush = await flushPendingOps(scopeNow, apiRef.current);
      if (flush.errors.length === 0) return;
      const own = flush.errors.find((e) => e.opId === opId);
      const ordered = own ? [own, ...flush.errors.filter((e) => e.opId !== opId)] : flush.errors;
      const seen = new Set<string>();
      for (const e of ordered) {
        const msg = isErrorCode(e.code) ? ERROR_MESSAGES[e.code] : '保存失败，请稍后重试';
        if (seen.has(msg)) continue;
        seen.add(msg);
        toastRef.current(msg);
      }
    })();
  }, [avatarKey, height, navigate, nickname]);

  return (
    <div className="page page--paper">
      <div className="page__content me-content">
        <TopBar title="个人信息" backTo="/me" />

        <form
          className="profile-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <div>
            <div className="field">
              <div className="field__label">用户名</div>
              <div className="profile-readonly" data-testid="profile-username">
                <span className="profile-readonly__label">登录账号</span>
                <span className="profile-readonly__value">{s.user?.username}</span>
              </div>
              <div className="field__hint">用户名用于登录，注册后不可修改</div>
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="profile-nickname">
              昵称
            </label>
            <input
              id="profile-nickname"
              className="input"
              data-testid="profile-nickname"
              type="text"
              autoComplete="nickname"
              maxLength={20}
              placeholder="给自己起个昵称"
              value={nickname}
              aria-invalid={nicknameError ? 'true' : undefined}
              aria-describedby={nicknameError ? 'profile-nickname-error' : undefined}
              onChange={(e) => {
                setNickname(e.target.value);
                if (nicknameError) setNicknameError(null);
                if (formError) setFormError(null);
              }}
            />
            {nicknameError ? (
              <div className="field__error" id="profile-nickname-error" role="alert" data-testid="profile-nickname-error">
                {nicknameError}
              </div>
            ) : (
              <div className="field__hint">1–20 个字符，显示在房间与我的页面</div>
            )}
          </div>

          <div className="field">
            <div className="field__label">头像</div>
            <div className="profile-avatar-grid" role="group" aria-label="选择头像">
              {AVATAR_KEYS.map((key) => {
                const selected = avatarKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className="profile-avatar-btn"
                    data-testid={`profile-avatar-${key}`}
                    aria-pressed={selected}
                    aria-label={AVATAR_LABELS[key]}
                    onClick={() => {
                      setAvatarKey(key);
                      if (formError) setFormError(null);
                    }}
                  >
                    <Avatar avatarKey={key} size={40} ring="none" alt={AVATAR_LABELS[key]} />
                    {selected ? (
                      <span className="profile-avatar-btn__check" aria-hidden="true">
                        <IconCheck size={12} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="profile-height">
              身高
            </label>
            <div className="profile-input-wrap">
              <input
                id="profile-height"
                className="input"
                data-testid="profile-height"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={5}
                placeholder="例如 165"
                value={height}
                aria-invalid={heightError ? 'true' : undefined}
                aria-describedby={heightError ? 'profile-height-error' : 'profile-height-hint'}
                onChange={(e) => {
                  setHeight(e.target.value);
                  if (heightError) setHeightError(null);
                  if (formError) setFormError(null);
                }}
              />
              <span className="profile-input-suffix" aria-hidden="true">
                cm
              </span>
            </div>
            {heightError ? (
              <div className="field__error" id="profile-height-error" role="alert" data-testid="profile-height-error">
                {heightError}
              </div>
            ) : (
              <div className="field__hint" id="profile-height-hint">
                修改后目标体重会重新估算，初始体重不变
              </div>
            )}
          </div>

          {formError ? (
            <div className="me-inline-error" role="alert" data-testid="profile-error">
              {formError}
            </div>
          ) : null}

          <div className="profile-actions">
            <button
              type="submit"
              className="btn btn--primary btn--block"
              data-testid="profile-save"
              disabled={saving}
            >
              {saving ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  保存中…
                </>
              ) : (
                '保存'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
