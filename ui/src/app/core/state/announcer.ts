import { Service, signal } from '@angular/core';

export interface Announcement {
  /** Later ones have higher numbers. */
  readonly id: number;
  readonly text: string;
  /** `status` waits until the screen reader is done speaking; `alert` interrupts it. */
  readonly how: 'status' | 'alert';
}

/** A dialog that opens or closes at the same moment takes a turn or two, and a text put into the page as it changes may not be read. */
const SETTLE_MS = 100;
/** Long enough for a screen reader to pick the text up. After that it would only be found a second time when reading through the page. */
const KEPT_MS = 3000;

/** What screen readers are told in passing. The Messages component puts it in the page, where nobody sees it. */
@Service()
export class Announcer {
  private lastId = 0;
  private readonly said = signal<readonly Announcement[]>([]);
  readonly announcements = this.said.asReadonly();

  say(text: string, how: Announcement['how']): void {
    setTimeout(() => {
      const announcement = { id: ++this.lastId, text, how };
      this.said.update((all) => [...all, announcement]);
      setTimeout(() => this.said.update((all) => all.filter((other) => other !== announcement)), KEPT_MS);
    }, SETTLE_MS);
  }
}
