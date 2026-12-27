import { Service, signal } from '@angular/core';

/** The one short message shown at the bottom of the window. */
@Service()
export class Notifications {
  readonly toast = signal('');

  say(msg: string): void {
    this.toast.set(msg);
    setTimeout(() => this.toast() === msg && this.toast.set(''), 5000);
  }
}
