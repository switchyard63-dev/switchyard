import { Service, signal } from '@angular/core';
import { Bridge, BridgeStatus } from './bridge';
import { MockBackend } from './mock';

/** Answers from fake data in memory. Only the mock build includes it. */
@Service({ autoProvided: false })
export class MockBridge extends Bridge {
  readonly status = signal<BridgeStatus>('ready').asReadonly();
  private readonly backend = new MockBackend((e, p) => this.emit(e, p));

  constructor() {
    super();
    (window as unknown as { __mock?: MockBackend }).__mock = this.backend; // lets the browser tests see what the dialogs asked for
  }

  async call<T = any>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
    return this.backend.handle(type, payload) as T;
  }

  retry() {
    /* always connected */
  }
}
