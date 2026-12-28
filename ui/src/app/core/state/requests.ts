import { Service, inject } from '@angular/core';
import { Bridge } from '../backend/bridge';
import { CommandName, RequestOf, ReplyOf } from '../backend/commands';
import { Notifications } from './notifications';

/** Sends commands to the plugin for callers that have nothing better to do with a failure than show it. */
@Service()
export class Requests {
  private readonly bridge = inject(Bridge);
  private readonly notifications = inject(Notifications);

  /** Sends a command and shows its error, or [ok] when it worked. Undefined means it failed; it never rejects. */
  async run<Name extends CommandName>(
    type: Name,
    payload: RequestOf<Name>,
    ok?: string,
  ): Promise<ReplyOf<Name> | undefined> {
    try {
      const reply = await this.bridge.call(type, payload);
      if (ok) this.notifications.info(ok);
      return reply;
    } catch (error) {
      this.notifications.error((error as Error).message);
      return undefined;
    }
  }

  /** Sends a command nobody waits for. Its promise is dropped on purpose: run() has shown any error by then, so nothing is left to handle. */
  tell<Name extends CommandName>(type: Name, payload: RequestOf<Name>, ok?: string): void {
    void this.run(type, payload, ok);
  }

  /**
   * A run() for reads the user did not ask for, repeated as news comes in (see TaskNews). One that keeps failing shows its error the first time only,
   * and again once it has worked in between. Make one for each screen that repeats something.
   */
  repeating(): Pick<Requests, 'run'> {
    const failing = new Set<string>();
    return {
      run: async (type, payload, ok) => {
        const key = type + JSON.stringify(payload);
        try {
          const reply = await this.bridge.call(type, payload);
          failing.delete(key);
          if (ok) this.notifications.info(ok);
          return reply;
        } catch (error) {
          if (!failing.has(key)) this.notifications.error((error as Error).message);
          failing.add(key);
          return undefined;
        }
      },
    };
  }
}
