import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { Clock } from '../../../core/state/clock';
import { DurationPipe } from '../../../shared/format/duration';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { TaskDto } from '../../../core/models/task';

function stateOf(status: string): 'failed' | 'done' | 'running' {
  if (status === 'failed') return 'failed';
  return status === 'completed' ? 'done' : 'running';
}

@Component({
  selector: 'sy-subagents',
  imports: [NgTemplateOutlet, DurationPipe],
  templateUrl: './subagents.html',
  styleUrl: './subagents.css',
})
export class Subagents {
  readonly task = input.required<TaskDto>();
  private readonly chats = inject(ChatStore);
  protected readonly open = signal<string | null>(null);
  protected readonly now = inject(Clock).everySecond(() => this.running() > 0);

  protected readonly chat = computed(() => this.chats.of(this.task().id));
  protected readonly agents = computed(() => {
    const items = this.chat()?.items ?? [];
    return items
      .filter((item) => item.kind === 'tool' && item.subagent)
      .map((item) => {
        const kids = items.filter((call) => call.parentId === item.id);
        const state = stateOf(item.status);
        const end = item.doneAt ?? (state === 'running' ? this.now() : (item.startedAt ?? 0));
        return { item, kids, state, ms: Math.max(0, end - (item.startedAt ?? end)) };
      });
  });
  protected readonly active = computed(() => this.agents().filter((agent) => agent.state === 'running'));
  /** Newest first, so what just ended sits at the top of the list. */
  protected readonly finished = computed(() =>
    this.agents()
      .filter((agent) => agent.state !== 'running')
      .reverse(),
  );
  protected readonly running = computed(() => this.agents().filter((agent) => agent.state === 'running').length);
  protected readonly inner = computed(() => this.agents().reduce((total, agent) => total + agent.kids.length, 0));
}
