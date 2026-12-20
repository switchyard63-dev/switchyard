import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { Store } from './store';
import { TaskDto } from './types';

interface Doc { source?: 'agent' | 'you'; repoId?: string; repoName?: string; file: string; name: string; path: string; size: number; createdAt: number; kind: 'image' | 'pdf' | 'text' | 'file' }

/** Everything sent in this Task's chat, newest first, with ways to open it. */
@Component({
  selector: 'sy-documents',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="rn-top"><b>Documents</b><span class="mu">{{ docs().length }} {{ docs().length === 1 ? 'file' : 'files' }}</span></div>
  @for (d of docs(); track (d.source ?? '') + (d.repoId ?? '') + d.file) {
    <div class="doc">
      @if (d.kind === 'image' && thumbs()[d.file]) { <img class="dth" [src]="thumbs()[d.file]" [alt]="d.name" (click)="open(d, 'ide')" /> }
      @else { <span class="dic">{{ d.kind === 'image' ? '🖼' : d.kind === 'pdf' ? '📕' : '📝' }}</span> }
      <div class="dmeta"><b [title]="d.path">{{ d.name }}</b><span class="mu"><em class="src" [class.ag]="d.source === 'agent'">{{ d.source === 'agent' ? 'Agent' : 'You' }}</em>{{ d.source === 'agent' && d.repoName ? d.repoName + ' · ' : ' ' }}{{ when(d.createdAt) }} · {{ size(d.size) }}</span></div>
      <div class="dact">
        <button class="ghost" title="Open in an editor tab of the IDE" (click)="open(d, 'ide')">IDE</button>
        <button class="ghost" title="Open with the app your system uses for this file" (click)="open(d, 'system')">Open</button>
        <button class="ghost" title="Show the file in its folder" (click)="open(d, 'folder')">Folder</button>
      </div>
    </div>
  } @empty { <div class="mu" style="padding:12px 2px">Nothing yet. Files you attach in the chat, and documents or images the agent creates (like .md files), are listed here, newest first.</div> }
  `,
})
export class Documents {
  readonly task = input.required<TaskDto>();
  private readonly store = inject(Store);
  readonly docs = signal<Doc[]>([]);
  readonly thumbs = signal<Record<string, string>>({});

  constructor() {
    const load = async () => {
      const [mine, theirs] = await Promise.all([this.store.run<Doc[]>('attachments', { taskId: this.task().id }), this.store.run<Doc[]>('agentDocs', { taskId: this.task().id })]);
      if (!mine && !theirs) return;
      const list = [...(mine ?? []).map((d) => ({ ...d, source: 'you' as const })), ...(theirs ?? [])].sort((a, b) => b.createdAt - a.createdAt);
      this.docs.set(list);
      for (const d of list) if (d.source === 'you' && d.kind === 'image' && !this.thumbs()[d.file]) {
        const url = await this.store.run<string | null>('attachmentData', { taskId: this.task().id, name: d.name, file: d.file });
        if (url) this.thumbs.update((m) => ({ ...m, [d.file]: url }));
      }
    };
    effect(() => { this.task(); load(); });
    const t = setInterval(load, 4000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  open(d: Doc, mode: 'ide' | 'system' | 'folder') {
    if (d.source === 'agent') this.store.run('fileOpen', { taskId: this.task().id, repoId: d.repoId, path: d.path, mode });
    else this.store.run('attachmentOpen', { taskId: this.task().id, file: d.file, mode });
  }
  size(n: number) { return n >= 1_048_576 ? (n / 1_048_576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; }
  when(ms: number) {
    const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
    return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : new Date(ms).toLocaleDateString();
  }
}
