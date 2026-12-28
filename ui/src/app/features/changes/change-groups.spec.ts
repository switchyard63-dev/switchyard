import { aFile } from '../../../testing/fixtures';
import {
  buildTree,
  dirName,
  extOf,
  filterFiles,
  groupFiles,
  groupKeys,
  kindOf,
  statusCounts,
  totals,
} from './change-groups';
import { isChangeView } from '../../core/models/change-view';
import { ChangedFileDto } from '../../core/models/changes';

const paths = (files: ChangedFileDto[]) => files.map((f) => f.path);

describe('paths', () => {
  it('takes the extension from the file name only, in lower case', () => {
    expect(extOf('src/a.spec.TS')).toBe('ts');
    expect(extOf('my.folder/Makefile')).toBe('');
  });

  it('gives the folder with its slash, or nothing at the top level', () => {
    expect(dirName('src/app/a.ts')).toBe('src/app/');
    expect(dirName('a.ts')).toBe('');
  });
});

describe('kindOf', () => {
  it.each([
    ['src/app/login.ts', 'Code'],
    ['src/latest.ts', 'Code'],
    ['src/contest/entry.ts', 'Code'],
    ['src/login.spec.ts', 'Tests'],
    ['tests/helper.ts', 'Tests'],
    ['Api/OrderTests.cs', 'Tests'],
    ['py/test_login.py', 'Tests'],
    ['Api\\Tests\\Order.cs', 'Tests'],
    ['README.md', 'Documentation'],
    ['docs/flow.png', 'Documentation'],
    ['LICENSE', 'Documentation'],
    ['package.json', 'Config and dependencies'],
    ['Dockerfile', 'Config and dependencies'],
    ['.github/run.sh', 'Config and dependencies'],
  ])('%s is %s', (path, kind) => expect(kindOf(path)).toBe(kind));
});

describe('groupFiles', () => {
  it('groups by change in a fixed order, sorts by path and leaves out empty groups', () => {
    const groups = groupFiles(
      [aFile('z.ts', { kind: 'D' }), aFile('b.ts'), aFile('a.ts'), aFile('n.ts', { kind: 'A' })],
      'status',
    );
    expect(groups.map((g) => [g.label, paths(g.files)])).toEqual([
      ['Added', ['n.ts']],
      ['Modified', ['a.ts', 'b.ts']],
      ['Deleted', ['z.ts']],
    ]);
  });

  it('adds up the lines of each group', () => {
    const files = [aFile('a.ts', { added: 4, removed: 1 }), aFile('b.ts', { added: 2 }), aFile('a.md', { removed: 9 })];
    expect(groupFiles(files, 'type').map((g) => g.totals)).toEqual([
      { n: 2, added: 6, removed: 1 },
      { n: 1, added: 0, removed: 9 },
    ]);
  });

  it('keeps a file whose change it does not know', () => {
    expect(groupFiles([aFile('a.ts', { kind: 'U' })], 'status')).toMatchObject([
      { label: 'Other', files: [{ path: 'a.ts' }] },
    ]);
  });

  it('groups by type with the largest group first and names the types', () => {
    const groups = groupFiles([aFile('Makefile'), aFile('a.zig'), aFile('b.ts'), aFile('a.ts')], 'type');
    expect(groups.map((g) => [g.label, g.tag, paths(g.files)])).toEqual([
      ['TypeScript', '.ts', ['a.ts', 'b.ts']],
      ['No extension', '', ['Makefile']],
      ['ZIG', '.zig', ['a.zig']],
    ]);
  });

  it('groups by kind with code first', () => {
    expect(groupFiles([aFile('README.md'), aFile('a.spec.ts'), aFile('a.ts')], 'kind').map((g) => g.label)).toEqual([
      'Code',
      'Tests',
      'Documentation',
    ]);
  });

  it.each(['status', 'type', 'kind'] as const)('has no %s groups for no files', (view) =>
    expect(groupFiles([], view)).toEqual([]),
  );

  it('does not reorder the list it was given', () => {
    const files = [aFile('b.ts'), aFile('a.ts')];
    for (const view of ['status', 'type', 'kind'] as const) groupFiles(files, view);
    buildTree(files);
    expect(paths(files)).toEqual(['b.ts', 'a.ts']);
  });
});

describe('buildTree', () => {
  it('joins folders that hold only one folder, and stops where files or branches begin', () => {
    const tree = buildTree([
      aFile('src/app/orders/list.ts'),
      aFile('src/app/orders/edit/form.ts'),
      aFile('docs/a.md'),
      aFile('top.ts'),
    ]);
    expect(paths(tree.files)).toEqual(['top.ts']);
    expect(tree.dirs.map((d) => d.label)).toEqual(['docs', 'src/app/orders']);
    const orders = tree.dirs[1]!;
    expect(orders.key).toBe('src/app/orders');
    expect(paths(orders.files)).toEqual(['src/app/orders/list.ts']);
    expect(orders.dirs).toMatchObject([{ key: 'src/app/orders/edit', label: 'edit' }]);
    expect(paths(orders.all).sort()).toEqual(['src/app/orders/edit/form.ts', 'src/app/orders/list.ts']);
  });

  it('keeps folders of the same name apart by key', () => {
    const root = buildTree([aFile('x/a/same/1.ts'), aFile('x/b/same/2.ts')]).dirs[0]!;
    expect(root.dirs.map((d) => d.key)).toEqual(['x/a/same', 'x/b/same']);
  });

  it('adds up what is inside a folder at any depth', () => {
    const src = buildTree([
      aFile('src/a.ts', { added: 4 }),
      aFile('src/deep/b.ts', { kind: 'A', added: 2, removed: 1 }),
    ]).dirs[0]!;
    expect(src.totals).toEqual({ n: 2, added: 6, removed: 1 });
    expect(src.counts).toEqual([
      { k: 'A', n: 1 },
      { k: 'M', n: 1 },
    ]);
    expect(src.dirs[0]!.totals).toEqual({ n: 1, added: 2, removed: 1 });
  });

  it('is empty for no files', () => expect(buildTree([])).toEqual({ dirs: [], files: [] }));
});

describe('groupKeys', () => {
  const files = [aFile('src/a.ts'), aFile('src/deep/b.ts', { kind: 'A' })];
  it('lists every folder at every depth', () => expect(groupKeys(files, 'tree')).toEqual(['src', 'src/deep']));
  it('lists the groups of a grouped view', () => expect(groupKeys(files, 'status')).toEqual(['A', 'M']));
  it('has nothing to collapse in the flat list', () => expect(groupKeys(files, 'list')).toEqual([]));
});

describe('filtering and counting', () => {
  const files = [aFile('src/Login.ts', { added: 4, removed: 1 }), aFile('docs/a.md', { kind: 'R', added: 2 })];

  it('filters by any part of the path, ignoring case and outer spaces', () => {
    expect(paths(filterFiles(files, '  LOGIN '))).toEqual(['src/Login.ts']);
    expect(filterFiles(files, 'nope')).toEqual([]);
    expect(filterFiles(files, '   ')).toHaveLength(2);
  });

  it('adds up lines, and counts changes without zeros', () => {
    expect(totals(files)).toEqual({ n: 2, added: 6, removed: 1 });
    expect(totals([])).toEqual({ n: 0, added: 0, removed: 0 });
    expect(statusCounts(files)).toEqual([
      { k: 'M', n: 1 },
      { k: 'R', n: 1 },
    ]);
  });

  it('recognises only its own views in saved settings', () => {
    expect(isChangeView('tree')).toBe(true);
    expect(isChangeView('grid')).toBe(false);
    expect(isChangeView(null)).toBe(false);
  });
});
