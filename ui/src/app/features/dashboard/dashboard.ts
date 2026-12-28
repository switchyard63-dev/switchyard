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
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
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
