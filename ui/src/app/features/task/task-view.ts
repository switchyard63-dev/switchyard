import { Component, DestroyRef, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { Tab, TabContent, TabList, TabPanel, Tabs } from '@angular/aria/tabs';
import { Changes } from '../changes/changes';
import { Chat } from '../chat/chat';
import { Clock } from '../../core/state/clock';
import { Notifications } from '../../core/state/notifications';
import { DEFAULT_PANEL_WIDTH, Preferences } from '../../core/state/preferences';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Documents } from './documents';
import { Models } from './models';
import { ReplyOrder } from '../../core/backend/reply-order';
import { DurationPipe } from '../../shared/format/duration';
import { Stats } from './stats';
import { Subagents } from './subagents';
import { LayoutStore } from '../../core/state/layout-store';
import { Navigation } from '../../core/state/navigation';
import { AppStore } from '../../core/state/app-store';
import { Requests } from '../../core/state/requests';
import { ChatStore } from '../../core/state/chat-store';
import { Dialogs } from '../../core/state/dialogs';
import { TaskStatuses } from '../../core/state/task-statuses';
import { ChatItemDto } from '../../core/models/chat';
import { CommentDto, RepoChangesDto } from '../../core/models/changes';
import { FileProgressDto, TaskDto } from '../../core/models/task';

const SIDE_TABS = ['progress', 'changes', 'review', 'repos', 'docs', 'run', 'models', 'agents', 'stats'] as const;
type SideTab = (typeof SIDE_TABS)[number];

@Component({
  selector: 'sy-task',
  host: { style: 'display:flex;flex:1;min-width:0;min-height:0' },
  imports: [
    Changes,
    Chat,
    DialogShell,
    Documents,
    Models,
    Stats,
    Subagents,
    DurationPipe,
    Tab,
    TabContent,
    TabList,
    TabPanel,
    Tabs,
  ],
  template: ` <section class="agent" style="padding:0;gap:0;overflow:hidden">
      <div
        class="bar"
        [style.padding]="compact() ? '8px 12px' : '12px 28px 10px'"
        style="flex-wrap:wrap;border-bottom:1px solid var(--bd)"
      >
        <span [class]="'dot ' + statuses.dot(task())"></span>
        <h1 style="font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:100%">
          {{ task().ticket }} {{ task().title }}
        </h1>
        <span class="badge">{{ task().agentLabel }}</span>
        <span class="mu" style="white-space:nowrap">{{ statuses.label(task()) }} · via {{ via() }}</span>
        <span class="sp"></span>
        @if (task().status !== 'DONE') {
          @if (runRepo(); as rr) {
            @if (rr.running) {
              <button
                class="out"
                [title]="'Stop ' + rr.name + ' and close its terminal tab'"
                (click)="stopRun(rr.repoId)"
              >
                Stop run
              </button>
            } @else {
              <button
                class="out"
                [title]="
                  'Run ' +
                  rr.name +
                  ' in a terminal tab' +
                  (runUrl(rr.repoId) ? ' and open ' + runUrl(rr.repoId) + ' when it is up' : '')
                "
                (click)="run(rr.repoId)"
              >
                Run
              </button>
            }
          } @else {
            <button
              class="ghost"
              title="Set a command that starts your app, then run it from here"
              (click)="tab.set('run'); side.set(true)"
            >
              Set up run
            </button>
          }
          @if (task().inTerminal) {
            <button class="out" title="Close the terminal tab and continue in the chat" (click)="backToChat()">
              Back to chat
            </button>
          } @else {
            <button class="ghost" title="Run the agent in the IDE's Terminal instead" (click)="terminal()">
              Open in terminal
            </button>
          }
          <button class="out" (click)="design()">{{ designUrl() ? 'Open page' : 'Design Mode' }}</button>
          <button
            class="pri"
            title="Review the changes and push them for a merge request"
            (click)="navigation.goTo('reviews')"
          >
            Review and push
          </button>
          @if (compact()) {
            <button class="ghost" title="Toggle side panel" (click)="side.set(!side())">Panel</button>
          }
        }
      </div>
      @if (designUrl()) {
        <div class="bar" style="padding:8px 28px">
          <input
            #page
            style="flex:1"
            [value]="designUrl()"
            (input)="designUrl.set(page.value)"
            placeholder="Page URL"
          /><button class="ghost" title="Cancel" (click)="designUrl.set('')">Cancel</button>
        </div>
      }
      <sy-chat [task]="task()" />
    </section>

    @if (showSide()) {
      <aside class="rs" ngTabs [attr.aria-label]="'Details of ' + task().ticket" [style.width.px]="panelW()">
        <div
          class="rs-grip"
          title="Drag to resize the panel. Double-click to reset."
          (pointerdown)="gripDown($event)"
          (pointermove)="gripMove($event)"
          (pointerup)="gripUp($event)"
          (pointercancel)="gripUp($event)"
          (dblclick)="resetW()"
        ></div>
        <div class="rt">
          <div
            class="rt-l"
            ngTabList
            aria-label="Task details"
            [selectedTab]="tab()"
            (selectedTabChange)="show($event)"
          >
            <button ngTab value="progress">
              Progress
              @if (prog(); as p) {
                <span class="badge">{{ p.done }}/{{ p.total }}</span>
              }
            </button>
            <button ngTab value="changes">Changes</button>
            <button ngTab value="review">
              Review
              @if (unsent()) {
                <span class="badge">{{ unsent() }}</span>
              }
            </button>
            <button ngTab value="repos">Repos</button>
            <button ngTab value="docs">Documents</button>
            <button ngTab value="run">
              Run
              @if (runningCount()) {
                <span class="badge">{{ runningCount() }}</span>
              }
            </button>
            <button ngTab value="models">Models</button>
            <button ngTab value="agents">
              Agents
              @if (agentsRunning()) {
                <span class="badge">{{ agentsRunning() }}</span>
              }
            </button>
            <button ngTab value="stats">Stats</button>
          </div>
          <span class="sp"></span><button class="ghost" title="Refresh" aria-label="Refresh" (click)="load()">↻</button>
        </div>
        @for (t of sideTabs; track t) {
          <div class="rb2" ngTabPanel [value]="t">
            <ng-template ngTabContent>
              @if (tab() === 'run') {
                <div class="rn-top">
                  <b>Run</b><span class="sp"></span>
                  <button class="ghost" [disabled]="!runnable().length" (click)="runAll()">Start all</button>
                  <button class="ghost" [disabled]="!runningCount()" (click)="stopAll()">Stop all</button>
                </div>
                @for (r of task().repos; track r.repoId) {
                  <div class="rn" [class.merged]="r.merged">
                    <div class="rn-h">
                      <span [class]="'dot ' + (r.running ? 'WORKING' : 'IDLE')"></span><b>{{ r.name }}</b
                      ><span class="mu">{{
                        r.merged
                          ? 'merged'
                          : r.running
                            ? 'running' + (r.runUrl ? ' on ' + r.runUrl.replace('http://', '') : '')
                            : 'stopped'
                      }}</span
                      ><span class="sp"></span
                      ><button
                        class="ghost"
                        title="Show this task's worktree folder in your file manager"
                        (click)="openFolder(r.repoId, 'worktree')"
                      >
                        Open folder
                      </button>
                    </div>
                    @if (guessNote(r.repoId); as n) {
                      <div class="mu" style="font-size:11px">{{ n }}</div>
                    }
                    @if (!r.merged) {
                      <label class="rn-l" [for]="'rs-' + r.repoId"
                        >Set up once <span class="mu">runs the first time only, in this task's worktree</span></label
                      >
                      <textarea
                        #setupBox
                        class="rn-ta"
                        [id]="'rs-' + r.repoId"
                        [rows]="rows(r.repoId, 's')"
                        placeholder="One command per line, for example&#10;pnpm install"
                        [value]="draft(r.repoId, 's')"
                        (input)="setDraft(r.repoId, 's', setupBox.value)"
                      ></textarea>
                      <label class="rn-l" [for]="'rc-' + r.repoId"
                        >Run every time
                        <span class="mu">one command per line, in order; it stops if one fails</span></label
                      >
                      <textarea
                        #commandBox
                        class="rn-ta"
                        [id]="'rc-' + r.repoId"
                        [rows]="rows(r.repoId, 'c')"
                        placeholder="One command per line, for example&#10;pnpm build&#10;pnpm run dev"
                        [value]="draft(r.repoId, 'c')"
                        (input)="setDraft(r.repoId, 'c', commandBox.value)"
                      ></textarea>
                      <label class="rn-l" [for]="'ru-' + r.repoId"
                        >Browser address <span class="mu">optional, opened once the app answers</span></label
                      >
                      <input
                        #urlBox
                        [id]="'ru-' + r.repoId"
                        placeholder="for example http://localhost:4200"
                        [value]="draft(r.repoId, 'u') || (r.running ? (r.runUrl ?? '') : '')"
                        (input)="setDraft(r.repoId, 'u', urlBox.value)"
                      />
                      <div class="rn-b">
                        @if (r.running) {
                          <button class="out" (click)="restart(r.repoId)" title="Stop it and start it again">
                            Restart
                          </button>
                          <button class="out" (click)="stopRun(r.repoId)">Stop</button>
                        } @else {
                          <button
                            class="pri"
                            [disabled]="!draft(r.repoId, 'c').trim()"
                            (click)="run(r.repoId)"
                            title="Run the commands in a terminal tab in this task's worktree"
                          >
                            Start
                          </button>
                          @if (r.setupDone && draft(r.repoId, 's').trim()) {
                            <button
                              class="ghost"
                              (click)="run(r.repoId, true)"
                              title="Run the set up commands again, then start"
                            >
                              Set up again
                            </button>
                          }
                        }
                        <button
                          class="ghost"
                          [disabled]="!(r.runUrl || runUrl(r.repoId))"
                          (click)="openUrl(r.repoId)"
                          title="Open the browser address now"
                        >
                          Open in browser
                        </button>
                        <span class="sp"></span>
                        @if (dirty(r.repoId)) {
                          <button class="out" (click)="saveRun(r.repoId)">Save</button>
                        }
                      </div>
                    }
                  </div>
                }
                <div class="mo-note">
                  Everything runs in one terminal tab inside the task's worktree, so it uses this task's code. Set up
                  commands run only the first time; the run commands run every time, one after another. Start opens the
                  browser address once it answers, for up to two minutes. Closing the tab also stops it.
                </div>
              } @else if (tab() === 'docs') {
                <sy-documents [task]="task()" />
              } @else if (tab() === 'models') {
                <sy-models [task]="task()" />
              } @else if (tab() === 'agents') {
                <sy-subagents [task]="task()" />
              } @else if (tab() === 'stats') {
                <sy-stats [task]="task()" />
              } @else if (tab() === 'progress') {
                @if (prog(); as p) {
                  <div class="pg-top">
                    <b>{{
                      p.current >= 0
                        ? 'Step ' + (p.current + 1) + ' of ' + p.total
                        : p.done === p.total
                          ? 'All ' + p.total + ' steps done'
                          : p.total + ' steps'
                    }}</b>
                    <span class="mu">{{ p.done }} done</span>
                  </div>
                  <div class="pg-bar"><i [style.width.%]="p.pct"></i></div>
                  @if (p.eta !== null && p.done < p.total) {
                    <div class="pg-eta">
                      About {{ p.eta | duration }} left
                      <span class="mu"
                        >· rough, from the {{ p.sample }} finished {{ p.sample === 1 ? 'step' : 'steps' }}</span
                      >
                    </div>
                  } @else if (p.done < p.total && !p.file) {
                    <div class="mu pg-eta">Time estimate appears after the first step finishes.</div>
                  }
                  @if (p.waiting) {
                    <div class="mu">Paused while the agent waits for you.</div>
                  }
                  <div class="pg-list">
                    @for (s of p.steps; track $index) {
                      <div
                        class="pg-step"
                        [class.cur]="s.state === 'in_progress'"
                        [class.dn]="s.state === 'completed'"
                        [class.lnk]="!!s.path"
                        [attr.title]="s.path ? 'Open ' + s.path : null"
                        (click)="s.path && openStep(s)"
                      >
                        <span class="pg-dot">{{
                          s.state === 'completed' ? '✓' : s.state === 'in_progress' ? '●' : $index + 1
                        }}</span>
                        <span class="pg-tx">{{ s.text }}</span>
                        @if (s.ms !== null) {
                          <span class="mu pg-t">{{ s.ms | duration }}</span>
                        }
                      </div>
                    }
                  </div>
                  @if (p.file; as f) {
                    <div class="mu" style="margin-top:10px">
                      Read from {{ f.kind === 'tickets' ? 'the ticket files in' : 'the checklist in' }}
                      <code>{{ f.source }}</code>, because the agent has not sent a plan. Click a step to open it. It
                      updates as the files change.
                    </div>
                  } @else {
                    <div class="mu" style="margin-top:10px">
                      Follows the agent's own plan. Agents only show steps if they write one, so ask for a plan (for
                      example "work through SPEC.md step by step") if this stays empty.
                    </div>
                  }
                } @else {
                  <div class="empty">
                    No plan yet. When the agent writes a step-by-step plan, it shows here with progress and a time
                    estimate. Markdown tickets (files with a <code>Status:</code> line) or a checklist (<code
                      >- [ ]</code
                    >
                    lines) in the repo are picked up too.
                  </div>
                }
              } @else if (tab() === 'changes') {
                <sy-changes [changes]="changes()" [repoName]="repoNameFn" (open)="diff($event.repoId, $event.path)" />
                <div class="mu">
                  Click a file to open the IDE diff. Click a line number on the right side to comment.
                </div>
              } @else if (tab() === 'review') {
                @for (c of comments(); track c.id) {
                  <div class="cm">
                    <span class="mono mu">{{ repoName(c.repoId) }}/{{ c.filePath }}:{{ c.line }}</span
                    ><span>{{ c.text }}</span>
                    @if (c.sent) {
                      <span class="ok">sent</span>
                    } @else {
                      <button class="ghost" style="align-self:flex-start;padding:0" (click)="remove(c)">Remove</button>
                    }
                  </div>
                }
                @if (!comments().length) {
                  <div class="empty">No comments yet.</div>
                }
                <div style="margin-top:10px">
                  <button class="pri" [disabled]="!unsent()" (click)="send()">Send {{ unsent() }} to agent</button>
                  <div class="mu" style="margin-top:6px">
                    Sent as a chat message when the agent is ready, otherwise typed into the agent terminal.
                  </div>
                </div>
              } @else {
                @for (r of task().repos; track r.repoId) {
                  <section class="rc">
                    <header class="rc-h">
                      <b>{{ r.name }}</b>
                      @if (r.isPrimary) {
                        <span class="badge">primary</span>
                      }
                      <span class="sp"></span>
                      <button
                        class="ghost"
                        title="Show this task's worktree folder in your file manager"
                        (click)="openFolder(r.repoId, 'worktree')"
                      >
                        Open folder
                      </button>
                      <button
                        class="ghost"
                        title="Show the original repo folder in your file manager"
                        (click)="openFolder(r.repoId, 'repo')"
                      >
                        Repo
                      </button>
                      <button
                        class="ghost"
                        title="Standing instructions for this repo"
                        (click)="dialogs.openInstructions(r.repoId)"
                      >
                        {{ hasInstr(r.repoId) ? 'Instructions ●' : 'Instructions' }}
                      </button>
                    </header>
                    <div class="kv">
                      <span class="k">Base</span><span class="v">{{ r.baseBranch }}</span>
                    </div>
                    @if (r.merged) {
                      <div class="kv"><span class="k">Status</span><span class="v ok">merged</span></div>
                    } @else if (r.error) {
                      <div class="kv">
                        <span class="k">Status</span><span class="v bad">{{ r.error }}</span>
                      </div>
                    } @else {
                      <div class="kv">
                        <span class="k">Changes</span
                        ><span class="v"
                          >{{ r.changed }} {{ r.changed === 1 ? 'file' : 'files' }} · {{ r.ahead }} ahead{{
                            r.uncommitted ? ' · uncommitted' : ''
                          }}</span
                        >
                      </div>
                    }
                  </section>
                }
                @for (r of task().readOnlyRepos; track r.repoId) {
                  <section class="rc">
                    <header class="rc-h">
                      <b>{{ r.name }}</b> <span class="badge">read-only</span>
                    </header>
                    <div class="rc-n">
                      The agent can read this repo for context. It has no worktree and is never committed or merged.
                    </div>
                  </section>
                }
                <section class="rc">
                  <header class="rc-h">
                    <b>Design folder</b><span class="sp"></span>
                    <button class="out" (click)="setDesign()">
                      {{ task().designDir ? 'Change' : 'Attach folder' }}
                    </button>
                    @if (task().designDir) {
                      <button class="ghost" (click)="clearDesign()">Remove</button>
                    }
                  </header>
                  <div class="kv">
                    <span class="k">Folder</span><span class="v mono">{{ task().designDir || 'None attached' }}</span>
                  </div>
                  <div class="rc-n">
                    The agent is told about it when its session starts. Use Restart agent or New session to apply a
                    change.
                  </div>
                </section>
                @if (task().ideDatabase) {
                  <section class="rc">
                    <header class="rc-h"><b>Database</b> <span class="badge">WebStorm MCP</span></header>
                    @if (task().databaseHint) {
                      <div class="kv">
                        <span class="k">Data source</span><span class="v">{{ task().databaseHint }}</span>
                      </div>
                    }
                    <div class="rc-n">
                      The agent can inspect it with the IDE's database tools. Queries are read-only by instruction.
                    </div>
                  </section>
                }
                <section class="rc">
                  <header class="rc-h"><b>Task</b></header>
                  <div class="kv">
                    <span class="k">Branch</span><span class="v mono">{{ task().branch }}</span>
                  </div>
                  <div class="kv">
                    <span class="k">Port offset</span><span class="v">{{ task().portOffset }}</span>
                  </div>
                </section>
                @if (task().status !== 'DONE') {
                  <div class="rc-x">
                    <button class="dng out" [disabled]="discarding() === task().id" (click)="confirmDiscard.set(true)">
                      {{ discarding() === task().id ? 'Discarding…' : 'Discard task' }}
                    </button>
                  </div>
                }
              }
            </ng-template>
          </div>
        }
      </aside>
    }
    @if (confirmDiscard()) {
      <sy-dialog-shell #ask [heading]="discardHeading()" look="dlg ask" (closed)="confirmDiscard.set(false)">
        <div class="sub">Its unmerged work will be lost. This cannot be undone.</div>
        <div class="bar" style="margin-top:14px">
          <span class="sp"></span><button autofocus (click)="ask.close()">Cancel</button>
          <button class="dng out" (click)="discard(ask)">Discard</button>
        </div>
      </sy-dialog-shell>
    }`,
})
export class TaskView {
  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  /** For what is read again on every push. */
  private readonly refreshes = this.requests.repeating();
  private readonly chats = inject(ChatStore);
  protected readonly dialogs = inject(Dialogs);
  protected readonly statuses = inject(TaskStatuses);
  private readonly layout = inject(LayoutStore);
  protected readonly navigation = inject(Navigation);
  private readonly notifications = inject(Notifications);
  private readonly preferences = inject(Preferences);
  readonly task = input.required<TaskDto>();
  /** In a split pane the side panel starts closed and the header wraps. */
  readonly compact = input(false);
  readonly side = signal(false);
  showSide() {
    return this.compact() ? this.side() : this.layout.sidePanel();
  }
  private readonly taskId = computed(() => this.task().id);
  // Emptied when the Task changes, so one Task's data never stands in for another's while that loads.
  readonly changes = linkedSignal<string, RepoChangesDto[]>({ source: this.taskId, computation: () => [] });
  readonly comments = linkedSignal<string, CommentDto[]>({ source: this.taskId, computation: () => [] });
  private readonly order = new ReplyOrder();
  protected readonly sideTabs = SIDE_TABS;
  readonly tab = signal<SideTab>('changes');
  protected show(tab: string | undefined): void {
    const known = SIDE_TABS.find((t) => t === tab);
    if (known) this.tab.set(known);
  }
  /** Whether a step is being timed. The time left only shrinks while one is. */
  private readonly stepRunning = computed(() =>
    (this.chats.of(this.task().id)?.items ?? []).some(
      (i) => i.kind === 'plan' && i.entries.some((e) => e.status === 'in_progress' && e.startedAt),
    ),
  );
  private readonly now = inject(Clock).everySecond(this.stepRunning);
  readonly prog = computed(() => {
    const chat = this.chats.of(this.task().id);
    const plan = (chat?.items ?? []).find((i: ChatItemDto) => i.kind === 'plan');
    if (!plan || !plan.entries.length) {
      const f = this.fileProg();
      if (!f || !f.steps.length) return null;
      const fd = f.steps.filter((x) => x.status === 'completed').length;
      return {
        total: f.steps.length,
        done: fd,
        current: f.steps.findIndex((x) => x.status === 'in_progress'),
        pct: Math.round((fd / f.steps.length) * 100),
        eta: null as number | null,
        sample: 0,
        waiting: false,
        file: { source: f.source, kind: f.kind } as { source: string; kind: string } | null,
        steps: f.steps.map((x) => ({
          text: x.content,
          state: x.status,
          ms: null as number | null,
          path: x.path,
          line: x.line,
        })),
      };
    }
    const now = this.now();
    const e = plan.entries;
    const done = e.filter((x) => x.status === 'completed').length;
    const cur = e.findIndex((x) => x.status === 'in_progress');
    // Finished-step durations. Under 2s means the plan was replayed from history, not worked live, so it is ignored.
    const ds = e
      .filter((x) => x.status === 'completed' && x.startedAt && x.doneAt && x.doneAt - x.startedAt >= 2000)
      .map((x) => x.doneAt! - x.startedAt!)
      .slice(-5);
    const avg = ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : 0;
    let eta: number | null = null;
    if (avg > 0) {
      const notStarted = e.filter((x) => x.status !== 'completed' && x.status !== 'in_progress').length;
      const running = cur >= 0 ? Math.max(avg * 0.15, avg - (now - (e[cur].startedAt ?? now))) : 0;
      eta = notStarted * avg + running;
    }
    return {
      total: e.length,
      done,
      current: cur,
      pct: Math.round((done / e.length) * 100),
      eta,
      sample: ds.length,
      waiting: chat?.state === 'WAITING',
      file: null as { source: string; kind: string } | null,
      steps: e.map((x) => ({
        path: '',
        line: 0,
        text: x.content,
        state: x.status,
        ms:
          x.status === 'completed' && x.startedAt && x.doneAt
            ? x.doneAt - x.startedAt
            : x.status === 'in_progress' && x.startedAt
              ? now - x.startedAt
              : null,
      })),
    };
  });
  readonly designUrl = signal('');
  /** Whether the discard confirmation is open. This view is reused when another Task is selected, and that must close it. */
  readonly confirmDiscard = linkedSignal({ source: this.taskId, computation: () => false });
  readonly discardHeading = computed(() => 'Discard ' + (this.task().ticket + ' ' + this.task().title).trim() + '?');
  /** The Task being discarded, from the confirmation until the plugin answers. */
  readonly discarding = signal<string | null>(null);

  /** The plan read from ticket files or a spec in the worktree; only used while the agent has sent no plan. */
  readonly fileProg = linkedSignal<string, FileProgressDto | null>({ source: this.taskId, computation: () => null });
  private fpTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly planKey = computed(() => {
    const c = this.chats.of(this.task().id);
    return (
      this.task().id +
      ':' +
      (c?.state ?? '') +
      ':' +
      (c?.items.length ?? 0) +
      ':' +
      (c?.items.some((i) => i.kind === 'plan' && i.entries.length) ? 1 : 0)
    );
  });
  private async loadFileProg() {
    const id = this.task().id;
    if ((this.chats.of(id)?.items ?? []).some((i) => i.kind === 'plan' && i.entries.length)) {
      this.fileProg.set(null);
      return;
    }
    const isNewest = this.order.ask('progress ' + id);
    const r = await this.refreshes.run('fileProgress', { taskId: id });
    if (this.task().id === id && isNewest()) this.fileProg.set(r ?? null);
  }
  openStep(s: { path: string; line: number }) {
    this.requests.tell('openFile', { taskId: this.task().id, path: s.path, line: s.line || 1 });
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.fpTimer));
    effect(() => {
      this.planKey();
      this.tab();
      clearTimeout(this.fpTimer);
      this.fpTimer = setTimeout(() => void this.loadFileProg(), 350); // shows its own error
    });
    effect(() => {
      const r = this.layout.sideTabRequest();
      if (r && r.taskId === this.task().id) {
        this.tab.set(r.tab);
        this.layout.sideTabDone();
      }
    });
    effect(() => {
      if (this.tab() === 'run') for (const r of this.task().repos) if (!r.merged) void this.prefill(r.repoId); // shows its own error
    });
    effect(() => {
      this.task(); // reload whenever the live state changes
      void this.load(); // shows its own errors
    });
  }
  agentsRunning() {
    return (this.chats.of(this.task().id)?.items ?? []).filter(
      (i) => i.kind === 'tool' && i.subagent && i.status !== 'completed' && i.status !== 'failed',
    ).length;
  }
  unsent() {
    return this.comments().filter((c) => !c.sent).length;
  }
  readonly panelW = signal(this.preferences.panelWidth());
  private drag: { x: number; w: number } | null = null;
  setW(w: number) {
    const max = Math.max(320, Math.min(1000, window.innerWidth - 420));
    const v = Math.round(Math.max(300, Math.min(max, w)));
    this.panelW.set(v);
  }
  resetW() {
    this.setW(DEFAULT_PANEL_WIDTH);
    this.preferences.setPanelWidth(this.panelW());
  }
  gripDown(e: PointerEvent) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    this.drag = { x: e.clientX, w: this.panelW() };
    e.preventDefault();
  }
  gripMove(e: PointerEvent) {
    if (this.drag) this.setW(this.drag.w + (this.drag.x - e.clientX));
  }
  gripUp(e: PointerEvent) {
    if (this.drag) this.preferences.setPanelWidth(this.panelW());
    this.drag = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  }
  private readonly runDrafts = signal<Record<string, string>>({});
  private repoCfg(id: string) {
    return this.app.workspace()?.repos.find((r) => r.id === id);
  }
  cmd(id: string) {
    return this.repoCfg(id)?.runCommand?.trim() ?? '';
  }
  runUrl(id: string) {
    return this.repoCfg(id)?.runUrl?.trim() ?? '';
  }
  setup(id: string) {
    return this.repoCfg(id)?.setupCommand?.trim() ?? '';
  }
  draft(id: string, k: 'c' | 'u' | 's') {
    return this.runDrafts()[id + k] ?? (k === 'c' ? this.cmd(id) : k === 's' ? this.setup(id) : this.runUrl(id));
  }
  /** Both boxes start three lines tall so the hint is readable, and grow with the commands (plus a spare line to type on). */
  rows(id: string, k: 'c' | 's') {
    return Math.max(3, Math.min(10, this.draft(id, k).split('\n').length + 1));
  }
  setDraft(id: string, k: 'c' | 'u' | 's', v: string) {
    this.runDrafts.update((d) => ({ ...d, [id + k]: v }));
  }
  async saveRun(id: string) {
    const ws = this.app.workspace();
    if (!ws) return;
    const r = await this.requests.run(
      'setRepoRun',
      {
        workspaceId: ws.id,
        repoId: id,
        command: this.draft(id, 'c'),
        setup: this.draft(id, 's'),
        url: this.draft(id, 'u'),
      },
      'Run settings saved.',
    );
    if (r)
      this.runDrafts.update((d) => {
        const n = { ...d };
        delete n[id + 'c'];
        delete n[id + 'u'];
        delete n[id + 's'];
        return n;
      });
  }
  /** The repo the header Run button acts on: the primary one if it has a command, otherwise the first that does. */
  runRepo() {
    const rs = this.task().repos.filter((r) => !r.merged && this.draft(r.repoId, 'c').trim());
    return rs.find((r) => r.isPrimary) ?? rs[0] ?? null;
  }
  runnable() {
    return this.task().repos.filter((r) => !r.merged && !r.running && this.draft(r.repoId, 'c').trim());
  }
  runningCount() {
    return this.task().repos.filter((r) => r.running).length;
  }
  dirty(id: string) {
    return (
      this.draft(id, 'c').trim() !== this.cmd(id) ||
      this.draft(id, 'u').trim() !== this.runUrl(id) ||
      this.draft(id, 's').trim() !== this.setup(id)
    );
  }
  runAll() {
    for (const r of this.runnable()) void this.run(r.repoId); // each shows its own error
  }
  stopAll() {
    this.task()
      .repos.filter((r) => r.running)
      .forEach((r) => this.stopRun(r.repoId));
  }
  private readonly guesses = signal<Record<string, string>>({});
  private readonly asked = new Set<string>();
  guessNote(id: string) {
    return this.guesses()[id] ?? '';
  }
  /** Fills an empty command and address from what the project's own files suggest. It can be started straight away; Start saves it first. */
  private async prefill(id: string) {
    const key = this.task().id + '/' + id;
    if (this.asked.has(key) || this.cmd(id)) return;
    this.asked.add(key);
    const g = await this.requests.run('detectRun', {
      taskId: this.task().id,
      repoId: id,
    });
    if (!g || this.cmd(id) || this.runDrafts()[id + 'c'] !== undefined) return;
    this.runDrafts.update((d) => ({ ...d, [id + 'c']: g.command, [id + 'u']: g.url }));
    this.guesses.update((x) => ({
      ...x,
      [id]: 'Filled in from ' + g.source + '. Edit it if needed, then press Start.',
    }));
  }
  openFolder(id: string, which: 'worktree' | 'repo') {
    this.requests.tell('openFolder', { taskId: this.task().id, repoId: id, which });
  }
  restart(id: string) {
    this.requests.tell('restartRun', { taskId: this.task().id, repoId: id });
  }
  openUrl(id: string) {
    this.requests.tell('openRunUrl', { taskId: this.task().id, repoId: id });
  }
  async run(id: string, redoSetup = false) {
    const taskId = this.task().id;
    if (this.dirty(id)) await this.saveRun(id);
    await this.requests.run('runRepo', { taskId, repoId: id, redoSetup });
  }
  stopRun(id: string) {
    this.requests.tell('stopRun', { taskId: this.task().id, repoId: id });
  }
  hasInstr(id: string) {
    return !!this.app
      .workspace()
      ?.repos.find((r) => r.id === id)
      ?.instructions?.trim();
  }
  readonly repoNameFn = (id: string) => this.repoName(id);
  repoName(id: string) {
    return this.task().repos.find((r) => r.repoId === id)?.name ?? id;
  }
  async load() {
    const id = this.task().id;
    const newestChanges = this.order.ask('changes ' + id);
    const changes = await this.refreshes.run('getChanges', { taskId: id });
    if (this.task().id !== id) return;
    if (newestChanges()) this.changes.set(changes ?? []);
    const newestComments = this.order.ask('comments ' + id);
    const comments = await this.refreshes.run('getComments', { taskId: id });
    if (this.task().id === id && newestComments()) this.comments.set(comments ?? []);
  }
  via() {
    return { CHAT: 'chat', HOOKS: 'hooks', POLLING: 'polling' }[this.task().source];
  }
  async setDesign() {
    const taskId = this.task().id;
    const r = await this.requests.run('pickFolder', {});
    if (r)
      await this.requests.run(
        'setDesignDir',
        { taskId, path: r.path },
        'Design folder attached. Restart the agent to apply it.',
      );
  }
  clearDesign() {
    this.requests.tell('setDesignDir', { taskId: this.task().id, path: '' }, 'Design folder removed.');
  }
  backToChat() {
    this.requests.tell('chatOpen', { taskId: this.task().id, fresh: false });
  }
  terminal() {
    this.requests.tell('openTask', { taskId: this.task().id, mode: 'auto' });
  }
  diff(repoId: string, path: string) {
    this.requests.tell('openDiff', { taskId: this.task().id, repoId, path });
  }
  async remove(c: CommentDto) {
    await this.requests.run('removeComment', { id: c.id });
    await this.load();
  }
  async send() {
    const r = await this.requests.run('sendReview', { taskId: this.task().id });
    if (r)
      this.notifications.info(
        r.via === 'chat'
          ? 'Sent to the agent in the chat.'
          : 'Typed into the agent terminal. Press Enter there to send.',
      );
    await this.load();
  }
  design() {
    if (!this.designUrl()) return this.designUrl.set('http://localhost:4200');
    this.requests.tell('designOpen', { taskId: this.task().id, url: this.designUrl() });
    this.designUrl.set('');
  }
  async discard(ask: DialogShell) {
    if (!this.confirmDiscard()) return; // a second press before the dialog is gone
    const taskId = this.task().id;
    const showBoard = this.navigation.boardFromHere();
    ask.close();
    this.confirmDiscard.set(false);
    this.discarding.set(taskId);
    const r = await this.requests.run('discardTask', { taskId });
    this.discarding.update((id) => (id === taskId ? null : id));
    // undefined means it failed: run() has shown the error, and the Task is still there.
    if (r !== undefined) showBoard();
  }
}
