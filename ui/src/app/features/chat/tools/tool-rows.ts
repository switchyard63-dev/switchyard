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

/** `cd somewhere &&` in front of a command. */
const CHANGE_FOLDER = /^\s*cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/;
const EDITS_IN_PLACE = /^(?:sed\s+(?:-[a-zA-Z]*i|--in-place)|perl\s+-\w*i)\b/;
const REDIRECTS_TO_FILE = /^cat\s*>>?\s*(\S+)/;
const PIPES_TO_FILE = /\btee\s+(?:-a\s+)?(\S+)/;
const FEEDS_A_SCRIPT = /^(node|python3?|py|ruby|bash|sh)\s+-?\s*<</;
const INLINE_SCRIPT = /^(node|python3?)\s+-e\b/;
const READS_FILES = /^(sed\s+-n|cat|head|tail|less|more|ls|dir|wc|stat|type|tree)\b/;
const SEARCHES_FILES = /^(grep|rg|ag|find|fd|ack)\b/;
const SEARCHES_GIT = /^git\s+(grep|log|status|diff|show|branch)\b/;
const QUOTED = /"(?<inDouble>[^"]+)"|'(?<inSingle>[^']+)'/;
/** A call titled like one of the agent's own tools. */
const TOOL_TITLE =
  /^(?<tool>Read|Edit|MultiEdit|Write|NotebookEdit|Grep|Glob|WebFetch|WebSearch|Fetch|Search)\b\s*(?<args>.*)$/i;
const NAME_WITH_EXTENSION = /^[\w.@~/\\-]+\.[A-Za-z0-9]{1,8}$/;
const HAS_SLASH = /[\\/]/;
const TOOL_KIND: Partial<Record<string, StepKind>> = {
  read: 'read',
  edit: 'edit',
  multiedit: 'edit',
  notebookedit: 'edit',
  write: 'new',
  grep: 'find',
  glob: 'find',
  search: 'find',
  webfetch: 'web',
  websearch: 'web',
  fetch: 'web',
};

/** The command as the person would type it: no backticks, no leading "cd somewhere &&". */
export function cleanCommand(title: string): string {
  let command = title.trim();
  if (command.startsWith('`') && command.endsWith('`') && command.length > 1) command = command.slice(1, -1);
  return command
    .replace(/^Run\s+/i, '')
    .replace(CHANGE_FOLDER, '')
    .trim();
}

/** The last thing in the first command that looks like a file name, ignoring anything in quotes. */
function lastFile(command: string): string {
  const first = command.replace(/(&&|;|\|).*$/s, '').replace(/"[^"]*"|'[^']*'/g, ' ');
  const files = first.split(/\s+/).filter((word) => NAME_WITH_EXTENSION.test(word) || HAS_SLASH.test(word));
  return fileName(files.at(-1) ?? '');
}

/** What a call did and to what. The verb is only given when the kind's usual one does not fit. */
interface Reading {
  kind: StepKind;
  target: string;
  verb?: string;
}

const isScript = (command: string) => FEEDS_A_SCRIPT.test(command) || INLINE_SCRIPT.test(command);
const isSearch = (command: string) => SEARCHES_FILES.test(command) || SEARCHES_GIT.test(command);

/** The quoted text being searched for, or else what follows the program and its options. */
function searchedFor(command: string): string {
  const { inDouble, inSingle } = QUOTED.exec(command)?.groups ?? {};
  return clip((inDouble ?? inSingle ?? command.replace(/^\S+(\s+-\S+)*\s*/, '')) || command, 50);
}

function viaCommand(line: string): Reading {
  const command = line.trim();
  if (EDITS_IN_PLACE.test(command)) return { kind: 'edit', target: lastFile(command) || 'files' };
  const [, written] = command.match(REDIRECTS_TO_FILE) ?? command.match(PIPES_TO_FILE) ?? [];
  if (written) return { kind: 'new', target: fileName(written) };
  if (isScript(command)) return { kind: 'run', target: 'a script' };
  if (READS_FILES.test(command)) return { kind: 'read', target: lastFile(command) || clip(command, 50) };
  if (isSearch(command)) return { kind: 'find', target: searchedFor(command) };
  return { kind: 'run', target: clip(command, 60) };
}

function viaDiffs({ diffs }: ChatItemDto): Reading | undefined {
  const [first] = diffs;
  if (!first) return undefined;
  const more = diffs.length > 1 ? ' +' + (diffs.length - 1) + ' more' : '';
  return { kind: diffs.every((diff) => diff.isNew) ? 'new' : 'edit', target: fileName(first.path) + more };
}

function viaTitle(raw: string): Reading | undefined {
  const { tool: name, args = '' } = TOOL_TITLE.exec(raw)?.groups ?? {};
  const kind = name && TOOL_KIND[name.toLowerCase()];
  if (!kind) return undefined;
  const rest = args.replace(/[`"']/g, '').trim();
  if (kind === 'find' || kind === 'web') return { kind, target: clip(rest, 50) };
  // A read may say which lines.
  return { kind, target: fileName(kind === 'read' ? rest.replace(/\s+\(.*$/, '') : rest) };
}

/** By the kind and place the agent reported, for a title that says nothing. */
function viaToolKind({ toolKind, locations }: ChatItemDto, raw: string): Reading | undefined {
  const file = locations[0] ? fileName(locations[0]) : clip(raw, 50);
  switch (toolKind) {
    case 'read':
      return { kind: 'read', target: file };
    case 'search':
      return { kind: 'find', target: clip(raw, 50) };
    case 'edit':
    case 'delete':
    case 'move':
      return { kind: 'edit', target: file };
    case 'fetch':
      return { kind: 'web', target: clip(raw, 50) };
    case 'think':
      return { kind: 'other', target: clip(raw, 50), verb: '' };
  }
  return undefined;
}

function readingOf(call: ChatItemDto, raw: string): Reading {
  if (call.subagent) return { kind: 'other', target: call.agentType || call.desc || 'a sub-agent', verb: 'Asked' };
  return viaDiffs(call) ?? viaTitle(raw) ?? viaToolKind(call, raw) ?? viaCommand(cleanCommand(raw));
}

/** Turns one tool call into a kind, a plain-English verb and a short target. Never throws; anything unknown becomes "Ran <command>". */
export function describe(call: ChatItemDto): Step {
  const raw = (call.title || call.toolKind || '').trim();
  const { kind, target, verb = VERB[kind] } = readingOf(call, raw);
  return { call, kind, verb, target: target || raw, raw };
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
  if (status === 'failed') return 'Failed';
  return status === 'completed' ? 'Done' : 'Running';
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

/** The rows for a stretch of tool calls and thoughts: one run, or each on its own when it has too few calls. */
function rowsFor(stretch: readonly ChatItemDto[], minSteps: number): Row[] {
  const [first] = stretch;
  if (!first) return [];
  const parts: RunPart[] = stretch.map((item) => (item.kind === 'tool' ? { step: describe(item) } : { thought: item }));
  const steps = parts.flatMap((part) => (part.step ? [part.step] : []));
  const key = 'run-' + first.id;
  if (steps.length >= minSteps) return [{ key, run: { key, parts, steps }, last: false }];
  return stretch.map((item) => ({ key: item.id, item, last: false }));
}

/**
 * Groups consecutive tool calls (with the thoughts between them) into runs. A run needs at least [minSteps] tool calls to be worth
 * folding; shorter stretches stay as plain rows. Every other item is its own row.
 */
export function groupRows(items: ChatItemDto[], minSteps = 2): Row[] {
  const rows: Row[] = [];
  let waiting: ChatItemDto[] = [];
  const flush = () => {
    rows.push(...rowsFor(waiting, minSteps));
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
