import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, getByText, queryByRole, within } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../../testing/fake-bridge';
import { aChat, aRepo, aTask, aTaskRepo, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { TaskDto, TaskRepoDto } from '../../../core/models/task';
import { RepoDto } from '../../../core/models/workspace';
import { Notifications } from '../../../core/state/notifications';
import { LayoutStore } from '../../../core/state/layout/layout-store';
import { TaskView } from '../task-view';

describe('Running a Task', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<TaskView>;
  let page: HTMLElement;
  let repos: RepoDto[];

  /** The plugin keeps what is saved and pushes it back, as the real one does. */
  async function show(savedRepos: RepoDto[], taskRepos: TaskRepoDto[] = [aTaskRepo()]): Promise<void> {
    repos = savedRepos;
    const state = () =>
      anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos }], tasks: [] });
    bridge = new FakeBridge()
      .answer('getState', state)
      .answer('chatGet', aChat())
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('detectRun', null)
      .answer('runRepo', null)
      .answer('restartRun', null)
      .answer('stopRun', null)
      .answer('openRunUrl', null)
      .answer('setRepoRun', ({ repoId, command = '', setup = '', url = '' }) => {
        repos = repos.map((repo) =>
          repo.id === repoId ? { ...repo, runCommand: command, setupCommand: setup, runUrl: url } : repo,
        );
        bridge.send('state', state());
        return state();
      });
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(TaskView);
    page = fixture.nativeElement as HTMLElement;
    await select(aTask({ repos: taskRepos }));
  }
  async function select(task: TaskDto): Promise<void> {
    fixture.componentRef.setInput('task', task);
    await settle(fixture);
  }
  async function openTab(name: string | RegExp): Promise<void> {
    getByRole(page, 'tab', { name }).click();
    await settle(fixture);
  }
  const button = (name: string | RegExp) => getByRole<HTMLButtonElement>(page, 'button', { name });
  async function press(name: string | RegExp): Promise<void> {
    button(name).click();
    await settle(fixture);
  }
  const box = (name: RegExp) => getByRole<HTMLTextAreaElement>(page, 'textbox', { name });
  const command = () => box(/^Run every time/);
  async function type(into: HTMLTextAreaElement, text: string): Promise<void> {
    into.value = text;
    into.dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  const saved = (over: Partial<RepoDto> = {}) => aRepo({ runCommand: 'npm start', ...over });

  it('is started, restarted and stopped from the Run tab', async () => {
    await show([saved()]);
    await openTab('Run');
    await press('Start');
    expect(bridge.callsTo('runRepo')).toEqual([{ taskId: 't1', repoId: 'r1', redoSetup: false }]);
    expect(bridge.callsTo('setRepoRun')).toEqual([]);

    await select(aTask({ repos: [aTaskRepo({ running: true, runUrl: 'http://localhost:4200' })] }));
    expect(getByText(page, 'running on localhost:4200')).toBeTruthy();
    expect(getByRole(page, 'tab', { name: /^Run\s+1$/ })).toBeTruthy();
    await press('Restart');
    await press('Stop');
    await press('Open in browser');
    for (const sent of ['restartRun', 'stopRun', 'openRunUrl'] as const)
      expect(bridge.callsTo(sent)).toEqual([{ taskId: 't1', repoId: 'r1' }]);
  });

  it('is started and stopped from the header, on the primary repo if it has a command', async () => {
    const both = (over: Partial<TaskRepoDto> = {}) => [
      aTaskRepo({ repoId: 'r2', name: 'api', isPrimary: false }),
      aTaskRepo(over),
    ];
    await show([saved({ id: 'r2', name: 'api' }), saved()], both());
    await press('Run');
    expect(bridge.callsTo('runRepo')).toMatchObject([{ repoId: 'r1' }]);
    await select(aTask({ repos: both({ running: true }) }));
    await press('Stop run');
    expect(bridge.callsTo('stopRun')).toEqual([{ taskId: 't1', repoId: 'r1' }]);
  });

  it('starts and stops all repos that can be', async () => {
    const repo = (name: string) => aTaskRepo({ repoId: name, name, isPrimary: false });
    await show(
      [saved({ id: 'web' }), saved({ id: 'api' }), aRepo({ id: 'docs' })],
      [repo('web'), { ...repo('api'), running: true }, repo('docs')],
    );
    await openTab(/^Run/);
    await press('Start all');
    await press('Stop all');
    expect(bridge.callsTo('runRepo').map((call) => call.repoId)).toEqual(['web']);
    expect(bridge.callsTo('stopRun').map((call) => call.repoId)).toEqual(['api']);
  });

  it('runs the set up commands again when asked', async () => {
    await show([saved({ setupCommand: 'npm ci' })], [aTaskRepo({ setupDone: true })]);
    await openTab('Run');
    await press('Set up again');
    expect(bridge.callsTo('runRepo')).toEqual([{ taskId: 't1', repoId: 'r1', redoSetup: true }]);
  });

  it.each([true, false])('leads to a hidden Run tab when there is no command (split pane: %s)', async (compact) => {
    await show([aRepo()]);
    fixture.componentRef.setInput('compact', compact);
    if (!compact) TestBed.inject(LayoutStore).toggleSidePanel();
    await settle(fixture);
    expect(queryByRole(page, 'complementary')).toBeNull();
    await press('Set up run');
    expect(getByRole(page, 'tab', { name: 'Run' }).getAttribute('aria-selected')).toBe('true');
    expect(button('Start').disabled).toBe(true);
  });

  it('fills in commands from the files of the project, once, and starts them without a Save', async () => {
    await show([aRepo()]);
    bridge.answer('detectRun', { command: 'npm run dev', url: 'http://localhost:3000', source: 'package.json' });
    await openTab('Run');
    expect(command().value).toBe('npm run dev');
    expect(getByText(page, /^Filled in from package.json/)).toBeTruthy();
    await openTab('Repos');
    await openTab('Run');
    expect(bridge.callsTo('detectRun')).toHaveLength(1);
    await press('Start');
    expect(bridge.callsTo('setRepoRun')).toMatchObject([{ command: 'npm run dev', url: 'http://localhost:3000' }]);
    expect(bridge.callsTo('runRepo')).toHaveLength(1);
  });

  describe('with settings that are not saved', () => {
    it('offers Save, and stops when they are saved or as they were', async () => {
      await show([saved()]);
      await openTab('Run');
      expect(queryByRole(page, 'button', { name: 'Save' })).toBeNull();
      await type(command(), 'npm run dev');
      await type(command(), 'npm start');
      expect(queryByRole(page, 'button', { name: 'Save' })).toBeNull();
      await type(command(), 'npm run dev');
      await type(box(/^Set up once/), 'npm ci');
      await type(box(/^Browser address/), 'http://localhost:1');
      await press('Save');
      expect(bridge.callsTo('setRepoRun')).toEqual([
        { workspaceId: 'w1', repoId: 'r1', command: 'npm run dev', setup: 'npm ci', url: 'http://localhost:1' },
      ]);
      expect(queryByRole(page, 'button', { name: 'Save' })).toBeNull();
      expect(command().value).toBe('npm run dev');
    });

    it('keeps them over a change of tab and of Task', async () => {
      await show([saved()]);
      await openTab('Run');
      await type(command(), 'npm run dev');
      await openTab('Repos');
      await openTab('Run');
      expect(command().value).toBe('npm run dev');
      await select(aTask({ id: 't2', repos: [aTaskRepo()] }));
      await select(aTask({ repos: [aTaskRepo()] }));
      expect(command().value).toBe('npm run dev');
      expect(bridge.callsTo('setRepoRun')).toEqual([]);
    });

    it('keeps them, and starts nothing, when they cannot be saved', async () => {
      await show([saved()]);
      await openTab('Run');
      await type(command(), 'npm run dev');
      bridge.refuse('setRepoRun', 'The registry is locked');
      await press('Start');
      expect(bridge.callsTo('runRepo')).toEqual([]);
      expect(command().value).toBe('npm run dev');
      expect(button('Save')).toBeTruthy();
      expect(getByRole(page, 'alert').textContent?.trim()).toBe('The registry is locked');

      bridge.answer('setRepoRun', anAppState());
      await press('Start');
      expect(bridge.callsTo('runRepo')).toHaveLength(1);
    });

    it('says so in a message when Run in the header cannot save them', async () => {
      await show([saved()]);
      await openTab('Run');
      await type(command(), 'npm run dev');
      await openTab('Repos');
      bridge.refuse('setRepoRun', 'The registry is locked');
      await press('Run');
      expect(bridge.callsTo('runRepo')).toEqual([]);
      expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('The registry is locked');
    });

    it.each(['Save', 'Start'])('does not take an address that is not one, on %s', async (go) => {
      await show([saved()]);
      await openTab('Run');
      const address = box(/^Browser address/);
      await type(address, 'localhost:4200');
      await press(go);
      const problem = getByRole(page, 'alert');
      expect(problem.textContent?.trim()).toBe('The address must start with http:// or https://.');
      expect(address.getAttribute('aria-describedby')?.split(' ')).toContain(problem.id);
      expect(bridge.callsTo('setRepoRun')).toEqual([]);
      expect(bridge.callsTo('runRepo')).toEqual([]);
    });

    it('shows them as the plugin tidied them', async () => {
      await show([saved()]);
      await openTab('Run');
      bridge.answer('setRepoRun', () => {
        repos = [saved({ runCommand: 'npm ci\nnpm start' })];
        const state = anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos }] });
        bridge.send('state', state);
        return state;
      });
      await type(command(), 'npm ci; npm start');
      await press('Save');
      expect(command().value).toBe('npm ci\nnpm start');
      expect(queryByRole(page, 'button', { name: 'Save' })).toBeNull();
    });

    it('keeps what is typed while the rest is being saved', async () => {
      await show([saved()]);
      await openTab('Run');
      let finish: () => void = () => {};
      bridge.answer('setRepoRun', () => new Promise<object>((done) => (finish = () => done(anAppState()))));
      await type(command(), 'npm run dev');
      await press('Save');
      await type(command(), 'npm run dev -- --open');
      finish();
      await settle(fixture);
      expect(command().value).toBe('npm run dev -- --open');
      expect(button('Save')).toBeTruthy();
    });
  });

  it('has nothing to set for a repo that is merged', async () => {
    await show([saved()], [aTaskRepo({ merged: true })]);
    await openTab('Run');
    const panel = getByRole(page, 'tabpanel');
    expect(getAllByRole(panel, 'heading').map((heading) => heading.textContent)).toEqual(['Run', 'web']);
    expect(within(panel).queryByRole('textbox')).toBeNull();
    expect(getByText(panel, 'merged')).toBeTruthy();
    expect(bridge.callsTo('detectRun')).toEqual([]);
  });
});
