import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../../testing/fake-bridge';
import { aChat } from '../../../../testing/fixtures';
import { Bridge } from '../../backend/bridge';
import { ChatDto } from '../../models/chat';
import { ChatStore } from './chat-store';
import { MessageQueue } from './message-queue';
import { Notifications } from '../notifications';
import { PinStore } from './pin-store';

/** Lets replies land and effects run. */
async function settled(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((done) => setTimeout(done));
    TestBed.tick();
  }
}

describe('The message queue', () => {
  let bridge: FakeBridge;
  let queue: MessageQueue;
  let pins: PinStore;
  const sent = () => bridge.callsTo('chatSend').map((message) => message.text);
  const waiting = () => (queue.queue()['a'] ?? []).map((message) => message.text);
  async function agentIs(state: ChatDto['state'], over: Partial<ChatDto> = {}): Promise<void> {
    bridge.send('chat', { taskId: 'a', chat: aChat({ state, ...over }) });
    await settled();
  }

  beforeEach(async () => {
    bridge = new FakeBridge()
      .answer('chatSend', null)
      .answer('chatCancel', null)
      // What the plugin reports straight after it has taken a message.
      .answer('chatGet', aChat({ state: 'WORKING' }));
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    queue = TestBed.inject(MessageQueue);
    pins = TestBed.inject(PinStore);
    await agentIs('WORKING');
  });

  it('sends one message each time the agent becomes ready, in order', async () => {
    for (const text of ['one', 'two', 'three']) queue.enqueue('a', text, []);
    await settled();
    expect(sent()).toEqual([]);
    await agentIs('READY');
    expect(sent()).toEqual(['one']);
    await agentIs('READY');
    await agentIs('READY');
    expect(sent()).toEqual(['one', 'two', 'three']);
    expect(waiting()).toEqual([]);
  });

  it('keeps the messages of other chats waiting', async () => {
    queue.enqueue('b', 'for B', []);
    await agentIs('READY');
    expect(sent()).toEqual([]);
  });

  it('forgets a message that is taken out', async () => {
    queue.enqueue('a', 'one', []);
    queue.enqueue('a', 'two', []);
    queue.unqueue('a', queue.queue()['a']![0]!.id);
    await agentIs('READY');
    expect(sent()).toEqual(['two']);
  });

  it('sends a message now by stopping the turn and putting it first', async () => {
    queue.enqueue('a', 'one', []);
    queue.enqueue('a', 'two', []);
    await queue.sendNow('a', queue.queue()['a']![1]!.id);
    expect(bridge.callsTo('chatCancel')).toEqual([{ taskId: 'a' }]);
    expect(waiting()).toEqual(['two', 'one']);
    await agentIs('READY');
    expect(sent()).toEqual(['two']);
  });

  describe('when a message is refused', () => {
    beforeEach(async () => {
      bridge.refuse('chatSend', 'Agent is starting').answer('chatGet', aChat({ state: 'READY' }));
      queue.enqueue('a', 'one', []);
      queue.enqueue('a', 'two', []);
      await agentIs('READY');
    });

    it('holds it at the front without trying again and again, and says why', async () => {
      await agentIs('READY');
      await agentIs('READY');
      expect(sent()).toEqual(['one']);
      expect(waiting()).toEqual(['one', 'two']);
      expect(TestBed.inject(Notifications).messages()).toMatchObject([
        {
          kind: 'error',
          text: 'Could not send the queued message: Agent is starting',
        },
      ]);
    });

    it('tries again once the agent has been busy, even if it is ready again at once', async () => {
      bridge.answer('chatSend', null).answer('chatGet', aChat({ state: 'WORKING' }));
      bridge.send('chat', { taskId: 'a', chat: aChat({ state: 'WORKING' }) });
      await agentIs('READY');
      expect(sent()).toEqual(['one', 'one']);
      expect(waiting()).toEqual(['two']);
    });

    it('tries again on Send now', async () => {
      bridge.answer('chatSend', null).answer('chatGet', aChat({ state: 'WORKING' }));
      await queue.sendNow('a', queue.queue()['a']![0]!.id);
      await settled();
      expect(sent()).toEqual(['one', 'one']);
      expect(bridge.callsTo('chatCancel')).toEqual([]); // nothing was running
    });
  });

  it('tries a refused message again when the agent turns out to be busy', async () => {
    bridge.refuse('chatSend', 'Still answering');
    queue.enqueue('a', 'one', []);
    await agentIs('READY'); // chatGet then answers WORKING
    bridge.answer('chatSend', null);
    await agentIs('READY');
    expect(sent()).toEqual(['one', 'one']);
  });

  it.each(['/clear', '/NEW '])('runs a queued %s as a fresh conversation, not as text', async (command) => {
    const fresh = aChat({ sessionId: 's2' });
    bridge.answer('chatOpen', fresh);
    queue.enqueue('a', command, []);
    await settled();
    expect(bridge.callsTo('chatOpen')).toEqual([]);
    await agentIs('READY');
    expect(bridge.callsTo('chatOpen')).toEqual([{ taskId: 'a', fresh: true }]);
    expect(TestBed.inject(ChatStore).of('a')).toEqual(fresh);
    expect(sent()).toEqual([]);
    expect(waiting()).toEqual([]);
  });

  it('sends /clear as text to an agent that has its own', async () => {
    queue.enqueue('a', '/clear', []);
    await agentIs('READY', { commands: [{ name: 'clear', description: '', hint: '' }] });
    expect(sent()).toEqual(['/clear']);
  });

  it('does not bring back a refused message of a chat that was closed meanwhile', async () => {
    let refuse: (error: Error) => void = () => {};
    bridge.answer('chatSend', () => new Promise((_, fail) => (refuse = fail)));
    queue.enqueue('a', 'one', []);
    await agentIs('READY');
    queue.clear('a');
    refuse(new Error('No such chat'));
    await settled();
    expect(waiting()).toEqual([]);
    expect(bridge.callsTo('chatGet')).toEqual([]);
    expect(TestBed.inject(Notifications).messages()).toEqual([]);
  });

  describe('with pinned answers', () => {
    const answer = (id: string) => ({
      id,
      anchorId: 'm1',
      anchorText: 'I changed the form',
      question: 'why?',
      answer: id,
    });
    const contexts = () => bridge.callsTo('chatSend').map((message) => message.context);
    beforeEach(() => pins.pin('a', answer('p1')));

    it('sends them once, with the next message', async () => {
      expect(await queue.send('a', 'one', [])).toBe(true);
      await queue.send('a', 'two', []);
      expect(contexts()).toEqual([expect.stringContaining('A: p1'), '']);
      expect(pins.pins()['a']).toMatchObject([{ id: 'p1', sent: true }]);
    });

    it('sends them with a queued message too', async () => {
      queue.enqueue('a', 'one', []);
      await agentIs('READY');
      expect(contexts()).toEqual([expect.stringContaining('A: p1')]);
      expect(pins.unsent('a')).toEqual([]);
    });

    it('keeps them for the next message when this one is refused', async () => {
      bridge.refuse('chatSend', 'Agent has stopped');
      expect(await queue.send('a', 'one', [])).toBe(false);
      expect(TestBed.inject(Notifications).messages()).toMatchObject([{ kind: 'error', text: 'Agent has stopped' }]);
      expect(pins.unsent('a')).toHaveLength(1);
    });

    it('does not count one as sent that was pinned while the message was on its way', async () => {
      const sending = queue.send('a', 'one', []);
      pins.pin('a', answer('p2'));
      await sending;
      expect(pins.unsent('a').map((pin) => pin.id)).toEqual(['p2']);
    });
  });
});
