import { Service, signal } from '@angular/core';
import { Bridge, BridgeStatus } from './bridge';

declare global {
  interface Window {
    switchyardNative?: { post(msg: string): void };
    __switchyardReceive?: (msg: PluginMessage) => void;
    __switchyardReady?: () => void;
  }
}

/** An event the plugin pushes, or its reply to the request with the same id. */
interface PluginMessage {
  event?: string;
  payload?: unknown;
  id?: number;
  ok?: boolean;
  result?: unknown;
  error?: string;
}

const CONNECT_WITHIN_MS = 10_000;

/** Talks to the real plugin. WebHost.kt adds window.switchyardNative once the page has loaded, then calls window.__switchyardReady. */
@Service({ autoProvided: false })
export class NativeBridge extends Bridge {
  private readonly current = signal<BridgeStatus>('connecting');
  readonly status = this.current.asReadonly();
  private nextId = 1;
  private readonly pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
  /** Settles when the plugin connects or the wait for it runs out, whichever is first. */
  private readonly waited: Promise<void>;

  constructor() {
    super();
    window.__switchyardReceive = (m) => this.receive(m);
    this.waited = new Promise((done) => {
      const giveUp = setTimeout(() => {
        this.current.set('unavailable');
        done();
      }, CONNECT_WITHIN_MS);
      const connect = () => {
        if (!window.switchyardNative) return;
        clearTimeout(giveUp);
        this.current.set('ready');
        done();
      };
      window.__switchyardReady = connect; // stays in place after giving up, so a late plugin still gets through
      connect();
    });
  }

  async call<T = any>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
    if (this.status() === 'connecting') await this.waited;
    const native = window.switchyardNative;
    // Failing beats waiting on: a click made while there was no IDE must not act minutes later, when it connects.
    if (this.status() !== 'ready' || !native) throw new Error("Can't reach the IDE");
    const id = this.nextId++;
    return new Promise<T>((ok, fail) => {
      this.pending.set(id, { ok: ok as (v: unknown) => void, fail });
      native.post(JSON.stringify({ id, type, payload }));
    });
  }

  /** The plugin only adds its side when a page finishes loading, so a new page is what makes it try again. */
  retry() {
    window.location.reload();
  }

  private receive(m: PluginMessage) {
    if (m.event) return this.emit(m.event, m.payload);
    const p = this.pending.get(m.id!);
    if (!p) return;
    this.pending.delete(m.id!);
    m.ok ? p.ok(m.result) : p.fail(new Error(m.error ?? 'Request failed'));
  }
}
