import { RequestOf } from '../commands';
import { ChatDto, ChatItemDto } from '../../models/chat';
import { Handlers, MockStore } from './mock-store';
import { BLANK } from './sample-rows';
import { sideThreadHandlers } from './side-thread-handlers';

/** A Task's or ghost chat's conversation. */
export function chatHandlers(store: MockStore): Handlers {
  const chatOf = ({ taskId }: { taskId: string }) => store.chatFor(taskId);
  return {
    chatGet: chatOf,
    chatOpen: chatOf,
    chatRestart: chatOf,
    chatSend: (payload) => send(store, payload),
    chatAnswer: ({ taskId }) => answerPermission(store, taskId),
    chatCancel: ({ taskId }) => cancel(store, taskId),
    chatSetModel: (payload) => setModel(store, payload),
    chatSetEffort: ({ taskId, value }) => {
      const chat = store.chatFor(taskId);
      if (chat.usage) chat.usage.effortId = String(value);
      return announceChat(store, taskId, chat);
    },
    ...sideThreadHandlers(store),
  };
}

export function announceChat(store: MockStore, taskId: string, chat: ChatDto): null {
  store.emit('chat', { taskId, chat });
  return null;
}

function addRow(chat: ChatDto, idPrefix: string, kind: ChatItemDto['kind'], text: string): void {
  chat.items.push({ ...BLANK, id: idPrefix + Date.now(), kind, text });
}

function send(store: MockStore, { taskId, text }: RequestOf<'chatSend'>): null {
  const chat = store.chatFor(taskId);
  addRow(chat, 'u', 'user', text);
  chat.state = 'WORKING';
  chat.turnStartedAt = Date.now();
  announceChat(store, taskId, chat);
  setTimeout(() => {
    addRow(chat, 'a', 'agent', 'Done. (mock reply)');
    chat.state = 'READY';
    announceChat(store, taskId, chat);
  }, 1200);
  return null;
}

function answerPermission(store: MockStore, taskId: string): null {
  const chat = store.chatFor(taskId);
  chat.items.forEach((item) => (item.permission = null));
  chat.state = 'WORKING';
  announceChat(store, taskId, chat);
  setTimeout(() => {
    chat.state = 'READY';
    announceChat(store, taskId, chat);
  }, 900);
  return null;
}

function cancel(store: MockStore, taskId: string): null {
  const chat = store.chatFor(taskId);
  chat.items.forEach((item) => (item.permission = null));
  addRow(chat, 'n', 'notice', '[Request interrupted by user]');
  chat.state = 'READY';
  return announceChat(store, taskId, chat);
}

function setModel(store: MockStore, { taskId, modelId }: RequestOf<'chatSetModel'>): null {
  const chat = store.chatFor(taskId);
  const model = chat.usage?.models?.find((other) => other.id === modelId);
  if (chat.usage && model) {
    chat.usage.modelId = model.id;
    chat.usage.model = model.name;
  }
  return announceChat(store, taskId, chat);
}
