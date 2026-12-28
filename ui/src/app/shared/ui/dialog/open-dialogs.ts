import { Service, computed, signal } from '@angular/core';

/** The dialogs that are open, for what has to be inside the top one: everything outside it is dead to the mouse, the keyboard and screen readers. */
@Service()
export class OpenDialogs {
  private readonly stack = signal<readonly HTMLElement[]>([]);
  readonly top = computed(() => this.stack().at(-1) ?? null);

  opened(dialog: HTMLElement): void {
    this.stack.update((all) => [...all.filter((other) => other !== dialog), dialog]);
  }

  closed(dialog: HTMLElement): void {
    if (this.stack().includes(dialog)) this.stack.update((all) => all.filter((other) => other !== dialog));
  }
}
