import { aChatItem } from '../../../../testing/fixtures';
import {
  Run,
  cleanCommand,
  counts,
  describe as describeStep,
  failedCount,
  groupRows,
  needsYou,
  summarise,
} from './tool-rows';
import { ChatItemDto, DiffDto } from '../../../core/models/chat';

const tool = (title: string, over: Partial<ChatItemDto> = {}) => aChatItem({ id: title, kind: 'tool', title, ...over });
const diff = (path: string, isNew = false): DiffDto => ({ path, isNew, line: 1, added: 1, removed: 0, lines: [] });
const step = (call: ChatItemDto) => {
  const described = describeStep(call);
  return [described.kind, described.verb, described.target];
};
function runOf(...items: ChatItemDto[]): Run {
  const run = groupRows(items, 1)[0]!.run;
  if (!run) throw new Error('Expected the items to form a run');
  return run;
}

describe('cleanCommand', () => {
  it.each([
    ['`npm test`', 'npm test'],
    ['cd "C:/my repo" && npm test', 'npm test'],
    ['cd web; ls', 'ls'],
    ['Run git status', 'git status'],
    ['cd web', 'cd web'],
    ['', ''],
  ])('%s becomes %s', (title, cmd) => expect(cleanCommand(title)).toBe(cmd));
});

describe('describing a tool call', () => {
  it.each([
    ['Read src/app/a.ts (1 - 40)', ['read', 'Read', 'a.ts']],
    ['Edit `src\\app\\a.ts`', ['edit', 'Edited', 'a.ts']],
    ['Write notes.md', ['new', 'Created', 'notes.md']],
    ['Grep "login"', ['find', 'Searched', 'login']],
    ['WebFetch https://angular.dev', ['web', 'Fetched', 'https://angular.dev']],
  ])('names the tool: %s', (title, want) => expect(step(tool(title))).toEqual(want));

  it.each([
    ['cd web && sed -n 1,20p src/a.ts', ['read', 'Read', 'a.ts']],
    ['sed -i s/a/b/ src/a.ts', ['edit', 'Edited', 'a.ts']],
    ['cat > src/new.ts << EOF', ['new', 'Created', 'new.ts']],
    ['rg -n "two words" src', ['find', 'Searched', 'two words']],
    ['git status', ['find', 'Searched', 'status']],
    ['python3 - <<EOF', ['run', 'Ran', 'a script']],
    ['npm run build', ['run', 'Ran', 'npm run build']],
  ])('works out what a command does: %s', (title, want) => expect(step(tool(title))).toEqual(want));

  it.each([
    ['MultiEdit src/a.ts', ['edit', 'Edited', 'a.ts']],
    ['NotebookEdit n.ipynb', ['edit', 'Edited', 'n.ipynb']],
    ['Glob **/*.ts', ['find', 'Searched', '**/*.ts']],
    ['Search login', ['find', 'Searched', 'login']],
    ['Fetch https://a.dev', ['web', 'Fetched', 'https://a.dev']],
    ['WebSearch signals', ['web', 'Fetched', 'signals']],
    ['read a.ts', ['read', 'Read', 'a.ts']],
    ['Read', ['read', 'Read', 'Read']],
  ])('names the other tools: %s', (title, want) => expect(step(tool(title))).toEqual(want));

  it.each([
    ['edit', ['C:\\src\\a.ts'], ['edit', 'Edited', 'a.ts']],
    ['delete', [], ['edit', 'Edited', 'Doing it']],
    ['move', ['a/b.ts'], ['edit', 'Edited', 'b.ts']],
    ['search', [], ['find', 'Searched', 'Doing it']],
    ['fetch', [], ['web', 'Fetched', 'Doing it']],
    ['think', [], ['other', '', 'Doing it']],
    ['execute', [], ['run', 'Ran', 'Doing it']],
  ])('goes by the kind %s when the title says nothing', (toolKind, locations, want) =>
    expect(step(tool('Doing it', { toolKind, locations }))).toEqual(want),
  );

  it.each([
    ['perl -pi -e s/a/b/ src/a.ts', ['edit', 'Edited', 'a.ts']],
    ['echo x | tee -a out/log.txt', ['new', 'Created', 'log.txt']],
    ['node -e "1"', ['run', 'Ran', 'a script']],
    ['ls', ['read', 'Read', 'ls']],
    ["rg 'login' src", ['find', 'Searched', 'login']],
    ['find . -name x', ['find', 'Searched', '. -name x']],
    ['sed --in-place -e 1d', ['edit', 'Edited', 'files']],
  ])('works out what another command does: %s', (title, want) => expect(step(tool(title))).toEqual(want));

  it('prefers the files a call changed over its title', () => {
    expect(step(tool('apply patch', { diffs: [diff('src/a.ts')] }))).toEqual(['edit', 'Edited', 'a.ts']);
    expect(step(tool('apply patch', { diffs: [diff('src/a.ts', true), diff('b.ts', true)] }))).toEqual([
      'new',
      'Created',
      'a.ts +1 more',
    ]);
    expect(step(tool('apply patch', { diffs: [diff('src/a.ts', true), diff('b.ts')] }))).toEqual([
      'edit',
      'Edited',
      'a.ts +1 more',
    ]);
  });

  it('uses the kind and location the agent gave when the title says nothing', () => {
    expect(step(tool('Viewing', { toolKind: 'read', locations: ['C:\\src\\a.ts'] }))).toEqual(['read', 'Read', 'a.ts']);
    expect(step(tool('Looking at it', { toolKind: 'read' }))).toEqual(['read', 'Read', 'Looking at it']);
  });

  it('says which sub-agent was asked', () => {
    expect(step(tool('Task', { subagent: true, agentType: 'reviewer' }))).toEqual(['other', 'Asked', 'reviewer']);
    expect(step(tool('Task', { subagent: true }))).toEqual(['other', 'Asked', 'a sub-agent']);
  });

  it('shortens a long command', () => {
    const [, , target] = step(tool('npm run ' + 'x'.repeat(100)));
    expect(target).toHaveLength(60);
    expect(target?.endsWith('…')).toBe(true);
  });

  it('copes with a call that has no title at all', () => expect(step(tool(''))).toEqual(['run', 'Ran', '']));
});

describe('groupRows', () => {
  const say = (id: string) => aChatItem({ id, kind: 'agent' });
  const think = (id: string) => aChatItem({ id, kind: 'thought' });

  it('folds tool calls and the thoughts between them, and lets a message end the run', () => {
    const rows = groupRows([say('m1'), tool('ls'), think('th'), tool('npm test'), say('m2')]);
    expect(rows.map((row) => row.key)).toEqual(['m1', 'run-ls', 'm2']);
    expect(rows[1]!.run?.parts).toHaveLength(3);
    expect(rows[1]!.run?.steps).toHaveLength(2);
    expect(rows.map((row) => row.last)).toEqual([false, false, true]);
  });

  it('leaves a stretch with too few tool calls as plain rows', () => {
    const rows = groupRows([think('th'), tool('ls'), say('m1')]);
    expect(rows.map((row) => row.item?.id)).toEqual(['th', 'ls', 'm1']);
  });

  it('gives no rows for an empty chat', () => expect(groupRows([])).toEqual([]));
});

describe('summarising a run', () => {
  it('counts places, files and commands in plain English', () => {
    expect(summarise(runOf(tool('Read a.ts'), tool('Grep x'), tool('Edit a.ts'), tool('npm test')))).toBe(
      'Explored 2 places, changed 1 file, ran 1 command',
    );
  });

  it('counts a file edited twice once', () =>
    expect(summarise(runOf(tool('Edit a.ts'), tool('Edit a.ts')))).toBe('Changed 1 file'));

  it('falls back to counting steps', () => {
    expect(summarise(runOf(tool('Task', { subagent: true })))).toBe('1 step');
    expect(summarise(runOf(tool('Task', { subagent: true }), tool('Task', { subagent: true })))).toBe('2 steps');
  });

  it('counts each kind of step, thoughts included, in a fixed order', () => {
    expect(
      counts(runOf(tool('npm test'), aChatItem({ kind: 'thought' }), tool('Read a.ts'), tool('Read b.ts'))),
    ).toEqual([
      { kind: 'read', count: 2 },
      { kind: 'run', count: 1 },
      { kind: 'think', count: 1 },
    ]);
  });

  it('notices failures and questions', () => {
    const calm = runOf(tool('ls')),
      run = runOf(
        tool('ls'),
        tool('npm test', { status: 'failed' }),
        tool('rm x', { permission: { requestId: 1, options: [] } }),
      );
    expect([failedCount(calm), needsYou(calm)]).toEqual([0, false]);
    expect([failedCount(run), needsYou(run)]).toEqual([1, true]);
  });
});
