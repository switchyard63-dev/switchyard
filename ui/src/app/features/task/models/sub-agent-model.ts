import { Component, computed, inject, input, signal } from '@angular/core';
import { ModelOpt } from '../../../core/models/model-catalog';
import { TaskDto } from '../../../core/models/task';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { Requests } from '../../../core/state/requests';
import { OptionPicker } from '../../../shared/ui/form/option-picker';

/** Which model Claude Code gives its sub-agents. One setting for all Tasks. */
@Component({
  selector: 'sy-sub-agent-model',
  imports: [OptionPicker],
  template: `
    <div class="mo-h head">
      <h2>Sub-agent model</h2>
      &ngsp;<span class="mu">for the helpers your agent starts</span>
    </div>
    @if (task().agent === 'claude') {
      <div class="row">
        <sy-pick
          dir="down"
          [options]="options()"
          [value]="model()"
          fallback="Same as the main model"
          label="Sub-agent model"
          title="Model your sub-agents run on"
          (picked)="choose($event)"
        />
        @if (needsRestart()) {
          <button
            class="out"
            title="Restarts the agent so it picks the new model up. The conversation is kept."
            (click)="restart()"
          >
            Restart agent to apply
          </button>
        }
      </div>
      <div class="mo-note">
        Claude Code runs sub-agents on this model. A cheaper one such as Haiku keeps long jobs affordable. It is read
        when the agent starts, and it applies to every Claude task.
      </div>
    } @else {
      <div class="mo-note">
        GitHub Copilot CLI has no setting for the model its sub-agents use, so this only works for Claude Code tasks.
      </div>
    }
  `,
  styleUrl: '../panels/section.css',
  styles: `
    .head {
      margin-top: 12px;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin: 2px 0 4px;
    }
  `,
})
export class SubAgentModel {
  readonly task = input.required<TaskDto>();

  private readonly requests = inject(Requests);
  private readonly chats = inject(ChatStore);

  private readonly chat = computed(() => this.chats.of(this.task().id));
  protected readonly model = signal('');
  protected readonly needsRestart = signal(false);
  protected readonly options = computed<ModelOpt[]>(() => [
    { id: '', name: 'Same as the main model', description: null },
    ...(this.chat()?.usage?.models ?? []).filter((o) => o.id !== 'default'),
  ]);

  constructor() {
    // run() never rejects: a failure has been shown and arrives here as undefined.
    void this.requests.run('getSettings', {}).then((s) => this.model.set(s?.subagentModel ?? ''));
  }

  protected async choose({ id, name }: ModelOpt): Promise<void> {
    const said = id ? `Sub-agents will use ${name}.` : 'Sub-agents use the main model.';
    if (!(await this.requests.run('setSettings', { subagentModel: id }, said))) return;
    this.model.set(id);
    const chat = this.chat();
    this.needsRestart.set(!!chat && chat.state !== 'STOPPED');
  }

  protected async restart(): Promise<void> {
    const taskId = this.task().id;
    const done = (await this.requests.run('chatRestart', { taskId }, 'Agent restarted.')) !== undefined;
    if (done && this.task().id === taskId) this.needsRestart.set(false); // another Task's agent still runs the old model
    await this.chats.load(taskId);
  }
}
