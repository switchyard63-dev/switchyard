export type ToolView = 'classic' | 'summary' | 'timeline' | 'chips';
/** The ways a run of commands can be shown in the chat, chosen in Settings. */
export const TOOL_VIEWS: readonly (readonly [ToolView, string, string])[] = [
  ['classic', 'Classic', 'One row for every command.'],
  ['summary', 'Summary', 'One card per run of commands, with a plain-English line. Click to see the steps.'],
  ['timeline', 'Timeline', 'A coloured rail with one line per step.'],
  ['chips', 'Chips', 'A coloured chip per kind of step, with counts. Click a chip to list those steps.'],
];
export const isToolView = (value: unknown): value is ToolView => TOOL_VIEWS.some(([id]) => id === value);
