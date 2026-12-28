import { Component, computed, inject, input, signal } from '@angular/core';
import { TaskDto } from '../../../core/models/task';
import { contextPercent, reportedUsage } from '../../../core/models/usage';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { Clock } from '../../../core/state/clock';
import { Chart } from '../../../shared/chart/chart';
import { DurationPipe, ElapsedPipe, duration } from '../../../shared/format/duration';
import { MoneyPipe } from '../../../shared/format/money';
import { TokensPipe } from '../../../shared/format/tokens';
import { Choice, Segmented } from '../../../shared/ui/form/segmented';
import { contextParts } from './context-parts';
import { SessionMetric, overTime, timePerTurn, timeSpent, tokensPerTurn, toolFigures } from './session-figures';

const METRICS: Choice<SessionMetric>[] = [
  { id: 'context', label: 'Context' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'cost', label: 'Cost' },
];
const NO_READINGS: Record<SessionMetric, string> = {
  context: 'Not enough context readings yet. This agent may not report them.',
  tokens: 'Not enough token readings yet. Totals are recorded at the end of each turn.',
  cost: 'This agent has not reported a cost.',
};

/** The Stats tab: where the time, tokens and money of this agent session went. */
@Component({
  selector: 'sy-stats',
  imports: [Chart, DurationPipe, ElapsedPipe, MoneyPipe, Segmented, TokensPipe],
  templateUrl: './stats.html',
  styleUrl: './stats.css',
})
export class Stats {
  readonly task = input.required<TaskDto>();

  private readonly chats = inject(ChatStore);
  protected readonly now = inject(Clock).everySecond();
  protected readonly metrics = METRICS;
  protected readonly metric = signal<SessionMetric>('context');

  private readonly chat = computed(() => this.chats.of(this.task().id));
  private readonly items = computed(() => this.chat()?.items ?? []);
  protected readonly stats = computed(() => this.chat()?.stats ?? null);
  protected readonly usage = computed(() => reportedUsage(this.chat()?.usage));
  private readonly turns = computed(() => this.stats()?.turns ?? []);

  protected readonly turnCount = computed(() => this.turns().length + (this.stats()?.current ? 1 : 0));
  protected readonly time = computed(() => {
    const stats = this.stats();
    return stats ? timeSpent(stats, this.now()) : { working: 0, waiting: 0 };
  });
  protected readonly percent = computed(() => contextPercent(this.usage()));
  protected readonly parts = computed(() => contextParts(this.items(), this.usage()?.contextUsed));
  protected readonly tools = computed(() => toolFigures(this.items()));

  protected readonly history = computed(() => {
    const data = overTime(this.stats()?.samples ?? [], this.metric(), this.usage());
    if (!data) return null;
    const top = Math.max(data.limit ?? 0, ...data.rows.map((row) => row.values[0] ?? 0));
    const captions = [
      data.rows[0]?.name ?? '',
      data.format(top) + (data.limit ? ' (window)' : ''),
      data.rows.at(-1)?.name ?? '',
    ];
    return { data, captions, label: `${data.series[0]?.name} over time` };
  });
  protected readonly noHistory = computed(() => NO_READINGS[this.metric()]);

  protected readonly turnTokens = computed(() => tokensPerTurn(this.turns()));
  protected readonly turnTokensTitle = computed(() =>
    this.turnTokens()?.series.length === 1 ? 'Context added per turn' : 'Tokens per turn',
  );
  protected readonly turnTimes = computed(() => timePerTurn(this.turns()));
  protected readonly longest = computed(
    () => 'longest ' + duration(Math.max(0, ...this.turns().map((turn) => turn.endedAt - turn.startedAt))),
  );
  protected readonly firstTurn = computed(() => `turn ${this.turns().slice(-30)[0]?.n ?? 1}`);
  protected readonly lastTurn = computed(() => `turn ${this.turns().at(-1)?.n ?? 1}`);
}
