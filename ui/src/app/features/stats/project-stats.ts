import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { Clock } from '../../core/state/clock';
import { Segmented } from '../../shared/ui/segmented';
import { DurationPipe, ElapsedPipe, duration } from '../../shared/format/duration';
import { MoneyPipe, money } from '../../shared/format/money';
import { StatusColourPipe, statusColour } from '../../shared/format/status-colour';
import { TokensPipe, tokens } from '../../shared/format/tokens';
import { Navigation } from '../../core/state/navigation';
import { Requests } from '../../core/state/requests';
import { AppStore } from '../../core/state/app-store';
import { UsageStore } from '../../core/state/usage-store';
import { TaskDto } from '../../core/models/task';
import { TaskUsageDto } from '../../core/models/usage';

const W = 600,
  H = 110;

@Component({
  selector: 'sy-project-stats',
  imports: [Segmented, DurationPipe, ElapsedPipe, MoneyPipe, StatusColourPipe, TokensPipe],
  template: `
    <div class="page">
      <div class="pg">
        <div class="pgh">
          <h1>Stats · {{ app.workspace()?.name ?? 'Project' }}</h1>
          <span class="chip">{{ tasks().length }} {{ tasks().length === 1 ? 'task' : 'tasks' }}</span>
        </div>

        <div class="ps-tiles">
          <div>
            <b>{{ tasks().length }}</b><span>tasks · {{ doneCount() }} done · {{ activeCount() }} active</span>
          </div>
          <div>
            <b>{{ sum('workingMs') | duration }}</b><span>agent working time</span>
          </div>
          <div>
            <b>{{ sum('totalTokens') ? (sum('totalTokens') | tokens) : '–' }}</b><span
              >tokens{{
                sum('totalTokens')
                  ? ' · ' + (sum('inputTokens') | tokens) + ' in, ' + (sum('outputTokens') | tokens) + ' out'
                  : ' (none reported)'
              }}</span
            >
          </div>
          <div>
            <b>{{ anyCost() ? (sum('cost') | money) : '–' }}</b><span
              >cost{{ anyCost() ? '' : ' (none reported)' }}</span
            >
          </div>
          <div>
            <b>{{ avgCycle() ? (avgCycle()! | duration) : '–' }}</b><span>average time from start to done</span>
          </div>
          <div>
            <b>{{ sum('turns') }}</b><span
              >turns · {{ sum('toolCalls') }} tool calls · {{ sum('subagents') }} sub-agents</span
            >
          </div>
        </div>

        <div class="ps-grid">
          <section>
            <h2>Started and finished, {{ rangeText() }}</h2>
            <div class="st-chart">
              <svg
                class="ps-svg"
                [attr.viewBox]="'0 0 ' + W + ' ' + H"
                preserveAspectRatio="none"
                role="img"
                aria-label="Tasks started and finished"
              >
                @if (kind() === 'bar') {
                  @for (d of tasksPlot().bars; track d.i + '-' + d.s) {
                    <rect
                      [attr.x]="d.x"
                      [attr.y]="d.y"
                      [attr.width]="d.w"
                      [attr.height]="d.h"
                      [class]="d.s ? 'st-b2' : 'st-b1'"
                    >
                      <title>{{ tasksPlot().tips[d.i] }}</title>
                    </rect>
                  }
                } @else {
                  @for (l of tasksPlot().lines; track l.s) {
                    <path [attr.d]="l.area" [class]="l.s ? 'st-a2' : 'st-a1'" />
                    <polyline [attr.points]="l.points" [class]="l.s ? 'st-l2' : 'st-l1'" />
                  }
                }
                @for (c of tasksPlot().cols; track c.i) {
                  <rect class="st-hit" [attr.x]="c.x" y="0" [attr.width]="c.w" [attr.height]="H">
                    <title>{{ tasksPlot().tips[c.i] }}</title>
                  </rect>
                }
              </svg>
              <div class="st-xl">
                @for (l of tasksPlot().labels; track l.i) {
                  <span [style.left.%]="l.pct">{{ l.text }}</span>
                }
              </div>
            </div>
            <div class="st-ax">
              <span>peak {{ tasksPlot().peak }}</span
              ><span>blue started · green finished</span><span></span>
            </div>
          </section>
          <section>
            <h2>Where tasks are now</h2>
            <div class="st-stack" style="height:14px">
              @for (s of statuses(); track s.name) {
                <i [style.flex]="s.n" [style.background]="s.colour" [title]="s.name + ': ' + s.n"></i>
              }
            </div>
            <div class="st-leg" style="margin-top:10px">
              @for (s of statuses(); track s.name) {
                <span
                  ><i [style.background]="s.colour"></i>{{ s.name }} <b>{{ s.n }}</b></span
                >
              }
            </div>
            <h2 style="margin-top:18px">By agent</h2>
            @for (a of byAgent(); track a.name) {
              <div class="ps-row">
                <span>{{ a.name }}</span><span class="mu">{{ a.tasks }} {{ a.tasks === 1 ? 'task' : 'tasks' }}</span
                ><span>{{ a.working | duration }}</span
                ><span>{{ a.tokens ? (a.tokens | tokens) : '–' }}</span
                ><span>{{ a.cost != null ? (a.cost | money) : '–' }}</span>
              </div>
            }
            @if (byModel().length) {
              <h2 style="margin-top:18px">By model</h2>
              @for (m of byModel(); track m.name) {
                <div class="ps-row">
                  <span>{{ m.name }}</span><span class="mu">{{ m.tasks }} {{ m.tasks === 1 ? 'task' : 'tasks' }}</span
                  ><span></span><span>{{ m.tokens ? (m.tokens | tokens) : '–' }}</span
                  ><span>{{ m.cost != null ? (m.cost | money) : '–' }}</span>
                </div>
              }
            }
          </section>
        </div>

        <div class="ps-head">
          <h2 style="margin-top:22px">Usage over time</h2>
          <sy-segmented
            class="ps-seg"
            label="Period"
            [options]="ranges"
            [value]="range()"
            (valueChange)="range.set($event)"
          />
          <sy-segmented
            class="ps-seg"
            label="Chart type"
            [options]="kinds"
            [value]="kind()"
            (valueChange)="kind.set($event)"
          />
        </div>
        <sy-segmented
          class="ps-metric"
          label="What to chart"
          [options]="metrics"
          [value]="metric()"
          (valueChange)="metric.set($event)"
        />
        <div class="st-chart" style="margin-top:8px">
          <svg
            class="ps-svg"
            [attr.viewBox]="'0 0 ' + W + ' ' + H"
            preserveAspectRatio="none"
            role="img"
            aria-label="Usage over time"
          >
            @if (kind() === 'bar') {
              @for (d of usagePlot().bars; track d.i) {
                <rect class="st-b1 grow" [attr.x]="d.x" [attr.y]="d.y" [attr.width]="d.w" [attr.height]="d.h"></rect>
              }
            } @else {
              @for (l of usagePlot().lines; track l.s) {
                <path [attr.d]="l.area" class="st-a1" />
                <polyline [attr.points]="l.points" class="st-l1" />
              }
            }
            @for (c of usagePlot().cols; track c.i) {
              <rect class="st-hit" [attr.x]="c.x" y="0" [attr.width]="c.w" [attr.height]="H">
                <title>{{ usagePlot().tips[c.i] }}</title>
              </rect>
            }
          </svg>
          <div class="st-xl">
            @for (l of usagePlot().labels; track l.i) {
              <span [style.left.%]="l.pct">{{ l.text }}</span>
            }
          </div>
        </div>
        <div class="st-ax">
          <span>peak {{ usagePlot().peak }}</span
          ><span>{{ metricLabel() }} per {{ unit() }}</span
          ><span></span>
        </div>
        <div class="ps-table" style="margin-top:12px">
          <div class="ps-th ps-day">
            <span>Date</span><span>Started</span><span>Done</span><span>Tokens</span><span>Cost</span
            ><span>Working</span><span>Turns</span><span>Tool calls</span>
          </div>
          @for (r of tableRows(); track r.date) {
            <div class="ps-tr ps-day">
              <span
                ><b>{{ r.label }}</b></span
              ><span>{{ r.made || '–' }}</span
              ><span>{{ r.done || '–' }}</span
              ><span>{{ r.tokens ? (r.tokens | tokens) : '–' }}</span
              ><span>{{ r.cost ? (r.cost | money) : '–' }}</span
              ><span>{{ r.working ? (r.working | duration) : '–' }}</span
              ><span>{{ r.turns || '–' }}</span
              ><span>{{ r.tools || '–' }}</span>
            </div>
          } @empty {
            <div class="ps-tr">
              <span class="mu"
                >No activity recorded yet. Per-day usage starts counting from this version, across all your
                projects.</span
              >
            </div>
          }
        </div>

        <h2 style="margin-top:22px">Tasks</h2>
        <div class="ps-table">
          <div class="ps-th">
            <span>Task</span><span>Agent</span><span>Age</span><span>Working</span><span>Turns</span><span>Tokens</span
            ><span>Cost</span>
          </div>
          @for (r of rows(); track r.t.id) {
            <div class="ps-tr" (click)="navigation.openTask(r.t.id)">
              <span class="ps-name"
                ><i class="ps-dot" [style.background]="r.t.status | statusColour"></i><b>{{ r.t.ticket }}</b>
                {{ r.t.title }}</span
              >
              <span>{{ r.t.agentLabel.replace(' CLI', '') }}</span>
              <span>{{ r.t.createdAt | elapsed: r.t.doneAt || now() }}</span>
              <span>{{ r.u?.workingMs ? (r.u!.workingMs! | duration) : '–' }}</span>
              <span>{{ r.u?.turns || '–' }}</span>
              <span>{{ r.u?.totalTokens ? (r.u!.totalTokens! | tokens) : '–' }}</span>
              <span>{{ r.u?.cost != null ? (r.u!.cost! | money) : '–' }}</span>
            </div>
          } @empty {
            <div class="ps-tr"><span class="mu">No tasks in this workspace yet.</span></div>
          }
        </div>
        <div class="st-note" style="margin-top:10px">
          Usage is recorded while an agent runs, so tasks run before this version existed show a dash. Tokens, cost and
          model only appear when the agent reports them. Age is time since the task was created, or until it was
          finished.
        </div>
      </div>
    </div>
  `,
})
export class ProjectStats {
  protected readonly app = inject(AppStore);
  private readonly usageStore = inject(UsageStore);
  protected readonly navigation = inject(Navigation);
  readonly W = W;
  readonly H = H;
  /** A finished Task's age stands still. */
  readonly now = inject(Clock).forAges(() => this.activeCount() > 0);

  constructor() {
    const requests = inject(Requests).repeating();
    const load = () => {
      // Each shows its own error.
      void this.usageStore.loadByTask(requests);
      void this.usageStore.loadDaily(requests);
    };
    load();
    const t = setInterval(load, 10_000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  readonly tasks = computed(() => this.app.tasks());
  private u(t: TaskDto): TaskUsageDto | undefined {
    return this.usageStore.byTask()[t.id];
  }
  readonly rows = computed(() =>
    this.tasks()
      .map((t) => ({ t, u: this.u(t) }))
      .sort((a, b) => (b.u?.workingMs ?? 0) - (a.u?.workingMs ?? 0) || b.t.createdAt - a.t.createdAt),
  );
  readonly doneCount = computed(() => this.tasks().filter((t) => t.status === 'DONE').length);
  readonly activeCount = computed(() => this.tasks().length - this.doneCount());
  sum(k: keyof TaskUsageDto): number {
    return this.rows().reduce((a, r) => a + ((r.u?.[k] as number | undefined) ?? 0), 0);
  }
  readonly anyCost = computed(() => this.rows().some((r) => r.u?.cost != null));
  readonly avgCycle = computed(() => {
    const d = this.tasks().filter((t) => t.status === 'DONE' && t.doneAt && t.doneAt > t.createdAt);
    return d.length ? d.reduce((a, t) => a + (t.doneAt - t.createdAt), 0) / d.length : null;
  });

  readonly metrics = [
    { id: 'totalTokens', label: 'Tokens' },
    { id: 'cost', label: 'Cost' },
    { id: 'workingMs', label: 'Working time' },
    { id: 'turns', label: 'Turns' },
    { id: 'toolCalls', label: 'Tool calls' },
    { id: 'made', label: 'Tasks started' },
    { id: 'done', label: 'Tasks done' },
  ] as const;
  readonly metric = signal<(typeof this.metrics)[number]['id']>('totalTokens');
  readonly metricLabel = computed(() => this.metrics.find((m) => m.id === this.metric())!.label.toLowerCase());
  private key(ms: number) {
    const d = new Date(ms);
    return (
      d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    );
  }
  /** Tasks started and finished per local day, from the tasks themselves. */
  private readonly taskDays = computed(() => {
    const m = new Map<string, { made: number; done: number }>();
    const at = (k: string) => m.get(k) ?? (m.set(k, { made: 0, done: 0 }), m.get(k)!);
    for (const t of this.tasks()) {
      at(this.key(t.createdAt)).made++;
      if (t.doneAt) at(this.key(t.doneAt)).done++;
    }
    return m;
  });
  readonly dayRows = computed(() => {
    const daily = this.usageStore.daily(),
      td = this.taskDays();
    const dates = new Set([...Object.keys(daily), ...td.keys()]);
    return [...dates]
      .sort()
      .reverse()
      .map((date) => {
        const u = daily[date] ?? {},
          t = td.get(date);
        return {
          date,
          label: new Date(date + 'T12:00:00').toLocaleDateString(undefined, {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          }),
          made: t?.made ?? 0,
          done: t?.done ?? 0,
          tokens: u.totalTokens ?? 0,
          cost: u.cost ?? 0,
          working: u.workingMs ?? 0,
          turns: u.turns ?? 0,
          tools: u.toolCalls ?? 0,
        };
      });
  });
  readonly tableRows = computed(() => this.dayRows().slice(0, 45));
  private fmt(k: string, v: number) {
    return k === 'totalTokens'
      ? tokens(v)
      : k === 'cost'
        ? money(v)
        : k === 'workingMs'
          ? duration(v)
          : String(Math.round(v));
  }
  readonly ranges = [
    { id: 'day', label: 'Daily' },
    { id: 'week', label: 'Weekly' },
    { id: 'month', label: 'Monthly' },
    { id: 'year', label: 'Yearly' },
  ] as const;
  readonly kinds = [
    { id: 'bar', label: 'Bars' },
    { id: 'line', label: 'Line' },
  ] as const;
  readonly range = signal<'day' | 'week' | 'month' | 'year'>('day');
  readonly kind = signal<'bar' | 'line'>('bar');
  readonly unit = computed(() => this.range());
  readonly rangeText = computed(
    () => ({ day: 'last 30 days', week: 'last 12 weeks', month: 'last 12 months', year: 'last 5 years' })[this.range()],
  );

  private startOf(d: Date, r: 'day' | 'week' | 'month' | 'year'): Date {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (r === 'week') x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    else if (r === 'month') x.setDate(1);
    else if (r === 'year') x.setMonth(0, 1);
    return x;
  }
  private step(d: Date, r: 'day' | 'week' | 'month' | 'year', n: number): Date {
    const x = new Date(d);
    if (r === 'day') x.setDate(x.getDate() + n);
    else if (r === 'week') x.setDate(x.getDate() + 7 * n);
    else if (r === 'month') x.setMonth(x.getMonth() + n);
    else x.setFullYear(x.getFullYear() + n);
    return x;
  }
  /** The buckets of the chosen zoom, oldest first, each with a label and a long label for the tooltip. */
  readonly buckets = computed(() => {
    const r = this.range(),
      n = { day: 30, week: 12, month: 12, year: 5 }[r];
    const first = this.step(this.startOf(new Date(), r), r, -(n - 1));
    return Array.from({ length: n }, (_, i) => {
      const d = this.step(first, r, i);
      const text =
        r === 'year'
          ? String(d.getFullYear())
          : r === 'month'
            ? d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
            : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      const long =
        r === 'year'
          ? String(d.getFullYear())
          : r === 'month'
            ? d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
            : r === 'week'
              ? 'Week of ' + d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
              : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
      return { key: this.key(d.getTime()), text, long };
    });
  });
  /** Adds per-day numbers (keyed by local date) into the buckets. */
  private fold(days: Iterable<[string, number]>): number[] {
    const r = this.range(),
      b = this.buckets(),
      at = new Map(b.map((x, i) => [x.key, i])),
      out = new Array(b.length).fill(0);
    for (const [date, v] of days) {
      const i = at.get(this.key(this.startOf(new Date(date + 'T12:00:00'), r).getTime()));
      if (i != null) out[i] += v;
    }
    return out;
  }
  /** Geometry for bars or lines of one or more series sharing the buckets; labels are thinned so they never overlap. */
  private plot(series: number[][], fmt: (v: number) => string, what: string[]) {
    const b = this.buckets(),
      n = b.length,
      max = Math.max(1e-9, ...series.flat()),
      gw = W / n,
      sw = Math.max(1, gw - 2) / series.length;
    const hh = (v: number) => (v / max) * (H - 8);
    const bars = series.flatMap((vals, s) =>
      vals.map((v, i) => ({
        i,
        s,
        x: i * gw + 1 + s * sw,
        w: Math.max(1, sw - (series.length > 1 ? 0.5 : 0)),
        h: hh(v),
        y: H - hh(v),
      })),
    );
    const lines = series.map((vals, s) => {
      const pts = vals.map((v, i) => [i * gw + gw / 2, H - hh(v)] as const);
      return {
        s,
        points: pts.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' '),
        area:
          'M' +
          pts[0][0] +
          ',' +
          H +
          ' ' +
          pts.map(([x, y]) => 'L' + x.toFixed(1) + ',' + y.toFixed(1)).join(' ') +
          ' L' +
          pts[n - 1][0] +
          ',' +
          H +
          ' Z',
      };
    });
    const every = Math.ceil(n / 8);
    const labels = b
      .map((x, i) => ({ i, text: x.text, pct: ((i + 0.5) / n) * 100 }))
      .filter((l) => (n - 1 - l.i) % every === 0);
    const tips = b.map((x, i) => x.long + ': ' + series.map((v, s) => fmt(v[i]) + ' ' + what[s]).join(', '));
    return {
      bars,
      lines,
      cols: b.map((_, i) => ({ i, x: i * gw, w: gw })),
      labels,
      tips,
      peak: fmt(Math.max(0, ...series.flat())),
    };
  }
  readonly tasksPlot = computed(() => {
    const td = this.taskDays();
    return this.plot(
      [
        this.fold([...td].map(([d, v]) => [d, v.made] as [string, number])),
        this.fold([...td].map(([d, v]) => [d, v.done] as [string, number])),
      ],
      (v) => String(v),
      ['started', 'finished'],
    );
  });
  readonly usagePlot = computed(() => {
    const k = this.metric(),
      rows = this.dayRows();
    const val = (r: {
      tokens: number;
      cost: number;
      working: number;
      turns: number;
      tools: number;
      made: number;
      done: number;
    }) =>
      k === 'totalTokens'
        ? r.tokens
        : k === 'cost'
          ? r.cost
          : k === 'workingMs'
            ? r.working
            : k === 'turns'
              ? r.turns
              : k === 'toolCalls'
                ? r.tools
                : k === 'made'
                  ? r.made
                  : r.done;
    return this.plot([this.fold(rows.map((r) => [r.date, val(r)] as [string, number]))], (v) => this.fmt(k, v), [
      this.metricLabel(),
    ]);
  });

  readonly statuses = computed(() => {
    const c = new Map<string, number>();
    for (const t of this.tasks()) c.set(t.status, (c.get(t.status) ?? 0) + 1);
    return [...c].map(([name, n]) => ({
      name: name.charAt(0) + name.slice(1).toLowerCase(),
      n,
      colour: statusColour(name),
    }));
  });
  private group(key: (t: TaskDto, u?: TaskUsageDto) => string | undefined) {
    const m = new Map<string, { name: string; tasks: number; working: number; tokens: number; cost: number | null }>();
    for (const r of this.rows()) {
      const k = key(r.t, r.u);
      if (!k) continue;
      const g = m.get(k) ?? { name: k, tasks: 0, working: 0, tokens: 0, cost: null };
      g.tasks++;
      g.working += r.u?.workingMs ?? 0;
      g.tokens += r.u?.totalTokens ?? 0;
      if (r.u?.cost != null) g.cost = (g.cost ?? 0) + r.u.cost;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.tokens - a.tokens || b.tasks - a.tasks);
  }
  readonly byAgent = computed(() => this.group((t) => t.agentLabel));
  readonly byModel = computed(() => this.group((_, u) => u?.model));
}
