import { Signal } from '@angular/core';
import { AppState } from './types';

export type BridgeStatus = 'connecting' | 'ready' | 'unavailable';

type Listener = (payload: any) => void;

/**
 * The UI's side of the JSON bridge to the plugin (ADR 0001). Inject this; the build decides what answers it (bridge.provider.ts).
 * Commands and events stay untyped for now, and this class is the one place that has to change to type them.
 */
export abstract class Bridge {
  private readonly listeners = new Map<string, Listener[]>();

  abstract readonly status: Signal<BridgeStatus>;

  /** Waits while connecting, and fails if the IDE cannot be reached. */
  abstract call<T = any>(type: string, payload?: Record<string, unknown>): Promise<T>;

  /** Tries again to reach the IDE. */
  abstract retry(): void;

  on(event: string, l: Listener) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), l]);
  }

  protected emit(event: string, payload: unknown) {
    (this.listeners.get(event) ?? []).forEach((l) => l(payload));
  }

  state(): Promise<AppState> {
    return this.call<AppState>('getState');
  }
}
