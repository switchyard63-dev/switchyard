import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { bridgeProvider } from './app/core/backend/bridge.provider';

bootstrapApplication(App, { providers: [bridgeProvider] }).catch((err) => console.error(err));

// A file dropped anywhere that is not a drop target must never make the embedded browser navigate away to that file.
for (const type of ['dragover', 'drop']) window.addEventListener(type, (e) => e.preventDefault());

// Task rows, pane headers and tabs are dragged with the pointer. If the embedded browser starts its own native drag from them, it cancels the pointer drag, so refuse that.
window.addEventListener(
  'dragstart',
  (e) => {
    if ((e.target as HTMLElement | null)?.closest?.('.trow, .phead, .tab')) e.preventDefault();
  },
  true,
);
