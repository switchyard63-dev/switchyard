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

/** What the context is made of. The agent only reports the total, so the parts are estimated from the visible conversation. */
export function contextParts(items: readonly ChatItemDto[], used: number | undefined): ContextParts {
  const part = (name: string, colour: string, length: (item: ChatItemDto) => number): ChartRow => {
    const characters = items.reduce((total, item) => total + length(item), 0);
    return { name, colour, values: [Math.round(characters / CHARACTERS_PER_TOKEN)] };
  };
  const text = (kind: ChatItemDto['kind']) => (item: ChatItemDto) => (item.kind === kind ? item.text.length : 0);
  const rows = [
    part('Your messages', 'var(--context-user)', text('user')),
    part('Agent replies', 'var(--context-agent)', text('agent')),
    part('Thinking', 'var(--context-thought)', text('thought')),
    part('Tool output', 'var(--context-tool)', (item) =>
      item.kind === 'tool' ? item.title.length + item.output.length : 0,
    ),
    part('File edits', 'var(--context-edit)', (item) =>
      item.kind === 'tool' && item.diffs.length ? JSON.stringify(item.diffs).length : 0,
    ),
  ].filter((row) => row.values[0]);
  const estimate = rows.reduce((total, row) => total + (row.values[0] ?? 0), 0);

  let note =
    'The agent does not report context use, so these are estimates from the conversation (about 4 characters per token).';
  if (used !== undefined && used > estimate) {
    rows.push({
      name: 'System prompt, tools, files (not itemised)',
      colour: 'var(--context-rest)',
      values: [used - estimate],
    });
    note =
      'The agent reports only the total. The parts are estimated from the conversation at about 4 characters per token; the remainder is everything the agent adds itself.';
  } else if (used !== undefined)
    note = 'The estimate from the conversation is larger than the reported total, so treat the split as rough.';
  const chart: ChartData = { rowName: 'Part', series: [{ name: 'Tokens' }], rows, format: tokens };
  return { chart: rows.length ? chart : null, note };
}
