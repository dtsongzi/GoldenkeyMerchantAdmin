import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ConfigProvider, App as AntApp } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import App from './App.tsx';
import { reportFrontendError } from './api.ts';
import './styles.css';

// 全局前端错误上报：JS 异常 / 未处理的 Promise / 静态资源加载失败
window.addEventListener('error', (e: any) => {
  if (e.message) {
    reportFrontendError({ message: e.message, stack: `${e.filename || ''}:${e.lineno || 0}:${e.colno || 0}`, url: e.filename || window.location.href });
  } else if (e.target && e.target !== window && (e.target.src || e.target.href)) {
    reportFrontendError({
      message: `资源加载失败：${e.target.src || e.target.href}`,
      level: 'warn', url: window.location.href,
    });
  }
});
window.addEventListener('unhandledrejection', (e: any) => {
  const reason = e && e.reason;
  const err = reason instanceof Error ? reason : null;
  reportFrontendError({
    message: `未处理的 Promise 异常：${err ? err.message : String(reason || '')}`,
    stack: err ? err.stack : '',
    url: window.location.href,
  });
});

dayjs.locale('zh-cn');

// 站点路径 /goldenkeyadmin/，路由基准直接取 Vite 的 BASE_URL，
// 和 vite.config.ts 的 base 永远一致（换路径不会一边改一边忘）
const BASENAME = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: '#c9a24b', borderRadius: 8, fontSize: 14 } }}>
      <AntApp>
        <BrowserRouter basename={BASENAME}>
          <App />
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>
);
