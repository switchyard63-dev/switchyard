import { ComponentFixture, TestBed } from '@angular/core/testing';
import { findByText, getByPlaceholderText, getByRole, getByText, queryByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aChatItem, aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { Notifications } from '../../core/state/notifications';
import { Chat } from './chat';

// What was typed or attached must survive a request that fails, in the chat it was written in.
describe('When the plugin refuses it,', () => {
  const first = aTask({ id: 'a' }),
    second = aTask({ id: 'b' });
  const diff = { line: 1, added: 1, removed: 0, isNew: false, lines: [{ t: '+' as const, text: 'x' }] };
  const edit = aChatItem({
    id: 'e',
    kind: 'tool',
    title: 'Edit',
    diffs: ['src/form.ts', 'src/list.ts'].map((path) => ({ ...diff, path })),
  });
  let fixture: ComponentFixture<Chat>;
  let page: HTMLElement;
  /** Fails the message that is on its way. */
  let refuse: () => Promise<void>;

  beforeEach(async () => {
    const bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [first, second] }))
      .answer('chatGet', aChat({ items: [edit] }))
      .answer(
        'chatSend',
        () =>
          new Promise((_, fail) => {
            refuse = () => (fail(new Error('Agent has stopped')), settle(fixture));
          }),
      );
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(Chat);
    page = fixture.nativeElement as HTMLElement;
    await show(first);
  });

  async function show(task: typeof first): Promise<void> {
    fixture.componentRef.setInput('task', task);
    await settle(fixture);
  }
  async function type(el: HTMLTextAreaElement, text: string): Promise<void> {
    el.value = text;
    el.dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  function attach(...files: File[]): void {
    const picker = page.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker, 'files', { value: files, configurable: true });
    picker.dispatchEvent(new Event('change'));
  }
  const box = () => getByPlaceholderText<HTMLTextAreaElement>(page, 'Ask anything…');
  const errors = () =>
    TestBed.inject(Notifications)
      .messages()
      .map((message) => message.text);

  describe('a message', () => {
    beforeEach(async () => {
      await type(box(), 'Look at these');
      attach(new File(['pdf'], 'plan.pdf', { type: 'application/pdf' }), new File(['remember'], 'notes.txt'));
      await findByText(page, 'plan.pdf');
      await findByText(page, 'File notes.txt');
      await press('Send');
      expect(box().value).toBe('');
      expect(queryByText(page, 'plan.pdf')).toBeNull();
    });
    const expectAllBack = () => {
      expect(box().value).toBe('Look at these');
      expect(getByText(page, 'plan.pdf')).toBeTruthy();
      expect(getByText(page, 'File notes.txt')).toBeTruthy();
    };

    it('goes back in the box, with its files', async () => {
      await refuse();
      expectAllBack();
      expect(errors()).toEqual(['Agent has stopped']);
    });

    it('goes back to its own chat, also when another one is shown by then', async () => {
      await show(second);
      await refuse();
      expect(box().value).toBe('');
      expect(queryByText(page, 'plan.pdf')).toBeNull();
      await show(first);
      expectAllBack();
    });

    it('goes back beside a file that was attached since', async () => {
      attach(new File(['x'], 'later.pdf', { type: 'application/pdf' }));
      await findByText(page, 'later.pdf');
      await refuse();
      expectAllBack();
      expect(getByText(page, 'later.pdf')).toBeTruthy();
    });

    it('does not replace what was typed since', async () => {
      await type(box(), 'Something else');
      await refuse();
      expect(box().value).toBe('Something else');
      expect(queryByText(page, 'plan.pdf')).toBeNull();
    });
  });

  describe('a comment on a change', () => {
    const comment = () =>
      page.querySelector<HTMLTextAreaElement>('textarea[aria-label^="What should the agent change"]');
    const openOn = async (file: 0 | 1) => {
      const change = page.querySelectorAll<HTMLElement>('sy-tool-diff')[file]!;
      getByRole(change, 'button', { name: 'Comment' }).click();
      await settle(fixture);
    };

    beforeEach(async () => {
      await press(/Edit/);
      await openOn(0);
      await type(comment()!, 'Use a constant');
      await press('Send to agent');
      expect(comment()).toBeNull();
    });

    it('is open again on its file, with its text', async () => {
      await show(second);
      await refuse();
      expect(comment()).toBeNull();
      await show(first);
      expect(comment()!.value).toBe('Use a constant');
      expect(comment()!.getAttribute('aria-label')).toContain('src/form.ts');
    });

    it('does not replace a comment typed since', async () => {
      await openOn(1);
      await type(comment()!, 'Sort it');
      await refuse();
      expect(comment()!.value).toBe('Sort it');
      expect(comment()!.getAttribute('aria-label')).toContain('src/list.ts');
    });
  });
});

describe('A file the browser cannot read', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['readAsText', 'notes.txt'],
    ['readAsDataURL', 'plan.pdf'],
  ] as const)('is named in an error (%s)', async (method, name) => {
    vi.spyOn(FileReader.prototype, method).mockImplementation(function (this: FileReader) {
      setTimeout(() => this.dispatchEvent(new ProgressEvent('error')));
    });
    const bridge = new FakeBridge().answer('getState', anAppState({ tasks: [aTask()] })).answer('chatGet', aChat());
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    const fixture = TestBed.createComponent(Chat);
    fixture.componentRef.setInput('task', aTask());
    await settle(fixture);
    const picker = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker, 'files', { value: [new File(['x'], name)] });
    picker.dispatchEvent(new Event('change'));
    await new Promise((done) => setTimeout(done, 10));
    expect(TestBed.inject(Notifications).messages()).toMatchObject([
      { kind: 'error', text: expect.stringContaining(name) as string },
    ]);
  });
});
