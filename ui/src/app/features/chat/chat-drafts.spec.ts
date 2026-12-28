import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  findByText,
  getAllByRole,
  getByPlaceholderText,
  getByRole,
  getByText,
  queryByRole,
  queryByText,
} from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChatItem, anAppState, aTask } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { Chat } from './chat';
import { ChatDto, ChatSubject, GhostDto } from '../../core/models/chat';
import { GhostStore } from '../../core/state/ghost-store';
import { Preferences } from '../../core/state/preferences';

// One chat component is reused for every Task, so these tests switch the Task under it, as clicking another tab does.
describe('Unsent messages', () => {
  const first = aTask({ id: 'a', ticket: 'TB-1' }),
    second = aTask({ id: 'b', ticket: 'TB-2' });
  const ghosts: GhostDto[] = ['ghost-1', 'ghost-2'].map((id) => ({
    id,
    agent: 'copilot',
    agentLabel: 'GitHub Copilot CLI',
    createdAt: 0,
  }));
  // Both chats use the same item ids, so state kept by item id alone would show up in the wrong chat.
  const chat: ChatDto = {
    state: 'READY',
    sessionId: 's',
    turnStartedAt: 0,
    error: null,
    commands: [],
    sides: {},
    items: [
      aChatItem({ id: 'm1', text: 'I changed the form' }),
      aChatItem({
        id: 'm2',
        kind: 'tool',
        title: 'npm test',
        output: '12 passed',
        diffs: [{ path: 'src/form.ts', line: 1, added: 1, removed: 0, isNew: false, lines: [{ t: '+', text: 'x' }] }],
      }),
    ],
  };
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Chat>;
  let page: HTMLElement;

  beforeEach(async () => {
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [first, second], ghosts }))
      .answer('chatGet', chat)
      .answer('chatSend', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(Preferences).setToolView('classic');
    await show(first);
  });

  async function show(task: ChatSubject): Promise<void> {
    fixture = TestBed.createComponent(Chat);
    fixture.componentRef.setInput('task', task);
    page = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  }
  async function switchTo(task: ChatSubject): Promise<void> {
    fixture.componentRef.setInput('task', task);
    await settle(fixture);
  }
  const box = () => getByPlaceholderText<HTMLTextAreaElement>(page, 'Ask anything…');
  async function type(el: HTMLInputElement | HTMLTextAreaElement, text: string): Promise<void> {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(fixture);
  }
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  /** Chooses files in the Attach picker. They are still being read when this returns. */
  function attach(...files: File[]): void {
    const picker = page.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker, 'files', { value: files, configurable: true });
    picker.dispatchEvent(new Event('change'));
  }
  async function pasteLong(text: string): Promise<void> {
    box().dispatchEvent(
      Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { files: [], getData: () => text },
      }),
    );
    await settle(fixture);
  }
  const pdf = () => new File(['pdf'], 'plan.pdf', { type: 'application/pdf' });
  const notes = () => new File(['remember this'], 'notes.txt', { type: 'text/plain' });
  const long = 'line\n'.repeat(20);

  async function fillBox(): Promise<void> {
    await type(box(), 'for A only');
    await pasteLong(long);
    attach(pdf(), notes());
    await findByText(page, 'plan.pdf');
    await findByText(page, 'File notes.txt');
  }
  function expectEmptyBox(): void {
    expect(box().value).toBe('');
    for (const name of ['plan.pdf', 'File notes.txt', 'Pasted text']) expect(queryByText(page, name)).toBeNull();
    expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Send' }).disabled).toBe(true);
  }
  function expectFullBox(): void {
    expect(box().value).toBe('for A only');
    for (const name of ['plan.pdf', 'File notes.txt', 'Pasted text']) expect(getByText(page, name)).toBeTruthy();
  }

  it('stay with the Task they were written in', async () => {
    await fillBox();
    await switchTo(second);
    expectEmptyBox();
    await switchTo(first);
    expectFullBox();
  });

  it('stay with the ghost chat they were written in', async () => {
    const chats = TestBed.inject(GhostStore);
    const [one, two] = [chats.chatOf(ghosts[0]!), chats.chatOf(ghosts[1]!)];
    await switchTo(one);
    await fillBox();
    await switchTo(two);
    expectEmptyBox();
    await switchTo(one);
    expectFullBox();
  });

  it('are still there after the chat has been off the screen, and can be taken out one by one', async () => {
    await fillBox();
    fixture.destroy();
    await show(first);
    expectFullBox();
    await pasteLong(long);
    expect(getAllByRole(page, 'button', { name: 'View' })).toHaveLength(3);
    getAllByRole(page, 'button', { name: /^Remove/ })[0]!.click();
    await settle(fixture);
    expect(getAllByRole(page, 'button', { name: 'View' })).toHaveLength(2);
  });

  it("are not sent along with another Task's message", async () => {
    await fillBox();
    await switchTo(second);
    await type(box(), 'for B');
    await press('Send');
    expect(bridge.callsTo('chatSend')).toEqual([{ taskId: 'b', text: 'for B', images: [], context: '' }]);
    expectEmptyBox();
    await switchTo(first);
    expectFullBox();
    await press('Send');
    expect(bridge.callsTo('chatSend')[1]).toMatchObject({
      taskId: 'a',
      text: expect.stringMatching(/^for A only\n\n/) as string,
      images: [{ name: 'plan.pdf' }],
    });
    expectEmptyBox();
    await switchTo(second);
    await switchTo(first);
    expectEmptyBox();
  });

  it('get a file that was still being read when the Task changed', async () => {
    attach(pdf(), notes());
    await switchTo(second);
    await new Promise((done) => setTimeout(done, 50));
    await settle(fixture);
    expectEmptyBox();
    await switchTo(first);
    expect(await findByText(page, 'plan.pdf')).toBeTruthy();
    expect(await findByText(page, 'File notes.txt')).toBeTruthy();
  });

  it('leave what is opened in one Task closed in another', async () => {
    await pasteLong(long);
    await press('View');
    await press(/npm test/);
    expect(getByText(page, '12 passed')).toBeTruthy();
    await switchTo(second);
    expect(queryByText(page, '12 passed')).toBeNull();
    await switchTo(first);
    expect(getByText(page, '12 passed')).toBeTruthy();
    expect(getByRole(page, 'button', { name: 'Hide' })).toBeTruthy();
  });

  it('do not open the command menu of another Task', async () => {
    await type(box(), '/mod');
    expect(getByRole(page, 'option', { name: /^\/model/ })).toBeTruthy();
    await switchTo(second);
    expect(queryByRole(page, 'option', { name: /^\/model/ })).toBeNull();
  });

  it.each([
    ['its Task is discarded', first, anAppState({ tasks: [second], ghosts })],
    [
      'its ghost chat is closed',
      { id: 'ghost-1', agentLabel: 'GitHub Copilot CLI', ghost: true },
      anAppState({ tasks: [first, second], ghosts: ghosts.slice(1) }),
    ],
  ])('are dropped when %s, with any file still being read', async (_when, task, without) => {
    await switchTo(task);
    await fillBox();
    attach(new File(['late'], 'late.pdf', { type: 'application/pdf' }));
    bridge.send('state', without);
    await new Promise((done) => setTimeout(done, 50));
    await settle(fixture);
    expectEmptyBox();
    expect(queryByText(page, 'late.pdf')).toBeNull();
  });

  it('survive an ordinary state update and are never saved to disk', async () => {
    await fillBox();
    bridge.send('state', anAppState({ tasks: [{ ...first, status: 'WORKING' }, second], ghosts }));
    await settle(fixture);
    expectFullBox();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/for A only|plan\.pdf|notes\.txt|line/);
  });
});
