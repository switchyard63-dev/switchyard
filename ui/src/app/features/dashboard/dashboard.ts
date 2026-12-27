import { Component, DestroyRef, computed, inject } from '@angular/core';
import { Clock } from '../../core/state/clock';
import { MoneyPipe } from '../../shared/format/money';
import { RelativeTimePipe } from '../../shared/format/relative-time';
import { StatusColourPipe } from '../../shared/format/status-colour';
import { TokensPipe } from '../../shared/format/tokens';
import { Navigation } from '../../core/state/navigation';
import { Requests } from '../../core/state/requests';
import { AppStore } from '../../core/state/app-store';
import { ChatStore } from '../../core/state/chat-store';
import { UsageStore } from '../../core/state/usage-store';
import { TaskStatuses } from '../../core/state/task-statuses';
import { ChatDto, ChatItemDto } from '../../core/models/chat';
import { TaskDto } from '../../core/models/task';

/** A live overview of every Task that is not finished: what each agent is doing right now, and how far along it is. */
@Component({
  selector: 'sy-dashboard',
  imports: [MoneyPipe, RelativeTimePipe, StatusColourPipe, TokensPipe],
  template: `
    <div class="page">
      <div class="pg wide">
        <div class="pgh">
          <h1>Dashboard · {{ app.workspace()?.name ?? 'Project' }}</h1>
          <span class="chip">{{ cards().length }} ongoing</span>
        </div>

        <div class="ps-tiles" style="grid-template-columns:repeat(5,1fr)">
          <div>
            <b>{{ count('WORKING') }}</b><span>working now</span>
          </div>
          <div>
            <b [class.hot]="asking() > 0">{{ asking() }}</b><span>need an answer or permission</span>
          </div>
          <div>
            <b>{{ ready() }}</b><span>ready for your next message</span>
          </div>
          <div>
            <b>{{ changedFiles() }}</b><span>changed files across {{ repoCount() }} repos</span>
          </div>
          <div>
            <b>{{ tokens() ? (tokens() | tokens) : '–' }}</b><span
              >tokens in these tasks{{ cost() ? ' · ' + (cost() | money) : '' }}</span
            >
          </div>
        </div>

        <div class="db-grid">
          @for (c of cards(); track c.t.id) {
            <article class="db-card" [class.need]="c.ask" (click)="navigation.openTask(c.t.id)">
              <header>
                <i
                  class="ps-dot"
                  [class.pulse]="c.t.status === 'WORKING'"
                  [style.background]="statuses.dot(c.t) | statusColour"
                ></i>
                <b>{{ c.t.ticket }}</b><span class="tt">{{ c.t.title }}</span>
                <span class="chip">{{ statuses.label(c.t) }}</span>
              </header>
              <div class="db-sub">
                <span>{{ c.t.agentLabel.replace(' CLI', '') }}</span>
                @if (c.model) {
                  <span>· {{ c.model }}</span>
                }
                <span>· started {{ c.t.createdAt | relativeTime: now() }}</span>
              </div>

              <div class="db-now" [class.quiet]="!c.live">
                @if (c.live) {
                  <span class="spin"></span><span class="nw">{{ c.live }}</span>
                } @else if (c.ask) {
                  <span class="nw">Needs your answer or permission</span>
                } @else if (c.t.status === 'WAITING') {
                  <span class="nw mu">Agent has replied. Send the next message when you are ready.</span>
                } @else {
                  <span class="nw mu">{{ c.chat ? 'Idle' : 'Open the task to start its agent' }}</span>
                }
              </div>

              @if (c.say) {
                <p class="db-say">{{ c.say }}</p>
              }

              @if (c.plan.total) {
                <div class="db-plan">
                  <i><b [style.width.%]="(c.plan.done / c.plan.total) * 100"></b></i
                  ><span>{{ c.plan.done }}/{{ c.plan.total }} steps</span>
                </div>
              }

              @if (c.recent.length) {
                <ul class="db-recent">
                  @for (r of c.recent; track r.id) {
                    <li><i [class]="'ts ' + r.status"></i>{{ r.title || r.toolKind }}</li>
                  }
                </ul>
              }

              <div class="db-stats">
                <span
                  ><b>{{ c.turns }}</b> {{ c.turns === 1 ? 'turn' : 'turns' }}</span
                >
                <span
                  ><b>{{ c.tokens ? (c.tokens | tokens) : '–' }}</b> tokens</span
                >
                <span
                  ><b>{{ c.cost != null ? (c.cost | money) : '–' }}</b> cost</span
                >
                @if (c.ctx !== null) {
                  <span title="Context window used"
                    ><b>{{ c.ctx }}%</b> context</span
                  >
                }
              </div>

              <div class="db-repos">
                @for (r of c.t.repos; track r.repoId) {
                  <span
                    class="rp"
                    [class.dirty]="r.changed > 0 || r.uncommitted"
                    [title]="r.error ?? r.name + ': ' + r.changed + ' changed, ' + r.ahead + ' ahead'"
                    >{{ r.name }}<em>{{ r.error ? '!' : r.changed ? r.changed : '✓' }}</em></span
                  >
                }
              </div>
            </article>
          } @empty {
            <div class="mu" style="padding:40px 0">No ongoing tasks. Start one from the board.</div>
          }
        </div>
      </div>
    </div>
  `,
})
export class Dashboard {
  protected readonly app = inject(AppStore);
  private readonly chats = inject(ChatStore);
  private readonly usageStore = inject(UsageStore);
  protected readonly statuses = inject(TaskStatuses);
  protected readonly navigation = inject(Navigation);
  readonly now = inject(Clock).forAges(() => this.active().length > 0);

  constructor() {
    const requests = inject(Requests).repeating();
    const load = () => {
      for (const t of this.active()) void this.chats.load(t.id, requests); // shows its own error
    };
    load();
    const t = setInterval(load, 5000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  private readonly active = computed(() => this.app.tasks().filter((x) => x.status !== 'DONE'));

  readonly cards = computed(() => {
    const chats = this.chats.chats(),
      usage = this.usageStore.byTask();
    const rank: Record<string, number> = { WAITING: 1, WORKING: 2, ERROR: 3 };
    return this.active()
      .map((t) => this.card(t, chats[t.id], usage[t.id]))
      .sort((a, b) => this.order(a, rank) - this.order(b, rank) || b.t.createdAt - a.t.createdAt);
  });

  private order(c: { ask: boolean; t: TaskDto }, rank: Record<string, number>) {
    return c.ask ? 0 : (rank[c.t.status] ?? 4);
  }

  private card(
    t: TaskDto,
    chat: ChatDto | undefined,
    past: { totalTokens?: number; cost?: number; turns?: number; model?: string } | undefined,
  ) {
    const items = chat?.items ?? [];
    const tools = items.filter((i) => i.kind === 'tool' && !i.subagent);
    const running = [...tools].reverse().find((i) => i.status === 'in_progress' || i.status === 'pending');
    const lastSay = [...items].reverse().find((i) => i.kind === 'agent' && i.text.trim());
    const plan = [...items].reverse().find((i) => i.kind === 'plan');
    const u = chat?.usage;
    const live =
      chat?.state === 'WORKING'
        ? running
          ? running.title || running.toolKind
          : 'Thinking…'
        : chat?.state === 'STARTING'
          ? 'Starting the agent…'
          : '';
    return {
      t,
      chat,
      live,
      ask: chat ? chat.state === 'WAITING' : t.status === 'WAITING',
      model: u?.model ?? past?.model ?? '',
      say: lastSay ? this.plain(lastSay.text) : '',
      plan: {
        done: plan?.entries.filter((e) => e.status === 'completed').length ?? 0,
        total: plan?.entries.length ?? 0,
      },
      recent: tools
        .filter((i) => i !== running)
        .slice(-3)
        .reverse() as ChatItemDto[],
      turns: chat?.stats?.turns.length ?? past?.turns ?? 0,
      tokens: u?.totalTokens ?? past?.totalTokens ?? 0,
      cost: u?.cost ?? past?.cost ?? null,
      ctx: u?.contextUsed && u.contextSize ? Math.round((u.contextUsed / u.contextSize) * 100) : null,
    };
  }

  private plain(md: string) {
    const s = md
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[`*_#>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return s.length > 230 ? s.slice(0, 227) + '…' : s;
  }

  count(s: string) {
    return this.cards().filter((c) => c.t.status === s).length;
  }
  readonly asking = computed(() => this.cards().filter((c) => c.ask).length);
  readonly ready = computed(() => this.cards().filter((c) => !c.ask && c.t.status === 'WAITING').length);
  readonly changedFiles = computed(() =>
    this.cards().reduce((a, c) => a + c.t.repos.reduce((b, r) => b + r.changed, 0), 0),
  );
  readonly repoCount = computed(() => new Set(this.cards().flatMap((c) => c.t.repos.map((r) => r.repoId))).size);
  readonly tokens = computed(() => this.cards().reduce((a, c) => a + c.tokens, 0));
  readonly cost = computed(() => this.cards().reduce((a, c) => a + (c.cost ?? 0), 0));
}
