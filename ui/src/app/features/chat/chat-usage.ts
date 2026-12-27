import { Component, computed, inject, input } from '@angular/core';
import { ChatSubject, isBusy } from '../../core/models/chat';
import { ModelOpt } from '../../core/models/model-catalog';
import { contextPercent, reportedUsage } from '../../core/models/usage';
import { ChatStore } from '../../core/state/chat-store';
import { Requests } from '../../core/state/requests';
import { MoneyPipe } from '../../shared/format/money';
import { TokensPipe } from '../../shared/format/tokens';
import { OptionPicker } from '../../shared/ui/option-picker';

/** Who the user is writing to, with which model and effort, and how much of its context, tokens and money the chat has used. */
@Component({
  selector: 'sy-chat-usage',
  imports: [MoneyPipe, OptionPicker, TokensPipe],
  template: `
    <span class="mu">{{ task().agentLabel }}</span>
    @if (usage(); as u) {
      <span class="pks">
        @if (u.models?.length) {
          <sy-pick
            [options]="u.models!"
            [value]="u.modelId"
            [fallback]="u.model ?? 'Model'"
            [disabled]="busy()"
            label="Model"
            title="Switch model. Applies from your next message."
            (picked)="setModel($event)"
          />
        } @else if (u.model) {
          <span class="model" title="Model reported by the agent">{{ u.model }}</span>
        }
        @if (u.efforts?.length) {
          <sy-pick
            [options]="u.efforts!"
            [value]="u.effortId"
            fallback="Effort"
            [disabled]="busy()"
            label="Effort"
            title="Effort: how hard the agent thinks. Applies from your next message."
            (picked)="setEffort($event)"
          />
        }
      </span>
      @if (percent() !== null) {
        <span
          class="ctx"
          [class.hot]="percent()! >= 80"
          [title]="'Context window: ' + (u.contextUsed! | tokens) + ' of ' + (u.contextSize! | tokens) + ' tokens used'"
          ><i><b [style.width.%]="percent()"></b></i>{{ percent() }}% of {{ u.contextSize! | tokens }}</span
        >
      } @else if (u.contextUsed) {
        <span class="mu" title="Context tokens in use">{{ u.contextUsed | tokens }} ctx</span>
      }
      @if (u.totalTokens) {
        <span
          class="mu"
          [title]="'This session: ' + (u.inputTokens ?? 0 | tokens) + ' in, ' + (u.outputTokens ?? 0 | tokens) + ' out'"
          >{{ u.totalTokens | tokens }} tokens</span
        >
      }
      @if (u.cost !== undefined) {
        <span class="mu" title="Cost reported by the agent">{{ u.cost | money: u.currency }}</span>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 8px;
      min-width: 0;
    }
    .mu {
      font-size: 11px;
      white-space: nowrap;
    }
    .pks {
      display: inline-flex;
      white-space: nowrap;
      gap: 6px;
      align-items: center;
    }
    .model {
      padding: 0 7px;
      border: 1px solid var(--bd);
      border-radius: 999px;
      font-size: 11px;
      color: var(--mfg);
    }
    .ctx {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      color: var(--mfg);
      white-space: nowrap;
    }
    .ctx i {
      display: block;
      width: 30px;
      height: 5px;
      border-radius: 3px;
      background: var(--mut);
      overflow: hidden;
    }
    .ctx b {
      display: block;
      height: 100%;
      background: var(--fg);
      opacity: 0.75;
    }
    .ctx.hot {
      color: var(--nearly-full);
    }
    .ctx.hot b {
      background: var(--nearly-full);
      opacity: 1;
    }
  `,
})
export class ChatUsage {
  private readonly chats = inject(ChatStore);
  private readonly requests = inject(Requests);

  readonly task = input.required<ChatSubject>();

  private readonly chat = computed(() => this.chats.of(this.task().id));
  protected readonly busy = computed(() => isBusy(this.chat()?.state));
  protected readonly usage = computed(() => reportedUsage(this.chat()?.usage));
  protected readonly percent = computed(() => contextPercent(this.usage()));

  protected async setModel(model: ModelOpt): Promise<void> {
    const taskId = this.task().id;
    await this.requests.run('chatSetModel', { taskId, modelId: model.id }, 'Switched to ' + model.name);
    await this.chats.load(taskId);
  }
  protected setEffort(effort: ModelOpt): void {
    this.requests.tell('chatSetEffort', { taskId: this.task().id, value: effort.id }, 'Effort set to ' + effort.name);
  }
}
