import { Routes } from '@angular/router';
import { ghostExists, taskExists } from './core/state/layout/address-checks';

/** The address of each page. A page is its own chunk, loaded when it is first opened. Anything else is the board. */
export const routes: Routes = [
  { path: 'board', loadComponent: () => import('./features/board/board').then((module) => module.Board) },
  {
    path: 'tasks/:taskId',
    canActivate: [taskExists],
    loadComponent: () => import('./features/task/task-page').then((module) => module.TaskPage),
  },
  {
    path: 'dashboard',
    loadComponent: () => import('./features/dashboard/dashboard').then((module) => module.Dashboard),
  },
  { path: 'reviews', loadComponent: () => import('./features/reviews/reviews').then((module) => module.Reviews) },
  {
    path: 'stats',
    loadComponent: () => import('./features/stats/project-stats').then((module) => module.ProjectStats),
  },
  {
    path: 'ghosts/:ghostId',
    canActivate: [ghostExists],
    loadComponent: () => import('./features/ghost/ghost-view').then((module) => module.GhostView),
  },
  { path: '**', redirectTo: 'board' },
];
