import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, getByText, queryAllByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aFile } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { ChangedFileDto, RepoChangesDto } from '../../core/models/changes';
import { Changes } from './changes';

describe('Changes', () => {
  let fixture: ComponentFixture<Changes>;
  let page: HTMLElement;
  let opened: { repoId: string; path: string }[];

  const web = [
    aFile('src/orders/list.ts', { added: 4, removed: 1 }),
    aFile('src/orders/list.spec.ts', { kind: 'A', added: 9 }),
    aFile('src/old.ts', { kind: 'D', removed: 7 }),
    aFile('README.md', { added: 2 }),
  ];
  const changes: RepoChangesDto[] = [
    { repoId: 'r1', merged: false, files: web },
    { repoId: 'r2', merged: false, files: [aFile('Api/Order.cs', { added: 3 })] },
  ];

  async function show(list = changes, bare = false): Promise<void> {
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: new FakeBridge() }] });
    fixture = TestBed.createComponent(Changes);
    fixture.componentRef.setInput('changes', list);
    fixture.componentRef.setInput('repoName', (id: string) => (id === 'r1' ? 'web' : 'api'));
    fixture.componentRef.setInput('bare', bare);
    opened = [];
    fixture.componentInstance.open.subscribe((file) => opened.push(file));
    page = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  }
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  async function choose(layout: string): Promise<void> {
    getByRole(page, 'radio', { name: layout }).click();
    await settle(fixture);
  }
  async function filter(text: string): Promise<void> {
    const box = getByRole<HTMLInputElement>(page, 'textbox', { name: /^Filter changed files/ });
    box.value = text;
    box.dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  const opensOrShuts = () =>
    getAllByRole(page, 'button')
      .filter((button) => button.hasAttribute('aria-expanded'))
      .map((button) => button.textContent?.replace(/[›●]|\s+/g, ' ').trim());

  it.each<[string, string[]]>([
    ['List', ['web 4 files +15 -8', 'api 1 file +3 -0']],
    [
      'Change',
      [
        'web 4 files +15 -8',
        'Added 1 +9 -0',
        'Modified 2 +6 -1',
        'Deleted 1 +0 -7',
        'api 1 file +3 -0',
        'Modified 1 +3 -0',
      ],
    ],
    [
      'Type',
      ['web 4 files +15 -8', 'TypeScript .ts 3 +13 -8', 'Markdown .md 1 +2 -0', 'api 1 file +3 -0', 'C# .cs 1 +3 -0'],
    ],
    [
      'Kind',
      [
        'web 4 files +15 -8',
        'Code 2 +4 -8',
        'Tests 1 +9 -0',
        'Documentation 1 +2 -0',
        'api 1 file +3 -0',
        'Code 1 +3 -0',
      ],
    ],
  ])('lays the files out as %s, under their own repo, and opens each', async (layout, headers) => {
    await show();
    await choose(layout);
    expect(opensOrShuts()).toEqual(headers);
    await press(/Order\.cs/);
    await press(/list\.ts/);
    expect(opened).toEqual([
      { repoId: 'r2', path: 'Api/Order.cs' },
      { repoId: 'r1', path: 'src/orders/list.ts' },
    ]);
  });

  it('lays the files out in folders, each with what changed inside it', async () => {
    await show();
    await choose('Folders');
    expect(getByRole(page, 'button', { name: /^src\// }).textContent).toMatch(/A1.*M1.*D1/);
    await press(/^list\.ts|Modified list\.ts/);
    expect(opened).toEqual([{ repoId: 'r1', path: 'src/orders/list.ts' }]);
    await press(/^src\//);
    expect(queryAllByRole(page, 'button', { name: /list\.ts|old\.ts/ })).toEqual([]);
    expect(getByRole(page, 'button', { name: /README\.md/ })).toBeTruthy();
  });

  it('says in words what happened to a file', async () => {
    await show();
    expect(getByRole(page, 'button', { name: /old\.ts/ })).toBe(
      getByRole(page, 'button', { name: /^Deleted old\.ts/ }),
    );
  });

  it('closes and opens every group at once', async () => {
    await show();
    await choose('Change');
    await press('Collapse all');
    expect(queryAllByRole(page, 'button', { name: /\.ts/ })).toEqual([]);
    await press('Expand all');
    expect(queryAllByRole(page, 'button', { name: /\.ts/ })).toHaveLength(3);
  });

  it('keeps only the files that match, and says when none do', async () => {
    await show();
    await filter('order');
    expect(opensOrShuts()?.filter((label) => /^(web|api)/.test(label ?? ''))).toEqual([
      'web 2 files +13 -1',
      'api 1 file +3 -0',
    ]);
    await filter('zzz');
    expect(getByText(page, 'No changed files match.')).toBeTruthy();
  });

  it('leaves out the repo header where the page has one, and names the filter after the repo instead', async () => {
    await show(changes.slice(0, 1), true);
    await choose('List');
    expect(opensOrShuts()).toEqual([]);
    expect(getByRole(page, 'textbox', { name: 'Filter changed files in web' })).toBeTruthy();
  });

  it('adds the lines of a group up once, not each time something else on the page changes', async () => {
    let reads = 0;
    const counted: ChangedFileDto = {
      ...aFile('a.ts'),
      get added() {
        reads++;
        return 5;
      },
    };
    await show([{ repoId: 'r1', merged: false, files: [counted, aFile('b.md')] }]);
    await choose('Type');
    await press('Collapse all');
    reads = 0;
    await press(/^\W*Markdown/);
    expect(getByRole(page, 'button', { name: /b\.md/ })).toBeTruthy();
    expect(reads).toBe(0);
  });
});
