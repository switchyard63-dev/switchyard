import { RequestOf } from '../commands';
import { announceChat } from './chat-handlers';
import { Handlers, MockStore } from './mock-store';

/** Questions on the side of a conversation, each thread under the message it hangs from. */
export function sideThreadHandlers(store: MockStore): Handlers {
  return {
    sideAsk: (payload) => ask(store, payload),
    sideClose: ({ taskId, anchorId }) => {
      const chat = store.chatFor(taskId);
      delete chat.sides[String(anchorId)];
      return announceChat(store, taskId, chat);
    },
  };
}

function ask(store: MockStore, { taskId, anchorId, text }: RequestOf<'sideAsk'>): null {
  const chat = store.chatFor(taskId);
  const question = String(text);
  const thread = (chat.sides[String(anchorId)] ??= { state: 'READY', error: null, items: [] });
  if (thread.state !== 'READY') throw new Error('This thread is still answering. Wait for it, then ask again.');
  thread.items.push({ id: 'q' + Date.now(), kind: 'user', text: question });
  thread.state = 'WORKING';
  announceChat(store, taskId, chat);
  setTimeout(() => {
    thread.items.push({ id: 'r' + Date.now(), kind: 'agent', text: replyTo(question) });
    thread.state = 'READY';
    announceChat(store, taskId, chat);
  }, 600);
  return null;
}

function replyTo(question: string): string {
  return /date|utc/i.test(question)
    ? 'Dates are exported as UTC ISO 8601, for example `2026-12-20T14:03:00Z`, because the API stores them that way.'
    : 'The escaper is 12 lines and the three tests cover commas, quotes and newlines.';
}
