import { ComponentFixture, TestBed } from '@angular/core/testing';
import { findByText, getAllByRole, getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../../testing/fake-bridge';
import { aChat, aTask, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { ChatDto } from '../../../core/models/chat';
import { Chat } from '../chat';

// Slash commands, files and refused messages are in slash-menu.spec.ts, attachments.spec.ts and refused.spec.ts.
describe('Writing to the agent', () => {
  const task = aTask({ agentLabel: 'Claude Code' });
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Chat>;
  let page: HTMLElement;

  async function show(chat: Partial<ChatDto> = {}): Promise<void> {
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [task] }))
      .answer('chatGet', aChat(chat))
      .answer('chatSend', null)
      .answer('chatCancel', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(Chat);
    fixture.componentRef.setInput('task', task);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page); // only what is on the page can have focus
    await settle(fixture);
  }
  afterEach(() => page.remove());

  const box = () => getByRole<HTMLTextAreaElement>(page, 'combobox', { name: 'Message to Claude Code' });
  async function type(text: string): Promise<void> {
    box().value = text;
    box().dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  async function enter(over: KeyboardEventInit = {}): Promise<boolean> {
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...over });
    box().dispatchEvent(event);
    await settle(fixture);
    return event.defaultPrevented;
  }
  function attach(...files: File[]): void {
    const picker = page.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker, 'files', { value: files, configurable: true });
    picker.dispatchEvent(new Event('change'));
  }
  const pdf = (name = 'plan.pdf') => new File(['pdf'], name, { type: 'application/pdf' });
  const queued = () =>
    queryByRole(page, 'list', { name: 'Queued messages' })
      ? getAllByRole(getByRole(page, 'list', { name: 'Queued messages' }), 'listitem').map((item) =>
          item.querySelector('.qt')!.textContent?.trim(),
        )
      : [];
  describe('while it is ready', () => {
    it('sends with Enter, and empties the box', async () => {
      await show();
      await type('  Add a button ');
      expect(await enter()).toBe(true);
      expect(bridge.callsTo('chatSend')).toEqual([{ taskId: 't1', text: 'Add a button', images: [], context: '' }]);
      expect(box().value).toBe('');
    });

    it('empties the box at once, so that what is typed next is a new message', async () => {
      await show();
      await type('Add a button');
      box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      box().value += 'And';
      box().dispatchEvent(new Event('input'));
      await settle(fixture);
      expect(box().value).toBe('And');
    });

    it('leaves Shift+Enter, and an Enter that ends a composed character, to the box', async () => {
      await show();
      await type('Add');
      expect(await enter({ shiftKey: true })).toBe(false);
      expect(await enter({ isComposing: true })).toBe(false);
      expect(bridge.callsTo('chatSend')).toEqual([]);
    });

    it('sends nothing when there is nothing to send', async () => {
      await show();
      await type('   ');
      await enter();
      expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Send' }).disabled).toBe(true);
      expect(bridge.callsTo('chatSend')).toEqual([]);
    });
  });

  describe('while it is working', () => {
    it('queues messages, says which is next, and stops the agent to send one now', async () => {
      await show({ state: 'WORKING' });
      await type('First');
      await press('Queue');
      await type('Second');
      await enter();
      expect(queued()).toEqual(['First', 'Second']);
      expect(bridge.callsTo('chatSend')).toEqual([]);

      getAllByRole(page, 'button', { name: 'Send now' })[1]!.click();
      await settle(fixture);
      expect(queued()).toEqual(['Second', 'First']);
      expect(bridge.callsTo('chatCancel')).toEqual([{ taskId: 't1' }]);
      expect(document.activeElement).toBe(box());
      bridge.answer('chatGet', aChat({ state: 'WORKING' }));
      bridge.send('chat', { taskId: 't1', chat: aChat() });
      await settle(fixture);
      expect(bridge.callsTo('chatSend')).toMatchObject([{ text: 'Second' }]);
      expect(queued()).toEqual(['First']);
    });

    it('takes a message out of the queue, and leaves the cursor in the box', async () => {
      await show({ state: 'WAITING' });
      await type('First');
      await enter();
      await press('Remove from the queue');
      expect(queued()).toEqual([]);
      expect(document.activeElement).toBe(box());
    });

    it('names a queued message without text after its files', async () => {
      await show({ state: 'WORKING' });
      attach(pdf('a.pdf'), pdf('b.pdf'));
      await findByText(page, 'b.pdf');
      await settle(fixture);
      await press('Queue');
      expect(queued()).toEqual(['📎 2 images']);
    });

    it('stops it', async () => {
      await show({ state: 'WORKING' });
      await press('Stop');
      expect(bridge.callsTo('chatCancel')).toEqual([{ taskId: 't1' }]);
    });
  });

  it('is not possible until it has started', async () => {
    await show({ state: 'ERROR', error: 'Exit code 1' });
    expect(box().disabled).toBe(true);
    expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Attach' }).disabled).toBe(true);
  });
});
