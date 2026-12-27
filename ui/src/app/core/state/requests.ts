import { Service, inject } from '@angular/core';
import { Bridge } from '../backend/bridge';
import { CommandName, Req, Res } from '../backend/commands';
import { Notifications } from './notifications';

/** Sends commands to the plugin for callers that have nothing better to do with a failure than show it. */
@Service()
export class Requests {
  private readonly bridge = inject(Bridge);
  private readonly notifications = inject(Notifications);

  /** Sends a command and shows its error, or [ok] when it worked. Undefined means it failed; it never rejects. */
  async run<K extends CommandName>(type: K, payload: Req<K>, ok?: string): Promise<Res<K> | undefined> {
    try {
      const r = await this.bridge.call(type, payload);
      if (ok) this.notifications.info(ok);
      return r;
    } catch (e) {
      this.notifications.error((e as Error).message);
      return undefined;
    }
  }

  /** Sends a command nobody waits for. Its promise is dropped on purpose: run() has shown any error by then, so nothing is left to handle. */
  tell<K extends CommandName>(type: K, payload: Req<K>, ok?: string): void {
    void this.run(type, payload, ok);
  }
}
