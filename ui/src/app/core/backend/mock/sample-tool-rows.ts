import { ChatItemDto } from '../../models/chat';
import { row } from './sample-rows';

/** The agent's tool calls. The last one waits for permission in one Task, and runs in the others. */
export function sampleToolRows(waits: boolean): ChatItemDto[] {
  return [...commandRows(), editRow(), testRow(waits)];
}

function commandRows(): ChatItemDto[] {
  return [
    row('i3', 'tool', {
      title: 'Read orders-api/src/routes/orders.ts',
      toolKind: 'read',
      status: 'completed',
    }),
    row('i3a', 'tool', {
      title: 'cd /c/code/orders-api && grep -n "requireAuth" src/routes/orders.ts | head',
      toolKind: 'execute',
      status: 'completed',
    }),
    row('i3b', 'tool', {
      title: "sed -i 's/a/b/' src/lib/csv.ts",
      toolKind: 'execute',
      status: 'completed',
    }),
    row('i3c', 'tool', {
      title: "cat > src/lib/export.ts <<'EOF' export const x = 1; EOF",
      toolKind: 'execute',
      status: 'completed',
    }),
  ];
}

function editRow(): ChatItemDto {
  return row('i4', 'tool', {
    title: 'Edit orders-api/src/routes/orders.ts',
    toolKind: 'edit',
    status: 'completed',
    diffs: [exportRouteDiff()],
  });
}

function testRow(waits: boolean): ChatItemDto {
  return row('i5', 'tool', {
    title: 'Run npm test -- orders',
    toolKind: 'execute',
    status: waits ? 'pending' : 'in_progress',
    permission: waits ? permissionRequest() : null,
  });
}

function permissionRequest(): ChatItemDto['permission'] {
  return {
    requestId: 'p1',
    options: [
      { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
      { optionId: 'reject', name: 'Deny', kind: 'reject_once' },
    ],
  };
}

function exportRouteDiff(): ChatItemDto['diffs'][number] {
  return {
    path: 'orders-api/src/routes/orders.ts',
    added: 6,
    removed: 1,
    isNew: false,
    lines: [
      { t: ' ', text: "router.get('/orders', list);" },
      { t: '-', text: "router.post('/orders', create);" },
      { t: '+', text: "router.get('/orders/export', async (req, res) => {" },
      { t: '+', text: '  const rows = await repo.all();' },
      { t: '+', text: "  res.type('text/csv').send(toCsv(rows));" },
      { t: '+', text: '});' },
      { t: '+', text: "router.post('/orders', create);" },
    ],
  } as ChatItemDto['diffs'][number];
}
