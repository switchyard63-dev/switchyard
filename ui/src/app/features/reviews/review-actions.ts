import { Service, inject, signal } from '@angular/core';
import { TaskDto } from '../../core/models/task';
import { Notifications } from '../../core/state/notifications';
import { Requests } from '../../core/state/requests';
import { TaskNews } from '../../core/state/task-news';
import { RepoNote, pushNote } from './review-state';

/** What can be done with one Task on the Reviews page, and what came of it. Every Task there has its own. */
@Service({ autoProvided: false })
export class ReviewActions {
  private readonly requests = inject(Requests);
  private readonly notifications = inject(Notifications);
  private readonly news = inject(TaskNews);

  /** What was typed, or null while the message is still the Task's title. */
  readonly message = signal<string | null>(null);
  readonly squash = signal(false);
  private readonly working = signal(false);
  /** A push or a check is under way. */
  readonly busy = this.working.asReadonly();
  private readonly notes = signal<Partial<Record<string, RepoNote>>>({});

  messageFor(task: TaskDto): string {
    return this.message() ?? `${task.ticket} ${task.title}`.trim();
  }

  note(repoId: string): RepoNote | undefined {
    return this.notes()[repoId];
  }

  async push(task: TaskDto): Promise<void> {
    const pushed = await this.whileBusy(
      this.requests.run('reviewPush', {
        taskId: task.id,
        message: this.messageFor(task),
        squash: this.squash(),
      }),
    );
    for (const result of pushed?.results ?? []) this.setNote(result.repoId, pushNote(result));
    this.news.report('files', task.id);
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
    const result = await work; // run() never rejects
    this.working.set(false);
    return result;
  }
}
