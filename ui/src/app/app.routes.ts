import { Routes } from '@angular/router';
import { ghostExists, taskExists } from './core/state/layout/address-checks';

/** The address of each page. A page is its own chunk, loaded when it is first opened. Anything else is the board. */
export const routes: Routes = [
  { path: 'board', loadComponent: () => import('./features/board/board').then((m) => m.Board) },
  {
    path: 'tasks/:taskId',
    canActivate: [taskExists],
    loadComponent: () => import('./features/task/task-page').then((m) => m.TaskPage),
  },
  { path: 'dashboard', loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard) },
  { path: 'reviews', loadComponent: () => import('./features/reviews/reviews').then((m) => m.Reviews) },
  { path: 'stats', loadComponent: () => import('./features/stats/project-stats').then((m) => m.ProjectStats) },
  {
    path: 'ghosts/:ghostId',
    canActivate: [ghostExists],
    loadComponent: () => import('./features/ghost/ghost-view').then((m) => m.GhostView),
  },
  { path: '**', redirectTo: 'board' },
];
