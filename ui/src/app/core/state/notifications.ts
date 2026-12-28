import { Service, inject, signal } from '@angular/core';
import { Announcer } from './announcer';

export interface Notice {
  readonly id: number;
  readonly kind: 'info' | 'error';
  readonly text: string;
}

const INFO_SHOWN_FOR_MS = 5000;

/** The messages on screen, oldest first. Each is announced once. Information goes away by itself; an error stays until it is dismissed. */
@Service()
export class Notifications {
  private readonly announcer = inject(Announcer);
  private lastId = 0;
  private readonly shown = signal<readonly Notice[]>([]);
  readonly messages = this.shown.asReadonly();

  /** Something worked, or is worth knowing. */
  info(text: string): void {
    const { id } = this.show('info', text);
    setTimeout(() => this.dismiss(id), INFO_SHOWN_FOR_MS);
  }

  /** Something the user asked for did not happen. */
  error(text: string): void {
    this.show('error', text);
  }

  dismiss(id: number): void {
    this.shown.update((all) => all.filter((notice) => notice.id !== id));
  }

  /** The same message again takes the place of the first, so that trying again does not pile them up. */
  private show(kind: Notice['kind'], text: string): Notice {
    const notice = { id: ++this.lastId, kind, text };
    this.shown.update((all) => [...all.filter((notice) => notice.kind !== kind || notice.text !== text), notice]);
    this.announcer.say(text, kind === 'error' ? 'alert' : 'status');
    return notice;
  }
}
