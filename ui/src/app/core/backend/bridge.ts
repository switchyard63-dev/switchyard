import { Signal } from '@angular/core';
import { CommandName, EventName, Events, RequestOf, ReplyOf } from './commands';
import { AppState } from '../models/app-state';

export type BridgeStatus = 'connecting' | 'ready' | 'unavailable';

type Listener<Name extends EventName> = (payload: Events[Name]) => void;

/** The UI's side of the JSON bridge to the plugin (ADR 0001). Inject this; the build decides what answers it (bridge.provider.ts). */
export abstract class Bridge {
  /** Wrapped, so that a function listening twice can stop once. */
  private readonly listeners: { [Name in EventName]: Set<{ hear: Listener<Name> }> } = {
    state: new Set(),
    chat: new Set(),
    reviewProgress: new Set(),
  };

  abstract readonly status: Signal<BridgeStatus>;

  /** Waits while connecting, and fails if the IDE cannot be reached. */
  abstract call<Name extends CommandName>(type: Name, payload: RequestOf<Name>): Promise<ReplyOf<Name>>;

  /** Tries again to reach the IDE. */
  abstract retry(): void;

  /** Returns a function that stops listening. */
  on<Name extends EventName>(event: Name, hear: Listener<Name>): () => void {
    const listeners: Set<{ hear: Listener<Name> }> = this.listeners[event];
    const entry = { hear };
    listeners.add(entry);
    return () => {
      listeners.delete(entry);
    };
  }

  protected emit<Name extends EventName>(event: Name, payload: Events[Name]) {
    for (const listener of this.listeners[event]) listener.hear(payload);
  }

  state(): Promise<AppState> {
    return this.call('getState', {});
  }
}
