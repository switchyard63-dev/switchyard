import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input, signal, viewChild } from '@angular/core';
import { Store } from './store';
import { parseMd } from './md';
import { ChatDto, ChatItemDto, PermissionOption, TaskDto } from './types';

@Component({
  selector: 'sy-chat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:flex;flex-direction:column;flex:1;min-width:0;min-height:0', '(dragover)': 'over($event)', '(dragleave)': 'dragging.set(false)', '(drop)': 'drop($event)' },
  template: `
  <div class="feed" #feed (scroll)="onScroll()">
    @if (task().inTerminal) {
      <div class="idle">
        <h2>The agent is running in the IDE terminal</h2>
        <div class="mu">Chat is paused while the terminal tab is open, so two agents don't edit the same worktree.</div>
        <div class="bar" style="margin-top:12px;justify-content:center"><button class="pri" (click)="start(false)">Back to chat</button></div>
      </div>
    } @else if (!chat() || chat()!.state === 'STOPPED' && !chat()!.items.length) {
      <div class="idle">
        <h2>Agent is not running</h2>
        <div class="mu">{{ task().agentLabel }} starts in the primary repo and works on the other worktrees too. Your earlier session is picked up if the agent can resume it.</div>
        @if (task().status !== 'DONE') {
          <div class="bar" style="margin-top:12px;justify-content:center">
            <button class="pri" (click)="start(false)">Start agent</button>
            <button class="out" (click)="start(true)">New session</button>
          </div>
        }
      </div>
    }
    @for (it of items(); track it.id) {
      @switch (it.kind) {
        @case ('user') { <div class="umsg"><div>{{ it.text }}</div></div> }
        @case ('agent') {
          <div class="amsg">
            @for (b of md(it.text); track $index) {
              @switch (b.k) {
                @case ('code') { <pre class="codeblk">{{ b.v }}</pre> }
                @case ('h') { <h4>@for (t of b.inl; track $index) { <ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ t: t }" /> }</h4> }
                @case ('ul') { <ul>@for (li of b.items; track $index) { <li>@for (t of li; track $index) { <ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ t: t }" /> }</li> }</ul> }
                @default { <p>@for (t of b.inl; track $index) { <ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ t: t }" /> }</p> }
              }
            }
          </div>
        }
        @case ('thought') {
          <button class="thought" (click)="toggle(it.id)">{{ open().has(it.id) ? it.text : 'Thinking… ' + preview(it.text) }}</button>
        }
        @case ('plan') {
          <div class="plan">
            @for (e of it.entries; track $index) {
              <div class="pl-row" [class.done]="e.status === 'completed'"><span class="box">{{ e.status === 'completed' ? '✓' : e.status === 'in_progress' ? '…' : '' }}</span>{{ e.content }}</div>
            }
          </div>
        }
        @case ('notice') { <div class="notice">{{ it.text }}</div> }
        @case ('tool') {
          <div class="tool" [class.asks]="!!it.permission">
            <button class="trow2" (click)="toggle(it.id)" [disabled]="!it.output && !it.diffs.length">
              <span class="ts" [class]="'ts ' + it.status"></span>
              <span class="tt">{{ it.title || it.toolKind }}</span>
              @for (d of it.diffs; track d.path) { <span class="pl">+{{ d.added }}</span><span class="mi">-{{ d.removed }}</span> }
            </button>
            @for (d of it.diffs; track d.path) {
              <div class="diff">
                @for (l of shown(it, d.lines); track $index) { <div [class]="'dl ' + (l.t === '+' ? 'add' : l.t === '-' ? 'del' : '')"><span class="sg">{{ l.t }}</span>{{ l.text }}</div> }
                @if (d.lines.length > 12 && !open().has(it.id)) { <button class="ghost more" (click)="toggle(it.id)">Show {{ d.lines.length - 12 }} more lines</button> }
              </div>
            }
            @if (it.output && open().has(it.id)) { <pre class="codeblk">{{ it.output }}</pre> }
            @if (it.permission; as perm) {
              <div class="perm"><span class="mu">{{ task().agentLabel }} wants to run this.</span>
                @for (o of perm.options; track o.optionId) {
                  <button [class]="isAllow(o) ? 'pri' : 'out'" (click)="answer(perm.requestId, o.optionId)">{{ o.name }}</button>
                }
              </div>
            }
          </div>
        }
      }
    }
    @if (chat()?.state === 'WORKING' || chat()?.state === 'STARTING') {
      <div class="working"><span class="spin"></span>{{ chat()!.state === 'STARTING' ? 'Starting ' + task().agentLabel + '…' : 'Working for ' + elapsed() }}</div>
    }
    @if (chat()?.state === 'ERROR') {
      <div class="errbox">{{ chat()!.error }}<div class="bar" style="margin-top:8px"><button class="out" (click)="start(false)">Restart agent</button></div></div>
    }
  </div>

  @if (dragging()) { <div class="dropzone">Drop images to attach them to your message</div> }
  <div class="composer">
    <div class="pbox2">
      @if (files().length) {
        <div class="atts">
          @for (f of files(); track f.id) {
            <div class="att"><img [src]="f.url" [alt]="f.name" /><span class="mu">{{ f.name }}</span><button class="ghost" title="Remove" (click)="removeFile(f.id)">×</button></div>
          }
        </div>
      }
      @if (slash().length) {
        <div class="slash">
          @for (c of slash(); track c.name; let i = $index) {
            <button [class.on]="i === sel()" (mousedown)="$event.preventDefault(); pick(c)"><span class="mono">/{{ c.name }}</span><span class="mu">{{ c.hint ? c.hint + ' · ' : '' }}{{ c.description }}</span></button>
          }
        </div>
      }
      <textarea #box rows="1" [disabled]="!canType()" [value]="draft()" (input)="draft.set($any($event.target).value); grow(box)"
        (keydown)="keydown($event)" (paste)="paste($event)" placeholder="{{ placeholder() }}"></textarea>
      <div class="pf2">
        <span class="mu">{{ task().agentLabel }}</span><span class="sp"></span>
        <button class="ghost" title="Attach images (or drop or paste them)" [disabled]="!canType()" (click)="picker.click()">Attach</button>
        <input #picker type="file" accept="image/*" multiple hidden (change)="pickFiles($event)" />
        @if (busy()) { <button class="out" (click)="cancel()">Stop</button> }
        @else { <button class="pri send" [disabled]="!canSend()" (click)="send()" title="Send (Enter)">Send</button> }
      </div>
    </div>
  </div>

  <ng-template #inl let-t="t">@switch (t.k) { @case ('code') { <code>{{ t.v }}</code> } @case ('b') { <b>{{ t.v }}</b> } @default { {{ t.v }} } }</ng-template>
  `,
  imports: [NgTemplateOutlet],
})
export class Chat {
  readonly store = inject(Store);
  readonly task = input.required<TaskDto>();
  readonly draft = signal('');
  readonly open = signal<Set<string>>(new Set());
  private readonly now = signal(Date.now());
  private readonly feed = viewChild<ElementRef<HTMLElement>>('feed');
  private stick = true;

  readonly chat = () => this.store.chats()[this.task().id] as ChatDto | undefined;
  readonly md = parseMd;

  constructor() {
    effect(() => {
      const id = this.task().id;
      if (!this.store.chats()[id]) this.store.loadChat(id);
    });
    effect(() => {
      const c = this.chat();
      // follow new content unless the reader scrolled up
      if (c && this.stick) setTimeout(() => this.scrollDown());
    });
    setInterval(() => this.now.set(Date.now()), 1000);
  }

  busy() { const s = this.chat()?.state; return s === 'WORKING' || s === 'WAITING' || s === 'STARTING'; }
  /** Items worth drawing: empty thoughts, empty messages and tool calls with nothing to show only add blank gaps. */
  items(): ChatItemDto[] {
    return (this.chat()?.items ?? []).filter((it) => {
      if (it.kind === 'thought' || it.kind === 'agent') return it.text.trim().length > 0;
      if (it.kind === 'tool') return !!(it.title || it.toolKind || it.diffs.length || it.output || it.permission);
      return true;
    });
  }
  readonly files = signal<{ id: number; name: string; mime: string; url: string }[]>([]);
  readonly dragging = signal(false);
  private fileSeq = 0;

  over(e: DragEvent) {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    this.dragging.set(true);
  }
  drop(e: DragEvent) {
    e.preventDefault();
    this.dragging.set(false);
    this.addFiles([...(e.dataTransfer?.files ?? [])]);
  }
  paste(e: ClipboardEvent) {
    const imgs = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (imgs.length) { e.preventDefault(); this.addFiles(imgs); }
  }
  pickFiles(e: Event) {
    const input = e.target as HTMLInputElement;
    this.addFiles([...(input.files ?? [])]);
    input.value = '';
  }
  removeFile(id: number) { this.files.update((l) => l.filter((f) => f.id !== id)); }
  private addFiles(list: File[]) {
    for (const f of list) {
      if (!f.type.startsWith('image/')) { this.store.say(f.name + ' is not an image.'); continue; }
      if (f.size > 8 * 1024 * 1024) { this.store.say(f.name + ' is larger than 8 MB.'); continue; }
      if (this.files().length >= 6) { this.store.say('At most 6 images per message.'); break; }
      const r = new FileReader();
      r.onload = () => this.files.update((l) => [...l, { id: ++this.fileSeq, name: f.name || 'pasted-image.png', mime: f.type, url: String(r.result) }]);
      r.readAsDataURL(f);
    }
  }

  readonly sel = signal(0);
  /** Commands matching what has been typed after a leading "/", while the command name is still being typed. */
  slash() {
    const d = this.draft();
    if (!d.startsWith('/') || /\s/.test(d) || this.chat()?.state !== 'READY') return [];
    const q = d.slice(1).toLowerCase();
    return (this.chat()?.commands ?? []).filter((c) => c.name.toLowerCase().startsWith(q)).slice(0, 8);
  }
  pick(c: { name: string }) { this.draft.set('/' + c.name + ' '); this.sel.set(0); }
  canType() { return this.chat()?.state === 'READY' || this.busy(); }
  canSend() { return this.chat()?.state === 'READY' && (this.draft().trim().length > 0 || this.files().length > 0); }
  placeholder() {
    const s = this.chat()?.state;
    return s === 'READY' ? 'Ask anything…' : s === 'WORKING' ? 'The agent is working…' : s === 'WAITING' ? 'Waiting for your answer above' : 'Start the agent to chat';
  }
  elapsed() {
    const t = this.chat()?.turnStartedAt ?? 0;
    const s = Math.max(0, Math.round((this.now() - t) / 1000));
    return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  }
  preview(t: string) { return t.length > 80 ? t.slice(0, 80) + '…' : t; }
  isAllow(o: PermissionOption) { return o.kind.startsWith('allow'); }
  shown(it: ChatItemDto, lines: { t: ' ' | '+' | '-'; text: string }[]) { return this.open().has(it.id) ? lines : lines.slice(0, 12); }

  toggle(id: string) {
    this.open.update((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  onScroll() {
    const el = this.feed()?.nativeElement;
    if (el) this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }
  private scrollDown() {
    const el = this.feed()?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }
  grow(el: HTMLTextAreaElement) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 180) + 'px'; }
  keydown(e: KeyboardEvent) {
    const list = this.slash();
    if (list.length) {
      const i = Math.min(this.sel(), list.length - 1);
      if (e.key === 'ArrowDown') { e.preventDefault(); this.sel.set((i + 1) % list.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); this.sel.set((i - 1 + list.length) % list.length); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && this.draft() !== '/' + list[i].name)) { e.preventDefault(); this.pick(list[i]); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.draft.set(''); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(); }
  }

  async start(fresh: boolean) {
    const c = await this.store.run<ChatDto>('chatOpen', { taskId: this.task().id, fresh });
    if (c) this.store.chats.update((m) => ({ ...m, [this.task().id]: c }));
  }
  async send() {
    if (!this.canSend()) return;
    const text = this.draft().trim();
    const images = this.files().map((f) => ({ name: f.name, mime: f.mime, data: f.url.slice(f.url.indexOf(',') + 1) }));
    this.draft.set('');
    this.files.set([]);
    this.stick = true;
    await this.store.run('chatSend', { taskId: this.task().id, text, images });
  }
  cancel() { this.store.run('chatCancel', { taskId: this.task().id }); }
  answer(requestId: string | number, optionId: string) { this.store.run('chatAnswer', { taskId: this.task().id, requestId, optionId }); }
}

