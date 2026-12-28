import { ChatItemDto } from '../../../core/models/chat';

/** What a tool call did, in the words people use. Drives the Summary, Timeline and Chips views of a run of tool calls. */
export type StepKind = 'read' | 'find' | 'edit' | 'new' | 'run' | 'web' | 'other';
export type ChipKind = StepKind | 'think';

export interface Step {
  it: ChatItemDto;
  k: StepKind;
  verb: string;
  target: string;
  raw: string;
}
export type RunPart = { step: Step; thought?: undefined } | { thought: ChatItemDto; step?: undefined };
/** A stretch of consecutive tool calls (and the thoughts between them) with no message in between. */
export interface Run {
  key: string;
  parts: RunPart[];
  steps: Step[];
}
export interface Row {
  key: string;
  it?: ChatItemDto;
  run?: Run;
  last: boolean;
}

export const VERB: Record<StepKind, string> = {
  read: 'Read',
  find: 'Searched',
  edit: 'Edited',
  new: 'Created',
  run: 'Ran',
  web: 'Fetched',
  other: '',
};
export const LABEL: Record<ChipKind, string> = {
  read: 'Read',
  find: 'Searched',
  edit: 'Edited',
  new: 'Created',
  run: 'Ran',
  web: 'Fetched',
  other: 'Other',
  think: 'Thinking',
};
export const ICON: Record<ChipKind, string> = {
  read: '◔',
  find: '⌕',
  edit: '✎',
  new: '＋',
  run: '▶',
  web: '↗',
  other: '•',
  think: '…',
};
export const KIND_ORDER: ChipKind[] = ['read', 'find', 'web', 'edit', 'new', 'run', 'other', 'think'];

const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** The command as the person would type it: no backticks, no leading "cd somewhere &&". */
export function cleanCommand(title: string): string {
  let c = title.trim();
  if (c.startsWith('`') && c.endsWith('`') && c.length > 1) c = c.slice(1, -1);
  return c
    .replace(/^Run\s+/i, '')
    .replace(/^\s*cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*/, '')
    .trim();
}

/** The last thing in the first command that looks like a file name, ignoring anything in quotes. */
function lastFile(cmd: string): string {
  const first = cmd.replace(/(&&|;|\|).*$/s, '').replace(/"[^"]*"|'[^']*'/g, ' ');
  const files = first.split(/\s+/).filter((t) => /^[\w.@~/\\-]+\.[A-Za-z0-9]{1,8}$/.test(t) || /[\\/]/.test(t));
  return base(files.at(-1) ?? '');
}

function viaCommand(cmd: string): { k: StepKind; target: string } {
  const c = cmd.trim();
  if (/^(sed\s+(-[a-zA-Z]*i|--in-place)|perl\s+-\w*i)\b/.test(c)) return { k: 'edit', target: lastFile(c) || 'files' };
  const [, written] = c.match(/^cat\s*>>?\s*(\S+)/) ?? c.match(/\btee\s+(?:-a\s+)?(\S+)/) ?? [];
  if (written) return { k: 'new', target: base(written) };
  if (/^(node|python3?|py|ruby|bash|sh)\s+-?\s*<</.test(c) || /^(node|python3?)\s+-e\b/.test(c))
    return { k: 'run', target: 'a script' };
  if (/^(sed\s+-n|cat|head|tail|less|more|ls|dir|wc|stat|type|tree)\b/.test(c))
    return { k: 'read', target: lastFile(c) || clip(c, 50) };
  if (/^(grep|rg|ag|find|fd|ack)\b/.test(c) || /^git\s+(grep|log|status|diff|show|branch)\b/.test(c)) {
    const [, inDouble, inSingle] = /"([^"]+)"|'([^']+)'/.exec(c) ?? [];
    return { k: 'find', target: clip((inDouble ?? inSingle ?? c.replace(/^\S+(\s+-\S+)*\s*/, '')) || c, 50) };
  }
  return { k: 'run', target: clip(c, 60) };
}

/** Turns one tool call into a kind, a plain-English verb and a short target. Never throws; anything unknown becomes "Ran <command>". */
export function describe(it: ChatItemDto): Step {
  const raw = (it.title || it.toolKind || '').trim();
  const make = (k: StepKind, target: string, verb = VERB[k]): Step => ({ it, k, verb, target: target || raw, raw });
  if (it.subagent) return make('other', it.agentType || it.desc || 'a sub-agent', 'Asked');
  const [firstDiff] = it.diffs;
  if (firstDiff) {
    const more = it.diffs.length > 1 ? ' +' + (it.diffs.length - 1) + ' more' : '';
    return make(it.diffs.every((d) => d.isNew) ? 'new' : 'edit', base(firstDiff.path) + more);
  }
  const [, name, args = ''] =
    /^(Read|Edit|MultiEdit|Write|NotebookEdit|Grep|Glob|WebFetch|WebSearch|Fetch|Search)\b\s*(.*)$/i.exec(raw) ?? [];
  if (name) {
    const tool = name.toLowerCase();
    const rest = args.replace(/[`"']/g, '').trim();
    if (tool === 'read') return make('read', base(rest.replace(/\s+\(.*$/, '')));
    if (tool === 'edit' || tool === 'multiedit' || tool === 'notebookedit') return make('edit', base(rest));
    if (tool === 'write') return make('new', base(rest));
    if (tool === 'grep' || tool === 'glob' || tool === 'search') return make('find', clip(rest, 50));
    return make('web', clip(rest, 50));
  }
  const loc = it.locations[0];
  switch (it.toolKind) {
    case 'read':
      return make('read', loc ? base(loc) : clip(raw, 50));
    case 'search':
      return make('find', clip(raw, 50));
    case 'edit':
    case 'delete':
    case 'move':
      return make('edit', loc ? base(loc) : clip(raw, 50));
    case 'fetch':
      return make('web', clip(raw, 50));
    case 'think':
      return make('other', clip(raw, 50), '');
  }
  const v = viaCommand(cleanCommand(raw));
  return make(v.k, v.target);
}

const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many);

/** "Explored 4 places, changed 4 files, ran 1 command" */
export function summarise(run: Run): string {
  const c: Partial<Record<StepKind, number>> = {};
  for (const s of run.steps) c[s.k] = (c[s.k] ?? 0) + 1;
  const explored = (c.read ?? 0) + (c.find ?? 0) + (c.web ?? 0);
  const changed = new Set(run.steps.filter((s) => s.k === 'edit' || s.k === 'new').map((s) => s.target)).size;
  const ran = c.run ?? 0;
  const parts: string[] = [];
  if (explored) parts.push('explored ' + plural(explored, 'place', 'places'));
  if (changed) parts.push('changed ' + plural(changed, 'file', 'files'));
  if (ran) parts.push('ran ' + plural(ran, 'command', 'commands'));
  if (!parts.length) return plural(run.steps.length, 'step', 'steps');
  const s = parts.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const kindOf = (part: RunPart): ChipKind => (part.step ? part.step.k : 'think');

/** A tool call's status in a word, for those who cannot see its dot. */
export function statusName(status: string): string {
  return status === 'failed' ? 'Failed' : status === 'completed' ? 'Done' : 'Running';
}

export function counts(run: Run): { k: ChipKind; n: number }[] {
  const c = new Map<ChipKind, number>();
  for (const p of run.parts) {
    const k = kindOf(p);
    c.set(k, (c.get(k) ?? 0) + 1);
  }
  return KIND_ORDER.map((k) => ({ k, n: c.get(k) ?? 0 })).filter(({ n }) => n > 0);
}

export const failedCount = (run: Run) => run.steps.filter((s) => s.it.status === 'failed').length;
export const needsYou = (run: Run) => run.steps.some((s) => !!s.it.permission);

/**
 * Groups consecutive tool calls (with the thoughts between them) into runs. A run needs at least [minSteps] tool calls to be worth
 * folding; shorter stretches stay as plain rows. Every other item is its own row.
 */
export function groupRows(items: ChatItemDto[], minSteps = 2): Row[] {
  const rows: Row[] = [];
  let buf: ChatItemDto[] = [];
  const flush = () => {
    const [first] = buf;
    if (!first) return;
    const parts: RunPart[] = buf.map((it) => (it.kind === 'tool' ? { step: describe(it) } : { thought: it }));
    const steps = parts.flatMap((p) => (p.step ? [p.step] : []));
    const key = 'run-' + first.id;
    if (steps.length >= minSteps) rows.push({ key, run: { key, parts, steps }, last: false });
    else for (const it of buf) rows.push({ key: it.id, it, last: false });
    buf = [];
  };
  for (const it of items) {
    if (it.kind === 'tool' || it.kind === 'thought') buf.push(it);
    else {
      flush();
      rows.push({ key: it.id, it, last: false });
    }
  }
  flush();
  const lastRow = rows.at(-1);
  if (lastRow) lastRow.last = true;
  return rows;
}
