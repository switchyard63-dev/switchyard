import { Service, inject, signal } from '@angular/core';
import { ReplyOrder } from '../../core/backend/reply-order';
import { RepoChangesDto } from '../../core/models/changes';
import { Requests } from '../../core/state/requests';

/** What each Task on the Reviews page has changed, by Task ID. */
@Service({ autoProvided: false })
export class ReviewChanges {
  private readonly requests = inject(Requests);
  private readonly order = new ReplyOrder();
  private readonly byTask = signal<Partial<Record<string, RepoChangesDto[]>>>({});

  of(taskId: string): RepoChangesDto[] {
    return this.byTask()[taskId] ?? [];
  }

  async load(taskId: string): Promise<void> {
    const isNewest = this.order.ask(taskId);
    const changes = await this.requests.run('getChanges', { taskId });
    if (changes && isNewest()) this.byTask.update((all) => ({ ...all, [taskId]: changes }));
  }
}
