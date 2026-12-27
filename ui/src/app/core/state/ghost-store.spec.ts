import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { aChat, aChatItem, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../backend/bridge';
import { GhostDto } from '../models/chat';
import { AppStore } from './app-store';
import { ChatStore } from './chat-store';
import { DraftStore } from './draft-store';
import { GhostStore, ghostTitle } from './ghost-store';
import { MessageQueue } from './message-queue';
import { PinStore } from './pin-store';

describe('Ghost chats', () => {
  const ghost = (id: string): GhostDto => ({ id, agent: 'copilot', agentLabel: 'GitHub Copilot CLI', createdAt: 0 });
  let bridge: FakeBridge;
  let ghosts: GhostStore;
  beforeEach(() => {
    bridge = new FakeBridge()
      .answer('ghostOpen', { id: 'g1' })
      .answer('ghostClose', null)
      .answer('chatGet', aChat({ items: [aChatItem({ kind: 'user', text: 'Explain git stash' })] }));
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    ghosts = TestBed.inject(GhostStore);
    TestBed.inject(AppStore).receive(anAppState({ ghosts: [ghost('g1'), ghost('g2')] }));
  });

  it('start with the chosen agent and become the current chat', async () => {
    ghosts.useAgent('claude');
    expect(await ghosts.create()).toBe(true);
    expect(bridge.callsTo('ghostOpen')).toEqual([{ agent: 'claude' }]);
    expect(ghosts.current()).toMatchObject({ id: 'g1', title: 'Explain git stash', ghost: true });
  });

  it('leave the current chat alone when a new one cannot start', async () => {
    ghosts.open('g2');
    bridge.refuse('ghostOpen', 'Copilot is not installed');
    expect(await ghosts.create()).toBe(false);
    expect(ghosts.currentId()).toBe('g2');
  });

  describe('when closed', () => {
    const left = (id: string) => ({
      transcript: TestBed.inject(ChatStore).of(id) !== undefined,
      queued: TestBed.inject(MessageQueue).queue()[id]?.length ?? 0,
      pins: TestBed.inject(PinStore).pins()[id]?.length ?? 0,
      draft: TestBed.inject(DraftStore).of(id).text,
    });
    const everything = { transcript: true, queued: 1, pins: 1, draft: 'half a thought' };
    beforeEach(() => {
      for (const id of ['g1', 'g2']) {
        bridge.send('chat', { taskId: id, chat: aChat({ state: 'WORKING' }) });
        TestBed.inject(MessageQueue).enqueue(id, 'next', []);
        TestBed.inject(PinStore).pin(id, { id: 'p1', anchorId: 'm1', anchorText: '', q: '', a: '' });
        TestBed.inject(DraftStore).change(id, () => ({ text: 'half a thought' }));
      }
      ghosts.open('g1');
    });

    it('take their transcript, queue, pins and draft with them, and nothing of another chat', async () => {
      expect(await ghosts.close('g1')).toBe(true);
      expect(left('g1')).toEqual({ transcript: false, queued: 0, pins: 0, draft: '' });
      expect(left('g2')).toEqual(everything);
      expect(ghosts.currentId()).toBeNull();
    });

    it('leave the current chat open when another one is closed', async () => {
      expect(await ghosts.close('g2')).toBe(false);
      expect(ghosts.currentId()).toBe('g1');
    });

    it('keep everything when the plugin refuses', async () => {
      bridge.refuse('ghostClose', 'The IDE is closing');
      await ghosts.close('g1');
      expect(left('g1')).toEqual(everything);
    });
  });

  it.each([
    ['nothing asked yet', '  ', 'New chat'],
    ['a short question', '## Explain\n git stash', 'Explain git stash'],
    ['a long question', 'How do I rebase a branch onto main safely?', 'How do I rebase a branch onto…'],
    ['one long word', 'x'.repeat(40), 'x'.repeat(34) + '…'],
  ])('are named after the first question: %s', (_what, text, title) => {
    expect(ghostTitle(aChat({ items: [aChatItem({ kind: 'user', text })] }))).toBe(title);
  });
});
