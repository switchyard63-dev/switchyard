import { TestBed } from '@angular/core/testing';
import { getByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aChatItem, aTask } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { ChatStore } from '../../core/state/chat/chat-store';
import { Chat } from './chat';

describe('A link in a chat', () => {
  it.each(['message', 'side thread'])('in a %s opens in the system browser', async (where) => {
    const text = '[the ticket](https://gitlab.internal/x/1)';
    const side = { state: 'READY' as const, error: null, items: [{ id: 's1', kind: 'agent' as const, text }] };
    const chat = aChat({
      items: [aChatItem({ id: 'a1', kind: 'agent', text: where === 'message' ? text : 'Done.' })],
      sides: where === 'message' ? {} : { a1: side },
    });
    const bridge = new FakeBridge().answer('chatGet', chat).answer('openLink', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    await TestBed.inject(ChatStore).load('t1');
    const fixture = TestBed.createComponent(Chat);
    fixture.componentRef.setInput('task', aTask());
    await settle(fixture);
    const page = fixture.nativeElement as HTMLElement;
    if (where === 'side thread') {
      getByRole(page, 'button', { name: /^Ask in thread/ }).click();
      await settle(fixture);
    }
    getByRole(page, 'link', { name: 'the ticket' }).click();
    expect(bridge.callsTo('openLink')).toEqual([{ url: 'https://gitlab.internal/x/1' }]);
  });
});
