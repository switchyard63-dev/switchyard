import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AppStore } from '../app-store';
import { Notifications } from '../notifications';

// An address can outlive what it names: Back leads to a Task since discarded, and a reload to a ghost chat since closed.
// Nobody can tell before the first state has arrived, so both wait for it.

/** Lets the address of a Task through if the Task can be shown. Otherwise it leads to the board, and says why. */
export const taskExists: CanActivateFn = async (route) => {
  const app = inject(AppStore);
  const notifications = inject(Notifications);
  const board = inject(Router).parseUrl('/board');
  await app.loaded;
  const id = route.paramMap.get('taskId');
  if (app.tasks().some((task) => task.id === id)) return true;
  const elsewhere = app.state()?.tasks.find((task) => task.id === id);
  notifications.info(
    elsewhere
      ? `${elsewhere.ticket} is in another Workspace. Switch to that one to open it.`
      : 'That Task no longer exists.',
  );
  return board;
};

/** The same for the address of a ghost chat. */
export const ghostExists: CanActivateFn = async (route) => {
  const app = inject(AppStore);
  const notifications = inject(Notifications);
  const board = inject(Router).parseUrl('/board');
  await app.loaded;
  if (app.state()?.ghosts.some((ghost) => ghost.id === route.paramMap.get('ghostId'))) return true;
  notifications.info('That ghost chat has been closed.');
  return board;
};
