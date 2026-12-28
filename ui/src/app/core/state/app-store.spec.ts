import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../backend/bridge';
import { AppStore } from './app-store';

/** Runs the effects, then waits for the replies they asked for. */
async function settled(): Promise<void> {
  TestBed.tick();
  await new Promise((done) => setTimeout(done));
}

describe('App state', () => {
  const shop = { id: 'w1', name: 'Shop', repos: [] },
    blog = { id: 'w2', name: 'Blog', repos: [] };
  const tasks = [aTask({ id: 'a', workspaceId: 'w1' }), aTask({ id: 'b', workspaceId: 'w2' })];
  let bridge: FakeBridge;
  let app: AppStore;
  beforeEach(() => {
    bridge = new FakeBridge().answer('getState', anAppState({ ide: 'Rider' }));
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    app = TestBed.inject(AppStore);
  });

  it('is empty until the plugin sends it', () =>
    expect([app.state(), app.workspace(), app.tasks()]).toEqual([null, null, []]));

  it.each([
    ['the active Workspace', 'w2', 'Blog', ['b']],
    ['the first Workspace when none is active', null, 'Shop', ['a']],
  ])('shows the Tasks of %s', (_which, activeWorkspaceId, name, ids) => {
    app.receive(anAppState({ activeWorkspaceId, workspaces: [shop, blog], tasks }));
    expect(app.workspace()?.name).toBe(name);
    expect(app.tasks().map((task) => task.id)).toEqual(ids);
  });

  it('is asked for once the IDE connects, however late that is', async () => {
    bridge.status.set('connecting');
    await settled();
    expect(app.connection()).toBe('connecting');
    expect(bridge.callsTo('getState')).toHaveLength(0);
    bridge.status.set('ready');
    await settled();
    expect(app.connection()).toBe('ready');
    expect(app.state()?.ide).toBe('Rider');
    expect(bridge.callsTo('getState')).toHaveLength(1);
  });

  it('follows what the plugin pushes', async () => {
    await settled();
    bridge.send('state', anAppState({ ide: 'WebStorm' }));
    expect(app.state()?.ide).toBe('WebStorm');
  });

  it('says why it could not be loaded, until it is asked for again', async () => {
    bridge.refuse('getState', 'The registry file is damaged');
    await settled();
    expect([app.state(), app.loadError()]).toEqual([null, 'The registry file is damaged']);
    bridge.answer('getState', anAppState({ ide: 'Rider' }));
    const again = app.load();
    expect(app.loadError()).toBe('');
    await again;
    expect(app.state()?.ide).toBe('Rider');
  });
});
