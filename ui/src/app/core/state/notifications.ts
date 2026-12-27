import { Service, signal } from '@angular/core';

export interface Notice {
  readonly kind: 'info' | 'error';
  readonly text: string;
}

const SHOWN_FOR_MS = 5000;

/** The message on screen. A new one replaces the one before it. */
@Service()
export class Notifications {
  private readonly notice = signal<Notice | null>(null);
  readonly current = this.notice.asReadonly();
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Something worked, or is worth knowing. */
  info(text: string): void {
    this.show({ kind: 'info', text });
  }

  /** Something the user asked for did not happen. */
  error(text: string): void {
    this.show({ kind: 'error', text });
  }

  private show(notice: Notice): void {
    clearTimeout(this.timer);
    this.notice.set(notice);
    this.timer = setTimeout(() => this.notice.set(null), SHOWN_FOR_MS);
  }
}
