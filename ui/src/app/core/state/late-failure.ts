import { DestroyRef, inject } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { Notifications } from './notifications';

type Failure = { message: string; field?: FieldTree<unknown> };

/**
 * For a form that waits for the plugin: turns an error into what the form shows, beside a field if it is about one. When the form was
 * closed in the meantime there is no place left to show it, so it becomes a message. Call it as a field: `private readonly failed = lateFailure();`
 */
export function lateFailure(): (error: unknown, field?: FieldTree<unknown>) => Failure | undefined {
  const notifications = inject(Notifications);
  let gone = false;
  inject(DestroyRef).onDestroy(() => (gone = true));
  return (error, field) => {
    const { message } = error as Error;
    if (!gone) return { message, field };
    notifications.error(message);
    return undefined;
  };
}
