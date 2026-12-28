import { RequestOf, ReplyOf } from '../commands';
import { Handlers, MockStore } from './mock-store';

/** Chats that belong to no Task. */
export function ghostHandlers(store: MockStore): Handlers {
  return {
    ghostOpen: (payload) => open(store, payload),
    ghostClose: ({ id }) => {
      store.state.ghosts = (store.state.ghosts ?? []).filter((ghost) => ghost.id !== id);
      delete store.chats[id];
      store.emit('state', { ...store.state });
      return null;
    },
  };
}

function open(store: MockStore, payload: RequestOf<'ghostOpen'>): ReplyOf<'ghostOpen'> {
  const id = 'ghost-' + (store.state.ghosts?.length ?? 0) + Math.floor(Math.random() * 1000);
  const agent = payload.agent === 'claude' ? 'claude' : 'copilot';
  (store.state.ghosts ??= []).push({
    id,
    agent,
    agentLabel: agent === 'claude' ? 'Claude Code' : 'GitHub Copilot CLI',
    createdAt: Date.now(),
  });
  store.chats[id] = { ...store.chatFor('t3'), state: 'READY', items: [], stats: undefined, sides: {} };
  store.emit('state', { ...store.state });
  return { id };
}
