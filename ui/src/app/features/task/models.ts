import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { OptionPicker } from '../../shared/ui/option-picker';
import { Segmented } from '../../shared/ui/segmented';
import { TokensPipe, tokens } from '../../shared/format/tokens';
import { Requests } from '../../core/state/requests';
import { ChatStore } from '../../core/state/chat-store';
import { ModelCatalog } from '../../core/state/model-catalog';
import { ArenaRow, CatalogModel, ModelOpt } from '../../core/models/model-catalog';
import { ChatDto } from '../../core/models/chat';
import { TaskDto } from '../../core/models/task';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Keys a model can be matched by: its id and name, without a "provider/" prefix, trailing date stamp or "latest". */
function keys(id: string, name: string): string[] {
  const tidy = (s: string) =>
    norm((s.split('/').pop() ?? s).replace(/\[.*?\]|\(.*?\)/g, '')).replace(/(20\d{6}|latest)$/, '');
  const base = [tidy(id), tidy(name)].filter((k) => k.length > 2);
  // Claude reports "Sonnet 5.5" where the catalogue says "Claude Sonnet 5.5".
  const withBrand = base
    .filter((k) => FAMILIES.some((f) => k.startsWith(f) && k.length > f.length))
    .map((k) => 'claude' + k);
  return [...new Set([...base, ...withBrand])];
}
const FAMILIES = ['sonnet', 'opus', 'haiku', 'fable', 'mythos'];

@Component({
  selector: 'sy-models',
  imports: [DecimalPipe, OptionPicker, Segmented, TokensPipe],
  host: { style: 'display:block' },
  template: `
    @if (efforts().length) {
      <div class="mo-h"><b>Effort</b> <span class="mu">how hard the agent thinks</span></div>
      <sy-segmented
        class="ef"
        label="Effort"
        [options]="effortChoices()"
        [value]="effort()"
        [disabled]="!canPick()"
        (valueChange)="setEffort($event)"
      />
      <div class="mo-note">Higher effort is slower and uses more tokens. It applies from your next message.</div>
    } @else if (chat()?.state === 'READY' || chat()?.state === 'WORKING' || chat()?.state === 'WAITING') {
      <div class="mo-note">This agent does not offer an effort setting over ACP.</div>
    }
    <div class="mo-h" style="margin-top:12px">
      <b>Sub-agent model</b> <span class="mu">for the helpers your agent starts</span>
    </div>
    @if (task().agent === 'claude') {
      <div class="sag">
        <sy-pick
          dir="down"
          [options]="subOptions()"
          [value]="subModel()"
          fallback="Same as the main model"
          label="Sub-agent model"
          title="Model your sub-agents run on"
          (picked)="setSub($event)"
        />
        @if (subDirty()) {
          <button
            class="out"
            (click)="restartAgent()"
            title="Restarts the agent so it picks the new model up. The conversation is kept."
          >
            Restart agent to apply
          </button>
        }
      </div>
      <div class="mo-note">
        Claude Code runs sub-agents on this model. A cheaper one such as Haiku keeps long jobs affordable. It is read
        when the agent starts, and it applies to every Claude task.
      </div>
    } @else {
      <div class="mo-note">
        GitHub Copilot CLI has no setting for the model its sub-agents use, so this only works for Claude Code tasks.
      </div>
    }
    @if (!chat() || !opts().length) {
      <div class="mo-note">
        @if (!chat() || chat()!.state === 'STOPPED') {
          Open this task's chat to see the models its agent offers.
        } @else if (chat()!.state === 'STARTING') {
          The agent is starting…
        } @else {
          This agent did not list any models, so there is nothing to pick here. Use the agent's own model command if it
          has one.
        }
      </div>
    } @else {
      <div class="mo-h">
        <b>{{ task().agentLabel }}</b>
        <span class="mu">reports {{ opts().length }} {{ opts().length === 1 ? 'model' : 'models' }}</span>
      </div>
      <div class="mo-note">
        Rating is the Arena score (higher is better, only gaps matter). The coloured number is a 0 to 100 score: how
        many ranked models it beats on that board.
        {{
          canPick()
            ? 'Click a model to switch. It applies from your next message.'
            : 'You can switch again when the agent has finished its turn.'
        }}
      </div>
      <div class="sortbar">
        <span class="mu">Sort</span>
        <sy-segmented label="Sort models" [options]="sorts" [value]="sort()" (valueChange)="sort.set($event)" />
      </div>
      @for (m of sortedOpts(); track m.id) {
        @let st = stats(m);
        <button
          class="mo"
          [class.cur]="m.id === current()"
          [disabled]="!canPick() || m.id === current()"
          (click)="pick(m)"
        >
          <span class="mo-n"
            >{{ m.name }}
            @if (m.id === current()) {
              <i class="mo-cur">in use</i>
            }
          </span>
          @if (m.description) {
            <span class="mo-d">{{ m.description }}</span>
          }
          @if (m.id === current() && ctx(); as c) {
            <span class="mo-c"><i style="width:{{ c.pct }}%"></i></span><span class="mo-d">Context: {{ c.text }}</span>
          }
          @if (st) {
            <span class="mo-s">
              @if (st.context) {
                <i title="Context window">{{ st.context | tokens }} ctx</i>
              }
              @if (st.output) {
                <i title="Maximum output">{{ st.output | tokens }} out</i>
              }
              @if (st.costIn != null) {
                <i title="Price per million tokens, input / output">{{ '$' + st.costIn }} / {{ '$' + st.costOut }}</i>
              }
              @if (st.reasoning) {
                <i>reasoning</i>
              }
              @if (st.tools) {
                <i>tools</i>
              }
              @if (st.attachments) {
                <i>images</i>
              }
              @if (st.released) {
                <i>{{ st.released }}</i>
              }
            </span>
          }
          @if (ranks(m, st); as rk) {
            <span class="mo-s mo-rk">
              @for (r of rk; track r.board) {
                <i [title]="r.tip"
                  ><em>{{ r.label }}</em
                  ><span class="rkn"><span class="hash">#</span>{{ r.row.rank }}</span
                  ><b>{{ r.row.rating | number: '1.0-0' }}</b
                  ><u class="sc" [class.hi]="r.score >= 90" [class.mid]="r.score >= 70 && r.score < 90">{{
                    r.score
                  }}</u></i
                >
              }
            </span>
          }
          @if (cat() && !st && !ranks(m, st)) {
            <span class="mo-d">No online specs or rankings found for this model yet.</span>
          }
        </button>
      }
    }

    <div class="mo-note" style="margin-top:12px">
      @if (modelCatalog.loading()) {
        Loading specs from models.dev…
      } @else if (cat()?.error) {
        {{ cat()!.error }}{{ cat()!.models.length ? ' (showing the saved copy)' : '' }}
      } @else if (cat()) {
        Specs and prices are from models.dev, per million tokens. Ranks are from the Arena leaderboard{{
          cat()!.arena?.date ? ' (' + cat()!.arena!.date + ')' : ''
        }}: human votes on blind comparisons, a measure of preference and not of how a model does on your repo.
        @if (cat()!.arena?.error) {
          <br />{{ cat()!.arena!.error }}
        }
      }
      <button class="ghost" title="Fetch the latest specs and ranks" (click)="modelCatalog.load(true)">
        ↻ Refresh
      </button>
    </div>
  `,
})
export class Models {
  readonly task = input.required<TaskDto>();
  private readonly requests = inject(Requests);
  private readonly chats = inject(ChatStore);
  protected readonly modelCatalog = inject(ModelCatalog);

  readonly chat = (): ChatDto | undefined => this.chats.of(this.task().id);
  readonly opts = computed<ModelOpt[]>(() => this.chat()?.usage?.models ?? []);
  readonly current = computed(() => this.chat()?.usage?.modelId ?? null);
  readonly cat = computed(() => this.modelCatalog.catalog());
  readonly efforts = computed<ModelOpt[]>(() => this.chat()?.usage?.efforts ?? []);
  readonly effort = computed(() => this.chat()?.usage?.effortId ?? null);
  protected readonly effortChoices = computed(() =>
    this.efforts().map((e) => ({ id: e.id, label: e.name, tip: e.description })),
  );
  async setEffort(value: string) {
    const taskId = this.task().id;
    const name = this.efforts().find((e) => e.id === value)?.name ?? value;
    await this.requests.run('chatSetEffort', { taskId, value }, 'Effort set to ' + name);
    await this.chats.load(taskId);
  }
  readonly sorts: { id: 'agent' | 'best' | 'coding' | 'cheap' | 'ctx'; label: string; tip: string }[] = [
    { id: 'agent', label: 'Default', tip: "The agent's own order" },
    { id: 'best', label: 'Best', tip: 'Highest overall Arena rating first' },
    { id: 'coding', label: 'Coding', tip: 'Highest Arena coding rating first' },
    { id: 'cheap', label: 'Cheapest', tip: 'Lowest price per million tokens first (input plus output)' },
    { id: 'ctx', label: 'Context', tip: 'Largest context window first' },
  ];
  readonly sort = signal<'agent' | 'best' | 'coding' | 'cheap' | 'ctx'>('agent');
  /** Models without data for the chosen sort go last, in the agent's own order. */
  readonly sortedOpts = computed(() => {
    const how = this.sort();
    const list = this.opts();
    if (how === 'agent') return list;
    const key = (m: ModelOpt): number | null => {
      const st = this.stats(m);
      if (how === 'cheap') return st?.costIn != null ? st.costIn + (st.costOut ?? 0) : null;
      if (how === 'ctx') return st?.context ? -st.context : null;
      const r = this.ranks(m, st)?.find((x) => x.board === (how === 'best' ? 'overall' : 'coding'));
      return r ? -r.row.rating : null;
    };
    return list
      .map((m, i) => ({ m, i, k: key(m) }))
      .sort((a, b) => (a.k === null ? 1 : 0) - (b.k === null ? 1 : 0) || (a.k ?? 0) - (b.k ?? 0) || a.i - b.i)
      .map((x) => x.m);
  });

  readonly subModel = signal('');
  readonly subDirty = signal(false);
  readonly subOptions = computed<ModelOpt[]>(() => [
    { id: '', name: 'Same as the main model', description: null },
    ...this.opts().filter((o) => o.id !== 'default'),
  ]);
  async setSub(o: ModelOpt) {
    const r = await this.requests.run(
      'setSettings',
      { subagentModel: o.id },
      o.id ? 'Sub-agents will use ' + o.name + '.' : 'Sub-agents use the main model.',
    );
    if (r) {
      this.subModel.set(o.id);
      this.subDirty.set(!!this.chat() && this.chat()!.state !== 'STOPPED');
    }
  }
  async restartAgent() {
    const taskId = this.task().id;
    const done = (await this.requests.run('chatRestart', { taskId }, 'Agent restarted.')) !== undefined;
    if (done && this.task().id === taskId) this.subDirty.set(false); // another Task's agent still runs the old model
    await this.chats.load(taskId);
  }
  canPick() {
    return this.chat()?.state === 'READY';
  }

  constructor() {
    effect(() => {
      if (!this.modelCatalog.catalog()) void this.modelCatalog.load(); // shows its own error
    });
    // run() never rejects: a failure has been shown and arrives here as undefined.
    void this.requests.run('getSettings', {}).then((s) => this.subModel.set(s?.subagentModel ?? ''));
    effect(() => {
      const id = this.task().id;
      if (!this.chats.of(id)) void this.chats.load(id); // shows its own error
    });
  }

  /** Catalogue entry for an agent-reported model: exact key match first, then the closest prefix (so "sonnet 4" does not claim "sonnet 4.5"). */
  private readonly index = computed(() => {
    const out: { keys: string[]; m: CatalogModel }[] = [];
    for (const m of this.cat()?.models ?? []) out.push({ keys: keys(m.id, m.name), m });
    return out;
  });
  private readonly cache = computed(() => {
    const map = new Map<string, CatalogModel | null>();
    for (const o of this.opts()) {
      const ks = keys(o.id, o.name);
      let best: CatalogModel | null = null,
        gap = 99;
      for (const e of this.index()) {
        for (const a of ks)
          for (const b of e.keys) {
            const d =
              a === b
                ? 0
                : (a.startsWith(b) || b.startsWith(a)) && Math.min(a.length, b.length) >= 8
                  ? Math.abs(a.length - b.length)
                  : 99;
            if (d < gap) {
              gap = d;
              best = e.m;
            }
          }
        if (gap === 0) break;
      }
      if (gap >= 99) {
        // A bare family name ("sonnet", "haiku") means the newest model of that family.
        const fam = FAMILIES.find((f) => ks.some((k) => k === f || k === 'claude' + f));
        if (fam) {
          const hits = this.index().filter((e) => e.m.provider === 'anthropic' && e.keys.some((k) => k.includes(fam)));
          hits.sort((a, b) => (b.m.released ?? '').localeCompare(a.m.released ?? ''));
          best = hits[0]?.m ?? null;
          gap = best ? 50 : 99;
        }
      }
      map.set(o.id, gap < 99 ? best : null);
    }
    return map;
  });
  stats(m: ModelOpt): CatalogModel | null {
    return this.cache().get(m.id) ?? null;
  }

  /** Arena boards, each indexed by model key. A model listed several times (variants such as "(High)") keeps its best rank. */
  private readonly arenaIndex = computed(() => {
    const out: { board: string; label: string; total: number; map: Map<string, ArenaRow> }[] = [];
    const boards = this.cat()?.arena?.boards ?? {};
    for (const [board, label] of [
      ['overall', 'Arena'],
      ['coding', 'Coding'],
    ] as const) {
      const map = new Map<string, ArenaRow>();
      for (const r of boards[board] ?? []) {
        const k = norm(
          r.name
            .replace(/\(.*?\)/g, '')
            .split('/')
            .pop() ?? '',
        ).replace(/(20\d{6}|latest)$/, '');
        const cur = map.get(k);
        if (k.length > 2 && (!cur || r.rank < cur.rank)) map.set(k, r);
      }
      if (map.size) out.push({ board, label, total: (boards[board] ?? []).length, map });
    }
    return out;
  });
  /** Arena ranks for an agent model (matched through its catalogue entry when there is one) or a catalogue model. */
  ranks(
    o: ModelOpt | null,
    st: CatalogModel | null,
  ): { board: string; label: string; row: ArenaRow; score: number; tip: string }[] | null {
    const ks = [...(o ? keys(o.id, o.name) : []), ...(st ? keys(st.id, st.name) : [])];
    const res: { board: string; label: string; row: ArenaRow; score: number; tip: string }[] = [];
    for (const b of this.arenaIndex()) {
      let row: ArenaRow | undefined;
      for (const k of ks) {
        row = b.map.get(k);
        if (row) break;
      }
      if (row) {
        const total = Math.max(b.total, row.rank, 2);
        const score = Math.max(0, Math.min(100, Math.round(((total - row.rank) / (total - 1)) * 100)));
        res.push({
          board: b.board,
          label: b.label,
          row,
          score,
          tip: `${row.name}: rank ${row.rank} of ${total} on the Arena ${b.board} board, rating ${Math.round(row.rating)}, ${row.votes.toLocaleString()} votes. Score ${score} out of 100: it beats about ${score}% of the models on this board.`,
        });
      }
    }
    return res.length ? res : null;
  }

  readonly ctx = computed(() => {
    const u = this.chat()?.usage;
    if (!u?.contextSize) return null;
    const used = u.contextUsed;
    return {
      pct: used != null ? Math.min(100, Math.round((used / u.contextSize) * 100)) : 0,
      text: (used != null ? tokens(used) + ' of ' : '') + tokens(u.contextSize) + ' tokens',
    };
  });

  async pick(m: ModelOpt) {
    const taskId = this.task().id;
    await this.requests.run('chatSetModel', { taskId, modelId: m.id }, 'Switched to ' + m.name);
    await this.chats.load(taskId);
  }
}
