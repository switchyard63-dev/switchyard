import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, getByText, queryAllByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aChatItem, aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { SideDto } from '../../core/models/chat';
import { PinStore } from '../../core/state/chat/pin-store';
import { Chat } from './chat';

describe('Side threads', () => {
  const task = aTask(),
    other = aTask({ id: 't2' });
  const answer = 'Because of   the\nquotes. ' + 'More words. '.repeat(30).trim();
  const answered: SideDto = {
    state: 'READY',
    error: null,
    items: [
      { id: 'q1', kind: 'user', text: 'Why an escaper?' },
      { id: 'r1', kind: 'agent', text: answer },
      { id: 'q2', kind: 'user', text: 'What about dates?' },
      { id: 'r2', kind: 'agent', text: 'They are in UTC.' },
    ],
  };
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Chat>;
  let page: HTMLElement;

  async function show(sides: Record<string, SideDto> = {}): Promise<void> {
    const items = [aChatItem({ id: 'm1', text: 'I changed the form' }), aChatItem({ id: 'm2', text: 'Tests pass' })];
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [task, other] }))
      .answer('chatGet', aChat({ items, sides }))
      .answer('sideAsk', null)
      .answer('sideClose', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(Chat);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page); // only what is on the page can have focus
    await switchTo(task);
  }
  async function switchTo(shown: typeof task): Promise<void> {
    fixture.componentRef.setInput('task', shown);
    await settle(fixture);
  }
  afterEach(() => page.remove());

  /** Everything between one message and the next. */
  const thread = (message: string) => getByRole(page, 'group', { name: 'Side thread about: ' + message });
  const question = (message: string) =>
    getByRole<HTMLInputElement>(thread(message), 'textbox', { name: /Ask about this message|Reply in thread/ });
  async function press(name: string | RegExp, within = page): Promise<void> {
    getByRole(within, 'button', { name }).click();
    await settle(fixture);
  }
  async function openOn(message: 0 | 1): Promise<void> {
    getAllByRole(page, 'button', { name: /^Ask in thread/ })[message]!.click();
    await settle(fixture);
  }
  async function type(el: HTMLInputElement, text: string): Promise<void> {
    el.value = text;
    el.dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function ask(el: HTMLInputElement, text: string): Promise<void> {
    await type(el, text);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle(fixture);
  }

  it('put the cursor in their own input, also with another one open', async () => {
    await show();
    await openOn(0);
    expect(document.activeElement).toBe(question('I changed the form'));
    await openOn(1);
    expect(document.activeElement).toBe(question('Tests pass'));
    await openOn(0);
    expect(document.activeElement).toBe(question('I changed the form'));
  });

  it('put the cursor in their own input when they hold a half-written question', async () => {
    await show();
    await openOn(0);
    await type(question('I changed the form'), 'why');
    await openOn(1);
    await openOn(0);
    expect(document.activeElement).toBe(question('I changed the form'));
  });

  it('do not take the cursor when the chat with an open thread is shown again', async () => {
    await show();
    await openOn(0);
    await switchTo(other);
    (document.activeElement as HTMLElement).blur();
    await switchTo(task);
    expect(question('I changed the form')).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it('ask about their own message, and empty the box', async () => {
    await show();
    await openOn(1);
    await ask(question('Tests pass'), '  which ones? ');
    expect(bridge.callsTo('sideAsk')).toEqual([{ taskId: 't1', anchorId: 'm2', text: 'which ones?' }]);
    expect(question('Tests pass').value).toBe('');
    await ask(question('Tests pass'), '   ');
    expect(bridge.callsTo('sideAsk')).toHaveLength(1);
  });

  it('keep a question that is refused', async () => {
    await show();
    bridge.refuse('sideAsk', 'Still answering');
    await openOn(0);
    await ask(question('I changed the form'), 'why?');
    expect(question('I changed the form').value).toBe('why?');
  });

  it('keep what is typed with its Task, also when the question is refused after switching', async () => {
    await show();
    let refuse: (error: Error) => void = () => {};
    bridge.answer('sideAsk', () => new Promise((_, fail) => (refuse = fail)));
    await openOn(0);
    await type(question('I changed the form'), 'why?');
    // Both chats have a message with this ID, so a question kept by message alone would show up in the other one.
    await switchTo(other);
    expect(queryByRole(page, 'group')).toBeNull();
    await openOn(0);
    expect(question('I changed the form').value).toBe('');
    await switchTo(task);
    expect(question('I changed the form').value).toBe('why?');

    question('I changed the form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await switchTo(other);
    refuse(new Error('Still answering'));
    await settle(fixture);
    expect(question('I changed the form').value).toBe('');
    await switchTo(task);
    expect(question('I changed the form').value).toBe('why?');
  });

  it('do not put a refused question over what was typed since', async () => {
    await show();
    let refuse: (error: Error) => void = () => {};
    bridge.answer('sideAsk', () => new Promise((_, fail) => (refuse = fail)));
    await openOn(0);
    await ask(question('I changed the form'), 'why?');
    await type(question('I changed the form'), 'and how?');
    refuse(new Error('Still answering'));
    await settle(fixture);
    expect(question('I changed the form').value).toBe('and how?');
  });

  it('show who said what, that an answer is on its way, and what went wrong', async () => {
    await show({ m1: { ...answered, state: 'WORKING' }, m2: { state: 'ERROR', error: 'Exit code 1', items: [] } });
    for (const summary of getAllByRole(page, 'button', { name: /Expand/ })) summary.click();
    await settle(fixture);
    expect(getByText(thread('I changed the form'), 'Why an escaper?')).toBeTruthy();
    expect(getAllByRole(thread('I changed the form'), 'button', { name: /Pin to main/ })).toHaveLength(2);
    expect(thread('I changed the form').textContent).toContain('answering…');
    expect(thread('Tests pass').textContent).toContain('Exit code 1');
  });

  it('pin one answer with its question, and take it out again', async () => {
    await show({ m1: answered });
    await press(/Expand/);
    getAllByRole(page, 'button', { name: /Pin to main/ })[1]!.click();
    await settle(fixture);
    const pins = () => TestBed.inject(PinStore).pins()['t1'];
    expect(pins()).toEqual([
      {
        id: 'm1:r2',
        anchorId: 'm1',
        anchorText: 'I changed the form',
        question: 'What about dates?',
        answer: 'They are in UTC.',
        sent: false,
      },
    ]);
    await press(/In main/);
    expect(pins()).toEqual([]);
  });

  it.each([
    ['Short summary', answer.replace(/\s+/g, ' ').slice(0, 240) + '…'],
    ['Whole thread', answer],
  ])('add every answer to the main chat as: %s', async (choice, first) => {
    await show({ m1: answered });
    await press(/Expand/);
    await press(/Add to main/);
    expect(document.activeElement).toBe(getByRole(page, 'button', { name: 'Short summary' }));
    await press(choice);
    expect(TestBed.inject(PinStore).pins()['t1']).toMatchObject([
      { question: 'Why an escaper?', answer: first },
      { question: 'What about dates?', answer: 'They are in UTC.' },
    ]);
    expect(document.activeElement).toBe(getByRole(page, 'button', { name: /Add to main/ }));
  });

  it('cannot be added to the main chat before there is an answer', async () => {
    await show();
    await openOn(0);
    expect(getByRole<HTMLButtonElement>(page, 'button', { name: /Add to main/ }).disabled).toBe(true);
  });

  it('collapse to a summary, a button that opens them again', async () => {
    await show({ m1: answered });
    const summary = () => getByRole(page, 'button', { name: /2 questions.*They are in UTC\..*Expand/ });
    expect(summary().getAttribute('aria-expanded')).toBe('false');
    summary().click();
    await settle(fixture);
    expect(document.activeElement).toBe(question('I changed the form'));
    await press('Collapse');
    expect(queryAllByRole(page, 'group')).toHaveLength(0);
    expect(document.activeElement).toBe(summary());
  });

  it('are closed for good by Discard, and leave the cursor at their message', async () => {
    await show({ m1: answered });
    await press(/Expand/);
    await press('Discard');
    expect(bridge.callsTo('sideClose')).toEqual([{ taskId: 't1', anchorId: 'm1' }]);
    expect(queryByRole(page, 'group')).toBeNull();
    expect(document.activeElement).toBe(getAllByRole(page, 'button', { name: /^Ask in thread/ })[0]);
  });
});
