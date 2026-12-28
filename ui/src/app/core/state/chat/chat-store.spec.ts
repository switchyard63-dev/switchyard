import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../../testing/fake-bridge';
import { aChat, aTask, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../backend/bridge';
import { AppStore } from '../app-store';
import { ChatStore } from './chat-store';
import { Notifications } from '../notifications';

describe('Chat transcripts', () => {
  let bridge: FakeBridge;
  let chats: ChatStore;
  beforeEach(() => {
    bridge = new FakeBridge().answer('chatGet', aChat({ sessionId: 'loaded' }));
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    chats = TestBed.inject(ChatStore);
  });

  it('come from the plugin, pushed, loaded or started, each under its own chat', async () => {
    bridge.answer('chatOpen', aChat({ sessionId: 'started' }));
    bridge.send('chat', { taskId: 'a', chat: aChat({ sessionId: 'pushed' }) });
    await chats.load('b');
    await chats.start('c', false);
    expect(['a', 'b', 'c'].map((id) => chats.of(id)?.sessionId)).toEqual(['pushed', 'loaded', 'started']);
    expect(bridge.callsTo('chatOpen')).toEqual([{ taskId: 'c', fresh: false }]);
  });

  it('stay as they are when the agent cannot be started, and the error is shown', async () => {
    await chats.load('a');
    bridge.refuse('chatOpen', 'Copilot is not installed');
    await chats.start('a', true);
    expect(chats.of('a')?.sessionId).toBe('loaded');
    expect(TestBed.inject(Notifications).messages()).toMatchObject([
      { kind: 'error', text: 'Copilot is not installed' },
    ]);
  });

  it('are loaded once for a waiting Task, to tell a question from a finished reply', async () => {
    const push = () =>
      TestBed.inject(AppStore).receive(
        anAppState({
          activeWorkspaceId: 'w1',
          workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
          tasks: [aTask({ id: 'a', status: 'WAITING' }), aTask({ id: 'b', status: 'WORKING' })],
        }),
      );
    bridge.refuse('chatGet', 'Not ready');
    push();
    TestBed.tick();
    await new Promise((done) => setTimeout(done));
    push();
    TestBed.tick();
    expect(bridge.callsTo('chatGet')).toEqual([{ taskId: 'a' }]);
  });

  it('fetch each picture from disk once, and keep same-named pictures of two chats apart', async () => {
    bridge.answer('attachmentData', ({ taskId }) => 'data:' + taskId);
    await Promise.all([chats.wantThumbnail('a', 'image.png'), chats.wantThumbnail('a', 'image.png')]);
    chats.setThumbnail('b', 'image.png', 'data:sent');
    await chats.wantThumbnail('b', 'image.png');
    expect(bridge.callsTo('attachmentData')).toEqual([{ taskId: 'a', name: 'image.png' }]);
    expect([chats.thumbnail('a', 'image.png'), chats.thumbnail('b', 'image.png')]).toEqual(['data:a', 'data:sent']);
    expect(chats.thumbnail('a', 'other.png')).toBeNull();
  });

  it('do not come back once the chat is closed for good', async () => {
    chats.setThumbnail('a', 'image.png', 'data:a');
    await chats.load('a');
    await chats.load('b');
    const late = chats.load('a');
    chats.forget('a');
    await late;
    bridge.send('chat', { taskId: 'a', chat: aChat({ state: 'STOPPED' }) });
    expect(Object.keys(chats.chats())).toEqual(['b']);
    expect(chats.thumbnail('a', 'image.png')).toBeNull();
  });
});
