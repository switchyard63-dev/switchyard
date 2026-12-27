import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { Store } from './store';
import { ChatDto, TaskDto, TurnStat } from './types';

interface Seg {
  key: string;
  label: string;
  tokens: number;
  color: string;
  note?: string;
}
const W = 300,
  H = 76;

@Component({
  selector: 'sy-stats',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block' },
  template: `
    @if (!chat() || !s()) {
      <div class="st-note">
        Open this task's chat to see its statistics. They are collected while the agent runs and cover this agent
        session.
      </div>
    } @else {
      <div class="st-tiles">
        <div>
          <b>{{ dur(working()) }}</b><span>agent working</span>
        </div>
        <div>
          <b>{{ dur(waiting()) }}</b><span>waiting on you</span>
        </div>
        <div>
          <b>{{ turns().length + (s()!.current ? 1 : 0) }}</b><span>turns</span>
        </div>
        <div>
          <b>{{ s()!.toolCalls }}</b><span>tool calls · {{ dur(toolTime()) }}</span>
        </div>
        <div>
          <b>{{ u()?.totalTokens ? tok(u()!.totalTokens!) : '–' }}</b><span
            >tokens{{ u()?.totalTokens ? '' : ' (not reported)' }}</span
          >
        </div>
        <div>
          <b>{{ u()?.cost != null ? money(u()!.cost!) : '–' }}</b><span
            >cost{{ u()?.cost != null ? '' : ' (not reported)' }}</span
          >
        </div>
      </div>
      <div class="st-sub">Task open for {{ dur(now() - task().createdAt) }}</div>

      <h4>Context</h4>
      @if (u()?.contextSize) {
        <div class="st-row">
          <b>{{ u()!.contextUsed != null ? tok(u()!.contextUsed!) : '?' }}</b> of {{ tok(u()!.contextSize!) }} tokens
          @if (u()!.contextUsed != null) {
            <span class="mu">({{ pct() }}%)</span>
          }
        </div>
      }
      @if (segs().length) {
        <div class="st-stack">
          @for (g of segs(); track g.key) {
            <i
              [style.flex]="g.tokens"
              [style.background]="g.color"
              [title]="g.label + ': about ' + tok(g.tokens) + ' tokens'"
            ></i>
          }
        </div>
        <div class="st-leg">
          @for (g of segs(); track g.key) {
            <span
              ><i [style.background]="g.color"></i>{{ g.label }} <b>{{ tok(g.tokens) }}</b>
              <span class="mu">{{ share(g) }}</span></span
            >
          }
        </div>
        <div class="st-note">{{ composition().note }}</div>
      } @else {
        <div class="st-note">Nothing in the conversation yet.</div>
      }

      <h4>
        Over time
        <span class="st-chips">
          @for (m of metrics; track m.id) {
            <button [class.on]="metric() === m.id" (click)="metric.set(m.id)">{{ m.label }}</button>
          }
        </span>
      </h4>
      @if (line(); as l) {
        <svg
          class="st-svg"
          [attr.viewBox]="'0 0 ' + W + ' ' + H"
          preserveAspectRatio="none"
          role="img"
          [attr.aria-label]="l.label"
        >
          @if (l.limitY !== null) {
            <line x1="0" [attr.y1]="l.limitY" [attr.x2]="W" [attr.y2]="l.limitY" class="st-lim" />
          }
          <path [attr.d]="l.area" class="st-area" />
          <path [attr.d]="l.d" class="st-line" />
        </svg>
        <div class="st-ax">
          <span>{{ l.t0 }}</span><span>{{ l.max }}{{ l.limitY !== null ? ' (window)' : '' }}</span
          ><span>{{ l.t1 }}</span>
        </div>
      } @else {
        <div class="st-note">{{ metricNote() }}</div>
      }

      <h4>{{ perTurnTokens() ? 'Tokens per turn' : 'Context added per turn' }}</h4>
      @if (bars(); as b) {
        <svg class="st-svg" [attr.viewBox]="'0 0 ' + W + ' ' + H" preserveAspectRatio="none">
          @for (r of b; track r.n) {
            <rect [attr.x]="r.x" [attr.y]="r.y1" [attr.width]="r.w" [attr.height]="r.h1" class="st-b1">
              <title>{{ r.tip }}</title>
            </rect>
            <rect [attr.x]="r.x" [attr.y]="r.y2" [attr.width]="r.w" [attr.height]="r.h2" class="st-b2">
              <title>{{ r.tip }}</title>
            </rect>
          }
        </svg>
        <div class="st-ax">
          <span>turn 1</span><span>{{ perTurnTokens() ? 'blue in · green out' : 'growth in context' }}</span
          ><span>turn {{ turns().length }}</span>
        </div>
      } @else {
        <div class="st-note">Needs at least one finished turn, and an agent that reports token or context numbers.</div>
      }

      <h4>Time per turn</h4>
      @if (tbars(); as b) {
        <svg class="st-svg" [attr.viewBox]="'0 0 ' + W + ' ' + H" preserveAspectRatio="none">
          @for (r of b; track r.n) {
            <rect [attr.x]="r.x" [attr.y]="r.y1" [attr.width]="r.w" [attr.height]="r.h1" class="st-b1">
              <title>{{ r.tip }}</title>
            </rect>
            <rect [attr.x]="r.x" [attr.y]="r.y2" [attr.width]="r.w" [attr.height]="r.h2" class="st-b3">
              <title>{{ r.tip }}</title>
            </rect>
          }
        </svg>
        <div class="st-ax">
          <span>turn 1</span><span>blue working · amber waiting on you</span><span>longest {{ dur(tmax()) }}</span>
        </div>
      } @else {
        <div class="st-note">Needs at least one finished turn.</div>
      }

      <h4>Tool calls</h4>
      @for (k of kinds(); track k.kind) {
        <div class="st-kind">
          <span>{{ k.kind }}</span><span class="st-kb"><i [style.width.%]="k.pct"></i></span><b>{{ k.n }}</b>
        </div>
      } @empty {
        <div class="st-note">No tool calls yet.</div>
      }
      @if (slowest().length) {
        <div class="st-sub" style="margin-top:8px">Slowest</div>
        @for (t of slowest(); track t.id) {
          <div class="st-slow">
            <span class="mono" [title]="t.title">{{ t.title }}</span><b>{{ dur(t.ms) }}</b>
          </div>
        }
      }
    }
  `,
})
export class Stats {
  readonly task = input.required<TaskDto>();
  readonly store = inject(Store);
  readonly W = W;
  readonly H = H;
  readonly now = signal(Date.now());
  readonly metric = signal<'context' | 'tokens' | 'cost'>('context');
  readonly metrics = [
    { id: 'context' as const, label: 'Context' },
    { id: 'tokens' as const, label: 'Tokens' },
    { id: 'cost' as const, label: 'Cost' },
  ];

  constructor() {
    const t = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  readonly chat = (): ChatDto | undefined => this.store.chats()[this.task().id];
  readonly s = computed(() => this.chat()?.stats ?? null);
  readonly u = computed(() => this.chat()?.usage ?? null);
  readonly turns = computed<TurnStat[]>(() => this.s()?.turns ?? []);

  readonly working = computed(() => {
    const cur = this.s()?.current;
    return (
      this.turns().reduce((a, t) => a + Math.max(0, t.endedAt - t.startedAt - t.waitedMs), 0) +
      (cur ? Math.max(0, this.now() - cur.startedAt - cur.waitedMs) : 0)
    );
  });
  readonly waiting = computed(
    () => this.turns().reduce((a, t) => a + t.waitedMs, 0) + (this.s()?.current?.waitedMs ?? 0),
  );
  private readonly tools = computed(() => (this.chat()?.items ?? []).filter((i) => i.kind === 'tool'));
  readonly toolTime = computed(() =>
    this.tools().reduce((a, i) => a + (i.startedAt && i.doneAt ? Math.max(0, i.doneAt - i.startedAt) : 0), 0),
  );
  readonly pct = computed(() => {
    const u = this.u();
    return u?.contextUsed != null && u.contextSize
      ? Math.min(100, Math.round((u.contextUsed / u.contextSize) * 100))
      : 0;
  });

  /** What the context is made of. The agent only reports the total, so the parts are estimated from the visible conversation. */
  readonly composition = computed<{ segs: Seg[]; note: string }>(() => {
    const items = this.chat()?.items ?? [];
    let user = 0,
      agent = 0,
      thought = 0,
      tools = 0,
      edits = 0;
    for (const i of items) {
      if (i.kind === 'user') user += i.text.length;
      else if (i.kind === 'agent') agent += i.text.length;
      else if (i.kind === 'thought') thought += i.text.length;
      else if (i.kind === 'tool') {
        tools += i.title.length + i.output.length;
        edits += i.diffs.length ? JSON.stringify(i.diffs).length : 0;
      }
    }
    const t = (c: number) => Math.round(c / 4);
    const segs: Seg[] = [
      { key: 'user', label: 'Your messages', tokens: t(user), color: '#5b86ff' },
      { key: 'agent', label: 'Agent replies', tokens: t(agent), color: '#7fb592' },
      { key: 'thought', label: 'Thinking', tokens: t(thought), color: '#9a8fd6' },
      { key: 'tools', label: 'Tool output', tokens: t(tools), color: '#d9b866' },
      { key: 'edits', label: 'File edits', tokens: t(edits), color: '#c98383' },
    ].filter((x) => x.tokens > 0);
    const used = this.u()?.contextUsed;
    const est = segs.reduce((a, g) => a + g.tokens, 0);
    if (used != null && used > est) {
      segs.push({
        key: 'other',
        label: 'System prompt, tools, files (not itemised)',
        tokens: used - est,
        color: '#6b6b6b',
      });
      return {
        segs,
        note: 'The agent reports only the total. The parts are estimated from the conversation at about 4 characters per token; the remainder is everything the agent adds itself.',
      };
    }
    return {
      segs,
      note:
        used != null
          ? 'The estimate from the conversation is larger than the reported total, so treat the split as rough.'
          : 'The agent does not report context use, so these are estimates from the conversation (about 4 characters per token).',
    };
  });
  readonly segs = computed(() => this.composition().segs);
  share(g: Seg) {
    const tot = this.segs().reduce((a, x) => a + x.tokens, 0);
    const p = tot ? (g.tokens / tot) * 100 : 0;
    return p < 1 ? '<1%' : Math.round(p) + '%';
  }

  private clock(t: number) {
    return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  readonly metricNote = computed(() => {
    const m = this.metric();
    return m === 'context'
      ? 'Not enough context readings yet. This agent may not report them.'
      : m === 'tokens'
        ? 'Not enough token readings yet. Totals are recorded at the end of each turn.'
        : 'This agent has not reported a cost.';
  });
  readonly line = computed(() => {
    const m = this.metric();
    const pts = (this.s()?.samples ?? [])
      .map((p) => ({ t: p[0], v: m === 'context' ? p[1] : m === 'tokens' ? p[2] : p[3] }))
      .filter((p): p is { t: number; v: number } => p.v != null && (m !== 'tokens' || p.v > 0));
    if (pts.length < 2) return null;
    const limit = m === 'context' ? (this.u()?.contextSize ?? null) : null;
    const max = Math.max(limit ?? 0, ...pts.map((p) => p.v)) || 1,
      t0 = pts[0].t,
      span = Math.max(1, pts[pts.length - 1].t - t0);
    const xy = pts.map((p) => [((p.t - t0) / span) * W, H - 2 - (p.v / max) * (H - 6)]);
    const d = xy.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
    return {
      d,
      area: d + ` L${W} ${H} L0 ${H} Z`,
      limitY: limit ? H - 2 - (limit / max) * (H - 6) : null,
      label: m,
      t0: this.clock(t0),
      t1: this.clock(pts[pts.length - 1].t),
      max: m === 'cost' ? this.money(max) : this.tok(max),
    };
  });

  readonly perTurnTokens = computed(() => this.turns().some((t) => t.totalTokens > 0));
  readonly bars = computed(() => {
    const ts = this.turns().slice(-30);
    if (!ts.length) return null;
    let a: number[], b: number[];
    if (this.perTurnTokens()) {
      a = ts.map((t) => t.inputTokens);
      b = ts.map((t) => t.outputTokens);
    } else {
      const all = this.turns();
      const off = all.length - ts.length;
      if (!all.some((t) => t.ctxUsed != null)) return null;
      a = ts.map((_, i) =>
        Math.max(0, (all[off + i].ctxUsed ?? 0) - (off + i > 0 ? (all[off + i - 1].ctxUsed ?? 0) : 0)),
      );
      b = ts.map(() => 0);
    }
    const max = Math.max(1, ...a.map((x, i) => x + b[i])),
      w = W / ts.length;
    return ts.map((t, i) => {
      const h1 = (a[i] / max) * (H - 4),
        h2 = (b[i] / max) * (H - 4);
      return {
        n: t.n,
        x: i * w + 0.5,
        w: Math.max(1, w - 1),
        y1: H - h2 - h1,
        h1,
        y2: H - h2,
        h2,
        tip: `Turn ${t.n}: ${this.tok(a[i])} ${this.perTurnTokens() ? 'in' : 'added'}${this.perTurnTokens() ? ', ' + this.tok(b[i]) + ' out' : ''}`,
      };
    });
  });
  readonly tmax = computed(() => Math.max(0, ...this.turns().map((t) => t.endedAt - t.startedAt)));
  readonly tbars = computed(() => {
    const ts = this.turns().slice(-30);
    if (!ts.length) return null;
    const max = Math.max(1, ...ts.map((t) => t.endedAt - t.startedAt)),
      w = W / ts.length;
    return ts.map((t, i) => {
      const total = Math.max(0, t.endedAt - t.startedAt),
        wait = Math.min(total, t.waitedMs);
      const h1 = ((total - wait) / max) * (H - 4),
        h2 = (wait / max) * (H - 4);
      return {
        n: t.n,
        x: i * w + 0.5,
        w: Math.max(1, w - 1),
        y1: H - h2 - h1,
        h1,
        y2: H - h2,
        h2,
        tip: `Turn ${t.n}: ${this.dur(total)} (${this.dur(wait)} waiting on you), ${t.tools} tool calls`,
      };
    });
  });

  readonly kinds = computed(() => {
    const c = new Map<string, number>();
    for (const i of this.tools()) c.set(i.toolKind || 'other', (c.get(i.toolKind || 'other') ?? 0) + 1);
    const max = Math.max(1, ...c.values());
    return [...c].sort((a, b) => b[1] - a[1]).map(([kind, n]) => ({ kind, n, pct: (n / max) * 100 }));
  });
  readonly slowest = computed(() =>
    this.tools()
      .filter((i) => i.startedAt && i.doneAt)
      .map((i) => ({ id: i.id, title: i.title || i.toolKind, ms: (i.doneAt as number) - (i.startedAt as number) }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 3)
      .filter((x) => x.ms >= 1000),
  );

  tok(n: number) {
    return n >= 1_000_000
      ? (n / 1_000_000).toFixed(1) + 'M'
      : n >= 1000
        ? (n / 1000).toFixed(n >= 100_000 ? 0 : 1) + 'k'
        : String(Math.round(n));
  }
  money(n: number) {
    const c = this.u()?.currency;
    return (!c || c === 'USD' ? '$' : c + ' ') + n.toFixed(n < 1 ? 3 : 2);
  }
  dur(ms: number) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm ' + String(s % 60).padStart(2, '0') + 's';
    const h = Math.floor(m / 60);
    return h < 24 ? h + 'h ' + String(m % 60).padStart(2, '0') + 'm' : Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
  }
}
