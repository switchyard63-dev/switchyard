import { Service, signal } from '@angular/core';
import { Bridge, BridgeStatus } from './bridge';
import { CommandName, EventName, Events, QUICK_READS, Req, Res, isEventName } from './bridge-commands';

declare global {
  interface Window {
    switchyardNative?: { post(msg: string): void };
    __switchyardReceive?: (msg: unknown) => void;
    __switchyardReady?: () => void;
  }
}

/** An event the plugin pushes, or its reply to the request with the same id. */
type PluginMessage =
  | { event: EventName; payload: object }
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Checks the outer shape only; what is inside is trusted to match bridge-commands.ts. Null when it is not a message this UI knows. */
function read(m: unknown): PluginMessage | null {
  if (!isObject(m)) return null;
  const { event, payload, id, ok, result, error } = m;
  if (typeof event === 'string') return isEventName(event) && isObject(payload) ? { event, payload } : null;
  if (typeof id !== 'number') return null;
  if (ok === true) return { id, ok, result };
  if (ok === false) return { id, ok, error: typeof error === 'string' ? error : 'Request failed' };
  return null;
}

/** Says which message it was without its contents, which can hold chat text. */
function drop(m: unknown, why: string) {
  const { event, id } = isObject(m) ? m : {};
  console.warn('Switchyard dropped a message from the plugin: ' + why, { event, id });
}

const CONNECT_WITHIN_MS = 10_000;
const QUICK_READ_WITHIN_MS = 30_000;

/** Talks to the real plugin. WebHost.kt adds window.switchyardNative once the page has loaded, then calls window.__switchyardReady. */
@Service({ autoProvided: false })
export class NativeBridge extends Bridge {
  private readonly current = signal<BridgeStatus>('connecting');
  readonly status = this.current.asReadonly();
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { ok: (v: unknown) => void; fail: (e: Error) => void; giveUp?: ReturnType<typeof setTimeout> }
  >();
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

  async call<K extends CommandName>(type: K, payload: Req<K>): Promise<Res<K>> {
    if (this.status() === 'connecting') await this.waited;
    const native = window.switchyardNative;
    // Failing beats waiting on: a click made while there was no IDE must not act minutes later, when it connects.
    if (this.status() !== 'ready' || !native) throw new Error("Can't reach the IDE");
    const id = this.nextId++;
    return new Promise<Res<K>>((ok, fail) => {
      const giveUp = QUICK_READS.has(type)
        ? setTimeout(
            () => this.settle(id)?.fail(new Error('The IDE did not answer within 30 seconds')),
            QUICK_READ_WITHIN_MS,
          )
        : undefined;
      this.pending.set(id, { ok: (v) => ok(v as Res<K>), fail, giveUp });
      native.post(JSON.stringify({ id, type, payload }));
    });
  }

  /** The plugin only adds its side when a page finishes loading, so a new page is what makes it try again. */
  retry() {
    window.location.reload();
  }

  private receive(raw: unknown) {
    const m = read(raw);
    if (!m) {
      drop(raw, 'not one this version knows');
      // Its own request, if it names one, would otherwise wait for ever.
      if (isObject(raw) && typeof raw['id'] === 'number') this.settle(raw['id'])?.fail(new Error('Request failed'));
      return;
    }
    if ('event' in m) return this.emit(m.event, m.payload as Events[EventName]);
    const p = this.settle(m.id);
    if (!p) return drop(raw, 'a reply nobody is waiting for');
    if (m.ok) p.ok(m.result);
    else p.fail(new Error(m.error));
  }

  /** Takes the request with this id off the waiting list. */
  private settle(id: number) {
    const p = this.pending.get(id);
    this.pending.delete(id);
    clearTimeout(p?.giveUp);
    return p;
  }
}
