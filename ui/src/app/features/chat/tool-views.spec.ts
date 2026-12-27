import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, getByText, queryAllByRole, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aChatItem, aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { ChatDto, ChatItemDto, DiffDto } from '../../core/models/chat';
import { ToolView } from '../../core/models/tool-view';
import { MessageQueue } from '../../core/state/message-queue';
import { Preferences } from '../../core/state/preferences';
import { Chat } from './chat';

describe('Tool calls', () => {
  const task = aTask({ agentLabel: 'Claude Code' });
  const call = (id: string, title: string, over: Partial<ChatItemDto> = {}) =>
    aChatItem({ id, kind: 'tool', title, ...over });
  const aDiff = (lines: number, over: Partial<DiffDto> = {}): DiffDto => ({
    path: 'web/src/routes/orders.ts',
    line: 7,
    added: lines,
    removed: 0,
    isNew: false,
    lines: Array.from({ length: lines }, (_, i) => ({ t: '+', text: `line ${i + 1}` })),
    ...over,
  });
  const permission = {
    requestId: 42,
    options: [
      { optionId: 'yes', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'no', name: 'Deny', kind: 'reject_once' },
    ],
  };
  const read = call('r', 'Read src/a.ts', { output: 'contents of a' });
  const thought = aChatItem({ id: 'th', kind: 'thought', text: 'Quotes need doubling' });
  const test = call('n', 'npm test', { output: '12 passed' });
  const reply = aChatItem({ id: 'z', text: 'Done.' });
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Chat>;
  let page: HTMLElement;

  async function show(view: ToolView, items: ChatItemDto[], state: ChatDto['state'] = 'READY'): Promise<void> {
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [task] }))
      .answer('chatGet', aChat({ items, state }))
      .answer('chatSend', null)
      .answer('chatAnswer', null)
      .answer('openFile', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(Preferences).setToolView(view);
    fixture = TestBed.createComponent(Chat);
    fixture.componentRef.setInput('task', task);
    page = getFeed();
    await settle(fixture);
    page = getFeed();
  }
  const getFeed = () =>
    queryByRole(fixture.nativeElement as HTMLElement, 'log') ?? (fixture.nativeElement as HTMLElement);
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  const isOpen = (name: string | RegExp) =>
    getByRole(page, 'button', { name }).getAttribute('aria-expanded') === 'true';
  const steps = () => queryAllByRole(page, 'button', { name: /^(Read a\.ts|Ran npm test)/ });

  describe('in Classic', () => {
    it('are one row per command, in full, which opens on its output', async () => {
      await show('classic', [read, test, reply]);
      expect(isOpen(/Read src\/a\.ts/)).toBe(false);
      expect(queryByText(page, 'contents of a')).toBeNull();
      await press(/Read src\/a\.ts/);
      expect(isOpen(/Read src\/a\.ts/)).toBe(true);
      expect(getByText(page, 'contents of a')).toBeTruthy();
      expect(queryByText(page, '12 passed')).toBeNull();
      await press(/Read src\/a\.ts/);
      expect(queryByText(page, 'contents of a')).toBeNull();
    });

    it('cannot be opened when there is nothing more to show', async () => {
      await show('classic', [call('x', 'mkdir out')]);
      const row = getByRole<HTMLButtonElement>(page, 'button', { name: /mkdir out/ });
      expect(row.disabled).toBe(true);
      expect(row.hasAttribute('aria-expanded')).toBe(false);
    });

    it.each([
      ['completed', 'Done'],
      ['failed', 'Failed'],
      ['in_progress', 'Running'],
    ])('say in words that they are %s', async (status, word) => {
      await show('classic', [call('x', 'make', { status })]);
      expect(getByRole(page, 'img', { name: word })).toBeTruthy();
    });
  });

  describe('in Summary', () => {
    it('are a card that says what happened, shut once the agent has moved on', async () => {
      await show('summary', [read, thought, test, reply]);
      const card = /^Explored 1 place, ran 1 command/;
      expect(isOpen(card)).toBe(false);
      expect(steps()).toHaveLength(0);
      await press(card);
      expect(isOpen(card)).toBe(true);
      expect(steps()).toHaveLength(2);
      expect(getByRole(page, 'button', { name: /Quotes need doubling/ })).toBeTruthy();
      expect(isOpen(/^Ran npm test/)).toBe(false);
      await press(/^Ran npm test/);
      expect(isOpen(/^Ran npm test/)).toBe(true);
      expect(getByText(page, '12 passed')).toBeTruthy();
    });

    it('are open while the agent is working on them, and can be shut', async () => {
      await show('summary', [read, test], 'WORKING');
      expect(steps()).toHaveLength(2);
      await press(/^Explored/);
      expect(steps()).toHaveLength(0);
    });

    it('are open and counted when one failed', async () => {
      await show('summary', [read, { ...test, status: 'failed' }, reply]);
      expect(isOpen(/^Explored.*1 failed/)).toBe(true);
      expect(getByRole(page, 'button', { name: /^Failed Ran npm test/ })).toBeTruthy();
    });

    it('leave a single call as a row of its own', async () => {
      await show('summary', [read, reply]);
      expect(getByRole(page, 'button', { name: /Read src\/a\.ts/ })).toBeTruthy();
      expect(queryByRole(page, 'button', { name: /^Explored/ })).toBeNull();
    });
  });

  it('in Timeline show every step and thought, without a card', async () => {
    await show('timeline', [read, thought, test, reply]);
    expect(steps()).toHaveLength(2);
    expect(getByRole(page, 'button', { name: /Quotes need doubling/ })).toBeTruthy();
    expect(queryByRole(page, 'button', { name: /^Explored/ })).toBeNull();
    await press(/^Read a\.ts/);
    expect(getByText(page, 'contents of a')).toBeTruthy();
  });

  describe('in Chips', () => {
    it('are counted by kind, and a chip lists its own steps', async () => {
      await show('chips', [read, thought, test, reply]);
      expect(getAllByRole(page, 'button', { expanded: false }).map((b) => b.textContent?.trim())).toEqual([
        '◔ Read 1',
        '▶ Ran 1',
        '… Thinking 1',
      ]);
      expect(steps()).toHaveLength(0);
      await press('Ran 1');
      expect(isOpen('Ran 1')).toBe(true);
      expect(steps().map((s) => s.textContent)).toEqual([expect.stringContaining('npm test')]);
      await press('Thinking 1');
      expect(isOpen('Ran 1')).toBe(false);
      expect(steps()).toHaveLength(0);
      expect(getByRole(page, 'button', { name: /Quotes need doubling/ })).toBeTruthy();
      await press('Thinking 1');
      expect(queryByRole(page, 'button', { name: /Quotes need doubling/ })).toBeNull();
    });

    it('name the step the agent is on', async () => {
      await show('chips', [read, test], 'WORKING');
      expect(page.textContent).toContain('Ran npm test');
    });
  });

  describe('that need an answer', () => {
    it.each<ToolView>(['classic', 'summary', 'timeline', 'chips'])(
      'are never folded away in the %s view',
      async (view) => {
        await show(view, [read, { ...test, output: '', status: 'pending', permission }], 'WAITING');
        const question = getByRole(page, 'group', { name: 'Question from Claude Code' });
        expect(question.textContent).toContain('Claude Code wants to run this.');
        expect(getAllByRole(question, 'button').map((b) => b.textContent?.trim())).toEqual(['Allow once', 'Deny']);
      },
    );

    it('send the chosen answer to the question it belongs to', async () => {
      const other = { requestId: 'q-2', options: [{ optionId: 'ok', name: 'Allow once', kind: 'allow_once' }] };
      await show(
        'classic',
        [
          { ...read, permission },
          { ...test, permission: other },
        ],
        'WAITING',
      );
      await press('Deny');
      getAllByRole(page, 'button', { name: 'Allow once' })[1].click();
      expect(bridge.callsTo('chatAnswer')).toEqual([
        { taskId: 't1', requestId: 42, optionId: 'no' },
        { taskId: 't1', requestId: 'q-2', optionId: 'ok' },
      ]);
    });
  });

  describe('that change a file', () => {
    const edit = (lines: number) => call('e', 'Edit orders.ts', { diffs: [aDiff(lines)] });
    const box = () => queryByRole<HTMLTextAreaElement>(page, 'textbox');
    const text = 'Change request for web/src/routes/orders.ts (around line 7):\nUse a constant';

    async function comment(): Promise<void> {
      await press('Comment');
      box()!.value = '  Use a constant ';
      box()!.dispatchEvent(new Event('input'));
      await settle(fixture);
    }

    it('show the first 12 lines until they are opened', async () => {
      await show('classic', [edit(15)]);
      expect(queryByText(page, 'line 13')).toBeNull();
      await press('Show 3 more lines');
      expect(getByText(page, 'line 15')).toBeTruthy();
      expect(isOpen(/Edit orders\.ts/)).toBe(true);
      expect(queryByRole(page, 'button', { name: /more lines/ })).toBeNull();
    });

    it('open in the editor at the changed line', async () => {
      await show('classic', [edit(1)]);
      await press('Open at line 7');
      expect(bridge.callsTo('openFile')).toEqual([{ taskId: 't1', path: 'web/src/routes/orders.ts', line: 7 }]);
    });

    it('take a comment in a named field, and send it while the agent is ready', async () => {
      await show('classic', [edit(1)]);
      expect(isOpen('Comment')).toBe(false);
      await comment();
      expect(isOpen('Comment')).toBe(true);
      expect(getByRole(page, 'textbox', { name: 'What should the agent change in routes/orders.ts?' })).toBe(box());
      await press('Send to agent');
      expect(bridge.callsTo('chatSend')).toEqual([{ taskId: 't1', text, images: [], context: '' }]);
      expect(box()).toBeNull();
    });

    it('send a comment with Ctrl+Enter, and never an empty one', async () => {
      await show('classic', [edit(1)]);
      await press('Comment');
      await press('Send to agent');
      expect(box()).toBeTruthy();
      box()!.value = 'Use a constant';
      box()!.dispatchEvent(new Event('input'));
      box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true }));
      await settle(fixture);
      expect(bridge.callsTo('chatSend')).toMatchObject([{ text }]);
    });

    it.each(['WORKING', 'WAITING'] as const)('queue a comment while the agent is %s', async (state) => {
      await show('classic', [edit(1)], state);
      await comment();
      await press('Send to agent');
      expect(bridge.callsTo('chatSend')).toEqual([]);
      expect(TestBed.inject(MessageQueue).queue()['t1']).toMatchObject([{ text }]);
    });
  });
});
