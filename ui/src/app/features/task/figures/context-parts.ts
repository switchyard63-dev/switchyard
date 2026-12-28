import { ChatItemDto } from '../../../core/models/chat';
import { ChartData, ChartRow } from '../../../shared/chart/chart-data';
import { tokens } from '../../../shared/format/tokens';

const CHARACTERS_PER_TOKEN = 4;

export interface ContextParts {
  /** Null while there is nothing in the conversation. */
  chart: ChartData | null;
  /** How far the figures can be trusted. */
  note: string;
}

type Length = (item: ChatItemDto) => number;

const textOf =
  (kind: ChatItemDto['kind']): Length =>
  (item) =>
    item.kind === kind ? item.text.length : 0;

/** What can be seen of the conversation: a name, a colour and how many characters of each item belong to it. */
const PARTS: readonly (readonly [name: string, colour: string, length: Length])[] = [
  ['Your messages', 'var(--context-user)', textOf('user')],
  ['Agent replies', 'var(--context-agent)', textOf('agent')],
  ['Thinking', 'var(--context-thought)', textOf('thought')],
  ['Tool output', 'var(--context-tool)', (item) => (item.kind === 'tool' ? item.title.length + item.output.length : 0)],
  [
    'File edits',
    'var(--context-edit)',
    (item) => (item.kind === 'tool' && item.diffs.length ? JSON.stringify(item.diffs).length : 0),
  ],
];

function estimatedRows(items: readonly ChatItemDto[]): ChartRow[] {
  return PARTS.map(([name, colour, length]) => {
    const characters = items.reduce((total, item) => total + length(item), 0);
    return { name, colour, values: [Math.round(characters / CHARACTERS_PER_TOKEN)] };
  }).filter((row) => row.values[0]);
}

function noteFor(used: number | undefined, estimate: number): string {
  if (used === undefined)
    return 'The agent does not report context use, so these are estimates from the conversation (about 4 characters per token).';
  if (used > estimate)
    return 'The agent reports only the total. The parts are estimated from the conversation at about 4 characters per token; the remainder is everything the agent adds itself.';
  return 'The estimate from the conversation is larger than the reported total, so treat the split as rough.';
}

/** What the context is made of. The agent only reports the total, so the parts are estimated from the visible conversation. */
export function contextParts(items: readonly ChatItemDto[], used: number | undefined): ContextParts {
  const rows = estimatedRows(items);
  const estimate = rows.reduce((total, row) => total + (row.values[0] ?? 0), 0);
  if (used !== undefined && used > estimate)
    rows.push({
      name: 'System prompt, tools, files (not itemised)',
      colour: 'var(--context-rest)',
      values: [used - estimate],
    });
  const chart: ChartData = { rowName: 'Part', series: [{ name: 'Tokens' }], rows, format: tokens };
  return { chart: rows.length ? chart : null, note: noteFor(used, estimate) };
}
