import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { aChat, anAppState } from '../../../testing/fixtures';
import { Bridge } from './bridge';
import { AppStore } from '../state/app-store';
import { ChatStore } from '../state/chat/chat-store';
import { Requests } from '../state/requests';

describe('Listening to the plugin', () => {
  it('ends for the one listener that stops', () => {
    const bridge = new FakeBridge(),
      heard: string[] = [];
    const same = () => heard.push('same');
    const stop = bridge.on('state', same);
    bridge.on('state', same);
    bridge.on('state', () => heard.push('other'));
    stop();
    stop(); // a second time does nothing
    bridge.send('state', anAppState());
    expect(heard).toEqual(['same', 'other']);
  });

  it('may stop from inside the event', () => {
    const bridge = new FakeBridge(),
      heard: string[] = [];
    const stop = bridge.on('state', () => {
      heard.push('once');
      stop();
    });
    bridge.on('state', () => heard.push('always'));
    bridge.send('state', anAppState());
    bridge.send('state', anAppState());
    expect(heard).toEqual(['once', 'always', 'always']);
  });

  it('ends for the services when the app is destroyed', () => {
    const bridge = new FakeBridge();
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    const app = TestBed.inject(AppStore),
      chats = TestBed.inject(ChatStore);
    bridge.send('state', anAppState({ ide: 'Rider' }));
    bridge.send('chat', { taskId: 't1', chat: aChat() });
    TestBed.resetTestingModule();
    bridge.send('state', anAppState({ ide: 'WebStorm' }));
    bridge.send('chat', { taskId: 't2', chat: aChat() });
    expect(app.state()?.ide).toBe('Rider');
    expect(Object.keys(chats.chats())).toEqual(['t1']);
  });
});

// Never run: the type check of this file is the test. An "expect error" line that compiles after all fails the build.
export function mistakesThatMustNotCompile(bridge: Bridge, requests: Requests) {
  // @ts-expect-error a misspelt command
  void bridge.call('getChangez', { taskId: 't1' });
  // @ts-expect-error a misspelt command through Requests
  void requests.run('getChangez', { taskId: 't1' });
  // @ts-expect-error a misspelt field
  void bridge.call('getChanges', { taskID: 't1' });
  // @ts-expect-error a missing field
  void requests.run('openDiff', { taskId: 't1', repoId: 'r1' });
  // @ts-expect-error a field on a command that takes none
  void bridge.call('getSettings', { taskId: 't1' });
  // @ts-expect-error a field the reply does not have
  void bridge.call('ghostOpen', { agent: 'claude' }).then((reply) => void reply.ghostId);
  // @ts-expect-error a misspelt event
  bridge.on('states', () => {});
  // @ts-expect-error a field the event does not have
  bridge.on('chat', (message) => void message.id);
}
