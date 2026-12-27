import { Component, DestroyRef, computed, effect, inject, input, linkedSignal } from '@angular/core';
import { Clock } from '../../core/state/clock';
import { ReplyOrder } from '../../core/backend/reply-order';
import { FileSizePipe } from '../../shared/format/file-size';
import { RelativeTimePipe } from '../../shared/format/relative-time';
import { Requests } from '../../core/state/requests';
import { AgentDocDto, AttachmentDto } from '../../core/models/documents';
import { TaskDto } from '../../core/models/task';

type Doc = AgentDocDto | (AttachmentDto & { source: 'you'; repoId?: undefined });

/** Everything sent in this Task's chat, newest first, with ways to open it. */
@Component({
  selector: 'sy-documents',
  imports: [FileSizePipe, RelativeTimePipe],
  template: `
    <div class="rn-top">
      <h2>Documents</h2>
      <span class="mu">{{ docs().length }} {{ docs().length === 1 ? 'file' : 'files' }}</span>
    </div>
    @for (d of docs(); track d.source + (d.repoId ?? '') + d.file) {
      <div class="doc">
        @if (d.kind === 'image' && thumbs()[d.file]) {
          <button
            class="dth"
            title="Open in an editor tab of the IDE"
            [attr.aria-label]="'Open ' + d.name + ' in the IDE'"
            (click)="open(d, 'ide')"
          >
            <img [src]="thumbs()[d.file]" [alt]="d.name" />
          </button>
        } @else {
          <span class="dic" aria-hidden="true">{{ d.kind === 'image' ? '🖼' : d.kind === 'pdf' ? '📕' : '📝' }}</span>
        }
        <div class="dmeta">
          <b [title]="d.path">{{ d.name }}</b><span class="mu"
            ><em class="src" [class.ag]="d.source === 'agent'">{{ d.source === 'agent' ? 'Agent' : 'You' }}</em
            >{{ d.source === 'agent' && d.repoName ? d.repoName + ' · ' : ' '
            }}{{ d.createdAt | relativeTime: now() }} · {{ d.size | fileSize }}</span
          >
        </div>
        <div class="dact">
          <button class="ghost" title="Open in an editor tab of the IDE" (click)="open(d, 'ide')">IDE</button>
          <button class="ghost" title="Open with the app your system uses for this file" (click)="open(d, 'system')">
            Open
          </button>
          <button class="ghost" title="Show the file in its folder" (click)="open(d, 'folder')">Folder</button>
        </div>
      </div>
    } @empty {
      <div class="mu none">
        Nothing yet. Files you attach in the chat, and documents or images the agent creates (like .md files), are
        listed here, newest first.
      </div>
    }
  `,
  styleUrl: './documents.css',
})
export class Documents {
  readonly task = input.required<TaskDto>();
  private readonly requests = inject(Requests);
  private readonly taskId = computed(() => this.task().id);
  // Emptied when the Task changes, so one Task's files never stand in for another's while those load.
  protected readonly docs = linkedSignal<string, Doc[]>({ source: this.taskId, computation: () => [] });
  protected readonly thumbs = linkedSignal<string, Record<string, string>>({
    source: this.taskId,
    computation: () => ({}),
  });
  protected readonly now = inject(Clock).forAges(() => this.docs().length > 0);
  private readonly order = new ReplyOrder();

  constructor() {
    const requests = this.requests.repeating();
    const load = async () => {
      const id = this.task().id,
        isNewest = this.order.ask(id);
      const [mine, theirs] = await Promise.all([
        requests.run('attachments', { taskId: id }),
        requests.run('agentDocs', { taskId: id }),
      ]);
      if (!mine && !theirs) return;
      if (this.task().id !== id || !isNewest()) return;
      const list = [...(mine ?? []).map((d) => ({ ...d, source: 'you' as const })), ...(theirs ?? [])].sort(
        (a, b) => b.createdAt - a.createdAt,
      );
      this.docs.set(list);
      for (const d of list)
        if (d.source === 'you' && d.kind === 'image' && !this.thumbs()[d.file]) {
          const url = await requests.run('attachmentData', { taskId: id, name: d.name, file: d.file });
          if (this.task().id !== id) return;
          if (url) this.thumbs.update((m) => ({ ...m, [d.file]: url }));
        }
    };
    effect(() => {
      this.task();
      void load(); // shows its own errors
    });
    const t = setInterval(() => void load(), 4000); // the same
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  protected open(d: Doc, mode: 'ide' | 'system' | 'folder') {
    if (d.source === 'agent')
      this.requests.tell('fileOpen', { taskId: this.task().id, repoId: d.repoId, path: d.path, mode });
    else this.requests.tell('attachmentOpen', { taskId: this.task().id, file: d.file, mode });
  }
}
