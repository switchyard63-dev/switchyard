import { signal } from '@angular/core';
import { ComponentFixture } from '@angular/core/testing';
import { Bridge, BridgeStatus } from '../app/bridge';
import { AppState, ChatDto } from '../app/types';
import { anAppState } from './fixtures';

type Payload = Record<string, unknown>;
type Answer = (payload: Payload) => unknown;
type Listener = Parameters<Bridge['on']>[1];

/** The events the plugin pushes, and what each one carries. */
interface BridgeEvents {
  state: AppState;
  chat: {
    taskId: string;
    chat: ChatDto;
  };
}

/**
 * Stands in for the plugin in tests: `{ provide: Bridge, useValue: new FakeBridge() }`.
 * A test says how each request is answered, then checks `callsTo()` or pushes an event with `send()`.
 */
export class FakeBridge implements Pick<Bridge, 'call' | 'on' | 'state' | 'status' | 'retry'> {
  /** Connected unless a test sets it otherwise. */
  readonly status = signal<BridgeStatus>('ready');
  retries = 0;
  private readonly requests: { type: string; payload: Payload }[] = [];
  private readonly answers = new Map<string, Answer>([['getState', () => anAppState()]]);
  private readonly listeners = new Map<string, Listener[]>();

  /** Answers every later request of this type. Give a function to answer by payload; it may return a promise the test settles when it likes. */
  answer(type: string, reply: Answer | object | string | number | boolean | null): this {
    this.answers.set(type, typeof reply === 'function' ? (reply as Answer) : () => reply);
    return this;
  }

  /** Makes every later request of this type fail with this message, as when the plugin reports an error. */
  refuse(type: string, message: string): this {
    return this.answer(type, () => Promise.reject(new Error(message)));
  }

  /** The payloads of the requests of this type so far, oldest first. */
  callsTo(type: string): Payload[] {
    return this.requests.filter((r) => r.type === type).map((r) => r.payload);
  }

  /** Pushes an event from the plugin to the UI. */
  send<E extends keyof BridgeEvents>(event: E, payload: BridgeEvents[E]): void {
    for (const l of this.listeners.get(event) ?? []) l(structuredClone(payload));
  }

  retry(): void {
    this.retries++;
  }

  on(event: string, l: Listener): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), l]);
  }

  async call<T>(type: string, payload: Payload = {}): Promise<T> {
    this.requests.push({ type, payload: structuredClone(payload) });
    const answer = this.answers.get(type);
    if (!answer)
      throw new Error(`FakeBridge has no answer for "${type}". Add bridge.answer('${type}', ...) to the test.`);
    // The real bridge sends JSON, so the UI never shares an object with the plugin. Copying keeps tests honest about that.
    return structuredClone(await answer(payload)) as T;
  }

  state(): Promise<AppState> {
    return this.call<AppState>('getState');
  }
}

/** Waits until the screen has caught up. `whenStable()` alone does not know about bridge replies still on their way, so let those land first. */
export async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  await new Promise((done) => setTimeout(done));
  await fixture.whenStable();
}
