import { ChatItemDto } from '../../../core/models/chat';

/** What a tool call did, in the words people use. Drives the Summary, Timeline and Chips views of a run of tool calls. */
export type StepKind = 'read' | 'find' | 'edit' | 'new' | 'run' | 'web' | 'other';
export type ChipKind = StepKind | 'think';

export interface Step {
  call: ChatItemDto;
  kind: StepKind;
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
  item?: ChatItemDto;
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

const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const clip = (text: string, length: number) => (text.length > length ? text.slice(0, length - 1) + '…' : text);

/** The command as the person would type it: no backticks, no leading "cd somewhere &&". */
export function cleanCommand(title: string): string {
  let command = title.trim();
  if (command.startsWith('`') && command.endsWith('`') && command.length > 1) command = command.slice(1, -1);
  return command
    .replace(/^Run\s+/i, '')
    .replace(/^\s*cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*/, '')
    .trim();
}

/** The last thing in the first command that looks like a file name, ignoring anything in quotes. */
function lastFile(command: string): string {
  const first = command.replace(/(&&|;|\|).*$/s, '').replace(/"[^"]*"|'[^']*'/g, ' ');
  const files = first
    .split(/\s+/)
    .filter((word) => /^[\w.@~/\\-]+\.[A-Za-z0-9]{1,8}$/.test(word) || /[\\/]/.test(word));
  return fileName(files.at(-1) ?? '');
}

function viaCommand(line: string): { kind: StepKind; target: string } {
  const command = line.trim();
  if (/^(sed\s+(-[a-zA-Z]*i|--in-place)|perl\s+-\w*i)\b/.test(command))
    return { kind: 'edit', target: lastFile(command) || 'files' };
  const [, written] = command.match(/^cat\s*>>?\s*(\S+)/) ?? command.match(/\btee\s+(?:-a\s+)?(\S+)/) ?? [];
  if (written) return { kind: 'new', target: fileName(written) };
  if (/^(node|python3?|py|ruby|bash|sh)\s+-?\s*<</.test(command) || /^(node|python3?)\s+-e\b/.test(command))
    return { kind: 'run', target: 'a script' };
  if (/^(sed\s+-n|cat|head|tail|less|more|ls|dir|wc|stat|type|tree)\b/.test(command))
    return { kind: 'read', target: lastFile(command) || clip(command, 50) };
  if (/^(grep|rg|ag|find|fd|ack)\b/.test(command) || /^git\s+(grep|log|status|diff|show|branch)\b/.test(command)) {
    const [, inDouble, inSingle] = /"([^"]+)"|'([^']+)'/.exec(command) ?? [];
    return {
      kind: 'find',
      target: clip((inDouble ?? inSingle ?? command.replace(/^\S+(\s+-\S+)*\s*/, '')) || command, 50),
    };
  }
  return { kind: 'run', target: clip(command, 60) };
}

/** Turns one tool call into a kind, a plain-English verb and a short target. Never throws; anything unknown becomes "Ran <command>". */
export function describe(call: ChatItemDto): Step {
  const raw = (call.title || call.toolKind || '').trim();
  const make = (kind: StepKind, target: string, verb = VERB[kind]): Step => ({
    call,
    kind,
    verb,
    target: target || raw,
    raw,
  });
  if (call.subagent) return make('other', call.agentType || call.desc || 'a sub-agent', 'Asked');
  const [firstDiff] = call.diffs;
  if (firstDiff) {
    const more = call.diffs.length > 1 ? ' +' + (call.diffs.length - 1) + ' more' : '';
    return make(call.diffs.every((diff) => diff.isNew) ? 'new' : 'edit', fileName(firstDiff.path) + more);
  }
  const [, name, args = ''] =
    /^(Read|Edit|MultiEdit|Write|NotebookEdit|Grep|Glob|WebFetch|WebSearch|Fetch|Search)\b\s*(.*)$/i.exec(raw) ?? [];
  if (name) {
    const tool = name.toLowerCase();
    const rest = args.replace(/[`"']/g, '').trim();
    if (tool === 'read') return make('read', fileName(rest.replace(/\s+\(.*$/, '')));
    if (tool === 'edit' || tool === 'multiedit' || tool === 'notebookedit') return make('edit', fileName(rest));
    if (tool === 'write') return make('new', fileName(rest));
    if (tool === 'grep' || tool === 'glob' || tool === 'search') return make('find', clip(rest, 50));
    return make('web', clip(rest, 50));
  }
  const location = call.locations[0];
  switch (call.toolKind) {
    case 'read':
      return make('read', location ? fileName(location) : clip(raw, 50));
    case 'search':
      return make('find', clip(raw, 50));
    case 'edit':
    case 'delete':
    case 'move':
      return make('edit', location ? fileName(location) : clip(raw, 50));
    case 'fetch':
      return make('web', clip(raw, 50));
    case 'think':
      return make('other', clip(raw, 50), '');
  }
  const guess = viaCommand(cleanCommand(raw));
  return make(guess.kind, guess.target);
}

const plural = (count: number, one: string, many: string) => count + ' ' + (count === 1 ? one : many);

/** "Explored 4 places, changed 4 files, ran 1 command" */
export function summarise(run: Run): string {
  const byKind: Partial<Record<StepKind, number>> = {};
  for (const step of run.steps) byKind[step.kind] = (byKind[step.kind] ?? 0) + 1;
  const explored = (byKind.read ?? 0) + (byKind.find ?? 0) + (byKind.web ?? 0);
  const changed = new Set(
    run.steps.filter((step) => step.kind === 'edit' || step.kind === 'new').map((step) => step.target),
  ).size;
  const ran = byKind.run ?? 0;
  const parts: string[] = [];
  if (explored) parts.push('explored ' + plural(explored, 'place', 'places'));
  if (changed) parts.push('changed ' + plural(changed, 'file', 'files'));
  if (ran) parts.push('ran ' + plural(ran, 'command', 'commands'));
  if (!parts.length) return plural(run.steps.length, 'step', 'steps');
  const sentence = parts.join(', ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export const kindOf = (part: RunPart): ChipKind => (part.step ? part.step.kind : 'think');

/** A tool call's status in a word, for those who cannot see its dot. */
export function statusName(status: string): string {
  return status === 'failed' ? 'Failed' : status === 'completed' ? 'Done' : 'Running';
}

export function counts(run: Run): { kind: ChipKind; count: number }[] {
  const byKind = new Map<ChipKind, number>();
  for (const part of run.parts) {
    const kind = kindOf(part);
    byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
  }
  return KIND_ORDER.map((kind) => ({ kind, count: byKind.get(kind) ?? 0 })).filter(({ count }) => count > 0);
}

export const failedCount = (run: Run) => run.steps.filter((step) => step.call.status === 'failed').length;
export const needsYou = (run: Run) => run.steps.some((step) => !!step.call.permission);

/**
 * Groups consecutive tool calls (with the thoughts between them) into runs. A run needs at least [minSteps] tool calls to be worth
 * folding; shorter stretches stay as plain rows. Every other item is its own row.
 */
export function groupRows(items: ChatItemDto[], minSteps = 2): Row[] {
  const rows: Row[] = [];
  let waiting: ChatItemDto[] = [];
  const flush = () => {
    const [first] = waiting;
    if (!first) return;
    const parts: RunPart[] = waiting.map((item) =>
      item.kind === 'tool' ? { step: describe(item) } : { thought: item },
    );
    const steps = parts.flatMap((part) => (part.step ? [part.step] : []));
    const key = 'run-' + first.id;
    if (steps.length >= minSteps) rows.push({ key, run: { key, parts, steps }, last: false });
    else for (const item of waiting) rows.push({ key: item.id, item, last: false });
    waiting = [];
  };
  for (const item of items) {
    if (item.kind === 'tool' || item.kind === 'thought') waiting.push(item);
    else {
      flush();
      rows.push({ key: item.id, item, last: false });
    }
  }
  flush();
  const lastRow = rows.at(-1);
  if (lastRow) lastRow.last = true;
  return rows;
}
