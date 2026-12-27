import { Service, inject, signal } from '@angular/core';
import { Bridge } from '../../core/backend/bridge';
import { Notifications } from '../../core/state/notifications';
import { Requests } from '../../core/state/requests';
import { TaskNews } from '../../core/state/task-news';
import { RepoNote, pushNote } from './review-state';

export interface PushForReview {
  /** For the commit, and the title of the merge request. */
  message: string;
  squash: boolean;
}

/** What can be done with one Task on the Reviews page, and what came of it. Every Task there has its own. */
@Service({ autoProvided: false })
export class ReviewActions {
  private readonly bridge = inject(Bridge);
  private readonly requests = inject(Requests);
  private readonly notifications = inject(Notifications);
  private readonly news = inject(TaskNews);

  private readonly working = signal(false);
  /** A push or a check is under way. */
  readonly busy = this.working.asReadonly();
  private readonly notes = signal<Partial<Record<string, RepoNote>>>({});

  note(repoId: string): RepoNote | undefined {
    return this.notes()[repoId];
  }

  /** Rejects when nothing could be pushed. */
  async push(taskId: string, how: PushForReview): Promise<void> {
    try {
      const { results } = await this.whileBusy(this.bridge.call('reviewPush', { taskId, ...how }));
      for (const result of results) this.setNote(result.repoId, pushNote(result));
    } finally {
      this.news.report('files', taskId);
    }
  }

  async check(taskId: string): Promise<void> {
    const checked = await this.whileBusy(this.requests.run('reviewCheck', { taskId }));
    // A failed check says so itself; "Not merged yet" would replace that with a guess.
    if (checked) this.notifications.info(checked.done ? 'Everything has merged. Task done.' : 'Not merged yet.');
  }

  /** Merges the latest base branch into the Task's branch. */
  async update(taskId: string, repoId: string): Promise<void> {
    const updated = await this.requests.run('reviewUpdate', { taskId, repoId });
    if (updated)
      this.setNote(repoId, {
        text: [updated.message, updated.conflictFiles.join(', ')].filter(Boolean).join(' '),
        bad: updated.outcome === 'CONFLICT' || updated.outcome === 'FAILED',
      });
    this.news.report('files', taskId);
  }

  private setNote(repoId: string, note: RepoNote): void {
    this.notes.update((all) => ({ ...all, [repoId]: note }));
  }

  private async whileBusy<T>(work: Promise<T>): Promise<T> {
    this.working.set(true);
    try {
      return await work;
    } finally {
      this.working.set(false);
    }
  }
}
