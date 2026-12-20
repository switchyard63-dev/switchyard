import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Store } from './store';
import { CompletePlanDto, CompleteResultDto, HookFileDto, PlanDto } from './types';

const SHELL = `<div class="ov" (click)="close()"><div class="dlg" (click)="$event.stopPropagation()">`;

@Component({
  selector: 'sy-workspace-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `${SHELL}<h2>New Workspace</h2><div class="sub">A named group of repos that belong together.</div>
    <input class="w" placeholder="Name, for example Shop" [value]="name()" (input)="name.set(val($event))" />
    <div class="bar" style="margin-top:14px"><span class="sp"></span><button (click)="close()">Cancel</button>
    <button class="pri" [disabled]="!name().trim()" (click)="save()">Create</button></div></div></div>`,
})
export class WorkspaceDialog {
  private store = inject(Store);
  name = signal('');
  val(e: Event) { return (e.target as HTMLInputElement).value; }
  close() { this.store.dialog.set(null); }
  async save() { if (await this.store.run('createWorkspace', { name: this.name() })) this.close(); }
}

@Component({
  selector: 'sy-repo-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `${SHELL}<h2>Add repo</h2><div class="sub">Pick the main checkout of a git repository.</div>
    <div class="bar"><input class="w sp" placeholder="Folder path" [value]="path()" (input)="path.set(val($event))" />
      <button class="out" (click)="browse()">Browse…</button></div>
    <label class="k">Name (optional)</label><input class="w" [value]="name()" (input)="name.set(val($event))" />
    @if (error()) { <div class="err">{{ error() }}</div> }
    <div class="bar" style="margin-top:14px"><span class="sp"></span><button (click)="close()">Cancel</button>
    <button class="pri" [disabled]="!path().trim()" (click)="save()">Add</button></div></div></div>`,
})
export class RepoDialog {
  private store = inject(Store);
  path = signal(''); name = signal(''); error = signal('');
  val(e: Event) { return (e.target as HTMLInputElement).value; }
  close() { this.store.dialog.set(null); }
  async browse() { const r = await this.store.run<{ path: string } | null>('pickFolder'); if (r) this.path.set(r.path); }
  async save() {
    try {
      await this.store.bridge.call('addRepo', { workspaceId: this.store.workspace()!.id, path: this.path(), name: this.name() });
      this.close();
    } catch (e) { this.error.set((e as Error).message); }
  }
}

@Component({
  selector: 'sy-new-task',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="ov" (click)="close()"><div class="dlg nt" (click)="$event.stopPropagation()">
    <h2>New task</h2>
    <div class="sub">One worktree per repo you edit, all on the same branch, and one agent session.</div>

    <div class="nt-agents">
      <button type="button" class="nt-agent" [class.on]="agent() === 'copilot'" (click)="pickAgent('copilot')"><b>GitHub Copilot CLI</b><span>Uses your Copilot Enterprise login</span></button>
      <button type="button" class="nt-agent" [class.on]="agent() === 'claude'" (click)="pickAgent('claude')"><b>Claude Code</b><span>Uses your Claude sign-in</span></button>
    </div>

    <div class="nt-two">
      <div><label class="k">Ticket id or short name</label><input class="w" placeholder="TB-101" [value]="ticket()" (input)="ticket.set(val($event)); replan()" /></div>
      <div><label class="k">Title (becomes the branch name)</label><input class="w" placeholder="Add checkout page" [value]="title()" (input)="title.set(val($event)); replan()" /></div>
    </div>

    <label class="k">Repos</label>
    <div class="nt-repos">
      @for (r of store.workspace()?.repos ?? []; track r.id) {
        <div class="nt-repo" [class.off]="mode(r.id) === 'off'">
          <div class="nm"><b>{{ r.name }}</b>@if (mode(r.id) === 'edit') {
            <span class="mu">from</span>
            <select class="nt-base" title="The branch this task starts from and is reviewed against (the remote's version)" [value]="baseOf(r.id, r.defaultBranch)" (change)="setBase(r.id, val($event))">
              @for (b of choicesOf(r.id, r.defaultBranch); track b) { <option [value]="b" [selected]="b === baseOf(r.id, r.defaultBranch)">origin/{{ b }}</option> }
            </select>
          } @else { <span class="mu mono">from {{ r.defaultBranch }}</span> }</div>
          @if (mode(r.id) === 'edit') {
            <button type="button" class="nt-start" [class.on]="primary() === r.id" title="The agent starts in this repo" (click)="primary.set(r.id)">{{ primary() === r.id ? '★ Starts here' : '☆ Start here' }}</button>
          }
          <div class="seg">
            <button type="button" [class.on]="mode(r.id) === 'off'" title="Not part of this task" (click)="setMode(r.id, 'off')">Skip</button>
            <button type="button" [class.on]="mode(r.id) === 'edit'" title="Gets a worktree; the agent can change it" (click)="setMode(r.id, 'edit')">Edit</button>
            <button type="button" [class.on]="mode(r.id) === 'read'" title="The agent can read it for context but not change it. No worktree or branch." (click)="setMode(r.id, 'read')">Read only</button>
          </div>
        </div>
      }
    </div>

    <label class="k">Extras</label>
    <div class="nt-card">
      <div class="nt-line"><div><b>Design folder</b><div class="mu">Images the agent should look at</div></div></div>
      <div class="bar"><input class="w sp" placeholder="C:\\designs\\checkout" [value]="designDir()" (input)="designDir.set(val($event))" /><button class="out" (click)="browseDesign()">Browse</button></div>
    </div>
    <div class="nt-card">
      <div class="nt-line"><div><b>Database access</b><div class="mu">WebStorm's database tools through the IDE MCP server, read-only by instruction</div></div>
        <button type="button" class="nt-switch" [class.on]="db()" role="switch" [attr.aria-checked]="db()" (click)="db.set(!db())"><i></i></button></div>
      @if (db()) {
        <input class="w" style="margin-top:8px" placeholder="Data source name in WebStorm (optional)" [value]="dbHint()" (input)="dbHint.set(val($event))" />
        @if (!store.state()?.hooks?.ideMcpUrl) { <div class="err" style="margin-top:6px">No WebStorm MCP server URL is set yet. Add it in Settings, or the agent will not get the tools.</div> }
      }
    </div>

    @if (plan(); as p) { <pre class="nt-plan">branch {{ p.branch }}   (fixed once the task is created)
@for (w of p.worktrees; track w.repoId) {{{ w.repoName }} → {{ w.path }}
}</pre> }
    @if (error()) { <div class="err">{{ error() }}</div> }
    <div class="bar nt-foot"><span class="sp"></span><button (click)="close()">Cancel</button>
    <button class="pri" [disabled]="!ticket().trim() || !picked().length || busy()" (click)="create()">Create and start {{ agent() === 'claude' ? 'Claude Code' : 'Copilot' }}</button></div></div></div>`,
})
export class NewTaskDialog {
  readonly store = inject(Store);
  agent = signal<'copilot' | 'claude'>(NewTaskDialog.lastAgent());
  static lastAgent(): 'copilot' | 'claude' { try { return localStorage.getItem('switchyard.agent') === 'claude' ? 'claude' : 'copilot'; } catch { return 'copilot'; } }
  pickAgent(a: 'copilot' | 'claude') { this.agent.set(a); try { localStorage.setItem('switchyard.agent', a); } catch { /* storage can be unavailable */ } }
  readonly bases = signal<Record<string, string>>({});
  readonly choices = signal<Record<string, string[]>>({});
  baseOf(id: string, def: string) { return this.bases()[id] ?? def; }
  choicesOf(id: string, def: string) { const c = this.choices()[id] ?? []; return c.includes(def) ? c : [def, ...c]; }
  setBase(id: string, v: string) { this.bases.update((m) => ({ ...m, [id]: v })); this.replan(); }
  private async loadChoices(id: string) {
    if (this.choices()[id]) return;
    const r = await this.store.run<{ branches: string[] }>('repoBranches', { workspaceId: this.store.workspace()!.id, repoId: id });
    if (r) this.choices.update((m) => ({ ...m, [id]: r.branches }));
  }
  ticket = signal(''); title = signal(''); picked = signal<string[]>([]); readOnly = signal<string[]>([]); db = signal(false); designDir = signal(''); dbHint = signal(''); primary = signal(''); plan = signal<PlanDto | null>(null); error = signal(''); busy = signal(false);
  val(e: Event) { return (e.target as HTMLInputElement).value; }
  close() { this.store.dialog.set(null); }
  toggle(id: string) {
    const p = this.picked();
    const next = p.includes(id) ? p.filter((x) => x !== id) : [...p, id];
    this.picked.set(next);
    this.readOnly.update((r) => r.filter((x) => !next.includes(x)));
    if (!next.includes(this.primary())) this.primary.set(next[0] ?? '');
  }
  async browseDesign() { const r = await this.store.run<{ path: string } | null>('pickFolder'); if (r) this.designDir.set(r.path); }
  mode(id: string): 'off' | 'edit' | 'read' { return this.picked().includes(id) ? 'edit' : this.readOnly().includes(id) ? 'read' : 'off'; }
  setMode(id: string, m: 'off' | 'edit' | 'read') {
    const inPicked = this.picked().includes(id);
    if (m === 'edit' && !inPicked) this.toggle(id);
    if (m !== 'edit' && inPicked) this.toggle(id);
    this.readOnly.update((r) => (m === 'read' ? (r.includes(id) ? r : [...r, id]) : r.filter((x) => x !== id)));
    if (m === 'edit') this.loadChoices(id);
    this.replan();
  }
  toggleRead(id: string) { this.readOnly.update((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id])); }
  private payload() { return { workspaceId: this.store.workspace()!.id, ticket: this.ticket(), title: this.title(), repoIds: this.picked(), primaryRepoId: this.primary(), agent: this.agent(), readOnlyRepoIds: this.readOnly(), designDir: this.designDir(), ideDatabase: this.db(), databaseHint: this.dbHint(), baseBranches: this.bases() }; }
  async replan() {
    if (!this.ticket().trim() || !this.picked().length) return this.plan.set(null);
    this.plan.set((await this.store.run<PlanDto>('planTask', this.payload())) ?? null);
  }
  async create() {
    this.busy.set(true);
    try {
      const r = await this.store.bridge.call<{ taskId: string }>('createTask', { ...this.payload(), start: true });
      const t = this.store.state()?.tasks.find((x) => x.id === r.taskId);
      this.close();
      if (t) this.store.open(t);
    } catch (e) { this.error.set((e as Error).message); }
    this.busy.set(false);
  }
}

@Component({
  selector: 'sy-complete-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `${SHELL}<h2>Complete task</h2>
    <div class="sub">Per repo, in this order: commit anything uncommitted, merge the task branch (no fast-forward), push. It stops at the first problem. Worktrees are removed only after every repo has merged. Branches are kept.</div>
    @if (plan(); as p) {
      @if (p.unsentComments) { <div class="err">{{ p.unsentComments }} review comment(s) have not been sent to the agent.</div> }
      @for (o of p.order; track o.repoId; let i = $index) {
        <div class="merge"><span class="mu">{{ i + 1 }}</span><span>{{ o.name }} <span class="mu">→ {{ o.baseBranch }}</span></span>
          <button class="ghost" [disabled]="i === 0 || running()" (click)="move(i, -1)">▲</button>
          <button class="ghost" [disabled]="i === p.order.length - 1 || running()" (click)="move(i, 1)">▼</button>
          <span class="mono" [class.ok]="state(o.repoId).startsWith('PUSHED')" [class.bad]="state(o.repoId) === 'CONFLICT' || state(o.repoId) === 'FAILED'">{{ o.merged ? 'merged' : state(o.repoId) }}</span></div>
      }
      <label class="k">Commit message for uncommitted work</label>
      <input class="w" [value]="message()" (input)="message.set(val($event))" />
    }
    @for (r of results(); track r.repoId) { @if (r.message) { <div [class]="r.outcome === 'CONFLICT' || r.outcome === 'FAILED' ? 'err' : 'mu'">{{ name(r.repoId) }}: {{ r.message }}
      @if (r.conflictFiles.length) { <pre>{{ r.conflictFiles.join('\\n') }}</pre> }</div> } }
    @if (finished()) { <div class="ok">Done. Every repo is merged and the worktrees are removed.</div> }
    <div class="bar" style="margin-top:14px"><span class="sp"></span><button (click)="close()">{{ finished() ? 'Close' : 'Cancel' }}</button>
    @if (!finished()) { <button class="pri" [disabled]="running()" (click)="run()">{{ results().length ? 'Retry' : 'Complete' }}</button> }</div></div></div>`,
})
export class CompleteDialog {
  readonly store = inject(Store);
  plan = signal<CompletePlanDto | null>(null); message = signal(''); results = signal<{ repoId: string; outcome: string; message: string; conflictFiles: string[] }[]>([]);
  running = signal(false); finished = signal(false);
  constructor() {
    this.store.bridge.on('completionProgress', (p: any) => this.results.update((r) => [...r.filter((x) => x.repoId !== p.repoId), p]));
    this.store.run<CompletePlanDto>('completePlan', { taskId: this.store.selectedTaskId() }).then((p) => { if (p) { this.plan.set(p); this.message.set(p.message); } });
  }
  val(e: Event) { return (e.target as HTMLInputElement).value; }
  close() { this.store.dialog.set(null); }
  name(id: string) { return this.plan()?.order.find((o) => o.repoId === id)?.name ?? id; }
  state(id: string) { return this.results().find((r) => r.repoId === id)?.outcome ?? 'waiting'; }
  move(i: number, d: number) {
    const p = this.plan(); if (!p) return;
    const order = [...p.order]; [order[i], order[i + d]] = [order[i + d], order[i]];
    this.plan.set({ ...p, order });
  }
  async run() {
    this.running.set(true); this.results.set([]);
    try {
      const r = await this.store.bridge.call<CompleteResultDto>('completeTask', { taskId: this.store.selectedTaskId(), order: this.plan()!.order.map((o) => o.repoId), message: this.message() });
      this.results.set(r.results); this.finished.set(r.completed);
    } catch (e) { this.store.say((e as Error).message); }
    this.running.set(false);
  }
}

@Component({
  selector: 'sy-settings-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `${SHELL}<h2>Settings</h2>
    <label class="k">Copilot CLI command</label>
    <div class="bar"><input class="w sp" [value]="exe()" (input)="exe.set(val($event))" /><button class="out" (click)="saveExe()">Save</button></div>
    <label class="k">Claude Code chat command (an ACP adapter)</label>
    <div class="bar"><input class="w sp" [value]="claudeAcp()" (input)="claudeAcp.set(val($event))" /><button class="out" (click)="saveClaude()">Save</button></div>
    <label class="k">Claude Code terminal command</label>
    <div class="bar"><input class="w sp" [value]="claudeExe()" (input)="claudeExe.set(val($event))" /></div>
    <div class="sub">Claude Code needs the adapter package (the default runs it with npx) and a signed-in <code>claude</code>. Hooks below only apply to Copilot.</div>
    <label class="k">WebStorm MCP server URL (for database access)</label>
    <div class="bar"><input class="w sp" placeholder="http://127.0.0.1:64342/stream" [value]="ideMcpUrl()" (input)="ideMcpUrl.set(val($event))" /><button class="out" (click)="saveMcp()">Save</button></div>
    <div class="sub">In WebStorm: Settings | Tools | MCP Server, enable it, then use Copy HTTP Stream Config and paste the URL here. The agent can then use the IDE's database tools on tasks that ask for them. The server also offers terminal and file tools; turn those off under Exposed Tools if you only want the database ones.</div>
    <label class="k">Status hooks</label>
    <div class="sub">Hooks let Copilot tell Switchyard when it is working or waiting. Without them Switchyard watches the worktrees for changes, which is less precise. Nothing is written until you click Enable.</div>
    @if (hooks()?.disabledBySettings) { <div class="err">Copilot has hooks disabled in its settings (disableAllHooks), so these will not run.</div> }
    <div class="mu">Copilot config file: <code>{{ hooks()?.configFile }}</code></div>
    @if (files().length) { @for (f of files(); track f.path) { <div class="mu" style="margin-top:8px">{{ f.path }}</div><pre>{{ f.content }}</pre> } }
    <div class="bar" style="margin-top:10px">
      <button class="out" (click)="preview()">Show files</button><span class="sp"></span>
      @if (hooks()?.installed) { <button class="dng" (click)="toggle('hooksUninstall')">Uninstall hooks</button> }
      @else { <button class="pri" (click)="toggle('hooksInstall')">Enable status hooks</button> }
    </div>
    <div class="bar" style="margin-top:14px"><span class="sp"></span><button (click)="close()">Close</button></div></div></div>`,
})
export class SettingsDialog {
  readonly store = inject(Store);
  claudeAcp = signal(this.store.state()?.hooks?.claudeAcp ?? ''); claudeExe = signal(this.store.state()?.hooks?.claudeExe ?? 'claude');
  exe = signal(this.store.state()?.hooks?.copilotExe ?? 'copilot'); files = signal<HookFileDto[]>([]);
  hooks() { return this.store.state()?.hooks; }
  val(e: Event) { return (e.target as HTMLInputElement).value; }
  close() { this.store.dialog.set(null); }
  ideMcpUrl = signal(this.store.state()?.hooks?.ideMcpUrl ?? '');
  saveMcp() { this.store.run('setSettings', { ideMcpUrl: this.ideMcpUrl() }, 'Saved.'); }
  saveClaude() { this.store.run('setSettings', { claudeAcp: this.claudeAcp(), claudeExe: this.claudeExe() }, 'Saved.'); }
  saveExe() { this.store.run('setSettings', { copilotExe: this.exe() }, 'Saved.'); }
  async preview() { this.files.set((await this.store.run<HookFileDto[]>('hooksPreview')) ?? []); }
  async toggle(type: string) { await this.store.run(type, {}, type === 'hooksInstall' ? 'Hooks installed.' : 'Hooks removed.'); const s = await this.store.bridge.state(); this.store.state.set(s); }
}

@Component({
  selector: 'sy-instructions-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="ov" (click)="close()"><div class="dlg ins" (click)="$event.stopPropagation()">
    <h2>Repo instructions</h2>
    <div class="sub">Standing rules for each repo. The agent is told them at the start of every task that includes the repo, as a writable or a read-only one.</div>
    <div class="ins-body">
      <div class="ins-list">
        @for (r of repos(); track r.id) {
          <button [class.on]="current() === r.id" (click)="current.set(r.id)">{{ r.name }}@if (has(r.id)) { <i class="ins-dot"></i> }</button>
        }
      </div>
      <div class="ins-edit">
        @if (cur(); as r) {
          <label class="k" style="margin-top:0">{{ r.name }}</label>
          <textarea class="w" rows="10" [value]="text(r.id)" (input)="set($event)"
            placeholder="One rule per line, for example:&#10;Use the Result pattern for errors, never throw.&#10;Controllers stay thin; logic goes in services.&#10;Every endpoint needs a test."></textarea>
          <div class="mu" style="margin-top:6px">{{ text(r.id).length }} / 4000. Stored on this computer only, not added to the repo.</div>
        }
      </div>
    </div>
    <div class="mu" style="margin-top:10px">Agents start with these in their first message, so a task that is already running picks them up the next time its agent starts (use Restart agent).</div>
    <div class="bar" style="margin-top:14px"><span class="sp"></span><button (click)="close()">Cancel</button>
      <button class="pri" [disabled]="!dirty()" (click)="save()">Save</button></div></div></div>`,
})
export class InstructionsDialog {
  private store = inject(Store);
  readonly repos = () => this.store.workspace()?.repos ?? [];
  readonly current = signal<string | null>(this.store.instrRepo() ?? this.store.workspace()?.repos[0]?.id ?? null);
  readonly drafts = signal<Record<string, string>>({});
  cur() { return this.repos().find((r) => r.id === this.current()) ?? null; }
  text(id: string) { return this.drafts()[id] ?? this.repos().find((r) => r.id === id)?.instructions ?? ''; }
  has(id: string) { return this.text(id).trim().length > 0; }
  set(e: Event) { const id = this.current(); if (id) this.drafts.update((d) => ({ ...d, [id]: (e.target as HTMLTextAreaElement).value.slice(0, 4000) })); }
  dirty() { return Object.entries(this.drafts()).some(([id, v]) => v.trim() !== (this.repos().find((r) => r.id === id)?.instructions ?? '').trim()); }
  close() { this.store.dialog.set(null); }
  async save() {
    const ws = this.store.workspace();
    if (!ws) return;
    for (const [id, text] of Object.entries(this.drafts())) {
      if (text.trim() !== (this.repos().find((r) => r.id === id)?.instructions ?? '').trim()) await this.store.bridge.call('setRepoInstructions', { workspaceId: ws.id, repoId: id, text });
    }
    this.store.toast.set('Instructions saved.');
    this.close();
  }
}
