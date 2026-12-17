/**
 * 设置页（§10.7）：
 * - 隐私说明、关于；退出登录（确认弹层 → signOut；失败也清本地会话；不清本地原图）。
 * - 不提供「服务器地址」入口：服务器地址由构建默认值决定（原生默认 http://127.0.0.1:13579，
 *   可用 VITE_DEFAULT_SERVER 覆盖；Web 预览走同源代理）。
 */
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TopBar } from '../components/TopBar';
import { ConfirmDialog } from '../components/Sheet';
import { IconChevronRight, IconInfo, IconLogout, IconShield } from '../components/Icons';
import { DEFAULT_APP_VERSION } from '../lib/server';
import { useSession } from '../state/SessionContext';
import '../styles/me.css';

export default function SettingsPage() {
  const s = useSession();
  const navigate = useNavigate();

  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const version = import.meta.env.VITE_APP_VERSION ?? DEFAULT_APP_VERSION;

  const handleConfirm = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await s.signOut();
    } finally {
      setBusy(false);
      setConfirm(false);
      navigate('/login', { replace: true });
    }
  }, [busy, navigate, s]);

  const cancelConfirm = useCallback(() => {
    if (busy) return;
    setConfirm(false);
  }, [busy]);

  return (
    <div className="page page--paper">
      <div className="page__content me-content">
        <TopBar title="设置" backTo="/me" />

        <div className="settings-rows">
          <button
            type="button"
            className="me-row"
            data-testid="settings-privacy"
            onClick={() => navigate('/me/privacy')}
          >
            <span className="me-row__icon" aria-hidden="true">
              <IconShield size={20} />
            </span>
            <span className="me-row__text">
              <span className="me-row__title">隐私说明</span>
              <span className="me-row__sub">数据、照片与 AI 识别如何工作</span>
            </span>
            <IconChevronRight size={18} className="me-row__chevron" />
          </button>

          <button
            type="button"
            className="me-row"
            data-testid="settings-about"
            onClick={() => navigate('/me/about')}
          >
            <span className="me-row__icon me-row__icon--warm" aria-hidden="true">
              <IconInfo size={20} />
            </span>
            <span className="me-row__text">
              <span className="me-row__title">关于</span>
              <span className="me-row__sub">热量PK · 版本 {version}</span>
            </span>
            <IconChevronRight size={18} className="me-row__chevron" />
          </button>
        </div>

        <div className="settings-logout-wrap">
          <button
            type="button"
            className="me-row me-row--danger"
            data-testid="settings-logout"
            onClick={() => setConfirm(true)}
          >
            <span className="me-row__icon" aria-hidden="true">
              <IconLogout size={20} />
            </span>
            <span className="me-row__text">
              <span className="me-row__title">退出登录</span>
              <span className="me-row__sub">清除本机登录状态，本地原图仍保留</span>
            </span>
            <IconChevronRight size={18} className="me-row__chevron" />
          </button>
        </div>

        <div className="settings-version">热量PK · v{version}</div>

        <ConfirmDialog
          open={confirm}
          title="退出登录？"
          description="退出后本机登录状态会被清除，需要重新登录；本地原始照片仍保留在本机（按账号隔离）。"
          confirmLabel="退出登录"
          cancelLabel="取消"
          danger
          busy={busy}
          onConfirm={() => void handleConfirm()}
          onCancel={cancelConfirm}
          testId="confirm-logout"
        />
      </div>
    </div>
  );
}
