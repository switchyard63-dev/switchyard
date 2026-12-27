import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { Clock } from '../../core/state/clock';
import { DurationPipe } from '../../shared/format/duration';
import { ChatStore } from '../../core/state/chat-store';
import { ChatDto, ChatItemDto } from '../../core/models/chat';
import { TaskDto } from '../../core/models/task';

@Component({
  selector: 'sy-subagents',
  host: { style: 'display:block' },
  imports: [NgTemplateOutlet, DurationPipe],
  template: `
    @if (!chat() || (chat()!.state === 'STOPPED' && !chat()!.items.length)) {
      <div class="sa-note">Open this task's chat to see its sub-agents.</div>
    } @else if (!agents().length) {
      <div class="sa-note">
        No sub-agents have run in this task yet. When the agent hands work to a sub-agent, it shows up here with what it
        was asked, the tool calls it made, and what it handed back.
      </div>
      <div class="sa-note">
        Sub-agents are recognised from what the agent sends: Claude's Task tool, or a tool call that names a sub-agent
        type. If an agent runs them without saying so, they stay in the main chat.
      </div>
    } @else {
      <div class="sa-sum">
        <b>{{ agents().length }}</b> {{ agents().length === 1 ? 'sub-agent' : 'sub-agents' }}
        @if (running() > 0) {
          <span class="sa-run">{{ running() }} running</span>
        }
        <span class="mu">· {{ inner() }} tool calls inside them</span>
      </div>
      @if (active().length) {
        <div class="sa-sec">Running</div>
        @for (a of active(); track a.item.id) {
          <ng-container *ngTemplateOutlet="card; context: { a: a }" />
        }
      } @else {
        <div class="sa-note">Nothing is running right now.</div>
      }
      @if (finished().length) {
        <div class="sa-sec">
          Finished <span class="mu">{{ finished().length }}</span>
        </div>
        @for (a of finished(); track a.item.id) {
          <ng-container *ngTemplateOutlet="card; context: { a: a }" />
        }
      }
      <ng-template #card let-a="a">
        <div class="sa" [class.open]="open() === a.item.id">
          <button
            class="sa-h"
            [attr.aria-expanded]="open() === a.item.id"
            (click)="open.set(open() === a.item.id ? null : a.item.id)"
          >
            <i
              class="sa-dot"
              [class.run]="a.state === 'running'"
              [class.bad]="a.state === 'failed'"
              [class.old]="a.state === 'done'"
            ></i>
            @if (a.state === 'failed') {
              <span class="bad">Failed</span>
            }
            <span class="sa-t">{{ a.item.desc || a.item.title || 'Sub-agent' }}</span>
            @if (a.item.agentType) {
              <span class="sa-ty">{{ a.item.agentType }}</span>
            }
            <span class="sa-m">{{ a.kids.length }} calls · {{ a.ms | duration }}</span>
          </button>
          @if (open() === a.item.id) {
            <div class="sa-b">
              @if (a.item.text) {
                <div class="sa-l">Asked to</div>
                <div class="sa-p">{{ a.item.text }}</div>
              }
              @if (a.kids.length) {
                <div class="sa-l">Tool calls</div>
                @for (k of a.kids; track k.id) {
                  <div class="sa-k">
                    <i
                      class="sa-dot s"
                      [class.run]="k.status === 'in_progress' || k.status === 'pending'"
                      [class.bad]="k.status === 'failed'"
                    ></i>
                    @if (k.status === 'failed') {
                      <span class="bad">Failed</span>
                    }
                    <span class="mu">{{ k.toolKind }}</span><span class="sa-kt" [title]="k.title">{{ k.title }}</span>
                  </div>
                }
              }
              @if (a.item.output) {
                <div class="sa-l">Handed back</div>
                <div class="sa-p">{{ a.item.output }}</div>
              }
            </div>
          }
        </div>
      </ng-template>
    }
  `,
})
export class Subagents {
  readonly task = input.required<TaskDto>();
  private readonly chats = inject(ChatStore);
  readonly open = signal<string | null>(null);
  readonly now = inject(Clock).everySecond(() => this.running() > 0);

  readonly chat = (): ChatDto | undefined => this.chats.of(this.task().id);
  readonly agents = computed(() => {
    const items = this.chat()?.items ?? [];
    return items
      .filter((i) => i.kind === 'tool' && i.subagent)
      .map((item) => {
        const kids = items.filter((k) => k.parentId === item.id);
        const state = item.status === 'failed' ? 'failed' : item.status === 'completed' ? 'done' : 'running';
        const end = item.doneAt ?? (state === 'running' ? this.now() : (item.startedAt ?? 0));
        return { item, kids, state, ms: Math.max(0, end - (item.startedAt ?? end)) };
      });
  });
  readonly active = computed(() => this.agents().filter((a) => a.state === 'running'));
  /** Newest first, so what just ended sits at the top of the list. */
  readonly finished = computed(() =>
    this.agents()
      .filter((a) => a.state !== 'running')
      .reverse(),
  );
  readonly running = computed(() => this.agents().filter((a) => a.state === 'running').length);
  readonly inner = computed(() => this.agents().reduce((n, a) => n + a.kids.length, 0));
}
export type { ChatItemDto };
