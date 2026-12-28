import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, getByText, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../../testing/fake-bridge';
import { aChat, aChatItem, aTask, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { ChatDto, ChatItemDto, DiffDto } from '../../../core/models/chat';
import { MessageQueue } from '../../../core/state/chat/message-queue';
import { Preferences } from '../../../core/state/preferences';
import { Chat } from '../chat';

describe('Tool calls that change a file', () => {
  const task = aTask(),
    other = aTask({ id: 't2' });
  const aDiff = (lines: number, over: Partial<DiffDto> = {}): DiffDto => ({
    path: 'web/src/routes/orders.ts',
    line: 7,
    added: lines,
    removed: 0,
    isNew: false,
    lines: Array.from({ length: lines }, (_, index) => ({ t: '+', text: `line ${index + 1}` })),
    ...over,
  });
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Chat>;
  let page: HTMLElement;

  async function show(items: ChatItemDto[], state: ChatDto['state'] = 'READY'): Promise<void> {
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [task, other] }))
      .answer('chatGet', aChat({ items, state }))
      .answer('chatSend', null)
      .answer('openFile', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(Preferences).setToolView('classic');
    fixture = TestBed.createComponent(Chat);
    await switchTo(task);
  }
  async function switchTo(shown: typeof task): Promise<void> {
    fixture.componentRef.setInput('task', shown);
    await settle(fixture);
    page = getByRole(fixture.nativeElement as HTMLElement, 'log');
  }
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  const isOpen = (name: string | RegExp) =>
    getByRole(page, 'button', { name }).getAttribute('aria-expanded') === 'true';
  const edit = (lines: number) => aChatItem({ id: 'e', kind: 'tool', title: 'Edit orders.ts', diffs: [aDiff(lines)] });
  const box = () => queryByRole<HTMLTextAreaElement>(page, 'textbox');
  const text = 'Change request for web/src/routes/orders.ts (around line 7):\nUse a constant';

  async function comment(): Promise<void> {
    await press('Comment');
    box()!.value = '  Use a constant ';
    box()!.dispatchEvent(new Event('input'));
    await settle(fixture);
  }

  it('show the first 12 lines until they are opened', async () => {
    await show([edit(15)]);
    expect(queryByText(page, 'line 13')).toBeNull();
    await press('Show 3 more lines');
    expect(getByText(page, 'line 15')).toBeTruthy();
    expect(isOpen(/Edit orders\.ts/)).toBe(true);
    expect(queryByRole(page, 'button', { name: /more lines/ })).toBeNull();
  });

  it('open in the editor at the changed line', async () => {
    await show([edit(1)]);
    await press('Open at line 7');
    expect(bridge.callsTo('openFile')).toEqual([{ taskId: 't1', path: 'web/src/routes/orders.ts', line: 7 }]);
  });

  it('take a comment in a named field, and send it while the agent is ready', async () => {
    await show([edit(1)]);
    expect(isOpen('Comment')).toBe(false);
    await comment();
    expect(isOpen('Comment')).toBe(true);
    expect(getByRole(page, 'textbox', { name: 'What should the agent change in routes/orders.ts?' })).toBe(box());
    await press('Send to agent');
    expect(bridge.callsTo('chatSend')).toEqual([{ taskId: 't1', text, images: [], context: '' }]);
    expect(box()).toBeNull();
  });

  it('send a comment with Ctrl+Enter, and never an empty one', async () => {
    await show([edit(1)]);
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
    await show([edit(1)], state);
    await comment();
    await press('Send to agent');
    expect(bridge.callsTo('chatSend')).toEqual([]);
    expect(TestBed.inject(MessageQueue).queue()['t1']).toMatchObject([{ text }]);
  });

  it('keep a comment that is being typed with their Task', async () => {
    await show([edit(1)]);
    await comment();
    await switchTo(other);
    expect(box()).toBeNull();
    await switchTo(task);
    expect(box()!.value).toBe('  Use a constant ');
    await press('Send to agent');
    expect(bridge.callsTo('chatSend')).toMatchObject([{ taskId: 't1', text }]);
  });
});
