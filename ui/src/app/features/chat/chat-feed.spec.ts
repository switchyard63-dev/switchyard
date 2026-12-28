import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aChatItem, aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { ChatDto, ChatSubject } from '../../core/models/chat';
import { Chat } from './chat';

describe('The conversation', () => {
  const task = aTask({ agentLabel: 'Claude Code' });
  const picture = 'data:image/png;base64,AA';
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Chat>;
  let page: HTMLElement;

  async function show(chat: Partial<ChatDto>, subject: ChatSubject = task): Promise<void> {
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [task, aTask({ id: 't2' })] }))
      .answer('chatGet', aChat(chat))
      .answer('chatOpen', aChat(chat))
      .answer('attachmentData', ({ name }) => (name?.endsWith('.png') ? picture : null))
      .answer('openAttachment', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(Chat);
    page = fixture.nativeElement as HTMLElement;
    await open(subject);
  }
  async function open(subject: ChatSubject): Promise<void> {
    fixture.componentRef.setInput('task', subject);
    await settle(fixture);
  }
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  const user = (text: string) => aChatItem({ id: 'u1', kind: 'user', text });

  it('is a log that does not speak by itself, with each message under its author', async () => {
    await show({ items: [user('Add a button'), aChatItem({ id: 'a1', text: '## Plan\n\n- one' })] });
    const log = getByRole(page, 'log', { name: 'Conversation' });
    expect(log.getAttribute('aria-live')).toBe('off');
    const messages = getAllByRole(log, 'article');
    expect(messages.map((message) => message.getAttribute('aria-label'))).toEqual(['You', 'Claude Code']);
    expect(messages[0]!.textContent?.trim()).toBe('Add a button');
    expect(getByRole(messages[1]!, 'heading', { level: 2, name: 'Plan' })).toBeTruthy();
    expect(getByRole(messages[1]!, 'listitem').textContent).toContain('one');
  });

  it('shows a picture large, until it is closed or another Task is shown', async () => {
    await show({ items: [user('See\n📎 design.png')] });
    await press('design.png');
    const preview = () => queryByRole(page, 'dialog', { name: 'Image preview' });
    expect(preview()).toBeTruthy();
    await open({ ...task }); // every state push brings a new Task object with the same ID
    expect(preview()).toBeTruthy();
    await press('Close');
    expect(preview()).toBeNull();
    await press('design.png');
    await open(aTask({ id: 't2' }));
    expect(preview()).toBeNull();
  });

  it('opens any other attachment in the IDE', async () => {
    await show({ items: [user('See\n📎 plan.pdf')] });
    await press(/plan\.pdf/);
    expect(bridge.callsTo('openAttachment')).toEqual([{ taskId: 't1', name: 'plan.pdf' }]);
  });

  it('folds pasted text away', async () => {
    await show({ items: [user('Look\n\nPasted text (1 lines):\n```\nsecret sauce\n```')] });
    expect(queryByText(page, 'secret sauce')).toBeNull();
    await press('Expand');
    expect(queryByText(page, 'secret sauce')).toBeTruthy();
    await press('Collapse');
    expect(queryByText(page, 'secret sauce')).toBeNull();
  });

  it('opens a thought, and says whether it is open', async () => {
    const text = 'Because the escaper has to double its quotes. '.repeat(3).trim();
    await show({ items: [aChatItem({ id: 'th', kind: 'thought', text })] });
    const thought = getByRole(page, 'button', { name: /^Thinking…/, expanded: false });
    thought.click();
    await settle(fixture);
    expect(getByRole(page, 'button', { name: text, expanded: true })).toBe(thought);
  });

  it('leaves out messages and tool calls with nothing in them', async () => {
    await show({ items: [aChatItem({ text: ' ' }), aChatItem({ id: 't', kind: 'tool' })] });
    expect(queryByRole(page, 'article')).toBeNull();
    expect(getByRole(page, 'log').textContent?.trim()).toBe('');
  });

  it.each(['user', 'notice'] as const)('says that you stopped the agent when a %s line does', async (kind) => {
    await show({ items: [aChatItem({ kind, text: '[Request interrupted by user]' })] });
    expect(getByRole(page, 'log').textContent).toContain('Stopped by you');
    expect(queryByRole(page, 'article')).toBeNull();
  });

  it('offers a new session once the agent has stopped', async () => {
    await show({ state: 'STOPPED', items: [] });
    await press('New session');
    expect(bridge.callsTo('chatOpen').at(-1)).toEqual({ taskId: 't1', fresh: true });
  });

  it('shows why the agent failed, and restarts it', async () => {
    await show({ state: 'ERROR', error: 'Exit code 1', items: [user('Go')] });
    expect(getByRole(page, 'log').textContent).toContain('Exit code 1');
    await press('Restart agent');
    expect(bridge.callsTo('chatOpen')).toEqual([{ taskId: 't1', fresh: false }]);
  });

  it('offers no way to start a ghost chat again', async () => {
    await show({ state: 'STOPPED', items: [] }, { id: 'g1', agentLabel: 'Claude Code', ghost: true });
    expect(getByRole(page, 'log').textContent).toContain('This ghost chat has ended');
    expect(queryByRole(page, 'button', { name: /Start agent|New session/ })).toBeNull();
  });
});
