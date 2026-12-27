import { TestBed } from '@angular/core/testing';
import { aTask, anAppState } from '../../../testing/fixtures';
import { AppStore } from './app-store';

describe('App state', () => {
  const shop = { id: 'w1', name: 'Shop', repos: [] },
    blog = { id: 'w2', name: 'Blog', repos: [] };
  const tasks = [aTask({ id: 'a', workspaceId: 'w1' }), aTask({ id: 'b', workspaceId: 'w2' })];

  it('is empty until the plugin sends it', () => {
    const app = TestBed.inject(AppStore);
    expect([app.state(), app.workspace(), app.tasks()]).toEqual([null, null, []]);
  });

  it.each([
    ['the active Workspace', 'w2', 'Blog', ['b']],
    ['the first Workspace when none is active', null, 'Shop', ['a']],
  ])('shows the Tasks of %s', (_which, activeWorkspaceId, name, ids) => {
    const app = TestBed.inject(AppStore);
    app.receive(anAppState({ activeWorkspaceId, workspaces: [shop, blog], tasks }));
    expect(app.workspace()?.name).toBe(name);
    expect(app.tasks().map((t) => t.id)).toEqual(ids);
  });
});
