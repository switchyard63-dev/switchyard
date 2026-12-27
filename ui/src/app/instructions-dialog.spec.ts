import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../testing/fake-bridge';
import { anAppState, aRepo } from '../testing/fixtures';
import { Bridge } from './bridge';
import { InstructionsDialog } from './dialogs';
import { Store } from './store';

describe('InstructionsDialog', () => {
  let bridge: FakeBridge;
  let store: Store;
  let fixture: ComponentFixture<InstructionsDialog>;
  let page: HTMLElement;

  const repo = (id: string, name: string) => aRepo({ id, name });

  beforeEach(async () => {
    const state = anAppState({
      activeWorkspaceId: 'w1',
      workspaces: [{ id: 'w1', name: 'Shop', repos: [repo('r1', 'api'), repo('r2', 'web')] }],
    });
    bridge = new FakeBridge().answer('getState', state).answer('setRepoInstructions', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    store = TestBed.inject(Store);
    store.state.set(state);
    store.openInstructions();
    fixture = TestBed.createComponent(InstructionsDialog);
    page = fixture.nativeElement;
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
    bridge.answer('setRepoInstructions', (p) =>
      ids.includes(String(p['repoId'])) ? Promise.reject(new Error('Disk is full')) : null,
    );
  const sentTo = () => bridge.callsTo('setRepoInstructions').map((p) => p['repoId']);

  it('saves every changed repo, says so and closes', async () => {
    await write('api', 'Be terse.');
    await write('web', 'Use signals.');
    await save();
    expect(bridge.callsTo('setRepoInstructions')).toEqual([
      { workspaceId: 'w1', repoId: 'r1', text: 'Be terse.' },
      { workspaceId: 'w1', repoId: 'r2', text: 'Use signals.' },
    ]);
    expect(store.toast()).toBe('Instructions saved.');
    expect(store.dialog()).toBeNull();
  });

  it('shows why a save failed, stays open and keeps the text', async () => {
    refuseFor('r1');
    await write('api', 'Be terse.');
    await save();
    expect(getByRole(page, 'alert').textContent).toContain('Could not save api: Disk is full');
    expect(store.dialog()).toBe('instructions');
    expect(store.toast()).toBe('');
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
    expect(store.toast()).toBe('Instructions saved.');
    expect(store.dialog()).toBeNull();
  });

  it('cannot be saved again or edited while saving', async () => {
    let finish: () => void = () => {};
    bridge.answer('setRepoInstructions', () => new Promise<null>((r) => (finish = () => r(null))));
    await write('api', 'Be terse.');
    await save();
    expect(saveButton().disabled).toBe(true);
    expect(box().readOnly).toBe(true);
    await save();
    expect(sentTo()).toEqual(['r1']);
    finish();
    await settle(fixture);
    expect(store.dialog()).toBeNull();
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
    store.dialog.set('settings');
    fail();
    await new Promise((done) => setTimeout(done));
    expect(store.toast()).toBe('Could not save api: Disk is full');
    expect(store.dialog()).toBe('settings');
  });

  it('takes its message away again after a few seconds', async () => {
    await write('api', 'Be terse.');
    vi.useFakeTimers();
    try {
      saveButton().click();
      await vi.advanceTimersByTimeAsync(0);
      expect(store.toast()).toBe('Instructions saved.');
      await vi.advanceTimersByTimeAsync(5000);
      expect(store.toast()).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
});
