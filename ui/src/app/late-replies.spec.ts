import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, getByText, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../testing/fake-bridge';
import { aChatItem, aFile, anAppState, aTask } from '../testing/fixtures';
import { Bridge } from './bridge';
import { Chat } from './chat';
import { Documents } from './documents';
import { Models } from './models';
import { Reviews } from './reviews';
import { TaskView } from './task-view';
import { ChatDto, TaskDto, TaskRepoDto } from './types';

/** Replies the test lets go of one at a time, in any order. `held[0]` is the first request made. */
function hold(
  bridge: FakeBridge,
  type: string,
  forTask?: string,
  otherwise: unknown = null,
): ((reply: unknown) => void)[] {
  const held: ((reply: unknown) => void)[] = [];
  bridge.answer(type, (p) => (forTask && p['taskId'] !== forTask ? otherwise : new Promise((r) => held.push(r))));
  return held;
}

const aRepo = (over: Partial<TaskRepoDto> = {}): TaskRepoDto => ({
  repoId: 'r1',
  name: 'web',
  worktreePath: '/w/web',
  baseBranch: 'develop',
  isPrimary: true,
  merged: false,
  changed: 0,
  ahead: 0,
  uncommitted: false,
  error: null,
  ...over,
});
const aChat = (over: Partial<ChatDto> = {}): ChatDto => ({
  state: 'READY',
  sessionId: 's1',
  turnStartedAt: 0,
  error: null,
  items: [],
  commands: [],
  ...over,
});
const changed = (path: string) => [{ repoId: 'r1', files: [aFile(path)] }];
const comment = (taskId: string, text: string) => ({
  id: 'c-' + taskId,
  taskId,
  repoId: 'r1',
  filePath: 'a.ts',
  line: 1,
  text,
  sent: false,
});

// A slow reply must only ever reach the Task it was asked for, whichever Task is on screen by the time it lands.
describe('Late replies', () => {
  const a = aTask({ id: 'tA', ticket: 'TB-1', title: 'Alpha', repos: [aRepo()] });
  const b = aTask({ id: 'tB', ticket: 'TB-2', title: 'Beta', repos: [aRepo()] });
  let bridge: FakeBridge;
  let page: HTMLElement;

  beforeEach(() => {
    bridge = new FakeBridge()
      .answer(
        'getState',
        anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos: [] }], tasks: [a, b] }),
      )
      .answer('attachments', [])
      .answer('agentDocs', [])
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('detectRun', null)
      .answer('modelCatalog', { models: [] })
      .answer('getSettings', {})
      .answer('chatGet', aChat());
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
  });

  /** Shows a component for a Task and returns how to switch that same component to another one, as a pane does. */
  async function show(
    component: Type<unknown>,
    task?: TaskDto,
  ): Promise<{ fixture: ComponentFixture<unknown>; goTo: (t: TaskDto) => Promise<void> }> {
    const fixture = TestBed.createComponent(component);
    page = fixture.nativeElement;
    const goTo = async (t: TaskDto) => {
      fixture.componentRef.setInput('task', t);
      await settle(fixture);
    };
    if (task) await goTo(task);
    else await settle(fixture);
    return { fixture, goTo };
  }
  const press = (name: string | RegExp) => getByRole(page, 'button', { name }).click();
  const openTab = (name: string) => getByRole(page, 'tab', { name }).click();
  const openPicker = (name: string) => getByRole(page, 'combobox', { name }).click();

  describe('changed files', () => {
    it('leaves the Task on screen alone when the reply for another one lands', async () => {
      const held = hold(bridge, 'getChanges', 'tA', changed('beta.ts'));
      const { fixture, goTo } = await show(TaskView, a);
      await goTo(b);
      expect(getByText(page, 'beta.ts')).toBeTruthy();
      held[0](changed('alpha.ts'));
      await settle(fixture);
      expect(getByText(page, 'beta.ts')).toBeTruthy();
      expect(queryByText(page, 'alpha.ts')).toBeNull();
    });

    it('keeps the newest list after switching away and back', async () => {
      const held = hold(bridge, 'getChanges', 'tA', changed('beta.ts'));
      const { fixture, goTo } = await show(TaskView, a);
      await goTo(b);
      await goTo(a);
      held[1](changed('alpha-new.ts'));
      await settle(fixture);
      held[0](changed('alpha-old.ts'));
      await settle(fixture);
      expect(getByText(page, 'alpha-new.ts')).toBeTruthy();
      expect(queryByText(page, 'alpha-old.ts')).toBeNull();
    });

    it("does not show one Task's files while the next one's are on their way", async () => {
      const held = hold(bridge, 'getChanges', 'tB', changed('alpha.ts'));
      const { fixture, goTo } = await show(TaskView, a);
      expect(getByText(page, 'alpha.ts')).toBeTruthy();
      await goTo(b);
      expect(queryByText(page, 'alpha.ts')).toBeNull();
      held[0](changed('beta.ts'));
      await settle(fixture);
      expect(getByText(page, 'beta.ts')).toBeTruthy();
    });

    it('keeps the list on screen while the same Task refreshes', async () => {
      bridge.answer('getChanges', changed('alpha.ts'));
      const { goTo } = await show(TaskView, a);
      hold(bridge, 'getChanges');
      await goTo({ ...a, unsentComments: 1 });
      expect(getByText(page, 'alpha.ts')).toBeTruthy();
    });
  });

  describe('comments', () => {
    it('leaves the Task on screen alone when the reply for another one lands', async () => {
      const held = hold(bridge, 'getComments', 'tA', [comment('tB', 'About beta')]);
      const { fixture, goTo } = await show(TaskView, a);
      openTab('Review');
      await goTo(b);
      held[0]([comment('tA', 'About alpha')]);
      await settle(fixture);
      expect(getByText(page, 'About beta')).toBeTruthy();
      expect(queryByText(page, 'About alpha')).toBeNull();
    });

    it('keeps the newest list after switching away and back', async () => {
      const held = hold(bridge, 'getComments', 'tA', []);
      const { fixture, goTo } = await show(TaskView, a);
      openTab('Review');
      await goTo(b);
      await goTo(a);
      held[1]([comment('tA', 'New')]);
      await settle(fixture);
      held[0]([comment('tA', 'Old')]);
      await settle(fixture);
      expect(getByText(page, 'New')).toBeTruthy();
      expect(queryByText(page, 'Old')).toBeNull();
    });
  });

  describe('documents', () => {
    const file = (name: string, kind = 'text') => ({
      file: '1-' + name,
      name,
      path: '/tmp/' + name,
      size: 1,
      createdAt: 1,
      kind,
    });

    it('leaves the Task on screen alone when the reply for another one lands', async () => {
      const held = hold(bridge, 'attachments', 'tA', [file('beta.txt')]);
      const { fixture, goTo } = await show(Documents, a);
      await goTo(b);
      held[0]([file('alpha.txt')]);
      await settle(fixture);
      expect(getByText(page, 'beta.txt')).toBeTruthy();
      expect(queryByText(page, 'alpha.txt')).toBeNull();
    });

    it('keeps the newest list after switching away and back', async () => {
      const held = hold(bridge, 'attachments', 'tA', []);
      const { fixture, goTo } = await show(Documents, a);
      await goTo(b);
      await goTo(a);
      held[1]([file('new.txt')]);
      await settle(fixture);
      held[0]([file('old.txt')]);
      await settle(fixture);
      expect(getByText(page, 'new.txt')).toBeTruthy();
      expect(queryByText(page, 'old.txt')).toBeNull();
    });

    it("never uses one Task's picture, or asks for it, under another", async () => {
      bridge.answer('attachments', (p) =>
        p['taskId'] === 'tA' ? [file('shot.png', 'image'), file('two.png', 'image')] : [file('shot.png', 'image')],
      );
      const held = hold(bridge, 'attachmentData');
      const { fixture, goTo } = await show(Documents, a);
      await goTo(b);
      held[0]('data:image/png;base64,AAAA');
      await settle(fixture);
      expect(queryByRole(page, 'img')).toBeNull();
      expect(bridge.callsTo('attachmentData').map((c) => [c['taskId'], c['name']])).toEqual([
        ['tA', 'shot.png'],
        ['tB', 'shot.png'],
      ]);
    });
  });

  describe('chats', () => {
    const said = (text: string) => aChat({ items: [aChatItem({ kind: 'agent', text })] });

    it('stores a started chat under the Task it was started for', async () => {
      bridge.answer('chatGet', (p) => (p['taskId'] === 'tA' ? aChat({ state: 'STOPPED' }) : said('Hello from beta')));
      const held = hold(bridge, 'chatOpen');
      const { fixture, goTo } = await show(Chat, a);
      expect(bridge.callsTo('chatOpen')).toEqual([{ taskId: 'tA', fresh: false }]);
      await goTo(b);
      held[0](said('Hello from alpha'));
      await settle(fixture);
      expect(getByText(page, 'Hello from beta')).toBeTruthy();
      expect(queryByText(page, 'Hello from alpha')).toBeNull();
      await goTo(a);
      expect(getByText(page, 'Hello from alpha')).toBeTruthy();
    });

    it("does not show one Task's picture for a picture of the same name in another", async () => {
      const sent = (id: string) => aChat({ items: [aChatItem({ id, kind: 'user', text: 'Look\n📎 image.png' })] });
      bridge.answer('chatGet', (p) => sent(String(p['taskId'])));
      const held = hold(bridge, 'attachmentData');
      const { fixture, goTo } = await show(Chat, a);
      await goTo(b);
      held[0]('data:image/png;base64,AAAA');
      await settle(fixture);
      expect(queryByRole(page, 'img', { name: 'image.png' })).toBeNull();
      held[1]('data:image/png;base64,BBBB');
      await settle(fixture);
      expect(getByRole(page, 'img', { name: 'image.png' }).getAttribute('src')).toBe('data:image/png;base64,BBBB');
    });
  });

  describe('commands that finish after a switch', () => {
    const models = [
      { id: 'm1', name: 'Swift' },
      { id: 'm2', name: 'Deep' },
    ];

    for (const [what, component] of [
      ['the chat footer', Chat],
      ['the Models tab', Models],
    ] as const) {
      it(`refreshes the Task whose model was changed from ${what}`, async () => {
        bridge.answer('chatGet', aChat({ usage: { modelId: 'm1', models } }));
        const held = hold(bridge, 'chatSetModel');
        const { fixture, goTo } = await show(component, a);
        if (component === Chat) {
          openPicker('Model');
          await settle(fixture);
          getByRole(page, 'option', { name: 'Deep' }).click();
        } else press(/^Deep/);
        await goTo(b);
        const before = bridge.callsTo('chatGet').length;
        held[0](null);
        await settle(fixture);
        expect(bridge.callsTo('chatGet').slice(before)).toEqual([{ taskId: 'tA' }]);
      });
    }

    it("still offers to restart this Task's agent when another one's has restarted", async () => {
      const claudeA: TaskDto = { ...a, agent: 'claude' },
        claudeB: TaskDto = { ...b, agent: 'claude' };
      bridge.answer('chatGet', aChat({ usage: { modelId: 'm1', models } })).answer('setSettings', true);
      const held = hold(bridge, 'chatRestart');
      const { fixture, goTo } = await show(Models, claudeA);
      openPicker('Sub-agent model');
      await settle(fixture);
      getByRole(page, 'option', { name: 'Deep' }).click();
      await settle(fixture);
      press('Restart agent to apply');
      await goTo(claudeB);
      held[0](null);
      await settle(fixture);
      expect(getByRole(page, 'button', { name: 'Restart agent to apply' })).toBeTruthy();
    });

    it('attaches a design folder to the Task it was picked for', async () => {
      const held = hold(bridge, 'pickFolder');
      bridge.answer('setDesignDir', null);
      const { fixture, goTo } = await show(TaskView, a);
      openTab('Repos');
      await settle(fixture);
      press('Attach folder');
      await goTo(b);
      held[0]({ path: '/designs' });
      await settle(fixture);
      expect(bridge.callsTo('setDesignDir')).toEqual([{ taskId: 'tA', path: '/designs' }]);
    });

    it('runs the Task that Start was pressed for once its settings are saved', async () => {
      bridge.answer('detectRun', { command: 'npm start', url: '', source: 'package.json' }).answer('runRepo', null);
      const held = hold(bridge, 'setRepoRun');
      const { fixture, goTo } = await show(TaskView, a);
      openTab('Run');
      await settle(fixture);
      press('Start');
      await goTo(b);
      held[0](true);
      await settle(fixture);
      expect(bridge.callsTo('runRepo')).toEqual([{ taskId: 'tA', repoId: 'r1', redoSetup: false }]);
    });
  });

  describe('reviews', () => {
    const button = (task: number, name: RegExp) =>
      [...page.querySelectorAll('button')].filter((x) => name.test(x.textContent ?? ''))[task];

    it('keeps a Task busy until its own push has finished', async () => {
      const held = hold(bridge, 'reviewPush');
      const { fixture } = await show(Reviews);
      const push = /Push for review|Working/;
      button(0, push).click();
      button(1, push).click();
      await settle(fixture);
      expect(button(0, push).textContent?.trim()).toBe('Working…');
      held[0]({ results: [] });
      await settle(fixture);
      expect(button(0, push).textContent?.trim()).toBe('Push for review');
      expect(button(1, push).textContent?.trim()).toBe('Working…');
      expect(button(1, push).disabled).toBe(true);
    });

    it('keeps the newest list of a Task when an older reply lands last', async () => {
      const held = hold(bridge, 'getChanges', 'tA', []);
      const { fixture } = await show(Reviews);
      // The page asks again only when a count moves, so a second reply needs a push with a new count.
      bridge.send(
        'state',
        anAppState({
          activeWorkspaceId: 'w1',
          workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
          tasks: [{ ...a, repos: [aRepo({ changed: 1 })] }, b],
        }),
      );
      await settle(fixture);
      expect(held.length).toBe(2);
      held[held.length - 1](changed('new.ts'));
      await settle(fixture);
      held[0](changed('old.ts'));
      await settle(fixture);
      expect(getByText(page, 'new.ts')).toBeTruthy();
      expect(queryByText(page, 'old.ts')).toBeNull();
    });
  });
});
