import { Component, Injector, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { AgentId, Preferences } from '../../core/state/preferences';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Choice, Segmented } from '../../shared/ui/segmented';
import { Navigation } from '../../core/state/navigation';
import { AppStore } from '../../core/state/app-store';
import { TaskResource, taskResource } from '../../core/state/task-resource';
import { Requests } from '../../core/state/requests';
import { Bridge } from '../../core/backend/bridge';
import { Res } from '../../core/backend/commands';
import { Dialogs } from '../../core/state/dialogs';
import { PlanDto } from '../../core/models/task';

type RepoBranches = Res<'repoBranches'>;

@Component({
  selector: 'sy-new-task',
  imports: [DialogShell, Segmented],
  template: `<sy-dialog-shell #shell heading="New task" look="form" [unsaved]="unsaved" (closed)="closed()">
    <div class="sub">One worktree per repo you edit, all on the same branch, and one agent session.</div>

    <sy-segmented look="cards" label="Agent" [options]="agents" [value]="agent()" (valueChange)="pickAgent($event)" />

    <div class="nt-two">
      <div>
        <label class="k" for="nt-ticket">Ticket id or short name</label
        ><!-- eslint-disable-next-line @angular-eslint/template/no-autofocus -->
        <input id="nt-ticket" class="w" autofocus placeholder="TB-101" [value]="ticket()" (input)="setTicket($event)" />
      </div>
      <div>
        <label class="k" for="nt-title">Title (becomes the branch name)</label
        ><input id="nt-title" class="w" placeholder="Add checkout page" [value]="title()" (input)="setTitle($event)" />
      </div>
    </div>

    <div class="k">Repos</div>
    <div class="nt-repos" role="group" aria-label="Repos">
      @for (r of app.workspace()?.repos ?? []; track r.id) {
        <div class="nt-repo" [class.off]="mode(r.id) === 'off'">
          <div class="nm">
            <b>{{ r.name }}</b>
            @if (mode(r.id) === 'edit') {
              <span class="mu">from</span>
              <select
                class="nt-base"
                [attr.aria-label]="'Base branch for ' + r.name"
                title="The branch this task starts from and is reviewed against (the remote's version)"
                [value]="baseOf(r.id, r.defaultBranch)"
                (change)="setBase(r.id, val($event))"
              >
                @for (b of choicesOf(r.id, r.defaultBranch); track b) {
                  <option [value]="b" [selected]="b === baseOf(r.id, r.defaultBranch)">origin/{{ b }}</option>
                }
              </select>
            } @else {
              <span class="mu mono">from {{ r.defaultBranch }}</span>
            }
          </div>
          @if (mode(r.id) === 'edit') {
            <button
              type="button"
              class="nt-start"
              [attr.aria-pressed]="primary() === r.id"
              title="The agent starts in this repo"
              (click)="primary.set(r.id)"
            >
              {{ primary() === r.id ? '★ Starts here' : '☆ Start here' }}
            </button>
          }
          <sy-segmented
            look="joined"
            [label]="'Use of ' + r.name"
            [options]="repoModes"
            [value]="mode(r.id)"
            (valueChange)="setMode(r.id, $event)"
          />
        </div>
        @if (emptyOf(r.id); as e) {
          <div class="nt-empty">
            <span role="alert"
              ><b>{{ r.name }} has no commits yet</b>, so there is nothing for a task to branch from.</span
            >
            <div class="bar above">
              @if (e.files > 0) {
                <button type="button" class="out" [disabled]="fixing() === r.id" (click)="firstCommit(r.id, true)">
                  Make first commit with its {{ e.files }} files
                </button>
              }
              <button type="button" class="out" [disabled]="fixing() === r.id" (click)="firstCommit(r.id, false)">
                Make an empty first commit
              </button>
            </div>
          </div>
        }
      }
    </div>

    <div class="k">Extras</div>
    <div class="nt-card">
      <div class="nt-line">
        <div>
          <b>Design folder</b>
          <div class="mu">Images the agent should look at</div>
        </div>
      </div>
      <div class="bar">
        <input
          class="w sp"
          aria-label="Design folder"
          placeholder="C:\\designs\\checkout"
          [value]="designDir()"
          (input)="designDir.set(val($event))"
        /><button class="out" (click)="browseDesign()">Browse</button>
      </div>
    </div>
    <div class="nt-card">
      <div class="nt-line">
        <div>
          <b>Database access</b>
          <div class="mu">WebStorm's database tools through the IDE MCP server, read-only by instruction</div>
        </div>
        <button
          type="button"
          class="nt-switch"
          role="switch"
          aria-label="Database access"
          [attr.aria-checked]="db()"
          (click)="db.set(!db())"
        >
          <i></i>
        </button>
      </div>
      @if (db()) {
        <input
          class="w source"
          aria-label="Data source name"
          placeholder="Data source name in WebStorm (optional)"
          [value]="dbHint()"
          (input)="dbHint.set(val($event))"
        />
        @if (!app.state()?.hooks?.ideMcpUrl) {
          <div class="err above" role="alert">
            No WebStorm MCP server URL is set yet. Add it in Settings, or the agent will not get the tools.
          </div>
        }
      }
    </div>

    @if (plan(); as p) {
      <pre class="nt-plan">branch {{ p.branch }}   (fixed once the task is created)
@for (w of p.worktrees; track w.repoId) {{{ w.repoName }} → {{ w.path }}
}</pre>
    }
    @if (error()) {
      <div class="err" role="alert">{{ error() }}</div>
    }
    <div class="bar nt-foot">
      <span class="sp"></span><button (click)="shell.close()">Cancel</button>
      <button class="pri" [disabled]="!ticket().trim() || !picked().length || busy() || hasEmpty()" (click)="create()">
        Create and start {{ agent() === 'claude' ? 'Claude Code' : 'Copilot' }}
      </button>
    </div>
  </sy-dialog-shell>`,
  styleUrls: ['../../shared/ui/dialog-form.css', './new-task-dialog.css'],
})
export class NewTaskDialog {
  protected readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  private readonly bridge = inject(Bridge);
  private readonly dialogs = inject(Dialogs);
  private readonly navigation = inject(Navigation);
  protected readonly agents: readonly Choice<'copilot' | 'claude'>[] = [
    { id: 'copilot', label: 'GitHub Copilot CLI', note: 'Uses your Copilot Enterprise login' },
    { id: 'claude', label: 'Claude Code', note: 'Uses your Claude sign-in' },
  ];
  protected readonly repoModes: readonly Choice<'off' | 'edit' | 'read'>[] = [
    { id: 'off', label: 'Skip', tip: 'Not part of this task' },
    { id: 'edit', label: 'Edit', tip: 'Gets a worktree; the agent can change it' },
    {
      id: 'read',
      label: 'Read only',
      tip: 'The agent can read it for context but not change it. No worktree or branch.',
    },
  ];
  private readonly preferences = inject(Preferences);
  readonly agent = this.preferences.agent;
  pickAgent(a: AgentId) {
    this.preferences.setAgent(a);
  }
  readonly bases = signal<Record<string, string>>({});
  /** What each repo that will be edited can branch from, by repo ID. */
  private readonly branches = signal<Partial<Record<string, TaskResource<RepoBranches | null>>>>({});
  private readonly injector = inject(Injector);
  baseOf(id: string, def: string) {
    return this.bases()[id] ?? def;
  }
  choicesOf(id: string, def: string) {
    const c = this.branches()[id]?.value()?.branches ?? [];
    return c.includes(def) ? c : [def, ...c];
  }
  setBase(id: string, v: string) {
    this.bases.update((m) => ({ ...m, [id]: v }));
    void this.planNow(); // shows its own error
  }
  private readBranches(repoId: string): void {
    const workspaceId = this.app.workspace()!.id;
    const reading = taskResource<RepoBranches | null>({
      id: () => repoId,
      empty: null,
      load: () => this.requests.run('repoBranches', { workspaceId, repoId }),
      injector: this.injector,
    });
    this.branches.update((all) => ({ ...all, [repoId]: reading }));
  }
  readonly fixing = signal('');
  hasEmpty() {
    return this.picked().some((id) => this.emptyOf(id));
  }
  /** A repo with no commits yet: a task has nothing to branch from until someone makes the first commit. */
  emptyOf(id: string): { files: number } | null {
    const read = this.branches()[id]?.value();
    return this.mode(id) === 'edit' && read?.empty ? { files: read.files } : null;
  }
  async firstCommit(id: string, includeFiles: boolean) {
    this.fixing.set(id);
    this.error.set('');
    try {
      await this.bridge.call('makeFirstCommit', {
        workspaceId: this.app.workspace()!.id,
        repoId: id,
        includeFiles,
      });
      this.bases.update((m) => {
        const c = { ...m };
        delete c[id];
        return c;
      });
      this.readBranches(id);
      void this.planNow(); // shows its own error
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.fixing.set('');
    }
  }
  ticket = signal('');
  title = signal('');
  picked = signal<string[]>([]);
  readOnly = signal<string[]>([]);
  db = signal(false);
  designDir = signal('');
  dbHint = signal('');
  primary = signal('');
  plan = signal<PlanDto | null>(null);
  error = signal('');
  busy = signal(false);
  val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  /** The agent is not counted: that choice is remembered as soon as it is made. */
  readonly unsaved = computed(() => {
    const typed = [this.ticket(), this.title(), this.designDir(), this.dbHint()].some((text) => text.trim());
    return typed || this.db() || this.picked().length + this.readOnly().length > 0;
  });
  private readonly shell = viewChild.required(DialogShell);
  closed() {
    this.dialogs.close();
  }
  setTicket(e: Event) {
    this.ticket.set(this.val(e));
    this.planSoon();
  }
  setTitle(e: Event) {
    this.title.set(this.val(e));
    this.planSoon();
  }
  toggle(id: string) {
    const p = this.picked();
    const next = p.includes(id) ? p.filter((x) => x !== id) : [...p, id];
    this.picked.set(next);
    this.readOnly.update((r) => r.filter((x) => !next.includes(x)));
    if (!next.includes(this.primary())) this.primary.set(next[0] ?? '');
  }
  async browseDesign() {
    const r = await this.requests.run('pickFolder', {});
    if (r) this.designDir.set(r.path);
  }
  mode(id: string): 'off' | 'edit' | 'read' {
    return this.picked().includes(id) ? 'edit' : this.readOnly().includes(id) ? 'read' : 'off';
  }
  setMode(id: string, m: 'off' | 'edit' | 'read') {
    const inPicked = this.picked().includes(id);
    if (m === 'edit' && !inPicked) this.toggle(id);
    if (m !== 'edit' && inPicked) this.toggle(id);
    this.readOnly.update((r) => (m === 'read' ? (r.includes(id) ? r : [...r, id]) : r.filter((x) => x !== id)));
    if (m === 'edit' && !this.branches()[id]?.value()) this.readBranches(id);
    void this.planNow(); // shows its own error
  }
  private payload() {
    return {
      workspaceId: this.app.workspace()!.id,
      ticket: this.ticket(),
      title: this.title(),
      repoIds: this.picked(),
      primaryRepoId: this.primary(),
      agent: this.agent(),
      readOnlyRepoIds: this.readOnly(),
      designDir: this.designDir(),
      ideDatabase: this.db(),
      databaseHint: this.dbHint(),
      baseBranches: this.bases(),
    };
  }
  private planTimer: ReturnType<typeof setTimeout> | undefined;
  /** Counts the changes to what is planned. A reply to anything but the last one is about a form that no longer looks like that. */
  private planAsk = 0;
  constructor() {
    inject(DestroyRef).onDestroy(() => this.dropPlan());
  }
  /** Forgets the plan being waited for, whether it has been asked for yet or not. */
  private dropPlan(): number {
    clearTimeout(this.planTimer);
    return ++this.planAsk;
  }
  private canPlan() {
    return !!this.ticket().trim() && this.picked().length > 0;
  }
  /** After typing: waits for a pause, so that a word costs one request and not one for each letter. */
  private planSoon() {
    this.dropPlan();
    if (this.canPlan())
      this.planTimer = setTimeout(() => void this.planNow(), 300); // shows its own error
    else this.noPlan();
  }
  private noPlan() {
    this.plan.set(null);
    this.error.set('');
  }
  private async planNow() {
    const mine = this.dropPlan();
    if (!this.canPlan()) return this.noPlan();
    try {
      const plan = await this.bridge.call('planTask', this.payload());
      if (mine !== this.planAsk) return;
      this.plan.set(plan);
      this.error.set(''); // not before, or the same error would be read out again after every pause in typing
    } catch (e) {
      if (mine !== this.planAsk) return; // so is an error about it
      this.plan.set(null);
      this.error.set((e as Error).message);
    }
  }
  async create() {
    this.busy.set(true);
    try {
      const r = await this.bridge.call('createTask', { ...this.payload(), start: true });
      const t = this.app.state()?.tasks.find((x) => x.id === r.taskId);
      this.shell().close();
      if (t) this.navigation.openTask(t.id);
    } catch (e) {
      this.error.set((e as Error).message);
    }
    this.busy.set(false);
  }
}
