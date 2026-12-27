import { Service, signal } from '@angular/core';

/** The repos, groups and folders the person has closed in one list of changes, by key. Everything starts open. */
@Service({ autoProvided: false })
export class ClosedGroups {
  private readonly keys = signal<ReadonlySet<string>>(new Set());

  has(key: string): boolean {
    return this.keys().has(key);
  }

  toggle(key: string): void {
    this.keys.update((keys) => {
      const next = new Set(keys);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  /** Closes these and opens all others. */
  closeOnly(keys: Iterable<string>): void {
    this.keys.set(new Set(keys));
  }
}
