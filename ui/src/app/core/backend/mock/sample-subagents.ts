import { ChatItemDto } from '../../models/chat';
import { BLANK } from './sample-rows';

/** Two sub-agents for the browser preview: one finished with three calls, one still running. */
export function sampleSubagents(): ChatItemDto[] {
  const now = Date.now();
  return [...finished(now), ...running(now)];
}

function finished(now: number): ChatItemDto[] {
  return [
    {
      ...BLANK,
      id: 'sa1',
      kind: 'tool',
      title: 'Task',
      toolKind: 'think',
      status: 'completed',
      subagent: true,
      agentType: 'code-reviewer',
      desc: 'Review the export endpoint',
      text: 'Review the new GET /orders/export route for auth, paging and CSV escaping.',
      startedAt: now - 300000,
      doneAt: now - 210000,
      output:
        'Looks right. Two notes: the route is missing the auth guard, and values starting with = should be escaped.',
    },
    {
      ...BLANK,
      id: 'sa1a',
      kind: 'tool',
      title: 'Read orders-api/src/routes/orders.ts',
      toolKind: 'read',
      status: 'completed',
      parentId: 'sa1',
    },
    {
      ...BLANK,
      id: 'sa1b',
      kind: 'tool',
      title: 'Grep requireAuth',
      toolKind: 'search',
      status: 'completed',
      parentId: 'sa1',
    },
    {
      ...BLANK,
      id: 'sa1c',
      kind: 'tool',
      title: 'Read orders-api/src/lib/csv.ts',
      toolKind: 'read',
      status: 'completed',
      parentId: 'sa1',
    },
  ];
}

function running(now: number): ChatItemDto[] {
  return [
    {
      ...BLANK,
      id: 'sa2',
      kind: 'tool',
      title: 'Task',
      toolKind: 'think',
      status: 'in_progress',
      subagent: true,
      agentType: 'test-writer',
      desc: 'Write tests for the export button',
      text: 'Add component tests for OrdersPage export.',
      startedAt: now - 45000,
    },
    {
      ...BLANK,
      id: 'sa2a',
      kind: 'tool',
      title: 'Read web-ui/src/app/orders.page.ts',
      toolKind: 'read',
      status: 'completed',
      parentId: 'sa2',
    },
    {
      ...BLANK,
      id: 'sa2b',
      kind: 'tool',
      title: 'Edit web-ui/src/app/orders.page.spec.ts',
      toolKind: 'edit',
      status: 'in_progress',
      parentId: 'sa2',
    },
  ];
}
