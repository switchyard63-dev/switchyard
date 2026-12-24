import { Injectable } from '@angular/core';
import { AppState } from './types';
import { MockBackend } from './mock';

declare global {
  interface Window {
    switchyardNative?: { post(msg: string): void };
    __switchyardReceive?: (msg: any) => void;
    __switchyardReady?: () => void;
  }
}

type Listener = (payload: any) => void;

/** JSON bridge to the plugin (ADR 0001). In a plain browser (ng serve) it falls back to an in-memory mock. */
@Injectable({ providedIn: 'root' })
export class Bridge {
  private nextId = 1;
  private pending = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  private listeners = new Map<string, Listener[]>();
  private mock?: MockBackend;
  readonly ready: Promise<void>;
  mocked = false;

  constructor() {
    window.__switchyardReceive = (m) => this.receive(m);
    this.ready = new Promise((resolve) => {
      if (window.switchyardNative) return resolve();
      window.__switchyardReady = () => resolve();
      setTimeout(() => {
        if (!window.switchyardNative) {
          this.mocked = true;
          this.mock = new MockBackend((e, p) => this.emit(e, p));
          (window as unknown as { __mock?: MockBackend }).__mock = this.mock; // lets the browser tests see what the dialogs asked for
          resolve();
        }
      }, 3000);
    });
  }

  on(event: string, l: Listener) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), l]);
  }

  private emit(event: string, payload: any) {
    (this.listeners.get(event) ?? []).forEach((l) => l(payload));
  }

  private receive(m: any) {
    if (m.event) return this.emit(m.event, m.payload);
    const p = this.pending.get(m.id);
    if (!p) return;
    this.pending.delete(m.id);
    m.ok ? p.ok(m.result) : p.fail(new Error(m.error ?? 'Request failed'));
  }

  async call<T = any>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
    await this.ready;
    if (this.mock) return this.mock.handle(type, payload) as T;
    const id = this.nextId++;
    return new Promise<T>((ok, fail) => {
      this.pending.set(id, { ok, fail });
      window.switchyardNative!.post(JSON.stringify({ id, type, payload }));
    });
  }

  state(): Promise<AppState> {
    return this.call<AppState>('getState');
  }
}
