import { Component, computed, inject, input } from '@angular/core';
import { ChatSubject, isBusy } from '../../../core/models/chat';
import { ModelOption } from '../../../core/models/model-catalog';
import { contextPercent, reportedUsage } from '../../../core/models/usage';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { Requests } from '../../../core/state/requests';
import { MoneyPipe } from '../../../shared/format/money';
import { TokensPipe } from '../../../shared/format/tokens';
import { OptionPicker } from '../../../shared/ui/form/option-picker';

/** Who the user is writing to, with which model and effort, and how much of its context, tokens and money the chat has used. */
@Component({
  selector: 'sy-chat-usage',
  imports: [MoneyPipe, OptionPicker, TokensPipe],
  templateUrl: './chat-usage.html',
  styleUrl: './chat-usage.css',
})
export class ChatUsage {
  private readonly chats = inject(ChatStore);
  private readonly requests = inject(Requests);

  readonly task = input.required<ChatSubject>();

  private readonly chat = computed(() => this.chats.of(this.task().id));
  protected readonly busy = computed(() => isBusy(this.chat()?.state));
  protected readonly usage = computed(() => reportedUsage(this.chat()?.usage));
  protected readonly percent = computed(() => contextPercent(this.usage()));

  protected async setModel(model: ModelOption): Promise<void> {
    const taskId = this.task().id;
    await this.requests.run('chatSetModel', { taskId, modelId: model.id }, 'Switched to ' + model.name);
    await this.chats.load(taskId);
  }
  protected setEffort(effort: ModelOption): void {
    this.requests.tell('chatSetEffort', { taskId: this.task().id, value: effort.id }, 'Effort set to ' + effort.name);
  }
}
