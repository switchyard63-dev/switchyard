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

type TaskDocument = AgentDocDto | (AttachmentDto & { source: 'you'; repoId?: undefined });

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
  protected readonly files = taskResource<TaskDocument[]>({ id: this.taskId, empty: [], load: (id) => this.load(id) });
  protected readonly documents = this.files.value;
  /** Pictures by file. Emptied when the Task changes, so that none of another Task's stands in for one of the same name. */
  protected readonly thumbs = linkedSignal<string, Record<string, string>>({
    source: this.taskId,
    computation: () => ({}),
  });
  protected readonly now = inject(Clock).forAges(() => this.documents().length > 0);

  constructor() {
    const news = inject(TaskNews);
    const refresh = (taskId: string) => {
      if (taskId === this.taskId()) this.files.refresh();
    };
    const stop = [news.on('files', refresh), news.on('messages', refresh)];
    inject(DestroyRef).onDestroy(() => stop.forEach((off) => off()));
  }

  /** The files of both, or of one when the other's cannot be read. */
  private async load(taskId: string): Promise<TaskDocument[] | undefined> {
    const [mine, theirs] = await Promise.all([
      this.refreshes.run('attachments', { taskId }),
      this.refreshes.run('agentDocs', { taskId }),
    ]);
    if (!mine && !theirs) return undefined;
    const documents = [...(mine ?? []).map((entry) => ({ ...entry, source: 'you' as const })), ...(theirs ?? [])].sort(
      (a, b) => b.createdAt - a.createdAt,
    );
    void this.loadPictures(taskId, documents); // shows its own errors
    return documents;
  }

  /** One at a time, and no more once another Task is on screen. */
  private async loadPictures(taskId: string, documents: readonly TaskDocument[]): Promise<void> {
    for (const entry of documents) {
      if (this.taskId() !== taskId) return;
      if (entry.source !== 'you' || entry.kind !== 'image' || this.thumbs()[entry.file]) continue;
      const url = await this.refreshes.run('attachmentData', { taskId, name: entry.name, file: entry.file });
      if (url && this.taskId() === taskId) this.thumbs.update((all) => ({ ...all, [entry.file]: url }));
    }
  }

  protected icon(kind: TaskDocument['kind']): string {
    if (kind === 'image') return '🖼';
    return kind === 'pdf' ? '📕' : '📝';
  }

  protected open(entry: TaskDocument, mode: 'ide' | 'system' | 'folder') {
    if (entry.source === 'agent')
      this.requests.tell('fileOpen', { taskId: this.task().id, repoId: entry.repoId, path: entry.path, mode });
    else this.requests.tell('attachmentOpen', { taskId: this.task().id, file: entry.file, mode });
  }
}
