import { ChatItemDto } from './types';

/** What a tool call did, in the words people use. Drives the Summary, Timeline and Chips views of a run of tool calls. */
export type ToolView = 'classic' | 'summary' | 'timeline' | 'chips';
/** The ways a run of commands can be shown in the chat, chosen in Settings. */
export const TOOL_VIEWS: readonly (readonly [ToolView, string, string])[] = [
  ['classic', 'Classic', 'One row for every command.'],
  ['summary', 'Summary', 'One card per run of commands, with a plain-English line. Click to see the steps.'],
  ['timeline', 'Timeline', 'A coloured rail with one line per step.'],
  ['chips', 'Chips', 'A coloured chip per kind of step, with counts. Click a chip to list those steps.'],
];
export const isToolView = (v: unknown): v is ToolView => TOOL_VIEWS.some(([id]) => id === v);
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
  const first = cmd.split(/&&|;|\|/)[0].replace(/"[^"]*"|'[^']*'/g, ' ');
  const files = first.split(/\s+/).filter((t) => /^[\w.@~/\\-]+\.[A-Za-z0-9]{1,8}$/.test(t) || /[\\/]/.test(t));
  return files.length ? base(files[files.length - 1]) : '';
}

function viaCommand(cmd: string): { k: StepKind; target: string } {
  const c = cmd.trim();
  if (/^(sed\s+(-[a-zA-Z]*i|--in-place)|perl\s+-\w*i)\b/.test(c)) return { k: 'edit', target: lastFile(c) || 'files' };
  const w = c.match(/^cat\s*>>?\s*(\S+)/) ?? c.match(/\btee\s+(?:-a\s+)?(\S+)/);
  if (w) return { k: 'new', target: base(w[1]) };
  if (/^(node|python3?|py|ruby|bash|sh)\s+-?\s*<</.test(c) || /^(node|python3?)\s+-e\b/.test(c))
    return { k: 'run', target: 'a script' };
  if (/^(sed\s+-n|cat|head|tail|less|more|ls|dir|wc|stat|type|tree)\b/.test(c))
    return { k: 'read', target: lastFile(c) || clip(c, 50) };
  if (/^(grep|rg|ag|find|fd|ack)\b/.test(c) || /^git\s+(grep|log|status|diff|show|branch)\b/.test(c)) {
    const q = c.match(/"([^"]+)"|'([^']+)'/);
    return { k: 'find', target: clip(q ? (q[1] ?? q[2]) : c.replace(/^\S+(\s+-\S+)*\s*/, '') || c, 50) };
  }
  return { k: 'run', target: clip(c, 60) };
}

/** Turns one tool call into a kind, a plain-English verb and a short target. Never throws; anything unknown becomes "Ran <command>". */
export function describe(it: ChatItemDto): Step {
  const raw = (it.title || it.toolKind || '').trim();
  const make = (k: StepKind, target: string, verb = VERB[k]): Step => ({ it, k, verb, target: target || raw, raw });
  if (it.subagent) return make('other', it.agentType || it.desc || 'a sub-agent', 'Asked');
  if (it.diffs.length) {
    const more = it.diffs.length > 1 ? ' +' + (it.diffs.length - 1) + ' more' : '';
    return make(it.diffs.every((d) => d.isNew) ? 'new' : 'edit', base(it.diffs[0].path) + more);
  }
  const named = raw.match(
    /^(Read|Edit|MultiEdit|Write|NotebookEdit|Grep|Glob|WebFetch|WebSearch|Fetch|Search)\b\s*(.*)$/i,
  );
  if (named) {
    const tool = named[1].toLowerCase(),
      rest = named[2].replace(/[`"']/g, '').trim();
    if (tool === 'read') return make('read', base(rest.split(/\s+\(/)[0]));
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
  return s[0].toUpperCase() + s.slice(1);
}

export function counts(run: Run): { k: ChipKind; n: number }[] {
  const c = new Map<ChipKind, number>();
  for (const p of run.parts) {
    const k: ChipKind = p.step ? p.step.k : 'think';
    c.set(k, (c.get(k) ?? 0) + 1);
  }
  return KIND_ORDER.filter((k) => c.has(k)).map((k) => ({ k, n: c.get(k)! }));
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
    if (!buf.length) return;
    const parts: RunPart[] = buf.map((it) => (it.kind === 'tool' ? { step: describe(it) } : { thought: it }));
    const steps = parts.flatMap((p) => (p.step ? [p.step] : []));
    if (steps.length >= minSteps)
      rows.push({ key: 'run-' + buf[0].id, run: { key: 'run-' + buf[0].id, parts, steps }, last: false });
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
  if (rows.length) rows[rows.length - 1].last = true;
  return rows;
}
