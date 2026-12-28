import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByPlaceholderText, getByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aChatItem, anAppState, aTask } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { TaskDto } from '../../core/models/task';
import { Chat } from './chat';

// One chat component is reused for every Task, so these tests switch the Task under it, as clicking another tab does.
describe('Following a conversation', () => {
  const first = aTask({ id: 'a' }),
    second = aTask({ id: 'b' });
  const seen = 200;
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Chat>;
  /** How tall the conversation is. jsdom lays nothing out, so the test says. */
  let height: number;

  const feed = () => getByRole(fixture.nativeElement as HTMLElement, 'log');
  const atBottom = () => feed().scrollTop === height;

  beforeEach(async () => {
    height = 1000;
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [first, second] }))
      .answer('chatGet', aChat({ items: [aChatItem({ text: 'Hello' })] }))
      .answer('chatSend', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => seen);
    fixture = TestBed.createComponent(Chat);
    await show(first);
  });
  afterEach(() => vi.restoreAllMocks());

  async function show(task: TaskDto): Promise<void> {
    fixture.componentRef.setInput('task', task);
    await settle(fixture);
  }
  async function scrollTo(top: number): Promise<void> {
    feed().scrollTop = top;
    feed().dispatchEvent(new Event('scroll'));
    await settle(fixture);
  }
  async function grow(taskId: string, text: string): Promise<void> {
    height += 500;
    bridge.send('chat', { taskId, chat: aChat({ state: 'WORKING', items: [aChatItem({ text })] }) });
    await settle(fixture);
  }

  it('keeps the newest text in view', async () => {
    expect(atBottom()).toBe(true);
    await grow('a', 'Hello there');
    expect(atBottom()).toBe(true);
  });

  it('stops when the reader scrolls up, and goes on when they come back down', async () => {
    await scrollTo(100);
    await grow('a', 'Hello there');
    expect(feed().scrollTop).toBe(100);
    await scrollTo(height - seen);
    await grow('a', 'Hello there, more');
    expect(atBottom()).toBe(true);
  });

  it('is each chat for itself: scrolling up in one does not stop another', async () => {
    await scrollTo(100);
    await show(second);
    expect(atBottom()).toBe(true);
    await grow('b', 'Hello there');
    expect(atBottom()).toBe(true);
  });

  it('leaves the reader where they were when they come back to a chat', async () => {
    await scrollTo(100);
    await show(second);
    await show(first);
    expect(feed().scrollTop).toBe(100);
    await grow('a', 'Hello there');
    expect(feed().scrollTop).toBe(100);
  });

  it('starts again when the reader sends a message', async () => {
    await scrollTo(100);
    const box = getByPlaceholderText<HTMLTextAreaElement>(fixture.nativeElement as HTMLElement, 'Ask anything…');
    box.value = 'Next';
    box.dispatchEvent(new Event('input'));
    await settle(fixture);
    getByRole(fixture.nativeElement as HTMLElement, 'button', { name: 'Send' }).click();
    await grow('a', 'Next');
    expect(atBottom()).toBe(true);
  });

  it('is not disturbed by another chat, or by the same Task arriving again', async () => {
    await scrollTo(100);
    await grow('b', 'Elsewhere');
    await show({ ...first });
    expect(feed().scrollTop).toBe(100);
  });
});
