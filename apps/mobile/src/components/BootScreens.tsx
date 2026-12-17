/**
 * 启动占位与连接失败页（§10.1）：
 * - BootSplash：暖色背景 + logo + 一句话，不长时间停留、不伪造进度条；
 * - ConnectionError：保留 token 不清、不丢本地照片，提供「重试」「换个账号登录」；
 *   服务器地址由构建默认值决定，不提供应用内修改入口。
 */
import { useState } from 'react';
import logo from '../assets/icon/logo.png';
import { errorText } from '../lib/errors';
import { serverDisplay } from '../lib/server';
import { useSession } from '../state/SessionContext';

export function BootSplash() {
  return (
    <div className="app-shell boot-splash" role="status" aria-live="polite" data-testid="boot-splash">
      <div className="boot-splash__inner">
        <img className="boot-splash__logo" src={logo} alt="" width={84} height={84} />
        <div className="boot-splash__brand serif">热量PK</div>
        <div className="boot-splash__text">一起记录每日热量，互相鼓励坚持下去</div>
        <span className="spinner" aria-hidden="true" />
        <span className="sr-only">正在加载</span>
      </div>
    </div>
  );
}

export function ConnectionError() {
  const session = useSession();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await session.signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const detail = session.bootError ? errorText(session.bootError) : '连接不上服务器';

  return (
    <div className="app-shell boot-splash" data-testid="connection-error">
      <div className="connection-screen__inner">
        <img className="boot-splash__logo" src={logo} alt="" width={76} height={76} />
        <h1 className="connection-screen__title serif">连接不上服务器</h1>
        <p className="connection-screen__text">
          {detail}。请确认服务器已启动、地址正确，并检查网络后重试。
        </p>
        <p className="connection-screen__server" data-testid="connection-server">
          当前服务器：{serverDisplay(session.server)}
        </p>
        <div className="connection-screen__actions">
          <button
            type="button"
            className="btn btn--primary btn--block"
            onClick={session.retryBootstrap}
            data-testid="boot-retry"
          >
            重试
          </button>
          <button
            type="button"
            className="btn btn--text btn--block"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            data-testid="boot-login"
          >
            {signingOut ? '正在退出…' : '换个账号登录'}
          </button>
        </div>
        <p className="connection-screen__hint">你的登录状态和本机未上传的照片都会保留，连上后可以继续。</p>
      </div>
    </div>
  );
}
