import { Service, inject } from '@angular/core';
import { ChatSubject, isBusy } from '../../core/models/chat';
import { contextPercent, reportedUsage } from '../../core/models/usage';
import { ChatStore } from '../../core/state/chat-store';
import { LayoutStore } from '../../core/state/layout-store';
import { MessageQueue } from '../../core/state/message-queue';
import { Notifications } from '../../core/state/notifications';
import { Requests } from '../../core/state/requests';
import { money } from '../../shared/format/money';
import { tokens } from '../../shared/format/tokens';

/** Does the slash commands that are Switchyard's own, see slash-commands.ts. */
@Service()
export class OwnCommands {
  private readonly chats = inject(ChatStore);
  private readonly layout = inject(LayoutStore);
  private readonly messages = inject(MessageQueue);
  private readonly notifications = inject(Notifications);
  private readonly requests = inject(Requests);

  /** Returns false when Switchyard has no command with this name. */
  run(name: string, chat: ChatSubject): boolean {
    switch (name) {
      case 'model':
      case 'effort':
        if (chat.ghost) this.notifications.info('Use the model and effort pickers under the message box.');
        else this.layout.requestSideTab(chat.id, 'models');
        return true;
      case 'clear':
      case 'new':
        this.startAfresh(name, chat);
        return true;
      case 'terminal':
        this.requests.tell('openTask', { taskId: chat.id, mode: 'auto' });
        return true;
      case 'context':
      case 'usage':
        this.notifications.info(this.usage(chat.id));
        return true;
      default:
        return false;
    }
  }

  private startAfresh(name: string, chat: ChatSubject): void {
    // While the agent is busy this waits in the queue and runs when it is ready, like any queued message.
    if (isBusy(this.chats.of(chat.id)?.state)) {
      this.messages.enqueue(chat.id, '/' + name, []);
      this.notifications.info('Queued: a new conversation starts when the agent is ready.');
    } else if (!chat.ghost) void this.chats.start(chat.id, true); // shows its own error
  }

  private usage(chatId: string): string {
    const usage = reportedUsage(this.chats.of(chatId)?.usage);
    if (!usage) return 'The agent has not reported any usage yet.';
    const percent = contextPercent(usage);
    return [
      usage.model,
      percent !== null && usage.contextSize ? `${percent}% of ${tokens(usage.contextSize)} context` : '',
      usage.totalTokens ? tokens(usage.totalTokens) + ' tokens' : '',
      usage.cost != null ? money(usage.cost, usage.currency) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
}
