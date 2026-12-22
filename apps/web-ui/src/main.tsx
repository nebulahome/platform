/**
 * Browser entry point: mounts the React tree into the document.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@/i18n/instance';

import { App } from '@/app';
import { isOnlyPreloading } from '@/lib/loadable';
import { reloadForBuild } from '@/lib/reload-for-build';
import { reportCrash } from '@/lib/report-crash';
import '@/styles/globals.css';

// A page left open across an update asks for a piece the new build no longer has. One read ahead
// that is not there is nobody's yet: it is asked for again when it is opened.
window.addEventListener('vite:preloadError', () => {
  if (!isOnlyPreloading()) {
    reloadForBuild();
  }
});

// What no component caught: an event handler's failure, a promise nobody waited for.
window.addEventListener('error', (event) => {
  reportCrash(event.error);
});
window.addEventListener('unhandledrejection', (event) => {
  reportCrash(event.reason);
});

const container = document.querySelector('#root');

if (!container) {
  throw new Error('Root container #root is missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
