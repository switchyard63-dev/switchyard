import { DestroyRef, inject } from '@angular/core';
import { Notifications } from './notifications';

/**
 * For a form that waits for the plugin: turns an error into what the form shows. When the form was closed in the meantime
 * there is no place left to show it, so it becomes a message. Call it as a field: `private readonly failed = lateFailure();`
 */
export function lateFailure(): (error: unknown) => { message: string } | undefined {
  const notifications = inject(Notifications);
  let gone = false;
  inject(DestroyRef).onDestroy(() => (gone = true));
  return (error) => {
    const { message } = error as Error;
    if (!gone) return { message };
    notifications.error(message);
    return undefined;
  };
}
