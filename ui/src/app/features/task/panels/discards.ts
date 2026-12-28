import { Service, inject, signal } from '@angular/core';
import { Navigation } from '../../../core/state/layout/navigation';
import { Requests } from '../../../core/state/requests';

/** The Tasks being discarded. Git can take a while, and the person may look at something else meanwhile, so no view keeps this. */
@Service()
export class Discards {
  private readonly requests = inject(Requests);
  private readonly navigation = inject(Navigation);
  private readonly running = signal<ReadonlySet<string>>(new Set());

  isRunning(taskId: string): boolean {
    return this.running().has(taskId);
  }

  async discard(taskId: string): Promise<void> {
    if (this.isRunning(taskId)) return;
    const showBoard = this.navigation.boardFromHere();
    this.running.update((ids) => new Set(ids).add(taskId));
    const reply = await this.requests.run('discardTask', { taskId });
    this.running.update((ids) => new Set([...ids].filter((id) => id !== taskId)));
    // undefined means it failed: run() has shown the error, and the Task is still there.
    if (reply !== undefined) showBoard();
  }
}
