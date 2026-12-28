import { Component, computed, inject, input, signal } from '@angular/core';
import { ModelOption } from '../../../core/models/model-catalog';
import { TaskDto } from '../../../core/models/task';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { Requests } from '../../../core/state/requests';
import { OptionPicker } from '../../../shared/ui/form/option-picker';

/** Which model Claude Code gives its sub-agents. One setting for all Tasks. */
@Component({
  selector: 'sy-sub-agent-model',
  imports: [OptionPicker],
  templateUrl: './sub-agent-model.html',
  styleUrls: ['../panels/section.css', './sub-agent-model.css'],
})
export class SubAgentModel {
  readonly task = input.required<TaskDto>();

  private readonly requests = inject(Requests);
  private readonly chats = inject(ChatStore);

  private readonly chat = computed(() => this.chats.of(this.task().id));
  protected readonly model = signal('');
  protected readonly needsRestart = signal(false);
  protected readonly options = computed<ModelOption[]>(() => [
    { id: '', name: 'Same as the main model', description: null },
    ...(this.chat()?.usage?.models ?? []).filter((option) => option.id !== 'default'),
  ]);

  constructor() {
    // run() never rejects: a failure has been shown and arrives here as undefined.
    void this.requests.run('getSettings', {}).then((settings) => this.model.set(settings?.subagentModel ?? ''));
  }

  protected async choose({ id, name }: ModelOption): Promise<void> {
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
