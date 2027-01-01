import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
// The brand kit's Struck M (branding/logo/mark), for the window icon and the
// loading screen. It replaced the old Michael portrait (owner, 2026-09-25).
import brandMark from '@brandkit/logo/mark/struck-m-light.svg?url';
import './design/global.css';
import './i18n';

// The code arrived and runs: main's boot watchdog reads this flag from the
// page on screen, so a page already replaced cannot answer for a new one
// (bootWatchdog.ts).
(window as Window & { __cthStarted?: boolean }).__cthStarted = true;

const favicon = document.createElement('link');
favicon.rel = 'icon';
favicon.type = 'image/svg+xml';
favicon.href = brandMark;
document.head.appendChild(favicon);

const splashMark = document.querySelector('#cth-splash .mk');
if (splashMark) {
  const img = document.createElement('img');
  img.src = brandMark;
  img.alt = "Virtual Office";
  img.style.cssText = 'height:56px;width:auto;display:block';
  splashMark.replaceWith(img);
}

const root = document.getElementById('root');
if (!root) throw new Error('No root element');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
