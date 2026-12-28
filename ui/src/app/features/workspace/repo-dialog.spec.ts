import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByLabelText, getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { FolderInfoDto } from '../../core/models/workspace';
import { AppStore } from '../../core/state/app-store';
import { Dialogs } from '../../core/state/layout/dialogs';
import { RepoDialog } from './repo-dialog';

describe('Add repo', () => {
  let bridge: FakeBridge;
  let dialogs: Dialogs;
  let fixture: ComponentFixture<RepoDialog>;
  let page: HTMLElement;

  const folder = (info: Partial<FolderInfoDto>): FolderInfoDto => ({
    kind: 'ready',
    branch: 'main',
    files: 0,
    hasGitignore: false,
    added: null,
    ...info,
  });

  beforeEach(async () => {
    const state = anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos: [] }] });
    bridge = new FakeBridge()
      .answer('getState', state)
      .answer('inspectFolder', folder({}))
      .answer('addRepo', state)
      .answer('createProject', state);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(AppStore).receive(state);
    dialogs = TestBed.inject(Dialogs);
    dialogs.open('repo');
    fixture = TestBed.createComponent(RepoDialog);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await settle(fixture);
  });
  afterEach(() => page.remove());

  const field = (label: string) => getByLabelText<HTMLInputElement>(page, label);
  const problemOf = (label: string) =>
    document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent?.trim();
  async function write(label: string, text: string): Promise<void> {
    field(label).value = text;
    field(label).dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function press(name: string, role: 'button' | 'radio' | 'checkbox' = 'button'): Promise<void> {
    getByRole(page, role, { name }).click();
    await settle(fixture);
  }

  describe('an existing folder', () => {
    it('is looked at, added and the dialog closes', async () => {
      await write('Folder path', ' /work/web ');
      await write('Name (optional)', 'web');
      await press('Add');
      expect(bridge.callsTo('inspectFolder')).toEqual([{ workspaceId: 'w1', path: '/work/web' }]);
      expect(bridge.callsTo('addRepo')).toEqual([
        { workspaceId: 'w1', path: '/work/web', name: 'web', prepare: false, includeFiles: false },
      ]);
      expect(dialogs.current()).toBeNull();
    });

    it('has to be chosen', async () => {
      await press('Add');
      expect(problemOf('Folder path')).toBe('Choose the folder to add.');
      expect(document.activeElement).toBe(field('Folder path'));
      expect(bridge.callsTo('inspectFolder')).toEqual([]);
    });

    it.each([
      { info: folder({ kind: 'missing' }), problem: 'That folder does not exist.' },
      { info: folder({ added: 'web' }), problem: 'That folder is already in this workspace as web.' },
    ])('says beside the path: $problem', async ({ info, problem }) => {
      bridge.answer('inspectFolder', info);
      await write('Folder path', '/work/web');
      await press('Add');
      expect(problemOf('Folder path')).toBe(problem);
      expect(bridge.callsTo('addRepo')).toEqual([]);
      await write('Folder path', '/work/other');
      expect(queryByRole(page, 'alert')).toBeNull();
    });

    it.each([
      { kind: 'not_git', go: 'Create repository and add', why: 'This folder is not a git repository yet.' },
      { kind: 'empty', go: 'Make first commit and add', why: 'This repository has no commits yet.' },
    ] as const)('that is $kind is prepared after a question', async ({ kind, go, why }) => {
      bridge.answer('inspectFolder', folder({ kind, files: 3 }));
      await write('Folder path', '/work/web');
      await press('Add');
      expect(getByRole(page, 'alert').textContent?.trim()).toBe(why);
      expect(bridge.callsTo('addRepo')).toEqual([]);
      expect(getByRole<HTMLInputElement>(page, 'checkbox').checked).toBe(true);
      getByRole(page, 'checkbox').click();
      await press(go);
      expect(bridge.callsTo('addRepo')).toEqual([
        { workspaceId: 'w1', path: '/work/web', name: '', prepare: true, includeFiles: false },
      ]);
      expect(bridge.callsTo('inspectFolder')).toHaveLength(1);
      expect(dialogs.current()).toBeNull();
    });

    it('is asked about again when another folder is chosen after the question', async () => {
      bridge.answer('inspectFolder', folder({ kind: 'not_git' })).answer('pickFolder', { path: '/work/api' });
      await write('Folder path', '/work/web');
      await press('Add');
      await press('Browse…');
      expect(field('Folder path').value).toBe('/work/api');
      await press('Add');
      expect(bridge.callsTo('inspectFolder')).toHaveLength(2);
      expect(bridge.callsTo('addRepo')).toEqual([]);
    });

    it('that is refused leaves everything as it was, to try again', async () => {
      bridge.refuse('addRepo', 'Git does not know who you are yet');
      await write('Folder path', '/work/web');
      await press('Add');
      expect(getByRole(page, 'alert').textContent?.trim()).toBe('Git does not know who you are yet');
      expect(field('Folder path').value).toBe('/work/web');
      await press('Add');
      expect(bridge.callsTo('addRepo')).toHaveLength(2);
    });

    it('cannot be changed while it is looked at', async () => {
      let answer: (info: FolderInfoDto) => void = () => {};
      bridge.answer('inspectFolder', () => new Promise((done) => (answer = done)));
      await write('Folder path', '/work/web');
      await press('Add');
      expect(field('Folder path').readOnly).toBe(true);
      answer(folder({ kind: 'not_git' }));
      await settle(fixture);
      expect(field('Folder path').readOnly).toBe(false);
    });
  });

  describe('a new project', () => {
    beforeEach(() => press('New project', 'radio'));

    it('is created in the chosen folder', async () => {
      await write('Project name', 'my-app');
      await write('Create it inside', 'C:\\Projects\\');
      expect(page.textContent).toContain('C:\\Projects\\my-app');
      await press('Create project');
      expect(bridge.callsTo('createProject')).toEqual([
        { workspaceId: 'w1', parent: 'C:\\Projects\\', name: 'my-app' },
      ]);
      expect(dialogs.current()).toBeNull();
    });

    it('needs a name and a folder, and says so beside each', async () => {
      await press('Create project');
      expect(problemOf('Project name')).toBe('Give the project a name.');
      expect(problemOf('Create it inside')).toBe('Choose the folder to create it in.');
      expect(document.activeElement).toBe(field('Project name'));
      await write('Project name', 'bad/name');
      expect(problemOf('Project name')).toBe('A project name cannot contain \\ / : * ? " < > |');
      expect(bridge.callsTo('createProject')).toEqual([]);
    });

    it('shows why it was refused', async () => {
      bridge.refuse('createProject', '"my-app" already exists in that folder.');
      await write('Project name', 'my-app');
      await write('Create it inside', '/work');
      await press('Create project');
      expect(getByRole(page, 'alert').textContent?.trim()).toBe('"my-app" already exists in that folder.');
      expect(dialogs.current()).toBe('repo');
    });

    it('does not lose what was typed for the other choice', async () => {
      await write('Project name', 'my-app');
      await press('Existing folder', 'radio');
      await press('New project', 'radio');
      expect(field('Project name').value).toBe('my-app');
    });
  });
});
