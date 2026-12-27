import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, queryAllByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { ChatDto, ChatSubject } from '../../core/models/chat';
import { LayoutStore } from '../../core/state/layout-store';
import { MessageQueue } from '../../core/state/message-queue';
import { Notifications } from '../../core/state/notifications';
import { Chat } from './chat';

describe('Slash commands', () => {
  const task = aTask({ agentLabel: 'Claude Code' });
  const commands = [
    { name: 'compact', description: 'Shorten the conversation', hint: '' },
    { name: 'review', description: 'Review the changes', hint: 'branch' },
    { name: 'recompact', description: 'Shorten it again', hint: '' },
  ];
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Chat>;
  let page: HTMLElement;

  async function show(chat: Partial<ChatDto> = {}, subject: ChatSubject = task): Promise<void> {
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [task, aTask({ id: 't2' })] }))
      .answer('chatGet', aChat({ commands, ...chat }))
      .answer('chatOpen', aChat())
      .answer('chatSend', null)
      .answer('openTask', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(Chat);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page); // only what is on the page can have focus
    await open(subject);
  }
  async function open(subject: ChatSubject): Promise<void> {
    fixture.componentRef.setInput('task', subject);
    await settle(fixture);
  }
  afterEach(() => page.remove());

  const box = () => getByRole<HTMLTextAreaElement>(page, 'combobox', { name: 'Message to Claude Code' });
  /** Types a whole text, with the cursor where the bar is, or else at the end. */
  async function type(text: string): Promise<void> {
    const at = text.includes('|') ? text.indexOf('|') : text.length;
    box().value = text.replace('|', '');
    box().setSelectionRange(at, at);
    box().dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function press(key: string): Promise<boolean> {
    const e = new KeyboardEvent('keydown', { key, cancelable: true });
    box().dispatchEvent(e);
    await settle(fixture);
    return e.defaultPrevented;
  }
  const offered = () => queryAllByRole(page, 'option').map((o) => /^\/\S+/.exec(o.textContent?.trim() ?? '')?.[0]);
  /** The command a screen reader is told is the active one. */
  const active = () => {
    const id = box().getAttribute('aria-activedescendant');
    return id && /^\/\S+/.exec(document.getElementById(id)?.textContent?.trim() ?? '')?.[0];
  };
  const sent = () => bridge.callsTo('chatSend').map((m) => m.text);

  it('are in a named list that belongs to the message box while it is open', async () => {
    await show();
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().hasAttribute('aria-controls')).toBe(false);
    await type('/re');
    const list = getByRole(page, 'listbox', { name: 'Commands' });
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(box().getAttribute('aria-controls')).toBe(list.id);
    expect(getByRole(list, 'option', { selected: true }).id).toBe(box().getAttribute('aria-activedescendant'));
    await type('ready');
    expect(queryByRole(page, 'listbox')).toBeNull();
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('are filtered as you type, those that start with it first', async () => {
    await show();
    await type('/comp');
    expect(offered()).toEqual(['/compact', '/recompact']);
    await type('/RE');
    expect(offered()).toEqual(['/review', '/recompact']);
    await type('/nothing');
    expect(offered()).toEqual([]);
  });

  it('move with the arrow keys, round the ends, without moving the cursor in the text', async () => {
    await show();
    await type('/re');
    expect(active()).toBe('/review');
    expect(await press('ArrowDown')).toBe(true);
    expect(active()).toBe('/recompact');
    await press('ArrowDown');
    expect(active()).toBe('/review');
    expect(await press('ArrowUp')).toBe(true);
    expect(active()).toBe('/recompact');
  });

  it.each(['Enter', 'Tab'])('are completed with %s', async (key) => {
    await show();
    await type('/re');
    await press('ArrowDown');
    expect(await press(key)).toBe(true);
    expect(box().value).toBe('/recompact ');
    expect(offered()).toEqual([]);
    expect(sent()).toEqual([]);
  });

  it('are completed by clicking one, with the cursor back in the box', async () => {
    await show();
    await type('/re');
    const option = getByRole(page, 'option', { name: /^\/recompact/ });
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    option.dispatchEvent(down);
    await settle(fixture);
    expect(down.defaultPrevented).toBe(true); // or the box would lose focus
    expect(box().value).toBe('/recompact ');
    expect(document.activeElement).toBe(box());
  });

  it('are sent, not completed again, when typed in full', async () => {
    await show();
    await type('/review');
    await press('Enter');
    expect(sent()).toEqual(['/review']);
  });

  it('close with Escape and keep the text, until you type again', async () => {
    await show();
    await type('/re');
    expect(await press('Escape')).toBe(true);
    expect(offered()).toEqual([]);
    expect(box().value).toBe('/re');
    await type('/rev');
    expect(offered()).toEqual(['/review']);
  });

  it('leave the arrow keys, Tab and Escape to the box when there is no list', async () => {
    await show();
    await type('two\nlines');
    for (const key of ['ArrowDown', 'ArrowUp', 'Tab', 'Escape']) expect(await press(key)).toBe(false);
  });

  it('work in the middle of a message, and keep what is around them', async () => {
    await show();
    await type('check /rev| and then fix the tests');
    expect(offered()).toEqual(['/review']);
    await press('Tab');
    expect(box().value).toBe('check /review and then fix the tests');
    expect(document.activeElement).toBe(box());
    expect(box().selectionStart).toBe('check /review '.length);
    expect(box().selectionEnd).toBe('check /review '.length);
  });

  it('follow the cursor, also when the plugin pushes the same Task again', async () => {
    await show();
    await type('/re|view then /comp');
    expect(offered()).toEqual(['/review', '/recompact']);
    await open({ ...task }); // every state push brings a new Task object with the same ID
    expect(offered()).toEqual(['/review', '/recompact']);
    box().setSelectionRange(box().value.length, box().value.length);
    box().dispatchEvent(new KeyboardEvent('keyup', { key: 'End' }));
    await settle(fixture);
    expect(offered()).toEqual(['/compact', '/recompact']);
  });

  it('are not mixed up with paths', async () => {
    await show();
    await type('open src/app and /usr/bin');
    expect(offered()).toEqual([]);
  });

  describe('of Switchyard itself', () => {
    it('are offered only when the whole message is one, and marked', async () => {
      await show();
      await type('/mod');
      expect(offered()).toEqual(['/model']);
      expect(getByRole(page, 'option').textContent).toContain('Switchyard');
      await type('hi /mod');
      expect(offered()).toEqual([]);
    });

    it('give way to a command of the agent with the same name', async () => {
      await show({ commands: [{ name: 'clear', description: "The agent's own", hint: '' }] });
      await type('/clear');
      expect(offered()).toEqual(['/clear']);
      await press('Enter');
      expect(sent()).toEqual(['/clear']);
      expect(bridge.callsTo('chatOpen')).toEqual([]);
    });

    it.each(['/model', '/effort'])('open the Models tab: %s', async (text) => {
      await show();
      await type(text);
      await press('Enter');
      expect(TestBed.inject(LayoutStore).sideTabRequest()).toMatchObject({ taskId: 't1', tab: 'models' });
      expect(box().value).toBe('');
      expect(sent()).toEqual([]);
    });

    it('start a new conversation: at once when the agent is ready', async () => {
      await show();
      await type('/cle');
      await press('Enter');
      expect(bridge.callsTo('chatOpen')).toEqual([{ taskId: 't1', fresh: true }]);
      expect(box().value).toBe('');
    });

    it('start a new conversation: after the current turn when it is not', async () => {
      await show({ state: 'WORKING' });
      await type('/clear');
      await press('Enter');
      expect(bridge.callsTo('chatOpen')).toEqual([]);
      expect(TestBed.inject(MessageQueue).queue()['t1']).toMatchObject([{ text: '/clear' }]);
    });

    it('go on in the terminal', async () => {
      await show();
      await type('/terminal');
      await press('Enter');
      expect(bridge.callsTo('openTask')).toEqual([{ taskId: 't1', mode: 'auto' }]);
    });

    it('show what the agent has used', async () => {
      const usage = { model: 'Deep', contextUsed: 50_000, contextSize: 200_000, totalTokens: 1_500, cost: 0.5 };
      const said = () => TestBed.inject(Notifications).messages().at(-1)?.text;
      await show({ usage });
      await type('/context');
      await press('Enter');
      expect(said()).toBe('Deep · 25% of 200k context · 1.5k tokens · $0.500');
      bridge.send('chat', { taskId: 't1', chat: aChat({ commands }) });
      await type('/usage');
      await press('Enter');
      expect(said()).toBe('The agent has not reported any usage yet.');
    });

    it('point to the pickers in a ghost chat, which has no Models tab', async () => {
      await show({}, { id: 'g1', agentLabel: 'Claude Code', ghost: true });
      await type('/model');
      await press('Enter');
      expect(TestBed.inject(LayoutStore).sideTabRequest()).toBeNull();
      expect(TestBed.inject(Notifications).messages().at(-1)?.text).toContain('pickers under the message box');
    });
  });
});
