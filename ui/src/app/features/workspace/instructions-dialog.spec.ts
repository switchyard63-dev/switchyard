import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { anAppState, aRepo } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { InstructionsDialog } from './instructions-dialog';
import { AppStore } from '../../core/state/app-store';
import { Dialogs } from '../../core/state/layout/dialogs';
import { Notifications } from '../../core/state/notifications';

describe('InstructionsDialog', () => {
  let bridge: FakeBridge;
  let dialogs: Dialogs;
  let fixture: ComponentFixture<InstructionsDialog>;
  let page: HTMLElement;

  const repo = (id: string, name: string) => aRepo({ id, name });

  beforeEach(async () => {
    const state = anAppState({
      activeWorkspaceId: 'w1',
      workspaces: [{ id: 'w1', name: 'Shop', repos: [repo('r1', 'api'), repo('r2', 'web')] }],
    });
    bridge = new FakeBridge()
      .answer('getState', state)
      .answer('setRepoInstructions', null)
      .answer('setRepoBase', null)
      .answer('repoBranches', {
        branches: ['main', 'develop', 'spike'],
        default: 'develop',
        onOrigin: ['main', 'develop'],
        empty: false,
        files: 0,
      });
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    dialogs = TestBed.inject(Dialogs);
    TestBed.inject(AppStore).receive(state);
    dialogs.openInstructions();
    fixture = TestBed.createComponent(InstructionsDialog);
    page = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  const box = () => getByRole<HTMLTextAreaElement>(page, 'textbox');
  const saveButton = () => getByRole<HTMLButtonElement>(page, 'button', { name: /^Sav/ });
  async function pick(name: string): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  async function write(name: string, text: string): Promise<void> {
    await pick(name);
    box().value = text;
    box().dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function save(): Promise<void> {
    saveButton().click();
    await settle(fixture);
  }
  const refuseFor = (...ids: string[]) =>
    bridge.answer('setRepoInstructions', (payload) =>
      ids.includes(String(payload['repoId'])) ? Promise.reject(new Error('Disk is full')) : null,
    );
  const sentTo = () => bridge.callsTo('setRepoInstructions').map((payload) => payload['repoId']);

  it('saves every changed repo, says so and closes', async () => {
    await write('api', 'Be terse.');
    await write('web', 'Use signals.');
    await save();
    expect(bridge.callsTo('setRepoInstructions')).toEqual([
      { workspaceId: 'w1', repoId: 'r1', text: 'Be terse.' },
      { workspaceId: 'w1', repoId: 'r2', text: 'Use signals.' },
    ]);
    expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('Instructions saved.');
    expect(dialogs.current()).toBeNull();
  });

  it('shows why a save failed, stays open and keeps the text', async () => {
    refuseFor('r1');
    await write('api', 'Be terse.');
    await save();
    expect(getByRole(page, 'alert').textContent).toContain('Could not save api: Disk is full');
    expect(dialogs.current()).toBe('instructions');
    expect(TestBed.inject(Notifications).messages()).toEqual([]);
    expect(box().value).toBe('Be terse.');
    expect(saveButton().disabled).toBe(false);
  });

  // Both orders: a failure must not stop the repos after it, or hide the ones before it.
  it.each([
    { bad: 'r2', failed: 'web', saved: 'api' },
    { bad: 'r1', failed: 'api', saved: 'web' },
  ])('says $saved saved and $failed did not, then sends only $failed again', async ({ bad, failed, saved }) => {
    refuseFor(bad);
    await write('api', 'Be terse.');
    await write('web', 'Use signals.');
    await save();
    const said = getByRole(page, 'alert').textContent;
    expect(said).toContain('Saved: ' + saved + '.');
    expect(said).toContain('Could not save ' + failed + ': Disk is full');
    expect(box().value).toBe('Use signals.');
    await pick('api');
    expect(box().value).toBe('Be terse.');
    expect(sentTo()).toEqual(['r1', 'r2']);

    refuseFor();
    await save();
    expect(sentTo()).toEqual(['r1', 'r2', bad]);
    expect(queryByRole(page, 'alert')).toBeNull();
    expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('Instructions saved.');
    expect(dialogs.current()).toBeNull();
  });

  it('does not send text that is too long, and says so beside it', async () => {
    await write('api', 'x'.repeat(4001)); // the browser stops typing and pasting at the limit, but not a script
    await save();
    const problem = getByRole(page, 'alert');
    expect(problem.textContent?.trim()).toBe('Keep it to 4000 characters.');
    expect(box().getAttribute('aria-describedby')?.split(' ')).toContain(problem.id);
    expect(box().maxLength).toBe(4000);
    expect(sentTo()).toEqual([]);
  });

  it('cannot be saved again or edited while saving', async () => {
    let finish: () => void = () => {};
    bridge.answer('setRepoInstructions', () => new Promise<null>((resolve) => (finish = () => resolve(null))));
    await write('api', 'Be terse.');
    await save();
    expect(saveButton().disabled).toBe(true);
    expect(box().readOnly).toBe(true);
    await save();
    expect(sentTo()).toEqual(['r1']);
    finish();
    await settle(fixture);
    expect(dialogs.current()).toBeNull();
  });

  it('reports a failure in a message, and leaves other dialogs alone, when closed while saving', async () => {
    let fail: () => void = () => {};
    bridge.answer(
      'setRepoInstructions',
      () => new Promise<null>((_, no) => (fail = () => no(new Error('Disk is full')))),
    );
    await write('api', 'Be terse.');
    await save();
    getByRole(page, 'button', { name: 'Cancel' }).click();
    fixture.destroy();
    dialogs.open('settings');
    fail();
    await new Promise((done) => setTimeout(done));
    expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('Could not save api: Disk is full');
    expect(dialogs.current()).toBe('settings');
  });

  const base = () => getByRole<HTMLSelectElement>(page, 'combobox', { name: 'Base branch' });
  const offered = () => [...base().options].map((option) => option.text.trim());
  async function choose(name: string, branch: string): Promise<void> {
    await pick(name);
    base().value = branch;
    base().dispatchEvent(new Event('input'));
    base().dispatchEvent(new Event('change'));
    await settle(fixture);
  }

  it('shows the saved base branch of the repo and what else it could be', () => {
    expect(bridge.callsTo('repoBranches')).toEqual([{ workspaceId: 'w1', repoId: 'r1' }]);
    expect(base().value).toBe('develop');
    expect(offered()).toEqual(['origin/develop', 'origin/main', 'spike']);
    expect(saveButton().disabled).toBe(true);
  });

  it('keeps the saved branch and says so while the others cannot be read', async () => {
    bridge.refuse('repoBranches', 'git is not there');
    await pick('web');
    expect(base().value).toBe('develop');
    expect(offered()).toEqual(['develop', 'Branches could not be read']);
  });

  it('saves a changed base branch without sending the instructions', async () => {
    await choose('web', 'main');
    await save();
    expect(bridge.callsTo('setRepoBase')).toEqual([{ workspaceId: 'w1', repoId: 'r2', branch: 'main' }]);
    expect(sentTo()).toEqual([]);
    expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('Repo options saved.');
    expect(dialogs.current()).toBeNull();
  });

  it('after a refused base branch, sends only that again', async () => {
    bridge.refuse('setRepoBase', "api has no branch called 'main'.");
    await write('api', 'Be terse.');
    await choose('api', 'main');
    await save();
    expect(getByRole(page, 'alert').textContent).toContain("Could not save api: api has no branch called 'main'.");
    expect(base().value).toBe('main');
    bridge.answer('setRepoBase', null);
    await save();
    expect(sentTo()).toEqual(['r1']);
    expect(bridge.callsTo('setRepoBase')).toHaveLength(2);
    expect(dialogs.current()).toBeNull();
  });
});
