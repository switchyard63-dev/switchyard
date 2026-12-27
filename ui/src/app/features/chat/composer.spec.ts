import { ComponentFixture, TestBed } from '@angular/core/testing';
import { findByText, getAllByRole, getByRole, getByText, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { ChatDto } from '../../core/models/chat';
import { Notifications } from '../../core/state/notifications';
import { Chat } from './chat';

// The menu of slash commands has its own file, and what happens to a message that is refused is in refused.spec.ts.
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
    const e = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...over });
    box().dispatchEvent(e);
    await settle(fixture);
    return e.defaultPrevented;
  }
  async function paste(text: string, files: File[] = []): Promise<boolean> {
    const e = Object.assign(new Event('paste', { cancelable: true }), {
      clipboardData: { files, getData: () => text },
    });
    box().dispatchEvent(e);
    await settle(fixture);
    return e.defaultPrevented;
  }
  function attach(...files: File[]): void {
    const picker = page.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker, 'files', { value: files, configurable: true });
    picker.dispatchEvent(new Event('change'));
  }
  const pdf = (name = 'plan.pdf') => new File(['pdf'], name, { type: 'application/pdf' });
  const queued = () =>
    queryByRole(page, 'list', { name: 'Queued messages' })
      ? getAllByRole(getByRole(page, 'list', { name: 'Queued messages' }), 'listitem').map((m) =>
          m.querySelector('.qt')!.textContent?.trim(),
        )
      : [];
  const errors = () =>
    TestBed.inject(Notifications)
      .messages()
      .map((m) => m.text);

  describe('while it is ready', () => {
    it('sends with Enter, and empties the box', async () => {
      await show();
      await type('  Add a button ');
      expect(await enter()).toBe(true);
      expect(bridge.callsTo('chatSend')).toEqual([{ taskId: 't1', text: 'Add a button', images: [], context: '' }]);
      expect(box().value).toBe('');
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

      getAllByRole(page, 'button', { name: 'Send now' })[1].click();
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

  describe('with files', () => {
    it('attaches a picture, a document and a text file, and sends them', async () => {
      await show();
      attach(new File(['png'], 'a.png', { type: 'image/png' }), pdf(), new File(['const a = 1;\n'], 'a.ts'));
      await findByText(page, 'plan.pdf');
      await findByText(page, 'File a.ts');
      expect(getByRole(page, 'img', { name: 'a.png' })).toBeTruthy();
      await press('Send');
      expect(bridge.callsTo('chatSend')).toEqual([
        {
          taskId: 't1',
          text: 'File a.ts (1 lines):\n```\nconst a = 1;\n```',
          images: [
            { name: 'a.png', mime: 'image/png', data: btoa('png') },
            { name: 'plan.pdf', mime: 'application/pdf', data: btoa('pdf') },
          ],
          context: '',
        },
      ]);
    });

    it('takes one out again, and leaves the cursor in the box', async () => {
      await show();
      attach(pdf('a.pdf'), pdf('b.pdf'));
      await findByText(page, 'b.pdf');
      await settle(fixture);
      await press('Remove a.pdf');
      expect(queryByText(page, 'a.pdf')).toBeNull();
      expect(getByText(page, 'b.pdf')).toBeTruthy();
      expect(document.activeElement).toBe(box());
    });

    it('attaches a pasted picture instead of its text', async () => {
      await show();
      expect(await paste('a.png', [new File(['x'], 'shot.png', { type: 'image/png' })])).toBe(true);
      expect(await findByText(page, 'shot.png')).toBeTruthy();
    });

    it('attaches dropped files, and says so while they are over the chat', async () => {
      await show();
      const drag = (type: string, over: object) =>
        page.dispatchEvent(
          Object.assign(new Event(type, { cancelable: true }), { dataTransfer: { types: ['Files'], ...over } }),
        );
      drag('dragover', {});
      await settle(fixture);
      expect(getByText(page, /^Drop images or text files/)).toBeTruthy();
      drag('drop', { files: [pdf()] });
      expect(await findByText(page, 'plan.pdf')).toBeTruthy();
      expect(queryByText(page, /^Drop images or text files/)).toBeNull();
    });

    it('refuses one that is too large, and a seventh', async () => {
      await show();
      const large = pdf('large.pdf');
      Object.defineProperty(large, 'size', { value: 9 * 1024 * 1024 });
      attach(large);
      expect(errors()).toEqual(['large.pdf is larger than 8 MB.']);
      attach(...[1, 2, 3, 4, 5, 6].map((n) => pdf(n + '.pdf')));
      await findByText(page, '6.pdf');
      attach(pdf('7.pdf'));
      expect(errors()).toContain('At most 6 files per message.');
    });
  });

  describe('with a long paste', () => {
    const long = 'a line\n'.repeat(20);

    it('holds it beside the message, where it can be read and taken out', async () => {
      await show();
      expect(await paste(long)).toBe(true);
      expect(box().value).toBe('');
      expect(getByText(page, /20 lines ·\s+139 chars/)).toBeTruthy();
      await press('View');
      expect(page.querySelector('pre')!.textContent).toBe(long.trim());
      await press('Hide');
      expect(page.querySelector('pre')).toBeNull();
      await press('Remove Pasted text');
      expect(queryByText(page, 'Pasted text')).toBeNull();
      expect(document.activeElement).toBe(box());
    });

    it('sends it as a block after the message, fenced so that its own fences survive', async () => {
      await show();
      await paste(long);
      await paste('```\n' + long);
      await type('Look');
      await enter();
      const blocks = `Pasted text (20 lines):\n\`\`\`\n${long.trim()}\n\`\`\`\n\nPasted text (21 lines):\n~~~~\n\`\`\`\n${long.trim()}\n~~~~`;
      expect(bridge.callsTo('chatSend')).toMatchObject([{ text: 'Look\n\n' + blocks }]);
    });

    it('leaves a short one to the box', async () => {
      await show();
      expect(await paste('two\nlines')).toBe(false);
      expect(queryByText(page, 'Pasted text')).toBeNull();
    });
  });
});
