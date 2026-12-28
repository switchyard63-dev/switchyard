import { Component, DestroyRef, computed, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { ChatStore } from '../../core/state/chat/chat-store';
import { Clock } from '../../core/state/clock';
import { UsageStore } from '../../core/state/usage-store';
import { MoneyPipe } from '../../shared/format/money';
import { TokensPipe } from '../../shared/format/tokens';
import { byUrgency, cardFacts } from './card-facts';
import { TaskCard } from './task-card';
import { Page } from '../../shared/ui/page';
import { Chip } from '../../shared/ui/status/chip';

/** A live overview of every Task that is not finished: what each agent is doing right now, and how far along it is. */
@Component({
  selector: 'sy-dashboard',
  imports: [Chip, MoneyPipe, Page, TaskCard, TokensPipe],
  template: `
    @let t = totals();
    <sy-page wide heading="Dashboard · {{ app.workspace()?.name ?? 'Project' }}">
      <sy-chip>{{ cards().length }} ongoing</sy-chip>

      <ul class="tiles" aria-label="Totals">
        <li>
          <b>{{ t.working }}</b>&ngsp;<span>working now</span>
        </li>
        <li>
          <b [class.hot]="t.asking > 0">{{ t.asking }}</b>&ngsp;<span>need an answer or permission</span>
        </li>
        <li>
          <b>{{ t.ready }}</b>&ngsp;<span>ready for your next message</span>
        </li>
        <li>
          <b>{{ t.changed }}</b>&ngsp;<span>changed files across {{ t.repos }} repos</span>
        </li>
        <li>
          <b>{{ t.tokens ? (t.tokens | tokens) : '–' }}</b>&ngsp;<span
            >tokens in these tasks{{ t.cost ? ' · ' + (t.cost | money) : '' }}</span
          >
        </li>
      </ul>

      @if (cards().length) {
        <ul class="grid" aria-label="Ongoing tasks">
          @for (c of cards(); track c.task.id) {
            <li><sy-task-card [facts]="c" [now]="now()" /></li>
          }
        </ul>
      } @else {
        <div class="mu none">No ongoing tasks. Start one from the board.</div>
      }
    </sy-page>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      min-width: 0;
      min-height: 0;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 10px;
      margin: 6px 0 18px;
    }
    .tiles li {
      border: 1px solid var(--bd);
      border-radius: 10px;
      padding: 12px 14px;
      background: var(--card);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .tiles b {
      font-size: 22px;
      font-weight: 600;
    }
    .tiles .hot {
      color: var(--attention);
    }
    .tiles span {
      font-size: 11.5px;
      color: var(--mfg);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
      gap: 14px;
      margin-top: 6px;
    }
    .grid li {
      display: grid;
      min-width: 0;
    }
    .none {
      padding: 40px 0;
    }
  `,
})
export class Dashboard {
  protected readonly app = inject(AppStore);
  private readonly chats = inject(ChatStore);
  private readonly usageStore = inject(UsageStore);
  protected readonly now = inject(Clock).forAges(() => this.active().length > 0);

  private readonly active = computed(() => this.app.tasks().filter((t) => t.status !== 'DONE'));
  protected readonly cards = computed(() =>
    this.active()
      .map((t) => cardFacts(t, this.chats.of(t.id), this.usageStore.byTask()[t.id]))
      .sort(byUrgency),
  );
  protected readonly totals = computed(() => {
    const cards = this.cards();
    const repos = cards.flatMap((c) => c.task.repos);
    const count = (is: (c: (typeof cards)[number]) => boolean) => cards.filter(is).length;
    return {
      working: count((c) => c.task.status === 'WORKING'),
      asking: count((c) => c.asks),
      ready: count((c) => !c.asks && c.task.status === 'WAITING'),
      changed: repos.reduce((sum, r) => sum + r.changed, 0),
      repos: new Set(repos.map((r) => r.repoId)).size,
      tokens: cards.reduce((sum, c) => sum + c.tokens, 0),
      cost: cards.reduce((sum, c) => sum + (c.cost ?? 0), 0),
    };
  });

  constructor() {
    // Once for each Task: from then on the plugin pushes what changes. A Task can also come later, by a push or with another Workspace.
    const asked = new Set<string>();
    const load = () => {
      for (const { id } of this.active())
        if (!asked.has(id)) {
          asked.add(id);
          void this.chats.want(id); // shows its own error
        }
    };
    load();
    inject(DestroyRef).onDestroy(this.app.onReceive(load));
  }
}
