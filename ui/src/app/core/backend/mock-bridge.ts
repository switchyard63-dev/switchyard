import { Service, signal } from '@angular/core';
import { Bridge, BridgeStatus } from './bridge';
import { CommandName, Req, Res } from './commands';
import { MockBackend } from './mock-backend';

declare global {
  interface Window {
    /** Lets the browser tests see what the dialogs asked for. */
    __mock?: MockBackend;
  }
}

/** Answers from fake data in memory. Only the mock build includes it. It hands out copies, as the plugin's JSON does: the fake data changes in place. */
@Service({ autoProvided: false })
export class MockBridge extends Bridge {
  readonly status = signal<BridgeStatus>('ready').asReadonly();
  private readonly backend = new MockBackend((e, p) => this.emit(e, structuredClone(p)));

  constructor() {
    super();
    window.__mock = this.backend;
  }

  async call<K extends CommandName>(type: K, payload: Req<K>): Promise<Res<K>> {
    // The mock answers null to commands it does not act out, whatever the plugin would send.
    return structuredClone(await this.backend.handle(type, payload)) as Res<K>;
  }

  retry() {
    /* always connected */
  }
}
