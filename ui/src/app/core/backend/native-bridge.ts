import { Service, signal } from '@angular/core';
import { Bridge, BridgeStatus } from './bridge';
import { CommandName, EventName, Events, QUICK_READS, RequestOf, ReplyOf, isEventName } from './commands';

declare global {
  interface Window {
    switchyardNative?: { post(message: string): void };
    __switchyardReceive?: (message: unknown) => void;
    __switchyardReady?: () => void;
  }
}

/** An event the plugin pushes, or its reply to the request with the same id. */
type PluginMessage =
  | { event: EventName; payload: object }
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Checks the outer shape only; what is inside is trusted to match commands.ts. Null when it is not a message this UI knows. */
function read(message: unknown): PluginMessage | null {
  if (!isObject(message)) return null;
  const { event, payload, id, ok, result, error } = message;
  if (typeof event === 'string') return isEventName(event) && isObject(payload) ? { event, payload } : null;
  if (typeof id !== 'number') return null;
  if (ok === true) return { id, ok, result };
  if (ok === false) return { id, ok, error: typeof error === 'string' ? error : 'Request failed' };
  return null;
}

/** Says which message it was without its contents, which can hold chat text. */
function drop(message: unknown, why: string) {
  const { event, id } = isObject(message) ? message : {};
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
    { ok: (value: unknown) => void; fail: (error: Error) => void; giveUp?: ReturnType<typeof setTimeout> }
  >();
  /** Settles when the plugin connects or the wait for it runs out, whichever is first. */
  private readonly waited: Promise<void>;

  constructor() {
    super();
    window.__switchyardReceive = (message) => this.receive(message);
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

  async call<Name extends CommandName>(type: Name, payload: RequestOf<Name>): Promise<ReplyOf<Name>> {
    if (this.status() === 'connecting') await this.waited;
    const native = window.switchyardNative;
    // Failing beats waiting on: a click made while there was no IDE must not act minutes later, when it connects.
    if (this.status() !== 'ready' || !native) throw new Error("Can't reach the IDE");
    const id = this.nextId++;
    return new Promise<ReplyOf<Name>>((ok, fail) => {
      const giveUp = QUICK_READS.has(type)
        ? setTimeout(
            () => this.settle(id)?.fail(new Error('The IDE did not answer within 30 seconds')),
            QUICK_READ_WITHIN_MS,
          )
        : undefined;
      this.pending.set(id, { ok: (value) => ok(value as ReplyOf<Name>), fail, giveUp });
      native.post(JSON.stringify({ id, type, payload }));
    });
  }

  /** The plugin only adds its side when a page finishes loading, so a new page is what makes it try again. */
  retry() {
    window.location.reload();
  }

  private receive(raw: unknown) {
    const message = read(raw);
    if (!message) {
      drop(raw, 'not one this version knows');
      // Its own request, if it names one, would otherwise wait for ever.
      if (isObject(raw) && typeof raw['id'] === 'number') this.settle(raw['id'])?.fail(new Error('Request failed'));
      return;
    }
    if ('event' in message) return this.emit(message.event, message.payload as Events[EventName]);
    const request = this.settle(message.id);
    if (!request) return drop(raw, 'a reply nobody is waiting for');
    if (message.ok) request.ok(message.result);
    else request.fail(new Error(message.error));
  }

  /** Takes the request with this id off the waiting list. */
  private settle(id: number) {
    const request = this.pending.get(id);
    this.pending.delete(id);
    clearTimeout(request?.giveUp);
    return request;
  }
}
