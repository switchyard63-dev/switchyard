import { ChatItemDto } from '../../models/chat';

/** A chat row with nothing in it; each kind of row fills in its own part. */
export const BLANK: Omit<ChatItemDto, 'id' | 'kind'> = {
  text: '',
  title: '',
  toolKind: '',
  status: '',
  output: '',
  diffs: [],
  locations: [],
  entries: [],
  permission: null,
  startedAt: 0,
  doneAt: null,
  subagent: false,
  agentType: '',
  desc: '',
  parentId: null,
};

/** A row as the older sample rows are written: without the fields that BLANK adds for timing and sub-agents. */
export function row(id: string, kind: ChatItemDto['kind'], more: Partial<ChatItemDto> = {}): ChatItemDto {
  const empty = { text: '', title: '', toolKind: '', status: '', output: '' };
  const none = { diffs: [], locations: [], entries: [], permission: null };
  return { id, kind, ...empty, ...none, ...more } as ChatItemDto;
}
