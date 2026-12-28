import { Component, DestroyRef, computed, inject, input, linkedSignal } from '@angular/core';
import { Clock } from '../../../core/state/clock';
import { FileSizePipe } from '../../../shared/format/file-size';
import { RelativeTimePipe } from '../../../shared/format/relative-time';
import { Requests } from '../../../core/state/requests';
import { TaskNews } from '../../../core/state/tasks/task-news';
import { taskResource } from '../../../core/state/tasks/task-resource';
import { NotLoaded } from '../../../shared/ui/not-loaded';
import { AgentDocDto, AttachmentDto } from '../../../core/models/documents';
import { TaskDto } from '../../../core/models/task';

type Doc = AgentDocDto | (AttachmentDto & { source: 'you'; repoId?: undefined });

/** Everything sent in this Task's chat, newest first, with ways to open it. */
@Component({
  selector: 'sy-documents',
  imports: [FileSizePipe, NotLoaded, RelativeTimePipe],
  templateUrl: './documents.html',
  styleUrl: './documents.css',
})
export class Documents {
  readonly task = input.required<TaskDto>();
  private readonly requests = inject(Requests);
  private readonly taskId = computed(() => this.task().id);
  private readonly refreshes = this.requests.repeating();
  protected readonly files = taskResource<Doc[]>({ id: this.taskId, empty: [], load: (id) => this.load(id) });
  protected readonly docs = this.files.value;
  /** Pictures by file. Emptied when the Task changes, so that none of another Task's stands in for one of the same name. */
  protected readonly thumbs = linkedSignal<string, Record<string, string>>({
    source: this.taskId,
    computation: () => ({}),
  });
  protected readonly now = inject(Clock).forAges(() => this.docs().length > 0);

  constructor() {
    const news = inject(TaskNews);
    const refresh = (taskId: string) => {
      if (taskId === this.taskId()) this.files.refresh();
    };
    const stop = [news.on('files', refresh), news.on('messages', refresh)];
    inject(DestroyRef).onDestroy(() => stop.forEach((off) => off()));
  }

  /** The files of both, or of one when the other's cannot be read. */
  private async load(taskId: string): Promise<Doc[] | undefined> {
    const [mine, theirs] = await Promise.all([
      this.refreshes.run('attachments', { taskId }),
      this.refreshes.run('agentDocs', { taskId }),
    ]);
    if (!mine && !theirs) return undefined;
    const docs = [...(mine ?? []).map((d) => ({ ...d, source: 'you' as const })), ...(theirs ?? [])].sort(
      (a, b) => b.createdAt - a.createdAt,
    );
    void this.loadPictures(taskId, docs); // shows its own errors
    return docs;
  }

  /** One at a time, and no more once another Task is on screen. */
  private async loadPictures(taskId: string, docs: readonly Doc[]): Promise<void> {
    for (const d of docs) {
      if (this.taskId() !== taskId) return;
      if (d.source !== 'you' || d.kind !== 'image' || this.thumbs()[d.file]) continue;
      const url = await this.refreshes.run('attachmentData', { taskId, name: d.name, file: d.file });
      if (url && this.taskId() === taskId) this.thumbs.update((all) => ({ ...all, [d.file]: url }));
    }
  }

  protected open(d: Doc, mode: 'ide' | 'system' | 'folder') {
    if (d.source === 'agent')
      this.requests.tell('fileOpen', { taskId: this.task().id, repoId: d.repoId, path: d.path, mode });
    else this.requests.tell('attachmentOpen', { taskId: this.task().id, file: d.file, mode });
  }
}
