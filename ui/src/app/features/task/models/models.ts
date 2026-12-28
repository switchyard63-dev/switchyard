import { Component, OnChanges, computed, inject, input, signal } from '@angular/core';
import { ModelOption } from '../../../core/models/model-catalog';
import { TaskDto } from '../../../core/models/task';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { ModelCatalog } from '../../../core/state/model-catalog';
import { Requests } from '../../../core/state/requests';
import { Choice, Segmented } from '../../../shared/ui/form/segmented';
import { Effort } from './effort';
import { ModelCard } from './model-card';
import { ModelOrder, modelFacts, sortModels } from './model-facts';
import { SubAgentModel } from './sub-agent-model';

const ORDERS: Choice<ModelOrder>[] = [
  { id: 'agent', label: 'Default', tip: "The agent's own order" },
  { id: 'best', label: 'Best', tip: 'Highest overall Arena rating first' },
  { id: 'coding', label: 'Coding', tip: 'Highest Arena coding rating first' },
  { id: 'cheap', label: 'Cheapest', tip: 'Lowest price per million tokens first (input plus output)' },
  { id: 'ctx', label: 'Context', tip: 'Largest context window first' },
];

/** The Models tab: how hard the agent thinks, and which model it and its helpers run on. */
@Component({
  selector: 'sy-models',
  imports: [Effort, ModelCard, Segmented, SubAgentModel],
  templateUrl: './models.html',
  styleUrls: ['../panels/section.css', './models.css'],
})
export class Models implements OnChanges {
  readonly task = input.required<TaskDto>();

  private readonly requests = inject(Requests);
  private readonly chats = inject(ChatStore);
  protected readonly modelCatalog = inject(ModelCatalog);
  protected readonly catalog = this.modelCatalog.catalog;

  protected readonly chat = computed(() => this.chats.of(this.task().id));
  protected readonly usage = computed(() => this.chat()?.usage ?? null);
  protected readonly canPick = computed(() => this.chat()?.state === 'READY');

  protected readonly orders = ORDERS;
  protected readonly order = signal<ModelOrder>('agent');
  /** The offered models, kept the same while a push brings the same ones, so that they are not looked up again as the agent works. */
  private readonly offered = computed<readonly ModelOption[]>(() => this.usage()?.models ?? [], {
    equal: (first, second) => JSON.stringify(first) === JSON.stringify(second),
  });
  private readonly facts = computed(() => modelFacts(this.offered(), this.catalog()));
  protected readonly models = computed(() => sortModels(this.facts(), this.order()));

  constructor() {
    void this.modelCatalog.load(); // shows its own error
  }

  /** Another Task, or a newer version of the same one, so that a chat that could not be loaded is asked for again. */
  ngOnChanges(): void {
    void this.chats.want(this.task().id); // shows its own error
  }

  protected async pick({ id, name }: ModelOption): Promise<void> {
    const taskId = this.task().id;
    await this.requests.run('chatSetModel', { taskId, modelId: id }, 'Switched to ' + name);
    await this.chats.load(taskId);
  }
}
