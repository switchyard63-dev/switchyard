import { CommandName, EventName, Events, RequestOf, ReplyOf } from './commands';
import { ChatItemDto, ChatDto } from '../models/chat';
import { StatsDto } from '../models/usage';
import { AppState } from '../models/app-state';
import { PushResultDto } from '../models/changes';
import { RepoDto } from '../models/workspace';
import { SettingsDto } from '../models/settings';
import { Status, TaskDto } from '../models/task';

/** A command with its own payload, so that each case below knows what it was sent. */
type Call = { [K in CommandName]: { type: K; p: RequestOf<K> } }[CommandName];

/** Fake plugin for running the UI in a normal browser. Only the calls the screens need. */
const CF = (path: string, kind: string, added: number, removed: number) => ({
  path,
  kind,
  added,
  removed,
  untracked: false,
  oldPath: null,
});
const REPO = (id: string, name: string, path: string, defaultBranch: string): RepoDto => ({
  id,
  name,
  path,
  defaultBranch,
  instructions: '',
  runCommand: '',
  setupCommand: '',
  runUrl: '',
});
/** A chat row with nothing in it; each kind of row fills in its own part. */
const BLANK: Omit<ChatItemDto, 'id' | 'kind'> = {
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
/** More changed files for the browser preview, so the Changes tab layouts have something to group. */
const MORE_CHANGES = {
  web: [
    CF('src/app/orders/export.component.ts', 'A', 64, 0),
    CF('src/app/orders/export.component.html', 'A', 18, 0),
    CF('src/app/orders/export.component.spec.ts', 'A', 71, 0),
    CF('src/app/orders/orders.page.ts', 'M', 14, 3),
    CF('src/app/shared/csv.ts', 'M', 41, 12),
    CF('src/app/shared/legacy-export.ts', 'D', 0, 96),
    CF('src/styles.scss', 'M', 9, 2),
    CF('package.json', 'M', 2, 1),
    CF('docs/exporting.md', 'A', 38, 0),
    CF('docs/orders.md', 'M', 24, 2),
  ],
  api: [
    CF('src/Orders.Api/Controllers/ExportController.cs', 'A', 88, 0),
    CF('src/Orders.Api/Services/CsvWriter.cs', 'A', 64, 0),
    CF('tests/Orders.Api.Tests/CsvWriterTests.cs', 'A', 77, 0),
    CF('src/Orders.Api/Services/OldReportBuilder.cs', 'D', 0, 143),
    CF('README.md', 'M', 7, 2),
  ],
};

export class MockBackend {
  private sub = '';
  /** Repos the mock treats as having no commits yet (id "r9" is one), and what the dialogs asked the backend to prepare. Read by the e2e. */
  private readonly emptyRepos = new Set<string>(['r9']);
  readonly prepared: { path: string; includeFiles: boolean; prepare: boolean }[] = [];
  private readonly s: AppState = {
    ide: 'Browser mock',
    activeWorkspaceId: 'w1',
    workspaces: [
      {
        id: 'w1',
        name: 'Shop',
        repos: [
          REPO('r1', 'web-ui', 'C:/src/web-ui', 'main'),
          REPO('r2', 'orders-api', 'C:/src/orders-api', 'main'),
          REPO('r3', 'orders-db', 'C:/src/orders-db', 'develop'),
        ],
      },
      {
        id: 'w2',
        name: 'Internal tools',
        repos: [REPO('r9', 'admin-portal', 'C:/src/admin-portal', 'main')],
      },
    ],
    tasks: [],
    hooks: {
      installed: false,
      disabledBySettings: false,
      configFile: '~/.copilot/hooks/switchyard.json',
      copilotExe: 'copilot',
      claudeAcp: 'npx -y @agentclientprotocol/claude-agent-acp',
      claudeExe: 'claude',
      ideMcpUrl: '',
      subagentModel: '',
    },
    ghosts: [],
  };
  private chats: Record<string, ChatDto> = {};
  private chatFor(id: string): ChatDto {
    return (this.chats[id] ??= {
      state: id === 't2' ? 'WAITING' : id === 't1' ? 'WORKING' : 'READY',
      sessionId: 's1',
      turnStartedAt: Date.now() - 42000,
      error: null,
      sides: {},
      stats: mockStats(id === 't1' ? 5 : id === 't2' ? 9 : 3),
      usage: {
        effortId: 'medium',
        efforts: [
          { id: 'low', name: 'Low', description: null },
          { id: 'medium', name: 'Medium', description: null },
          { id: 'high', name: 'High', description: null },
          { id: 'xhigh', name: 'Extra high', description: null },
          { id: 'max', name: 'Max', description: null },
        ],
        model: 'Claude Sonnet 4.5',
        modelId: 'sonnet',
        models: [
          {
            id: 'default',
            name: 'Default (recommended)',
            description: 'Opus 4.1 for complex work, Sonnet 4.5 for the rest',
          },
          { id: 'sonnet', name: 'Claude Sonnet 4.5', description: 'Best for everyday tasks' },
          { id: 'opus', name: 'Claude Opus 4.1', description: 'Most capable, for complex reasoning' },
          { id: 'haiku', name: 'Claude Haiku 4.5', description: 'Fastest, for quick answers' },
        ],
        contextUsed: 58000,
        contextSize: 200000,
        inputTokens: 91200,
        outputTokens: 14300,
        totalTokens: 105500,
        cost: 0.42,
        currency: 'USD',
      },
      commands: [
        { name: 'compact', description: 'Summarise the conversation to free context', hint: '' },
        { name: 'review', description: 'Review the changes', hint: 'what to review' },
        { name: 'init', description: 'Create project instructions', hint: '' },
      ],
      items: (
        [
          ...(id === 't1' ? mockSubagents() : []),
          {
            id: 'i1',
            kind: 'user',
            text: 'Add an export button to the orders page and an endpoint to back it',
            title: '',
            toolKind: '',
            status: '',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission: null,
          },
          {
            id: 'i1b',
            kind: 'user',
            text: 'Here is the design\n📎 design.png',
            title: '',
            toolKind: '',
            status: '',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission: null,
          },
          {
            id: 'i2',
            kind: 'agent',
            text: "I'll start with the API route, then wire the button.\n\nPlan:\n- Add `GET /orders/export` to **orders-api**\n- Add the button in `OrdersPage`",
            title: '',
            toolKind: '',
            status: '',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission: null,
          },
          {
            id: 'i2b',
            kind: 'agent',
            text: 'Checklist:\n- [x] Add the route\n- [ ] Add the button\n\n| Loaf | Price |\n|---|---|\n| Warburtons (400g) | about £1.00 |\n| Hovis (400g) | about £1.16 |\n\nSources:\n- [Trolley grocery price index: Bread](https://www.trolley.co.uk/grocery-price-index/?category=Bread)\n- *Done* and ~~old~~ see https://example.com/docs.',
            title: '',
            toolKind: '',
            status: '',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission: null,
          },
          {
            id: 'ip',
            kind: 'plan',
            text: '',
            title: '',
            toolKind: '',
            status: '',
            output: '',
            diffs: [],
            locations: [],
            permission: null,
            entries: [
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
            ],
          },
          {
            id: 'i3',
            kind: 'tool',
            text: '',
            title: 'Read orders-api/src/routes/orders.ts',
            toolKind: 'read',
            status: 'completed',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission: null,
          },
          {
            id: 'i3a',
            kind: 'tool',
            text: '',
            title: 'cd /c/code/orders-api && grep -n "requireAuth" src/routes/orders.ts | head',
            toolKind: 'execute',
            status: 'completed',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission: null,
          },
          {
            id: 'i3b',
            kind: 'tool',
            text: '',
            title: "sed -i 's/a/b/' src/lib/csv.ts",
            toolKind: 'execute',
            status: 'completed',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission: null,
          },
          {
            id: 'i3c',
            kind: 'tool',
            text: '',
            title: "cat > src/lib/export.ts <<'EOF' export const x = 1; EOF",
            toolKind: 'execute',
            status: 'completed',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission: null,
          },
          {
            id: 'i4',
            kind: 'tool',
            text: '',
            title: 'Edit orders-api/src/routes/orders.ts',
            toolKind: 'edit',
            status: 'completed',
            output: '',
            locations: [],
            entries: [],
            permission: null,
            diffs: [
              {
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
              },
            ],
          },
          {
            id: 'i5',
            kind: 'tool',
            text: '',
            title: 'Run npm test -- orders',
            toolKind: 'execute',
            status: id === 't2' ? 'pending' : 'in_progress',
            output: '',
            diffs: [],
            locations: [],
            entries: [],
            permission:
              id === 't2'
                ? {
                    requestId: 'p1',
                    options: [
                      { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
                      { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
                      { optionId: 'reject', name: 'Deny', kind: 'reject_once' },
                    ],
                  }
                : null,
          },
        ] as ChatItemDto[]
      ).filter((i) => !(id === 't3' && i.kind === 'plan')), // the Done task has no agent plan, so its Progress comes from ticket files
    });
  }
  constructor(private readonly emit: <E extends EventName>(e: E, p: Events[E]) => void) {
    this.s.tasks = [
      this.task('t1', 'TB-101', 'Add login', 'WORKING', 'Working', [3, 1, 0]),
      this.task('t2', 'TB-102', 'Order export', 'WAITING', 'Waiting on you', [2, 0, 0]),
      this.task('t3', 'TB-90', 'Fix footer', 'DONE', 'Done', [0, 0, 0]),
    ];
  }
  private task(id: string, ticket: string, title: string, status: Status, label: string, n: number[]): TaskDto {
    return {
      id,
      workspaceId: 'w1',
      ticket,
      title,
      slug: ticket.toLowerCase(),
      branch: 'switchyard/' + ticket.toLowerCase(),
      primaryRepoId: 'r1',
      status,
      statusLabel: label,
      agent: id === 't1' ? 'claude' : 'copilot',
      agentLabel: id === 't1' ? 'Claude Code' : 'GitHub Copilot CLI',
      inTerminal: false,
      ideDatabase: id === 't1',
      designDir: id === 't1' ? 'C:/design/shop' : '',
      databaseHint: id === 't1' ? 'shop-dev' : '',
      readOnlyRepos: id === 't1' ? [{ repoId: 'r9', name: 'shop-db', path: 'C:/repos/shop-db', branch: '' }] : [],
      source: 'HOOKS',
      createdAt: Date.now() - (id === 't3' ? 86400000 * 3 : id === 't2' ? 3600000 : 600000),
      doneAt: id === 't3' ? Date.now() - 86400000 * 2 : 0,
      portOffset: 100,
      unsentComments: id === 't1' ? 2 : 0,
      repos: this.demoRepos().map((r, i) => ({
        repoId: r.id,
        name: r.name,
        worktreePath: r.path + '.switchyard/' + ticket.toLowerCase(),
        baseBranch: r.defaultBranch,
        merged: status === 'DONE',
        pushed: false,
        mrUrl: '',
        running: false,
        setupDone: false,
        runUrl: null,
        isPrimary: i === 0,
        changed: n[i] ?? 0,
        ahead: n[i] ? 1 : 0,
        uncommitted: (n[i] ?? 0) > 1,
        error: null,
      })),
    };
  }
  private settings(): SettingsDto {
    return { copilotExe: 'copilot', claudeAcp: '', claudeExe: 'claude', ideMcpUrl: '', subagentModel: this.sub };
  }
  // The browser tests replace this method to watch or refuse a command.
  handle<K extends CommandName>(type: K, p: RequestOf<K>): Promise<unknown> {
    // Anything thrown while answering makes the promise fail, as a refusal by the plugin does.
    return new Promise((resolve) => resolve(this.answer({ type, p } as Call)));
  }
  /** The repos of the first Workspace, which all the example Tasks belong to. */
  private demoRepos(): RepoDto[] {
    return this.s.workspaces[0]?.repos ?? [];
  }
  private answer({ type, p }: Call): ReplyOf<CommandName> {
    switch (type) {
      case 'getState':
        return this.s;
      case 'setActiveWorkspace':
        this.s.activeWorkspaceId = p['id'];
        this.emit('state', { ...this.s });
        return { ...this.s };
      case 'planTask':
        return {
          slug: String(p['ticket']).toLowerCase(),
          branch:
            String(p['title'] || p['ticket'])
              .trim()
              .replace(/[^A-Za-z0-9._/-]+/g, '-')
              .replace(/-{2,}/g, '-')
              .replace(/^-|-$/g, '') || 'task',
          worktrees: p['repoIds'].map((id) => ({
            repoId: id,
            repoName: id,
            path: 'C:/src/' + id + '.switchyard/x',
            baseBranch: 'main',
          })),
        };
      case 'fileProgress':
        return p['taskId'] === 't3'
          ? {
              repoId: 'r1',
              source: '.scratch/footer',
              kind: 'tickets',
              steps: [
                { content: 'Fix the footer links', status: 'completed', path: '.scratch/footer/1-links.md', line: 1 },
                {
                  content: 'Centre the copyright line',
                  status: 'in_progress',
                  path: '.scratch/footer/2-centre.md',
                  line: 1,
                },
                { content: 'Add the cookie notice', status: 'pending', path: '.scratch/footer/10-cookies.md', line: 1 },
              ],
            }
          : null;
      case 'getChanges':
        return this.demoRepos().map((r, i) => ({
          repoId: r.id,
          merged: false,
          files:
            i === 0
              ? [
                  { path: 'src/login.ts', kind: 'A', added: 40, removed: 0, untracked: false, oldPath: null },
                  { path: 'src/app.ts', kind: 'M', added: 3, removed: 1, untracked: false, oldPath: null },
                  ...MORE_CHANGES.web,
                ]
              : i === 1
                ? MORE_CHANGES.api
                : [],
        }));
      case 'dailyStats': {
        const o: ReplyOf<'dailyStats'> = {};
        const n = new Date();
        for (let i = 0; i < 400; i++) {
          if (i % 4 === 3) continue;
          const d = new Date(n.getTime() - i * 86_400_000);
          const k =
            d.getFullYear() +
            '-' +
            String(d.getMonth() + 1).padStart(2, '0') +
            '-' +
            String(d.getDate()).padStart(2, '0');
          const f = 1 + ((i * 7) % 5);
          o[k] = {
            inputTokens: 40000 * f,
            outputTokens: 6000 * f,
            totalTokens: 46000 * f,
            cost: 0.2 * f,
            workingMs: 600_000 * f,
            turns: 2 * f,
            toolCalls: 9 * f,
          };
        }
        return o;
      }
      case 'projectStats':
        return {
          t1: {
            inputTokens: 91200,
            outputTokens: 14300,
            totalTokens: 105500,
            cost: 0.42,
            workingMs: 1_405_000,
            waitingMs: 260_000,
            turns: 5,
            toolCalls: 31,
            subagents: 2,
            model: 'Claude Sonnet 4.5',
            sessions: 1,
          },
          t2: {
            inputTokens: 210000,
            outputTokens: 31000,
            totalTokens: 241000,
            cost: 1.1,
            workingMs: 3_300_000,
            waitingMs: 900_000,
            turns: 9,
            toolCalls: 52,
            subagents: 0,
            model: 'GPT-5',
            sessions: 2,
          },
          t3: {
            inputTokens: 60000,
            outputTokens: 9000,
            totalTokens: 69000,
            cost: 0.31,
            workingMs: 1_100_000,
            waitingMs: 120_000,
            turns: 4,
            toolCalls: 18,
            subagents: 0,
            model: 'Claude Sonnet 4.5',
            sessions: 1,
          },
        };
      case 'modelCatalog':
        return {
          fetchedAt: Date.now(),
          stale: false,
          arena: {
            fetchedAt: Date.now(),
            date: '2026-11-09',
            boards: {
              overall: [
                { name: 'Claude Opus 4.1 (thinking)', org: 'Anthropic', rating: 1448, rank: 9, votes: 31000 },
                { name: 'Claude Sonnet 4.5', org: 'Anthropic', rating: 1438, rank: 14, votes: 22000 },
                { name: 'Claude Haiku 4.5', org: 'Anthropic', rating: 1405, rank: 31, votes: 12000 },
                { name: 'GPT-5 (high)', org: 'OpenAI', rating: 1460, rank: 5, votes: 40000 },
                { name: 'Gemini 2.5 Pro', org: 'Google', rating: 1455, rank: 7, votes: 90000 },
              ],
              coding: [
                { name: 'Claude Opus 4.1 (thinking)', org: 'Anthropic', rating: 1490, rank: 3, votes: 15000 },
                { name: 'Claude Sonnet 4.5', org: 'Anthropic', rating: 1485, rank: 5, votes: 11000 },
                { name: 'GPT-5 (high)', org: 'OpenAI', rating: 1470, rank: 8, votes: 18000 },
                { name: 'Gemini 2.5 Pro', org: 'Google', rating: 1440, rank: 15, votes: 30000 },
              ],
            },
          },
          models: [
            {
              provider: 'anthropic',
              id: 'claude-sonnet-4-5-20250929',
              name: 'Claude Sonnet 4.5',
              context: 200000,
              output: 64000,
              costIn: 3,
              costOut: 15,
              reasoning: true,
              tools: true,
              attachments: true,
              released: '2025-09-29',
            },
            {
              provider: 'anthropic',
              id: 'claude-opus-4-1-20250805',
              name: 'Claude Opus 4.1',
              context: 200000,
              output: 32000,
              costIn: 15,
              costOut: 75,
              reasoning: true,
              tools: true,
              attachments: true,
              released: '2025-08-05',
            },
            {
              provider: 'anthropic',
              id: 'claude-haiku-4-5-20251001',
              name: 'Claude Haiku 4.5',
              context: 200000,
              output: 64000,
              costIn: 1,
              costOut: 5,
              reasoning: true,
              tools: true,
              attachments: true,
              released: '2025-10-15',
            },
            {
              provider: 'openai',
              id: 'gpt-5',
              name: 'GPT-5',
              context: 400000,
              output: 128000,
              costIn: 1.25,
              costOut: 10,
              reasoning: true,
              tools: true,
              attachments: true,
              released: '2025-08-07',
            },
            {
              provider: 'google',
              id: 'gemini-2.5-pro',
              name: 'Gemini 2.5 Pro',
              context: 1048576,
              output: 65536,
              costIn: 1.25,
              costOut: 10,
              reasoning: true,
              tools: true,
              attachments: true,
              released: '2025-03-20',
            },
          ],
        };
      case 'chatSetModel': {
        const c = this.chatFor(p['taskId']);
        const m = c.usage?.models?.find((x) => x.id === p['modelId']);
        if (c.usage && m) {
          c.usage.modelId = m.id;
          c.usage.model = m.name;
        }
        this.emit('chat', { taskId: p['taskId'], chat: c });
        return null;
      }
      case 'chatCancel': {
        const c = this.chatFor(p['taskId']);
        c.items.forEach((i) => (i.permission = null));
        c.items.push({ ...BLANK, id: 'n' + Date.now(), kind: 'notice', text: '[Request interrupted by user]' });
        c.state = 'READY';
        this.emit('chat', { taskId: p['taskId'], chat: c });
        return null;
      }
      case 'chatSetEffort': {
        const c = this.chatFor(p['taskId']);
        if (c.usage) c.usage.effortId = String(p['value']);
        this.emit('chat', { taskId: p['taskId'], chat: c });
        return null;
      }
      case 'sideAsk': {
        const c = this.chatFor(p['taskId']);
        const anchor = String(p['anchorId']);
        const q = String(p['text']);
        const sd = (c.sides[anchor] ??= { state: 'READY', error: null, items: [] });
        if (sd.state !== 'READY') throw new Error('This thread is still answering. Wait for it, then ask again.');
        sd.items.push({ id: 'q' + Date.now(), kind: 'user', text: q });
        sd.state = 'WORKING';
        this.emit('chat', { taskId: p['taskId'], chat: c });
        setTimeout(() => {
          sd.items.push({
            id: 'r' + Date.now(),
            kind: 'agent',
            text: /date|utc/i.test(q)
              ? 'Dates are exported as UTC ISO 8601, for example `2026-12-20T14:03:00Z`, because the API stores them that way.'
              : 'The escaper is 12 lines and the three tests cover commas, quotes and newlines.',
          });
          sd.state = 'READY';
          this.emit('chat', { taskId: p['taskId'], chat: c });
        }, 600);
        return null;
      }
      case 'repoBranches':
        return {
          branches: ['develop', 'main', 'release/2.4', 'feature/checkout'],
          default: 'develop',
          onOrigin: ['develop', 'main', 'release/2.4', 'feature/checkout'],
          empty: this.emptyRepos.has(String(p['repoId'])),
          files: 4,
        };
      // Folders: a path containing "nogit" is not a repo yet, "empty" has git but no commits, "missing" does not exist.
      case 'inspectFolder': {
        const path = String(p['path']),
          added =
            this.s.workspaces.find((w) => w.id === p['workspaceId'])?.repos.find((r) => r.path === path)?.name ?? null;
        const kind = /missing/i.test(path)
          ? 'missing'
          : /nogit/i.test(path)
            ? 'not_git'
            : /empty/i.test(path)
              ? 'empty'
              : 'ready';
        return {
          kind,
          branch: kind === 'ready' ? 'main' : kind === 'empty' ? 'main' : '',
          files: kind === 'ready' || kind === 'missing' ? 0 : /bare/i.test(path) ? 0 : 12,
          hasGitignore: /ignored/i.test(path),
          added,
        };
      }
      case 'addRepo': {
        const path = String(p['path']),
          ws = this.s.workspaces.find((w) => w.id === p['workspaceId']);
        if (!ws) throw new Error('Unknown Workspace.');
        const needs = /nogit|empty/i.test(path);
        if (needs && !p['prepare'])
          throw new Error(path + (/nogit/i.test(path) ? ' is not a git repository yet.' : ' has no commits yet.'));
        this.prepared.push({ path, includeFiles: !!p['includeFiles'], prepare: !!p['prepare'] });
        // Already added (before it had commits): repaired, not added twice.
        if (ws.repos.some((r) => r.path === path)) {
          if (!needs) throw new Error('That Repo is already in this Workspace.');
          this.emit('state', this.s);
          return this.s;
        }
        ws.repos.push(REPO('n' + Date.now(), String(p['name'] || '') || path.split(/[\\/]/).pop()!, path, 'main'));
        this.emit('state', this.s);
        return this.s;
      }
      case 'createProject': {
        const ws = this.s.workspaces.find((w) => w.id === p['workspaceId']);
        if (!ws) throw new Error('Unknown Workspace.');
        const name = String(p['name']).trim();
        if (!name || /[\\/:*?"<>|]/.test(name)) throw new Error('A project name cannot contain \\ / : * ? " < > |');
        this.prepared.push({ path: p['parent'] + '/' + name, includeFiles: false, prepare: true });
        ws.repos.push(REPO('n' + Date.now(), name, p['parent'] + '/' + name, 'main'));
        this.emit('state', this.s);
        return this.s;
      }
      case 'makeFirstCommit':
        this.emptyRepos.delete(String(p['repoId']));
        this.prepared.push({ path: String(p['repoId']), includeFiles: !!p['includeFiles'], prepare: true });
        this.emit('state', this.s);
        return this.s;
      case 'reviewPush': {
        const t = this.s.tasks.find((x) => x.id === p['taskId']);
        if (!t) return { results: [] };
        const results = t.repos.map((r): PushResultDto =>
          r.changed > 0
            ? {
                repoId: r.repoId,
                outcome: 'PUSHED',
                message: '',
                url: 'https://gitlab.example.com/team/' + r.name + '/-/merge_requests/' + (300 + t.repos.indexOf(r)),
                committed: false,
              }
            : {
                repoId: r.repoId,
                outcome: 'NOTHING_TO_PUSH',
                message: 'No changes in this repo.',
                url: '',
                committed: false,
              },
        );
        for (const x of results) {
          const r = t.repos.find((y) => y.repoId === x.repoId)!;
          if (x.outcome === 'PUSHED') {
            r.pushed = true;
            r.mrUrl = x.url;
          } else r.merged = true;
        }
        this.emit('state', { ...this.s });
        return { results };
      }
      case 'reviewCheck': {
        const t = this.s.tasks.find((x) => x.id === p['taskId']);
        const all = !!t && t.repos.every((r) => r.merged || r.pushed);
        if (t && all) {
          t.repos.forEach((r) => (r.merged = true));
          t.status = 'DONE';
        }
        this.emit('state', { ...this.s });
        return { done: all, merged: {} };
      }
      case 'reviewUpdate':
        return { outcome: 'UPDATED', message: 'Merged the latest develop into the branch.', conflictFiles: [] };
      case 'reviewMarkMerged': {
        const t = this.s.tasks.find((x) => x.id === p['taskId']);
        const r = t?.repos.find((y) => y.repoId === p['repoId']);
        if (r) r.merged = true;
        if (t && t.repos.every((y) => y.merged)) t.status = 'DONE';
        this.emit('state', { ...this.s });
        return null;
      }
      case 'openMergeRequest':
        return null;
      case 'openLink':
        return null;
      case 'ghostOpen': {
        const id = 'ghost-' + (this.s.ghosts?.length ?? 0) + Math.floor(Math.random() * 1000);
        const agent = p['agent'] === 'claude' ? 'claude' : 'copilot';
        (this.s.ghosts ??= []).push({
          id,
          agent,
          agentLabel: agent === 'claude' ? 'Claude Code' : 'GitHub Copilot CLI',
          createdAt: Date.now(),
        });
        this.chats[id] = { ...this.chatFor('t3'), state: 'READY', items: [], stats: undefined, sides: {} };
        this.emit('state', { ...this.s });
        return { id };
      }
      case 'ghostClose': {
        this.s.ghosts = (this.s.ghosts ?? []).filter((g) => g.id !== p['id']);
        delete this.chats[p['id']];
        this.emit('state', { ...this.s });
        return null;
      }
      case 'sideClose': {
        const c = this.chatFor(p['taskId']);
        delete c.sides[String(p['anchorId'])];
        this.emit('chat', { taskId: p['taskId'], chat: c });
        return null;
      }
      case 'chatGet':
      case 'chatOpen':
        return this.chatFor(p['taskId']);
      case 'chatSend': {
        const c = this.chatFor(p['taskId']);
        c.items.push({ ...BLANK, id: 'u' + Date.now(), kind: 'user', text: p['text'] });
        c.state = 'WORKING';
        c.turnStartedAt = Date.now();
        this.emit('chat', { taskId: p['taskId'], chat: c });
        setTimeout(() => {
          c.items.push({ ...BLANK, id: 'a' + Date.now(), kind: 'agent', text: 'Done. (mock reply)' });
          c.state = 'READY';
          this.emit('chat', { taskId: p['taskId'], chat: c });
        }, 1200);
        return null;
      }
      case 'chatAnswer': {
        const c = this.chatFor(p['taskId']);
        c.items.forEach((i) => (i.permission = null));
        c.state = 'WORKING';
        this.emit('chat', { taskId: p['taskId'], chat: c });
        setTimeout(() => {
          c.state = 'READY';
          this.emit('chat', { taskId: p['taskId'], chat: c });
        }, 900);
        return null;
      }
      case 'getComments':
        return [
          {
            id: 'c1',
            taskId: p['taskId'],
            repoId: 'r1',
            filePath: 'src/app.ts',
            line: 9,
            text: 'Missing null check',
            sent: false,
          },
        ];
      case 'hooksPreview':
        return [{ path: '~/.copilot/hooks/switchyard.json', content: '{ "version": 1, "hooks": { "...": [] } }' }];
      case 'hooksInstall':
        this.s.hooks.installed = true;
        return this.s.hooks;
      case 'hooksUninstall':
        this.s.hooks.installed = false;
        return this.s.hooks;
      case 'setRepoBase': {
        const r = this.demoRepos().find((x) => x.id === p['repoId']);
        if (r) r.defaultBranch = String(p['branch']);
        this.emit('state', this.s);
        return this.s;
      }
      case 'setRepoInstructions': {
        const r = this.demoRepos().find((x) => x.id === p['repoId']);
        if (r) r.instructions = String(p['text'] ?? '');
        this.emit('state', this.s);
        return this.s;
      }
      case 'setRepoRun': {
        const r = this.demoRepos().find((x) => x.id === p['repoId']);
        if (r) {
          r.runCommand = String(p['command'] ?? '');
          r.setupCommand = String(p['setup'] ?? '');
          r.runUrl = String(p['url'] ?? '');
        }
        this.emit('state', this.s);
        return this.s;
      }
      case 'attachmentData':
        return "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='800' height='500'><rect width='800' height='500' fill='%234a6cf7'/><circle cx='400' cy='250' r='120' fill='white'/></svg>";
      case 'openAttachment':
      case 'attachmentOpen':
        return null;
      case 'agentDocs':
        return [
          {
            source: 'agent',
            repoId: 'r1',
            repoName: 'web-ui',
            file: 'docs/PLAN.md',
            name: 'PLAN.md',
            path: 'docs/PLAN.md',
            size: 5120,
            createdAt: Date.now() - 120000,
            kind: 'text',
          },
          {
            source: 'agent',
            repoId: 'r2',
            repoName: 'orders-api',
            file: 'NOTES.md',
            name: 'NOTES.md',
            path: 'NOTES.md',
            size: 1840,
            createdAt: Date.now() - 7200000,
            kind: 'text',
          },
        ];
      case 'fileOpen':
        return null;
      case 'attachments':
        return [
          {
            file: '1797746087260-Policy_L05.pdf',
            name: 'Policy_L05.pdf',
            path: 'C:\\Users\\you\\.switchyard\\attachments\\t1\\1797746087260-Policy_L05.pdf',
            size: 482113,
            createdAt: Date.now() - 600000,
            kind: 'pdf',
          },
          {
            file: '1797746012524-image.png',
            name: 'image.png',
            path: 'C:\\x\\image.png',
            size: 90311,
            createdAt: Date.now() - 3600000,
            kind: 'image',
          },
          {
            file: '1797745433390-notes.md',
            name: 'notes.md',
            path: 'C:\\x\\notes.md',
            size: 2210,
            createdAt: Date.now() - 86400000,
            kind: 'text',
          },
        ];
      case 'restartRun':
      case 'openRunUrl':
      case 'openFolder':
      case 'openFile':
        return null;
      case 'getSettings':
        return this.settings();
      case 'setSettings':
        if (p['subagentModel'] !== undefined) this.sub = String(p['subagentModel']);
        return this.settings();
      case 'chatRestart':
        return this.chatFor(p['taskId']);
      case 'detectRun':
        return p['repoId'] === 'r1'
          ? { command: 'npm start', url: 'http://localhost:4200', source: 'package.json' }
          : p['repoId'] === 'r2'
            ? {
                command: 'dotnet run --project Api/Api.csproj',
                url: 'http://localhost:5001',
                source: 'launchSettings.json',
              }
            : null;
      case 'runRepo':
      case 'stopRun': {
        const t = this.s.tasks.find((x) => x.id === p['taskId']);
        const r = t?.repos.find((x) => x.repoId === p['repoId']);
        if (r) {
          r.running = type === 'runRepo';
          if (type === 'runRepo') {
            const rc = this.demoRepos().find((x) => x.id === p['repoId']);
            if (rc?.setupCommand?.trim()) r.setupDone = true;
          }
          r.runUrl = r.running
            ? 'http://localhost:' +
              (4200 +
                this.s.tasks.filter(
                  (x) => x.id !== p['taskId'] && x.repos.some((y) => y.repoId === p['repoId'] && y.running),
                ).length)
            : null;
        }
        this.emit('state', this.s);
        return null;
      }
      case 'setDesignDir': {
        const t = this.s.tasks.find((x) => x.id === p['taskId']);
        if (t) t.designDir = String(p['path'] ?? '');
        this.emit('state', this.s);
        return this.s;
      }
      case 'pickFolder':
        return { path: 'C:/src/new-repo' };
      default:
        this.emit('state', this.s);
        return null;
    }
  }
}

/** Plausible statistics for the browser preview: nine turns over the last hour, context growing from 8k to 58k. */
function mockStats(n = 9): StatsDto {
  const now = Date.now(),
    turns: StatsDto['turns'] = [],
    samples: StatsDto['samples'] = [];
  let t = now - 62 * 60_000,
    ctx = 8000,
    tot = 0;
  const plan = [
    { seconds: 140, waited: 0, tokensIn: 9000 },
    { seconds: 95, waited: 20, tokensIn: 7000 },
    { seconds: 260, waited: 45, tokensIn: 16000 },
    { seconds: 80, waited: 0, tokensIn: 6000 },
    { seconds: 410, waited: 120, tokensIn: 24000 },
    { seconds: 170, waited: 0, tokensIn: 11000 },
    { seconds: 120, waited: 15, tokensIn: 8000 },
    { seconds: 300, waited: 60, tokensIn: 19000 },
    { seconds: 90, waited: 0, tokensIn: 5000 },
  ];
  for (const [i, { seconds, waited, tokensIn }] of plan.slice(0, n).entries()) {
    const end = t + seconds * 1000,
      out = Math.round(tokensIn * 0.16);
    ctx += Math.round((tokensIn + out) * 0.55);
    tot += tokensIn + out;
    turns.push({
      n: i + 1,
      startedAt: t,
      endedAt: end,
      waitedMs: waited * 1000,
      inputTokens: tokensIn,
      outputTokens: out,
      totalTokens: tokensIn + out,
      tools: 2 + (i % 5),
      ctxUsed: ctx,
    });
    for (let k = 1; k <= 3; k++)
      samples.push([
        t + (seconds * 1000 * k) / 3,
        ctx - Math.round(((3 - k) / 3) * (tokensIn * 0.3)),
        tot - Math.round(((3 - k) / 3) * out),
        0.05 * (i + 1) + k * 0.01,
      ]);
    t = end + 240_000;
  }
  return { turns, current: null, samples, toolCalls: 31, subagents: 2 };
}

/** Two sub-agents for the browser preview: one finished with three calls, one still running. */
function mockSubagents(): ChatItemDto[] {
  const t = Date.now();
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
      startedAt: t - 300000,
      doneAt: t - 210000,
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
      startedAt: t - 45000,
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
