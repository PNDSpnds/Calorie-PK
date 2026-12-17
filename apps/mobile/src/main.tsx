import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// 样式顺序：基础层（theme/app）先于页面样式（App 内各页 import 的 auth/home/room/me.css），
// 这样页面样式才能覆盖同优先级的主题类（如 .auth-input 的 padding 覆盖 .input）。
import './theme.css';
import './app.css';
import App from './App';

const container = document.getElementById('root');
if (!container) {
  throw new Error('未找到 #root 挂载点');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
