import { AppState, ChatDto, TaskDto } from './types';

/** Fake plugin for running the UI in a normal browser. Only the calls the screens need. */
export class MockBackend {
  private s: AppState = {
    ide: 'Browser mock', activeWorkspaceId: 'w1',
    workspaces: [{ id: 'w1', name: 'Shop', repos: [
      { id: 'r1', name: 'web-ui', path: 'C:/src/web-ui', defaultBranch: 'main' },
      { id: 'r2', name: 'orders-api', path: 'C:/src/orders-api', defaultBranch: 'main' },
      { id: 'r3', name: 'orders-db', path: 'C:/src/orders-db', defaultBranch: 'develop' }] }],
    tasks: [], hooks: { installed: false, disabledBySettings: false, configFile: '~/.copilot/hooks/switchyard.json', copilotExe: 'copilot', claudeAcp: 'npx -y @agentclientprotocol/claude-agent-acp', claudeExe: 'claude', ideMcpUrl: '' },
  };
  private chats: Record<string, ChatDto> = {};
  private chatFor(id: string): ChatDto {
    return (this.chats[id] ??= {
      state: id === 't2' ? 'WAITING' : id === 't1' ? 'WORKING' : 'READY', sessionId: 's1', turnStartedAt: Date.now() - 42000, error: null,
      commands: [{ name: 'compact', description: 'Summarise the conversation to free context', hint: '' }, { name: 'review', description: 'Review the changes', hint: 'what to review' }, { name: 'init', description: 'Create project instructions', hint: '' }],
      items: [
        { id: 'i1', kind: 'user', text: 'Add an export button to the orders page and an endpoint to back it', title: '', toolKind: '', status: '', output: '', diffs: [], locations: [], entries: [], permission: null },
        { id: 'i2', kind: 'agent', text: "I'll start with the API route, then wire the button.\n\nPlan:\n- Add `GET /orders/export` to **orders-api**\n- Add the button in `OrdersPage`", title: '', toolKind: '', status: '', output: '', diffs: [], locations: [], entries: [], permission: null },
        { id: 'ip', kind: 'plan', text: '', title: '', toolKind: '', status: '', output: '', diffs: [], locations: [], permission: null, entries: [
          { content: 'Step 0: scaffold the project', status: 'completed', startedAt: Date.now() - 600000, doneAt: Date.now() - 480000 },
          { content: 'Step 1: add the registry store', status: 'completed', startedAt: Date.now() - 480000, doneAt: Date.now() - 300000 },
          { content: 'Step 2: worktree service', status: 'in_progress', startedAt: Date.now() - 60000, doneAt: null },
          { content: 'Step 3: chat over ACP', status: 'pending' }, { content: 'Step 4: review comments', status: 'pending' }] },
        { id: 'i3', kind: 'tool', text: '', title: 'Read orders-api/src/routes/orders.ts', toolKind: 'read', status: 'completed', output: '', diffs: [], locations: [], entries: [], permission: null },
        { id: 'i4', kind: 'tool', text: '', title: 'Edit orders-api/src/routes/orders.ts', toolKind: 'edit', status: 'completed', output: '', locations: [], entries: [], permission: null,
          diffs: [{ path: 'orders-api/src/routes/orders.ts', added: 6, removed: 1, isNew: false, lines: [
            { t: ' ', text: "router.get('/orders', list);" }, { t: '-', text: "router.post('/orders', create);" },
            { t: '+', text: "router.get('/orders/export', async (req, res) => {" }, { t: '+', text: '  const rows = await repo.all();' },
            { t: '+', text: "  res.type('text/csv').send(toCsv(rows));" }, { t: '+', text: '});' }, { t: '+', text: "router.post('/orders', create);" }] }] },
        { id: 'i5', kind: 'tool', text: '', title: 'Run npm test -- orders', toolKind: 'execute', status: id === 't2' ? 'pending' : 'in_progress', output: '', diffs: [], locations: [], entries: [],
          permission: id === 't2' ? { requestId: 'p1', options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }, { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' }, { optionId: 'reject', name: 'Deny', kind: 'reject_once' }] } : null },
      ],
    });
  }
  constructor(private emit: (e: string, p: unknown) => void) {
    this.s.tasks = [this.task('t1', 'TB-101', 'Add login', 'WORKING', 'Working', [3, 1, 0]), this.task('t2', 'TB-102', 'Order export', 'WAITING', 'Waiting on you', [2, 0, 0]), this.task('t3', 'TB-90', 'Fix footer', 'DONE', 'Done', [0, 0, 0])];
  }
  private task(id: string, ticket: string, title: string, status: any, label: string, n: number[]): TaskDto {
    return { id, workspaceId: 'w1', ticket, title, slug: ticket.toLowerCase(), branch: 'switchyard/' + ticket.toLowerCase(), primaryRepoId: 'r1', status, statusLabel: label, agent: id === 't1' ? 'claude' : 'copilot', agentLabel: id === 't1' ? 'Claude Code' : 'GitHub Copilot CLI', inTerminal: false, ideDatabase: id === 't1', designDir: id === 't1' ? 'C:/design/shop' : '', databaseHint: id === 't1' ? 'shop-dev' : '', readOnlyRepos: id === 't1' ? [{ repoId: 'r9', name: 'shop-db', path: 'C:/repos/shop-db' }] : [], source: 'HOOKS', createdAt: Date.now() - (id === 't3' ? 86400000 * 3 : id === 't2' ? 3600000 : 600000), portOffset: 100, unsentComments: id === 't1' ? 2 : 0,
      repos: this.s.workspaces[0].repos.map((r, i) => ({ repoId: r.id, name: r.name, worktreePath: r.path + '.switchyard/' + ticket.toLowerCase(), baseBranch: r.defaultBranch, merged: status === 'DONE', isPrimary: i === 0, changed: n[i], ahead: n[i] ? 1 : 0, uncommitted: n[i] > 1, error: null })) };
  }
  async handle(type: string, p: Record<string, any>): Promise<any> {
    switch (type) {
      case 'getState': return this.s;
      case 'setActiveWorkspace': this.s.activeWorkspaceId = p['id']; return this.s;
      case 'planTask': return { slug: String(p['ticket']).toLowerCase(), branch: 'switchyard/' + String(p['ticket']).toLowerCase(), worktrees: (p['repoIds'] as string[]).map((id) => ({ repoId: id, repoName: id, path: 'C:/src/' + id + '.switchyard/x', baseBranch: 'main' })) };
      case 'getChanges': return this.s.workspaces[0].repos.map((r, i) => ({ repoId: r.id, merged: false, files: i === 0 ? [{ path: 'src/login.ts', kind: 'A', added: 40, removed: 0, untracked: false, oldPath: null }, { path: 'src/app.ts', kind: 'M', added: 3, removed: 1, untracked: false, oldPath: null }] : [] }));
      case 'chatGet': case 'chatOpen': return this.chatFor(p['taskId']);
      case 'chatSend': {
        const c = this.chatFor(p['taskId']);
        c.items.push({ id: 'u' + Date.now(), kind: 'user', text: p['text'], title: '', toolKind: '', status: '', output: '', diffs: [], locations: [], entries: [], permission: null });
        c.state = 'WORKING'; c.turnStartedAt = Date.now();
        this.emit('chat', { taskId: p['taskId'], chat: c });
        setTimeout(() => { c.items.push({ id: 'a' + Date.now(), kind: 'agent', text: 'Done. (mock reply)', title: '', toolKind: '', status: '', output: '', diffs: [], locations: [], entries: [], permission: null }); c.state = 'READY'; this.emit('chat', { taskId: p['taskId'], chat: c }); }, 1200);
        return null;
      }
      case 'chatAnswer': { const c = this.chatFor(p['taskId']); c.items.forEach((i) => (i.permission = null)); c.state = 'WORKING'; this.emit('chat', { taskId: p['taskId'], chat: c }); return null; }
      case 'getComments': return [{ id: 'c1', taskId: p['taskId'], repoId: 'r1', filePath: 'src/app.ts', line: 9, text: 'Missing null check', sent: false }];
      case 'completePlan': return { order: this.s.workspaces[0].repos.map((r) => ({ repoId: r.id, name: r.name, baseBranch: r.defaultBranch, merged: false })), message: 'Switchyard: TB-101 Add login', unsentComments: 2 };
      case 'completeTask': return { completed: true, results: this.s.workspaces[0].repos.map((r) => ({ repoId: r.id, outcome: 'PUSHED', message: '', conflictFiles: [] })) };
      case 'hooksPreview': return [{ path: '~/.copilot/hooks/switchyard.json', content: '{ "version": 1, "hooks": { "...": [] } }' }];
      case 'hooksInstall': this.s.hooks.installed = true; return this.s.hooks;
      case 'hooksUninstall': this.s.hooks.installed = false; return this.s.hooks;
      case 'setRepoInstructions': { const r = this.s.workspaces[0].repos.find((x) => x.id === p['repoId']); if (r) r.instructions = String(p['text'] ?? ''); this.emit('state', this.s); return this.s; }
      case 'setDesignDir': { const t = this.s.tasks.find((x) => x.id === p['taskId']); if (t) t.designDir = String(p['path'] ?? ''); this.emit('state', this.s); return this.s; }
      case 'pickFolder': return { path: 'C:/src/new-repo' };
      default: this.emit('state', this.s); return null;
    }
  }
}
