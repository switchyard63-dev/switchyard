import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { getByRole, getByText, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settleHeld } from '../../testing/fake-bridge';
import { aChat, aChatItem, aFile, anAppState, aTask, aTaskRepo } from '../../testing/fixtures';
import { Bridge } from '../core/backend/bridge';
import { CommandName } from '../core/backend/commands';
import { Chat } from '../features/chat/chat';
import { Documents } from '../features/task/panels/documents';
import { Models } from '../features/task/models/models';
import { Reviews } from '../features/reviews/reviews';
import { TaskView } from '../features/task/task-view';
import { TaskDto } from '../core/models/task';

/** Replies the test lets go of one at a time, in any order. `held[0]` is the first request made. */
function hold(
  bridge: FakeBridge,
  type: CommandName,
  forTask?: string,
  otherwise: unknown = null,
): ((reply: unknown) => void)[] {
  const held: ((reply: unknown) => void)[] = [];
  bridge.answer(type, (payload) =>
    forTask && !('taskId' in payload && payload.taskId === forTask)
      ? otherwise
      : new Promise((resolve) => held.push(resolve)),
  );
  return held;
}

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
  const alpha = aTask({ id: 'tA', ticket: 'TB-1', title: 'Alpha', repos: [aTaskRepo()] });
  const beta = aTask({ id: 'tB', ticket: 'TB-2', title: 'Beta', repos: [aTaskRepo()] });
  let bridge: FakeBridge;
  let page: HTMLElement;

  beforeEach(() => {
    bridge = new FakeBridge()
      .answer(
        'getState',
        anAppState({
          activeWorkspaceId: 'w1',
          workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
          tasks: [alpha, beta],
        }),
      )
      .answer('attachments', [])
      .answer('agentDocs', [])
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('detectRun', null)
      .answer('modelCatalog', { models: [], arena: { boards: {} } })
      .answer('getSettings', {})
      .answer('chatGet', aChat());
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
  });

  /** Shows a component for a Task and returns how to switch that same component to another one, as a pane does. */
  async function show(component: Type<unknown>, task?: TaskDto): Promise<{ goTo: (task: TaskDto) => Promise<void> }> {
    const fixture = TestBed.createComponent(component);
    page = fixture.nativeElement as HTMLElement;
    const goTo = async (task: TaskDto) => {
      fixture.componentRef.setInput('task', task);
      await settleHeld();
    };
    if (task) await goTo(task);
    else await settleHeld();
    return { goTo };
  }
  const press = (name: string | RegExp) => getByRole(page, 'button', { name }).click();
  const openTab = (name: string) => getByRole(page, 'tab', { name }).click();
  const openPicker = (name: string) => getByRole(page, 'combobox', { name }).click();

  describe('changed files', () => {
    it('leaves the Task on screen alone when the reply for another one lands', async () => {
      const held = hold(bridge, 'getChanges', 'tA', changed('beta.ts'));
      const { goTo } = await show(TaskView, alpha);
      await goTo(beta);
      expect(getByText(page, 'beta.ts')).toBeTruthy();
      held[0]!(changed('alpha.ts'));
      await settleHeld();
      expect(getByText(page, 'beta.ts')).toBeTruthy();
      expect(queryByText(page, 'alpha.ts')).toBeNull();
    });

    it('keeps the newest list after switching away and back', async () => {
      const held = hold(bridge, 'getChanges', 'tA', changed('beta.ts'));
      const { goTo } = await show(TaskView, alpha);
      await goTo(beta);
      await goTo(alpha);
      held[1]!(changed('alpha-new.ts'));
      await settleHeld();
      held[0]!(changed('alpha-old.ts'));
      await settleHeld();
      expect(getByText(page, 'alpha-new.ts')).toBeTruthy();
      expect(queryByText(page, 'alpha-old.ts')).toBeNull();
    });

    it("does not show one Task's files while the next one's are on their way", async () => {
      const held = hold(bridge, 'getChanges', 'tB', changed('alpha.ts'));
      const { goTo } = await show(TaskView, alpha);
      expect(getByText(page, 'alpha.ts')).toBeTruthy();
      await goTo(beta);
      expect(queryByText(page, 'alpha.ts')).toBeNull();
      held[0]!(changed('beta.ts'));
      await settleHeld();
      expect(getByText(page, 'beta.ts')).toBeTruthy();
    });

    it('keeps the list on screen while the same Task refreshes', async () => {
      bridge.answer('getChanges', changed('alpha.ts'));
      const { goTo } = await show(TaskView, alpha);
      hold(bridge, 'getChanges');
      await goTo({ ...alpha, unsentComments: 1 });
      expect(getByText(page, 'alpha.ts')).toBeTruthy();
    });
  });

  describe('comments', () => {
    it('leaves the Task on screen alone when the reply for another one lands', async () => {
      const held = hold(bridge, 'getComments', 'tA', [comment('tB', 'About beta')]);
      const { goTo } = await show(TaskView, alpha);
      openTab('Review');
      await goTo(beta);
      held[0]!([comment('tA', 'About alpha')]);
      await settleHeld();
      expect(getByText(page, 'About beta')).toBeTruthy();
      expect(queryByText(page, 'About alpha')).toBeNull();
    });

    it('keeps the newest list after switching away and back', async () => {
      const held = hold(bridge, 'getComments', 'tA', []);
      const { goTo } = await show(TaskView, alpha);
      openTab('Review');
      await goTo(beta);
      await goTo(alpha);
      held[1]!([comment('tA', 'New')]);
      await settleHeld();
      held[0]!([comment('tA', 'Old')]);
      await settleHeld();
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
      const { goTo } = await show(Documents, alpha);
      await goTo(beta);
      held[0]!([file('alpha.txt')]);
      await settleHeld();
      expect(getByText(page, 'beta.txt')).toBeTruthy();
      expect(queryByText(page, 'alpha.txt')).toBeNull();
    });

    it('keeps the newest list after switching away and back', async () => {
      const held = hold(bridge, 'attachments', 'tA', []);
      const { goTo } = await show(Documents, alpha);
      await goTo(beta);
      await goTo(alpha);
      held[1]!([file('new.txt')]);
      await settleHeld();
      held[0]!([file('old.txt')]);
      await settleHeld();
      expect(getByText(page, 'new.txt')).toBeTruthy();
      expect(queryByText(page, 'old.txt')).toBeNull();
    });

    it("never uses one Task's picture, or asks for it, under another", async () => {
      bridge.answer('attachments', (payload) =>
        payload['taskId'] === 'tA'
          ? [file('shot.png', 'image'), file('two.png', 'image')]
          : [file('shot.png', 'image')],
      );
      const held = hold(bridge, 'attachmentData');
      const { goTo } = await show(Documents, alpha);
      await goTo(beta);
      held[0]!('data:image/png;base64,AAAA');
      await settleHeld();
      expect(queryByRole(page, 'img')).toBeNull();
      expect(bridge.callsTo('attachmentData').map((call) => [call['taskId'], call['name']])).toEqual([
        ['tA', 'shot.png'],
        ['tB', 'shot.png'],
      ]);
    });
  });

  describe('chats', () => {
    const said = (text: string) => aChat({ items: [aChatItem({ kind: 'agent', text })] });

    it('stores a started chat under the Task it was started for', async () => {
      bridge.answer('chatGet', (payload) =>
        payload['taskId'] === 'tA' ? aChat({ state: 'STOPPED' }) : said('Hello from beta'),
      );
      const held = hold(bridge, 'chatOpen');
      const { goTo } = await show(Chat, alpha);
      expect(bridge.callsTo('chatOpen')).toEqual([{ taskId: 'tA', fresh: false }]);
      await goTo(beta);
      held[0]!(said('Hello from alpha'));
      await settleHeld();
      expect(getByText(page, 'Hello from beta')).toBeTruthy();
      expect(queryByText(page, 'Hello from alpha')).toBeNull();
      await goTo(alpha);
      expect(getByText(page, 'Hello from alpha')).toBeTruthy();
    });

    it("does not show one Task's picture for a picture of the same name in another", async () => {
      const sent = (id: string) => aChat({ items: [aChatItem({ id, kind: 'user', text: 'Look\n📎 image.png' })] });
      bridge.answer('chatGet', (payload) => sent(String(payload['taskId'])));
      const held = hold(bridge, 'attachmentData');
      const { goTo } = await show(Chat, alpha);
      await goTo(beta);
      held[0]!('data:image/png;base64,AAAA');
      await settleHeld();
      expect(queryByRole(page, 'img', { name: 'image.png' })).toBeNull();
      held[1]!('data:image/png;base64,BBBB');
      await settleHeld();
      expect(getByRole(page, 'img', { name: 'image.png' }).getAttribute('src')).toBe('data:image/png;base64,BBBB');
    });
  });

  describe('commands that finish after a switch', () => {
    const models = [
      { id: 'm1', name: 'Swift', description: null },
      { id: 'm2', name: 'Deep', description: null },
    ];

    for (const [what, component] of [
      ['the chat footer', Chat],
      ['the Models tab', Models],
    ] as const) {
      it(`refreshes the Task whose model was changed from ${what}`, async () => {
        bridge.answer('chatGet', aChat({ usage: { modelId: 'm1', models } }));
        const held = hold(bridge, 'chatSetModel');
        const { goTo } = await show(component, alpha);
        if (component === Chat) {
          openPicker('Model');
          await settleHeld();
          getByRole(page, 'option', { name: 'Deep' }).click();
        } else press(/^Deep/);
        await goTo(beta);
        const before = bridge.callsTo('chatGet').length;
        held[0]!(null);
        await settleHeld();
        expect(bridge.callsTo('chatGet').slice(before)).toEqual([{ taskId: 'tA' }]);
      });
    }

    it("still offers to restart this Task's agent when another one's has restarted", async () => {
      const claudeA: TaskDto = { ...alpha, agent: 'claude' },
        claudeB: TaskDto = { ...beta, agent: 'claude' };
      bridge.answer('chatGet', aChat({ usage: { modelId: 'm1', models } })).answer('setSettings', true);
      const held = hold(bridge, 'chatRestart');
      const { goTo } = await show(Models, claudeA);
      openPicker('Sub-agent model');
      await settleHeld();
      getByRole(page, 'option', { name: 'Deep' }).click();
      await settleHeld();
      press('Restart agent to apply');
      await goTo(claudeB);
      held[0]!(null);
      await settleHeld();
      expect(getByRole(page, 'button', { name: 'Restart agent to apply' })).toBeTruthy();
    });

    it('attaches a design folder to the Task it was picked for', async () => {
      const held = hold(bridge, 'pickFolder');
      bridge.answer('setDesignDir', null);
      const { goTo } = await show(TaskView, alpha);
      openTab('Repos');
      await settleHeld();
      press('Attach folder');
      await goTo(beta);
      held[0]!({ path: '/designs' });
      await settleHeld();
      expect(bridge.callsTo('setDesignDir')).toEqual([{ taskId: 'tA', path: '/designs' }]);
    });

    it('runs the Task that Start was pressed for once its settings are saved', async () => {
      bridge.answer('detectRun', { command: 'npm start', url: '', source: 'package.json' }).answer('runRepo', null);
      const held = hold(bridge, 'setRepoRun');
      const { goTo } = await show(TaskView, alpha);
      openTab('Run');
      await settleHeld();
      press('Start');
      await goTo(beta);
      held[0]!(true);
      await settleHeld();
      expect(bridge.callsTo('runRepo')).toEqual([{ taskId: 'tA', repoId: 'r1', redoSetup: false }]);
    });
  });

  describe('reviews', () => {
    const button = (task: number, name: RegExp) =>
      [...page.querySelectorAll('button')].filter((button) => name.test(button.textContent ?? ''))[task];

    it('keeps a Task busy until its own push has finished', async () => {
      const held = hold(bridge, 'reviewPush');
      await show(Reviews);
      const push = /Push for review|Working/;
      button(0, push)!.click();
      button(1, push)!.click();
      await settleHeld();
      expect(button(0, push)!.textContent?.trim()).toBe('Working…');
      held[0]!({ results: [] });
      await settleHeld();
      expect(button(0, push)!.textContent?.trim()).toBe('Push for review');
      expect(button(1, push)!.textContent?.trim()).toBe('Working…');
      expect(button(1, push)!.disabled).toBe(true);
    });

    it('asks for the newest list of a Task once the older reply has landed, and keeps it', async () => {
      const held = hold(bridge, 'getChanges', 'tA', []);
      await show(Reviews);
      // The page asks again only when a count moves, so a second reply needs a push with a new count.
      bridge.send(
        'state',
        anAppState({
          activeWorkspaceId: 'w1',
          workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
          tasks: [{ ...alpha, repos: [aTaskRepo({ changed: 1 })] }, beta],
        }),
      );
      await settleHeld();
      expect(held).toHaveLength(1); // never two at a time, so the older reply cannot land last
      held[0]!(changed('old.ts'));
      await settleHeld();
      expect(getByText(page, 'old.ts')).toBeTruthy();
      expect(held).toHaveLength(2);
      held[1]!(changed('new.ts'));
      await settleHeld();
      expect(getByText(page, 'new.ts')).toBeTruthy();
      expect(queryByText(page, 'old.ts')).toBeNull();
    });
  });
});
