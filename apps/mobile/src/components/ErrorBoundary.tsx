/**
 * 全局错误边界：渲染/运行时异常时显示“页面出了点小问题”+ 重试 / 刷新，不白屏、不暴露堆栈。
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import logo from '../assets/icon/logo.png';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  resetKey: number;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, resetKey: 0 };

  static getDerivedStateFromError(): Partial<State> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // 仅控制台记录；不向用户展示堆栈
    console.error('[热量PK] 页面渲染异常', error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState((prev) => ({ hasError: false, resetKey: prev.resetKey + 1 }));
  };

  private handleReload = (): void => {
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false });
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return <div key={this.state.resetKey} style={{ display: 'contents' }}>{this.props.children}</div>;
    }
    return (
      <div className="app-shell error-screen" role="alert" data-testid="error-boundary">
        <div className="error-screen__inner">
          <img className="error-screen__logo" src={logo} alt="" width={72} height={72} />
          <h1 className="error-screen__title serif">页面出了点小问题</h1>
          <p className="error-screen__text">别担心，你的记录都还在服务器上。可以点下面的按钮重试，或刷新页面。</p>
          <div className="error-screen__actions">
            <button type="button" className="btn btn--primary btn--block" onClick={this.handleRetry} data-testid="error-retry">
              重试
            </button>
            <button type="button" className="btn btn--ghost btn--block" onClick={this.handleReload}>
              刷新页面
            </button>
          </div>
        </div>
      </div>
    );
  }
}
