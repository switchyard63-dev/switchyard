import { ChatItemDto } from '../../models/chat';
import { row } from './sample-rows';
import { sampleSubagents } from './sample-subagents';
import { sampleToolRows } from './sample-tool-rows';

export function sampleChatItems(id: string): ChatItemDto[] {
  const items = [
    ...(id === 't1' ? sampleSubagents() : []),
    ...conversation(),
    row('ip', 'plan', { entries: planEntries() }),
    ...sampleToolRows(id === 't2'),
  ];
  // The Done task has no agent plan, so its Progress comes from ticket files.
  return items.filter((item) => !(id === 't3' && item.kind === 'plan'));
}

function conversation(): ChatItemDto[] {
  return [
    row('i1', 'user', {
      text: 'Add an export button to the orders page and an endpoint to back it',
    }),
    row('i1b', 'user', {
      text: 'Here is the design\n📎 design.png',
    }),
    row('i2', 'agent', {
      text: "I'll start with the API route, then wire the button.\n\nPlan:\n- Add `GET /orders/export` to **orders-api**\n- Add the button in `OrdersPage`",
    }),
    row('i2b', 'agent', {
      text: 'Checklist:\n- [x] Add the route\n- [ ] Add the button\n\n| Loaf | Price |\n|---|---|\n| Warburtons (400g) | about £1.00 |\n| Hovis (400g) | about £1.16 |\n\nSources:\n- [Trolley grocery price index: Bread](https://www.trolley.co.uk/grocery-price-index/?category=Bread)\n- *Done* and ~~old~~ see https://example.com/docs.',
    }),
  ];
}

function planEntries(): ChatItemDto['entries'] {
  return [
    {
      content: 'Step 0: scaffold the project',
      status: 'completed',
      startedAt: Date.now() - 600000,
      doneAt: Date.now() - 480000,
    },
    {
      content: 'Step 1: add the registry store',
      status: 'completed',
      startedAt: Date.now() - 480000,
      doneAt: Date.now() - 300000,
    },
    {
      content: 'Step 2: worktree service',
      status: 'in_progress',
      startedAt: Date.now() - 60000,
      doneAt: null,
    },
    { content: 'Step 3: chat over ACP', status: 'pending' },
    { content: 'Step 4: review comments', status: 'pending' },
  ] as ChatItemDto['entries'];
}
