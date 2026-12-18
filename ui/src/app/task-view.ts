import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { Chat } from './chat';
import { Store } from './store';
import { ChatItemDto, CommentDto, RepoChangesDto, TaskDto } from './types';

@Component({
  selector: 'sy-task',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:flex;flex:1;min-width:0;min-height:0' },
  imports: [Chat],
  template: `
  <section class="agent" style="padding:0;gap:0;overflow:hidden">
    <div class="bar" [style.flex-wrap]="compact() ? 'wrap' : null" [style.padding]="compact() ? '8px 12px' : '12px 28px 10px'" style="border-bottom:1px solid var(--bd)">
      <span [class]="'dot ' + task().status"></span><h1 style="font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0">{{ task().ticket }} {{ task().title }}</h1>
      <span class="badge">{{ task().agentLabel }}</span>
      <span class="mu" style="white-space:nowrap">{{ task().statusLabel }} · via {{ via() }}</span>
      <span class="sp"></span>
      @if (task().status !== 'DONE') {
        @if (task().inTerminal) {
          <button class="out" title="Close the terminal tab and continue in the chat" (click)="backToChat()">Back to chat</button>
        } @else {
          <button class="ghost" title="Run the agent in the IDE's Terminal instead" (click)="terminal()">Open in terminal</button>
        }
        <button class="out" (click)="design()">{{ designUrl() ? 'Open page' : 'Design Mode' }}</button>
        <button class="pri" (click)="store.dialog.set('complete')">Complete task</button>
        @if (compact()) { <button class="ghost" title="Toggle side panel" (click)="side.set(!side())">Panel</button> }
      }
    </div>
    @if (designUrl()) { <div class="bar" style="padding:8px 28px"><input style="flex:1" [value]="designUrl()" (input)="designUrl.set($any($event.target).value)" placeholder="Page URL" /></div> }
    <sy-chat [task]="task()" />
  </section>

  @if (showSide()) {
  <aside class="rs">
    <div class="rt">
      <button [class.on]="tab() === 'progress'" (click)="tab.set('progress')">Progress @if (prog(); as p) { <span class="badge">{{ p.done }}/{{ p.total }}</span> }</button>
      <button [class.on]="tab() === 'changes'" (click)="tab.set('changes')">Changes</button>
      <button [class.on]="tab() === 'review'" (click)="tab.set('review')">Review @if (unsent()) { <span class="badge">{{ unsent() }}</span> }</button>
      <button [class.on]="tab() === 'repos'" (click)="tab.set('repos')">Repos</button>
      <span class="sp"></span><button class="ghost" title="Refresh" (click)="load()">↻</button>
    </div>
    <div class="rb2">
      @if (tab() === 'progress') {
        @if (prog(); as p) {
          <div class="pg-top"><b>{{ p.current >= 0 ? 'Step ' + (p.current + 1) + ' of ' + p.total : p.done === p.total ? 'All ' + p.total + ' steps done' : p.total + ' steps' }}</b>
            <span class="mu">{{ p.done }} done</span></div>
          <div class="pg-bar"><i [style.width.%]="p.pct"></i></div>
          @if (p.eta !== null && p.done < p.total) { <div class="pg-eta">About {{ fmt(p.eta) }} left <span class="mu">· rough, from the {{ p.sample }} finished {{ p.sample === 1 ? 'step' : 'steps' }}</span></div> }
          @else if (p.done < p.total) { <div class="mu pg-eta">Time estimate appears after the first step finishes.</div> }
          @if (p.waiting) { <div class="mu">Paused while the agent waits for you.</div> }
          <div class="pg-list">
            @for (s of p.steps; track $index) {
              <div class="pg-step" [class.cur]="s.state === 'in_progress'" [class.dn]="s.state === 'completed'">
                <span class="pg-dot">{{ s.state === 'completed' ? '✓' : s.state === 'in_progress' ? '●' : $index + 1 }}</span>
                <span class="pg-tx">{{ s.text }}</span>
                @if (s.ms !== null) { <span class="mu pg-t">{{ fmt(s.ms) }}</span> }
              </div>
            }
          </div>
          <div class="mu" style="margin-top:10px">Follows the agent's own plan. Agents only show steps if they write one, so ask for a plan (for example "work through SPEC.md step by step") if this stays empty.</div>
        } @else { <div class="empty">No plan yet. When the agent writes a step-by-step plan, it shows here with progress and a time estimate.</div> }
      } @else if (tab() === 'changes') {
        @for (c of changes(); track c.repoId) {
          @if (c.files.length) {
            <div class="rg"><div class="rh"><b>{{ repoName(c.repoId) }}</b></div>
              @for (f of c.files; track f.path) {
                <div class="fr" (click)="diff(c.repoId, f.path)"><span [class]="'L ' + f.kind">{{ f.kind }}</span><span class="nm">{{ f.path }}</span>
                  <span class="pl">+{{ f.added }}</span><span class="mi">-{{ f.removed }}</span></div>
              }
            </div>
          }
        }
        @if (empty()) { <div class="empty">No changes yet.</div> }
        <div class="mu">Click a file to open the IDE diff. Click a line number on the right side to comment.</div>
      } @else if (tab() === 'review') {
        @for (c of comments(); track c.id) {
          <div class="cm"><span class="mono mu">{{ repoName(c.repoId) }}/{{ c.filePath }}:{{ c.line }}</span><span>{{ c.text }}</span>
            @if (c.sent) { <span class="ok">sent</span> } @else { <button class="ghost" style="align-self:flex-start;padding:0" (click)="remove(c)">Remove</button> }</div>
        }
        @if (!comments().length) { <div class="empty">No comments yet.</div> }
        <div style="margin-top:10px"><button class="pri" [disabled]="!unsent()" (click)="send()">Send {{ unsent() }} to agent</button>
          <div class="mu" style="margin-top:6px">Sent as a chat message when the agent is ready, otherwise typed into the agent terminal.</div></div>
      } @else {
        @for (r of task().repos; track r.repoId) {
          <div class="rg"><div class="rh"><b>{{ r.name }}</b> @if (r.isPrimary) { <span class="badge">primary</span> }<span class="sp"></span><button class="ghost" title="Standing instructions for this repo" (click)="store.openInstructions(r.repoId)">{{ hasInstr(r.repoId) ? 'Instructions ●' : 'Instructions' }}</button></div>
            <div class="mu">base {{ r.baseBranch }}</div>
            @if (r.merged) { <div class="ok">merged</div> } @else if (r.error) { <div class="bad">{{ r.error }}</div> }
            @else { <div class="mu">{{ r.changed }} files · {{ r.ahead }} ahead{{ r.uncommitted ? ' · uncommitted' : '' }}</div> }
          </div>
        }
        @for (r of task().readOnlyRepos; track r.repoId) {
          <div class="rg"><div class="rh"><b>{{ r.name }}</b> <span class="badge">read-only</span></div><div class="mu">The agent can read this repo for context. It has no worktree and is never committed or merged.</div></div>
        }
        <div class="rg"><div class="rh"><b>Design folder</b></div>
          <div class="mu mono" style="word-break:break-all">{{ task().designDir || 'None attached' }}</div>
          <div class="bar" style="margin-top:6px"><button class="out" (click)="setDesign()">{{ task().designDir ? 'Change' : 'Attach folder' }}</button>
            @if (task().designDir) { <button class="ghost" (click)="clearDesign()">Remove</button> }</div>
          <div class="mu">The agent is told about it when its session starts. Use Restart agent or New session to apply a change.</div></div>
        @if (task().ideDatabase) {
          <div class="rg"><div class="rh"><b>Database</b> <span class="badge">WebStorm MCP</span></div><div class="mu">{{ task().databaseHint ? 'Data source: ' + task().databaseHint + '. ' : '' }}The agent can inspect it with the IDE's database tools. Queries are read-only by instruction.</div></div>
        }
        <div class="mu">branch {{ task().branch }} · port offset {{ task().portOffset }}</div>
        @if (task().status !== 'DONE') {
          <div style="margin-top:14px"><button class="dng" style="padding:0" (click)="discard()">{{ confirmDiscard() ? 'Click again: unmerged work is lost' : 'Discard task' }}</button></div>
        }
      }
    </div>
  </aside>
  }`,
})
export class TaskView {
  readonly store = inject(Store);
  readonly task = input.required<TaskDto>();
  /** In a split pane the side panel starts closed and the header wraps. */
  readonly compact = input(false);
  readonly side = signal(false);
  showSide() { return this.compact() ? this.side() : this.store.sidebar(); }
  readonly changes = signal<RepoChangesDto[]>([]);
  readonly comments = signal<CommentDto[]>([]);
  readonly tab = signal<'progress' | 'changes' | 'review' | 'repos'>('changes');
  private readonly now = signal(Date.now());
  readonly prog = computed(() => {
    const chat = this.store.chats()[this.task().id];
    const plan = (chat?.items ?? []).find((i: ChatItemDto) => i.kind === 'plan');
    if (!plan || !plan.entries.length) return null;
    const now = this.now();
    const e = plan.entries;
    const done = e.filter((x) => x.status === 'completed').length;
    const cur = e.findIndex((x) => x.status === 'in_progress');
    // Finished-step durations. Under 2s means the plan was replayed from history, not worked live, so it is ignored.
    const ds = e.filter((x) => x.status === 'completed' && x.startedAt && x.doneAt && x.doneAt - x.startedAt >= 2000).map((x) => x.doneAt! - x.startedAt!).slice(-5);
    const avg = ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : 0;
    let eta: number | null = null;
    if (avg > 0) {
      const notStarted = e.filter((x) => x.status !== 'completed' && x.status !== 'in_progress').length;
      const running = cur >= 0 ? Math.max(avg * 0.15, avg - (now - (e[cur].startedAt ?? now))) : 0;
      eta = notStarted * avg + running;
    }
    return {
      total: e.length, done, current: cur, pct: Math.round((done / e.length) * 100), eta, sample: ds.length,
      waiting: chat?.state === 'WAITING',
      steps: e.map((x) => ({ text: x.content, state: x.status, ms: x.status === 'completed' && x.startedAt && x.doneAt ? x.doneAt - x.startedAt : x.status === 'in_progress' && x.startedAt ? now - x.startedAt : null })),
    };
  });
  fmt(ms: number) {
    const s = Math.round(ms / 1000);
    if (s < 60) return s + 's';
    const m = Math.round(s / 60);
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  }
  readonly designUrl = signal('');
  readonly confirmDiscard = signal(false);

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
    effect(() => {
      this.task(); // reload whenever the live state changes
      this.load();
    });
  }
  unsent() { return this.comments().filter((c) => !c.sent).length; }
  empty() { return this.changes().every((c) => !c.files.length); }
  hasInstr(id: string) { return !!this.store.workspace()?.repos.find((r) => r.id === id)?.instructions?.trim(); }
  repoName(id: string) { return this.task().repos.find((r) => r.repoId === id)?.name ?? id; }
  async load() {
    const id = this.task().id;
    this.changes.set((await this.store.run<RepoChangesDto[]>('getChanges', { taskId: id })) ?? []);
    this.comments.set((await this.store.run<CommentDto[]>('getComments', { taskId: id })) ?? []);
  }
  via() { return { CHAT: 'chat', HOOKS: 'hooks', POLLING: 'polling' }[this.task().source]; }
  async setDesign() {
    const r = await this.store.run<{ path: string } | null>('pickFolder');
    if (r) await this.store.run('setDesignDir', { taskId: this.task().id, path: r.path }, 'Design folder attached. Restart the agent to apply it.');
  }
  clearDesign() { this.store.run('setDesignDir', { taskId: this.task().id, path: '' }, 'Design folder removed.'); }
  backToChat() { this.store.run<unknown>('chatOpen', { taskId: this.task().id, fresh: false }); }
  terminal() { this.store.run('openTask', { taskId: this.task().id, mode: 'auto' }); }
  diff(repoId: string, path: string) { this.store.run('openDiff', { taskId: this.task().id, repoId, path }); }
  async remove(c: CommentDto) { await this.store.run('removeComment', { id: c.id }); this.load(); }
  async send() { const r = await this.store.run<{ via: string }>('sendReview', { taskId: this.task().id });
    if (r) this.store.say(r.via === 'chat' ? 'Sent to the agent in the chat.' : 'Typed into the agent terminal. Press Enter there to send.');
    this.load(); }
  design() {
    if (!this.designUrl()) return this.designUrl.set('http://localhost:4200');
    this.store.run('designOpen', { taskId: this.task().id, url: this.designUrl() });
    this.designUrl.set('');
  }
  async discard() {
    if (!this.confirmDiscard()) return this.confirmDiscard.set(true);
    await this.store.run('discardTask', { taskId: this.task().id });
    this.store.view.set('board');
  }
}
