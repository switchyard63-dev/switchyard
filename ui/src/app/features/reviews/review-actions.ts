import { Service, inject, signal } from '@angular/core';
import { Bridge } from '../../core/backend/bridge';
import { Announcer } from '../../core/state/announcer';
import { AppStore } from '../../core/state/app-store';
import { Notifications } from '../../core/state/notifications';
import { Requests } from '../../core/state/requests';
import { TaskNews } from '../../core/state/tasks/task-news';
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
  private readonly app = inject(AppStore);
  private readonly announcer = inject(Announcer);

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
      this.show(taskId, new Map(results.map((result) => [result.repoId, pushNote(result)])));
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
    if (updated) {
      const text = [updated.message, updated.conflictFiles.join(', ')].filter(Boolean).join(' ');
      const bad = updated.outcome === 'CONFLICT' || updated.outcome === 'FAILED';
      this.show(taskId, new Map([[repoId, { text, bad }]]));
    }
    this.news.report('files', taskId);
  }

  /** Puts what happened beside each repo, and says it aloud, as nothing else on the page changes with it. */
  private show(taskId: string, notes: ReadonlyMap<string, RepoNote>): void {
    if (!notes.size) return;
    this.notes.update((all) => ({ ...all, ...Object.fromEntries(notes) }));
    const repos = this.app.state()?.tasks.find((task) => task.id === taskId)?.repos;
    const nameOf = (id: string) => repos?.find((repo) => repo.repoId === id)?.name ?? id;
    this.announcer.say(
      [...notes].map(([id, note]) => `${nameOf(id)}: ${note.text}`).join(' '),
      [...notes.values()].some((note) => note.bad) ? 'alert' : 'status',
    );
  }

  private async whileBusy<Result>(work: Promise<Result>): Promise<Result> {
    this.working.set(true);
    try {
      return await work;
    } finally {
      this.working.set(false);
    }
  }
}
