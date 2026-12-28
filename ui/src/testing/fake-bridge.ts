import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Bridge, BridgeStatus } from '../app/core/backend/bridge';
import { CommandName, EventName, Events, RequestOf, ReplyOf } from '../app/core/backend/commands';
import { anAppState } from './fixtures';

/** Replies are not checked against the command's own type, so that a test can answer with only the part it is about. */
type Answer<Name extends CommandName> = (payload: RequestOf<Name>) => unknown;

/**
 * Stands in for the plugin in tests: `{ provide: Bridge, useValue: new FakeBridge() }`.
 * A test says how each request is answered, then checks `callsTo()` or pushes an event with `send()`.
 */
export class FakeBridge extends Bridge {
  /** Connected unless a test sets it otherwise. */
  readonly status = signal<BridgeStatus>('ready');
  retries = 0;
  private readonly requests: { type: CommandName; payload: unknown }[] = [];
  private readonly answers = new Map<CommandName, (payload: unknown) => unknown>([['getState', () => anAppState()]]);

  /** Answers every later request of this type. Give a function to answer by payload; it may return a promise the test settles when it likes. */
  answer<Name extends CommandName>(type: Name, reply: Answer<Name> | object | string | number | boolean | null): this {
    this.answers.set(type, typeof reply === 'function' ? (reply as (payload: unknown) => unknown) : () => reply);
    return this;
  }

  /** Makes every later request of this type fail with this message, as when the plugin reports an error. */
  refuse(type: CommandName, message: string): this {
    return this.answer(type, () => Promise.reject(new Error(message)));
  }

  /** The payloads of the requests of this type so far, oldest first. */
  callsTo<Name extends CommandName>(type: Name): RequestOf<Name>[] {
    return this.requests
      .filter((request) => request.type === type)
      .map((request) => request.payload as RequestOf<Name>);
  }

  /** Pushes an event from the plugin to the UI. */
  send<Name extends EventName>(event: Name, payload: Events[Name]): void {
    this.emit(event, structuredClone(payload));
  }

  retry(): void {
    this.retries++;
  }

  async call<Name extends CommandName>(type: Name, payload: RequestOf<Name>): Promise<ReplyOf<Name>> {
    this.requests.push({ type, payload: structuredClone(payload) });
    const answer = this.answers.get(type);
    if (!answer)
      throw new Error(`FakeBridge has no answer for "${type}". Add bridge.answer('${type}', ...) to the test.`);
    // The real bridge sends JSON, so the UI never shares an object with the plugin. Copying keeps tests honest about that.
    return structuredClone(await answer(payload)) as ReplyOf<Name>;
  }
}

/** Waits until the screen has caught up. `whenStable()` alone does not know about bridge replies still on their way, so let those land first. */
export async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  await new Promise((done) => setTimeout(done));
  await fixture.whenStable();
}

/**
 * The same for a test that holds back the reply to a resource. Angular counts a resource that is loading as work to wait for,
 * so with settle() the test would wait for the reply that it is itself about to give.
 */
export async function settleHeld(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((done) => setTimeout(done));
    TestBed.tick();
  }
}
