import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { Store } from './store';
import { TOOL_VIEWS } from './tool-rows';
import { THEMES } from './themes';
import { FolderInfoDto, HookFileDto, PlanDto } from './types';

@Component({
  selector: 'sy-workspace-dialog',
  template: `<div class="ov" (click)="close()">
    <div class="dlg" (click)="$event.stopPropagation()">
      <h2>New Workspace</h2>
      <div class="sub">A named group of repos that belong together.</div>
      <input class="w" placeholder="Name, for example Shop" [value]="name()" (input)="name.set(val($event))" />
      <div class="bar" style="margin-top:14px">
        <span class="sp"></span><button (click)="close()">Cancel</button>
        <button class="pri" [disabled]="!name().trim()" (click)="save()">Create</button>
      </div>
    </div>
  </div>`,
})
export class WorkspaceDialog {
  private store = inject(Store);
  name = signal('');
  val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  close() {
    this.store.dialog.set(null);
  }
  async save() {
    if (await this.store.run('createWorkspace', { name: this.name() })) this.close();
  }
}

@Component({
  selector: 'sy-repo-dialog',
  template: `<div class="ov" (click)="close()">
    <div class="dlg" (click)="$event.stopPropagation()">
      <h2>Add repo</h2>
      <div class="bar">
        <span class="ps-seg" role="group" aria-label="What to add">
          <button [class.on]="mode() === 'add'" (click)="setMode('add')">Existing folder</button>
          <button [class.on]="mode() === 'new'" (click)="setMode('new')">New project</button>
        </span>
      </div>
      @if (mode() === 'add') {
        <div class="sub">Pick the folder of a project. If it is not a git repository yet, you can create one here.</div>
        <div class="bar">
          <input class="w sp" placeholder="Folder path" [value]="path()" (input)="onPath($event)" />
          <button class="out" (click)="browse()">Browse…</button>
        </div>
        <label class="k">Name (optional)</label><input class="w" [value]="name()" (input)="name.set(val($event))" />
        @if (pending(); as p) {
          <div class="rd-prep">
            @if (p.added) {
              <b
                >{{ p.added }} is already in this workspace, but it
                {{ p.kind === 'not_git' ? 'is not a git repository' : 'has no commits' }} yet.</b
              >
              <div class="mu">
                That is why tasks cannot start in it. Switchyard can
                {{ p.kind === 'not_git' ? 'create the repository' : 'make the first commit' }} now and fix the repo,
                without adding it twice.
              </div>
            } @else if (p.kind === 'not_git') {
              <b>This folder is not a git repository yet.</b>
              <div class="mu">
                Switchyard needs git so each task can work on its own branch. It can create the repository here, on a
                branch called main.
              </div>
            } @else {
              <b>This repository has no commits yet.</b>
              <div class="mu">
                A task branches from a commit, so there has to be a first one. Switchyard can make it now.
              </div>
            }
            @if (p.files > 0) {
              <label class="rd-chk"
                ><input type="checkbox" [checked]="includeFiles()" (change)="includeFiles.set(!includeFiles())" />
                <span
                  >Put the {{ p.files }} {{ p.files === 1 ? 'file or folder' : 'files and folders' }} already here in
                  the first commit
                  @if (!p.hasGitignore) {
                    <span class="mu">
                      (a starter .gitignore is added so node_modules, build output and .env stay out)</span
                    >
                  } @else {
                    <span class="mu"> (your .gitignore is respected)</span>
                  }
                </span></label
              >
            }
          </div>
        }
      } @else {
        <div class="sub">Creates a new folder with git set up and a first commit, then adds it.</div>
        <label class="k">Project name</label
        ><input class="w" placeholder="my-new-app" [value]="projectName()" (input)="projectName.set(val($event))" />
        <label class="k">Create it inside</label>
        <div class="bar">
          <input
            class="w sp"
            placeholder="Parent folder, for example C:\\Projects"
            [value]="parent()"
            (input)="parent.set(val($event))"
          />
          <button class="out" (click)="browseParent()">Browse…</button>
        </div>
        @if (target()) {
          <div class="mu mono" style="margin-top:6px">{{ target() }}</div>
        }
      }
      @if (error()) {
        <div class="err">{{ error() }}</div>
      }
      <div class="bar" style="margin-top:14px">
        <span class="sp"></span><button (click)="close()">Cancel</button>
        <button class="pri" [disabled]="busy() || !canGo()" (click)="save()">{{ goLabel() }}</button>
      </div>
    </div>
  </div>`,
})
export class RepoDialog {
  private store = inject(Store);
  mode = signal<'add' | 'new'>('add');
  path = signal('');
  name = signal('');
  error = signal('');
  busy = signal(false);
  /** Set when the chosen folder needs a repository or a first commit before it can be added. */
  pending = signal<FolderInfoDto | null>(null);
  includeFiles = signal(true);
  projectName = signal('');
  parent = signal('');
  readonly target = computed(() => {
    const p = this.parent().trim(),
      n = this.projectName().trim();
    return p && n ? p.replace(/[\\/]+$/, '') + (p.includes('\\') ? '\\' : '/') + n : '';
  });
  val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  close() {
    this.store.dialog.set(null);
  }
  setMode(m: 'add' | 'new') {
    this.mode.set(m);
    this.error.set('');
  }
  onPath(e: Event) {
    this.path.set(this.val(e));
    this.pending.set(null);
    this.error.set('');
  }
  async browse() {
    const r = await this.store.run('pickFolder', {});
    if (r) {
      this.path.set(r.path);
      this.pending.set(null);
      this.error.set('');
    }
  }
  async browseParent() {
    const r = await this.store.run('pickFolder', {});
    if (r) this.parent.set(r.path);
  }
  canGo() {
    return this.mode() === 'add' ? !!this.path().trim() : !!this.projectName().trim() && !!this.parent().trim();
  }
  goLabel() {
    if (this.busy()) return 'Working…';
    if (this.mode() === 'new') return 'Create project';
    const p = this.pending();
    if (!p) return 'Add';
    const act = p.kind === 'not_git' ? 'Create repository' : 'Make first commit';
    return p.added ? act : act + ' and add';
  }
  async save() {
    this.error.set('');
    this.busy.set(true);
    try {
      const ws = this.store.workspace()!.id;
      if (this.mode() === 'new') {
        await this.store.bridge.call('createProject', {
          workspaceId: ws,
          parent: this.parent().trim(),
          name: this.projectName().trim(),
        });
        this.close();
        return;
      }
      if (!this.pending()) {
        const info = await this.store.bridge.call('inspectFolder', {
          workspaceId: ws,
          path: this.path().trim(),
        });
        if (info.kind === 'missing') {
          this.error.set('That folder does not exist.');
          return;
        }
        if (info.kind === 'ready' && info.added) {
          this.error.set('That folder is already in this workspace as ' + info.added + '.');
          return;
        }
        if (info.kind !== 'ready') {
          this.includeFiles.set(info.files > 0);
          this.pending.set(info);
          return;
        }
      }
      const p = this.pending();
      await this.store.bridge.call('addRepo', {
        workspaceId: ws,
        path: this.path().trim(),
        name: this.name(),
        prepare: !!p,
        includeFiles: !!p && p.files > 0 && this.includeFiles(),
      });
      this.close();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}

@Component({
  selector: 'sy-new-task',
  template: `<div class="ov" (click)="close()">
    <div class="dlg nt" (click)="$event.stopPropagation()">
      <h2>New task</h2>
      <div class="sub">One worktree per repo you edit, all on the same branch, and one agent session.</div>

      <div class="nt-agents">
        <button type="button" class="nt-agent" [class.on]="agent() === 'copilot'" (click)="pickAgent('copilot')">
          <b>GitHub Copilot CLI</b><span>Uses your Copilot Enterprise login</span>
        </button>
        <button type="button" class="nt-agent" [class.on]="agent() === 'claude'" (click)="pickAgent('claude')">
          <b>Claude Code</b><span>Uses your Claude sign-in</span>
        </button>
      </div>

      <div class="nt-two">
        <div>
          <label class="k">Ticket id or short name</label
          ><input class="w" placeholder="TB-101" [value]="ticket()" (input)="ticket.set(val($event)); replan()" />
        </div>
        <div>
          <label class="k">Title (becomes the branch name)</label
          ><input
            class="w"
            placeholder="Add checkout page"
            [value]="title()"
            (input)="title.set(val($event)); replan()"
          />
        </div>
      </div>

      <label class="k">Repos</label>
      <div class="nt-repos">
        @for (r of store.workspace()?.repos ?? []; track r.id) {
          <div class="nt-repo" [class.off]="mode(r.id) === 'off'">
            <div class="nm">
              <b>{{ r.name }}</b>
              @if (mode(r.id) === 'edit') {
                <span class="mu">from</span>
                <select
                  class="nt-base"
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
                [class.on]="primary() === r.id"
                title="The agent starts in this repo"
                (click)="primary.set(r.id)"
              >
                {{ primary() === r.id ? '★ Starts here' : '☆ Start here' }}
              </button>
            }
            <div class="seg">
              <button
                type="button"
                [class.on]="mode(r.id) === 'off'"
                title="Not part of this task"
                (click)="setMode(r.id, 'off')"
              >
                Skip
              </button>
              <button
                type="button"
                [class.on]="mode(r.id) === 'edit'"
                title="Gets a worktree; the agent can change it"
                (click)="setMode(r.id, 'edit')"
              >
                Edit
              </button>
              <button
                type="button"
                [class.on]="mode(r.id) === 'read'"
                title="The agent can read it for context but not change it. No worktree or branch."
                (click)="setMode(r.id, 'read')"
              >
                Read only
              </button>
            </div>
          </div>
          @if (emptyOf(r.id); as e) {
            <div class="nt-empty">
              <b>{{ r.name }} has no commits yet</b>, so there is nothing for a task to branch from.
              <div class="bar" style="margin-top:6px">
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

      <label class="k">Extras</label>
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
            [class.on]="db()"
            role="switch"
            [attr.aria-checked]="db()"
            (click)="db.set(!db())"
          >
            <i></i>
          </button>
        </div>
        @if (db()) {
          <input
            class="w"
            style="margin-top:8px"
            placeholder="Data source name in WebStorm (optional)"
            [value]="dbHint()"
            (input)="dbHint.set(val($event))"
          />
          @if (!store.state()?.hooks?.ideMcpUrl) {
            <div class="err" style="margin-top:6px">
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
        <div class="err">{{ error() }}</div>
      }
      <div class="bar nt-foot">
        <span class="sp"></span><button (click)="close()">Cancel</button>
        <button
          class="pri"
          [disabled]="!ticket().trim() || !picked().length || busy() || hasEmpty()"
          (click)="create()"
        >
          Create and start {{ agent() === 'claude' ? 'Claude Code' : 'Copilot' }}
        </button>
      </div>
    </div>
  </div>`,
})
export class NewTaskDialog {
  readonly store = inject(Store);
  agent = signal<'copilot' | 'claude'>(NewTaskDialog.lastAgent());
  static lastAgent(): 'copilot' | 'claude' {
    try {
      return localStorage.getItem('switchyard.agent') === 'claude' ? 'claude' : 'copilot';
    } catch {
      return 'copilot';
    }
  }
  pickAgent(a: 'copilot' | 'claude') {
    this.agent.set(a);
    try {
      localStorage.setItem('switchyard.agent', a);
    } catch {
      /* storage can be unavailable */
    }
  }
  readonly bases = signal<Record<string, string>>({});
  readonly choices = signal<Record<string, string[]>>({});
  baseOf(id: string, def: string) {
    return this.bases()[id] ?? def;
  }
  choicesOf(id: string, def: string) {
    const c = this.choices()[id] ?? [];
    return c.includes(def) ? c : [def, ...c];
  }
  setBase(id: string, v: string) {
    this.bases.update((m) => ({ ...m, [id]: v }));
    void this.planNow(); // shows its own error
  }
  private async loadChoices(id: string) {
    if (this.choices()[id]) return;
    const r = await this.store.run('repoBranches', {
      workspaceId: this.store.workspace()!.id,
      repoId: id,
    });
    if (!r) return;
    this.choices.update((m) => ({ ...m, [id]: r.branches }));
    this.empties.update((m) => ({ ...m, [id]: r.empty ? { files: r.files ?? 0 } : null }));
  }
  /** Repos with no commits yet: a task has nothing to branch from until someone makes the first commit. */
  readonly empties = signal<Record<string, { files: number } | null>>({});
  readonly fixing = signal('');
  hasEmpty() {
    return this.picked().some((id) => this.emptyOf(id));
  }
  emptyOf(id: string) {
    return this.mode(id) === 'edit' ? (this.empties()[id] ?? null) : null;
  }
  async firstCommit(id: string, includeFiles: boolean) {
    this.fixing.set(id);
    this.error.set('');
    try {
      await this.store.bridge.call('makeFirstCommit', {
        workspaceId: this.store.workspace()!.id,
        repoId: id,
        includeFiles,
      });
      this.empties.update((m) => ({ ...m, [id]: null }));
      this.choices.update((m) => {
        const c = { ...m };
        delete c[id];
        return c;
      });
      this.bases.update((m) => {
        const c = { ...m };
        delete c[id];
        return c;
      });
      await this.loadChoices(id);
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
  close() {
    this.store.dialog.set(null);
  }
  toggle(id: string) {
    const p = this.picked();
    const next = p.includes(id) ? p.filter((x) => x !== id) : [...p, id];
    this.picked.set(next);
    this.readOnly.update((r) => r.filter((x) => !next.includes(x)));
    if (!next.includes(this.primary())) this.primary.set(next[0] ?? '');
  }
  async browseDesign() {
    const r = await this.store.run('pickFolder', {});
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
    // Both show their own errors.
    if (m === 'edit') void this.loadChoices(id);
    void this.planNow();
  }
  private payload() {
    return {
      workspaceId: this.store.workspace()!.id,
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
  replan() {
    this.dropPlan();
    if (this.canPlan()) this.planTimer = setTimeout(() => void this.planNow(), 300); // shows its own error
    else this.plan.set(null);
  }
  private async planNow() {
    const mine = this.dropPlan();
    if (!this.canPlan()) return this.plan.set(null);
    try {
      const plan = await this.store.bridge.call('planTask', this.payload());
      if (mine === this.planAsk) this.plan.set(plan);
    } catch (e) {
      if (mine !== this.planAsk) return; // so is an error about it
      this.plan.set(null);
      this.store.say((e as Error).message);
    }
  }
  async create() {
    this.busy.set(true);
    try {
      const r = await this.store.bridge.call('createTask', { ...this.payload(), start: true });
      const t = this.store.state()?.tasks.find((x) => x.id === r.taskId);
      this.close();
      if (t) this.store.open(t);
    } catch (e) {
      this.error.set((e as Error).message);
    }
    this.busy.set(false);
  }
}

@Component({
  selector: 'sy-settings-dialog',
  template: `<div class="ov" (click)="close()">
    <div class="dlg" (click)="$event.stopPropagation()">
      <h2>Settings</h2>
      <label class="k">Theme</label>
      <div class="themes" role="radiogroup" aria-label="Theme">
        @for (t of themes; track t.id) {
          <button
            class="theme-c"
            role="radio"
            [class.on]="store.theme() === t.id"
            [attr.aria-checked]="store.theme() === t.id"
            (click)="store.setTheme(t.id)"
          >
            <span class="theme-sw">
              @for (c of t.swatch; track $index) {
                <i [style.background]="c"></i>
              }
            </span>
            <b>{{ t.name }}</b><span class="mu">{{ t.tip }}</span>
          </button>
        }
      </div>
      <label class="k">Commands in chat</label>
      <div class="bar">
        <span class="ps-seg" role="group" aria-label="Command view">
          @for (v of toolViews; track v[0]) {
            <button [class.on]="store.toolView() === v[0]" (click)="store.setToolView(v[0])">{{ v[1] }}</button>
          }
        </span>
      </div>
      <div class="sub">{{ toolViewTip() }}</div>
      <label class="k">Copilot CLI command</label>
      <div class="bar">
        <input class="w sp" [value]="exe()" (input)="exe.set(val($event))" /><button class="out" (click)="saveExe()">
          Save
        </button>
      </div>
      <label class="k">Claude Code chat command (an ACP adapter)</label>
      <div class="bar">
        <input class="w sp" [value]="claudeAcp()" (input)="claudeAcp.set(val($event))" /><button
          class="out"
          (click)="saveClaude()"
        >
          Save
        </button>
      </div>
      <label class="k">Claude Code terminal command</label>
      <div class="bar"><input class="w sp" [value]="claudeExe()" (input)="claudeExe.set(val($event))" /></div>
      <div class="sub">
        Claude Code needs the adapter package (the default runs it with npx) and a signed-in <code>claude</code>. Hooks
        below only apply to Copilot.
      </div>
      <label class="k">WebStorm MCP server URL (for database access)</label>
      <div class="bar">
        <input
          class="w sp"
          placeholder="http://127.0.0.1:64342/stream"
          [value]="ideMcpUrl()"
          (input)="ideMcpUrl.set(val($event))"
        /><button class="out" (click)="saveMcp()">Save</button>
      </div>
      <div class="sub">
        In WebStorm: Settings | Tools | MCP Server, enable it, then use Copy HTTP Stream Config and paste the URL here.
        The agent can then use the IDE's database tools on tasks that ask for them. The server also offers terminal and
        file tools; turn those off under Exposed Tools if you only want the database ones.
      </div>
      <label class="k">Status hooks</label>
      <div class="sub">
        Hooks let Copilot tell Switchyard when it is working or waiting. Without them Switchyard watches the worktrees
        for changes, which is less precise. Nothing is written until you click Enable.
      </div>
      @if (hooks()?.disabledBySettings) {
        <div class="err">Copilot has hooks disabled in its settings (disableAllHooks), so these will not run.</div>
      }
      <div class="mu">
        Copilot config file: <code>{{ hooks()?.configFile }}</code>
      </div>
      @if (files().length) {
        @for (f of files(); track f.path) {
          <div class="mu" style="margin-top:8px">{{ f.path }}</div>
          <pre>{{ f.content }}</pre>
        }
      }
      <div class="bar" style="margin-top:10px">
        <button class="out" (click)="preview()">Show files</button><span class="sp"></span>
        @if (hooks()?.installed) {
          <button class="dng" (click)="toggle('hooksUninstall')">Uninstall hooks</button>
        } @else {
          <button class="pri" (click)="toggle('hooksInstall')">Enable status hooks</button>
        }
      </div>
      <div class="bar" style="margin-top:14px"><span class="sp"></span><button (click)="close()">Close</button></div>
    </div>
  </div>`,
})
export class SettingsDialog {
  readonly store = inject(Store);
  readonly toolViews = TOOL_VIEWS;
  readonly themes = THEMES;
  toolViewTip() {
    return TOOL_VIEWS.find((v) => v[0] === this.store.toolView())?.[2] ?? '';
  }
  claudeAcp = signal(this.store.state()?.hooks?.claudeAcp ?? '');
  claudeExe = signal(this.store.state()?.hooks?.claudeExe ?? 'claude');
  exe = signal(this.store.state()?.hooks?.copilotExe ?? 'copilot');
  files = signal<HookFileDto[]>([]);
  hooks() {
    return this.store.state()?.hooks;
  }
  val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  close() {
    this.store.dialog.set(null);
  }
  ideMcpUrl = signal(this.store.state()?.hooks?.ideMcpUrl ?? '');
  saveMcp() {
    this.store.tell('setSettings', { ideMcpUrl: this.ideMcpUrl() }, 'Saved.');
  }
  saveClaude() {
    this.store.tell('setSettings', { claudeAcp: this.claudeAcp(), claudeExe: this.claudeExe() }, 'Saved.');
  }
  saveExe() {
    this.store.tell('setSettings', { copilotExe: this.exe() }, 'Saved.');
  }
  async preview() {
    this.files.set((await this.store.run('hooksPreview', {})) ?? []);
  }
  async toggle(type: 'hooksInstall' | 'hooksUninstall') {
    await this.store.run(type, {}, type === 'hooksInstall' ? 'Hooks installed.' : 'Hooks removed.');
    const s = await this.store.run('getState', {});
    if (s) this.store.state.set(s);
  }
}

@Component({
  selector: 'sy-instructions-dialog',
  template: `<div class="ov" (click)="close()">
    <div class="dlg ins" (click)="$event.stopPropagation()">
      <h2>Repo instructions</h2>
      <div class="sub">
        Standing rules for each repo. The agent is told them at the start of every task that includes the repo, as a
        writable or a read-only one.
      </div>
      <div class="ins-body">
        <div class="ins-list">
          @for (r of repos(); track r.id) {
            <button [class.on]="current() === r.id" (click)="current.set(r.id)">
              {{ r.name }}
              @if (has(r.id)) {
                <i class="ins-dot"></i>
              }
            </button>
          }
        </div>
        <div class="ins-edit">
          @if (cur(); as r) {
            <label class="k" style="margin-top:0">{{ r.name }}</label>
            <textarea
              class="w"
              rows="10"
              [readOnly]="saving()"
              [value]="text(r.id)"
              (input)="set($event)"
              placeholder="One rule per line, for example:&#10;Use the Result pattern for errors, never throw.&#10;Controllers stay thin; logic goes in services.&#10;Every endpoint needs a test."
            ></textarea>
            <div class="mu" style="margin-top:6px">
              {{ text(r.id).length }} / 4000. Stored on this computer only, not added to the repo.
            </div>
          }
        </div>
      </div>
      <div class="mu" style="margin-top:10px">
        Agents start with these in their first message, so a task that is already running picks them up the next time
        its agent starts (use Restart agent).
      </div>
      @if (error().length) {
        <div class="err" role="alert">
          @for (line of error(); track $index) {
            <div>{{ line }}</div>
          }
        </div>
      }
      <div class="bar" style="margin-top:14px">
        <span class="sp"></span><button (click)="close()">Cancel</button>
        <button class="pri" [disabled]="saving() || !dirty()" (click)="save()">
          {{ saving() ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </div>
  </div>`,
})
export class InstructionsDialog {
  private store = inject(Store);
  readonly repos = () => this.store.workspace()?.repos ?? [];
  readonly current = signal<string | null>(this.store.instrRepo() ?? this.store.workspace()?.repos[0]?.id ?? null);
  readonly drafts = signal<Record<string, string>>({});
  cur() {
    return this.repos().find((r) => r.id === this.current()) ?? null;
  }
  text(id: string) {
    return this.drafts()[id] ?? this.repos().find((r) => r.id === id)?.instructions ?? '';
  }
  has(id: string) {
    return this.text(id).trim().length > 0;
  }
  set(e: Event) {
    const id = this.current();
    if (id) this.drafts.update((d) => ({ ...d, [id]: (e.target as HTMLTextAreaElement).value.slice(0, 4000) }));
  }
  readonly saving = signal(false);
  /** What went wrong with the last save, one line each. */
  readonly error = signal<string[]>([]);
  /** Text saved from this dialog, by repo. The plugin's own copy arrives separately and may lag, and a retry must not send these again. */
  private readonly saved = signal<Record<string, string>>({});
  private closed = false;
  constructor() {
    inject(DestroyRef).onDestroy(() => (this.closed = true));
  }
  private changed(id: string) {
    return (
      this.text(id).trim() !== (this.saved()[id] ?? this.repos().find((r) => r.id === id)?.instructions ?? '').trim()
    );
  }
  dirty() {
    return Object.keys(this.drafts()).some((id) => this.changed(id));
  }
  close() {
    this.store.dialog.set(null);
  }
  async save() {
    const ws = this.store.workspace();
    if (!ws || this.saving()) return;
    this.saving.set(true);
    this.error.set([]);
    const done: string[] = [],
      failed: string[] = [];
    for (const [id, text] of Object.entries(this.drafts()).filter(([id]) => this.changed(id))) {
      const name = this.repos().find((r) => r.id === id)?.name ?? id;
      try {
        await this.store.bridge.call('setRepoInstructions', { workspaceId: ws.id, repoId: id, text });
        this.saved.update((m) => ({ ...m, [id]: text }));
        done.push(name);
      } catch (e) {
        failed.push('Could not save ' + name + ': ' + (e as Error).message);
      }
    }
    this.saving.set(false);
    if (failed.length) {
      const lines = done.length ? ['Saved: ' + done.join(', ') + '.', ...failed] : failed;
      // Closed while saving: there is no dialog left to show it in.
      if (this.closed) this.store.say(lines.join(' '));
      else this.error.set(lines);
      return;
    }
    this.store.say('Instructions saved.');
    if (!this.closed) this.close();
  }
}
