import { Signal } from '@angular/core';
import { CommandName, EventName, Events, Req, Res } from './commands';
import { AppState } from '../models/app-state';

export type BridgeStatus = 'connecting' | 'ready' | 'unavailable';

type Listener<E extends EventName> = (payload: Events[E]) => void;

/** The UI's side of the JSON bridge to the plugin (ADR 0001). Inject this; the build decides what answers it (bridge.provider.ts). */
export abstract class Bridge {
  /** Wrapped, so that a function listening twice can stop once. */
  private readonly listeners: { [E in EventName]: Set<{ hear: Listener<E> }> } = {
    state: new Set(),
    chat: new Set(),
    reviewProgress: new Set(),
  };

  abstract readonly status: Signal<BridgeStatus>;

  /** Waits while connecting, and fails if the IDE cannot be reached. */
  abstract call<K extends CommandName>(type: K, payload: Req<K>): Promise<Res<K>>;

  /** Tries again to reach the IDE. */
  abstract retry(): void;

  /** Returns a function that stops listening. */
  on<E extends EventName>(event: E, hear: Listener<E>): () => void {
    const listeners: Set<{ hear: Listener<E> }> = this.listeners[event];
    const entry = { hear };
    listeners.add(entry);
    return () => {
      listeners.delete(entry);
    };
  }

  protected emit<E extends EventName>(event: E, payload: Events[E]) {
    for (const l of this.listeners[event]) l.hear(payload);
  }

  state(): Promise<AppState> {
    return this.call('getState', {});
  }
}
