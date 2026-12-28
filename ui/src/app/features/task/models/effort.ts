import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { TaskDto } from '../../../core/models/task';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { Requests } from '../../../core/state/requests';
import { Segmented } from '../../../shared/ui/form/segmented';

/** Long enough to press an arrow key again on the way to another choice. */
const SETTLED_MS = 500;

interface EffortChoice {
  taskId: string;
  value: string;
  name: string;
}

/** How hard the agent of a Task thinks. Arrow keys choose at once, so a choice is sent only when it has stood for a moment. */
@Component({
  selector: 'sy-effort',
  imports: [Segmented],
  template: `
    @if (choices().length) {
      <div class="mo-h">
        <h2>Effort</h2>
        &ngsp;<span class="mu">how hard the agent thinks</span>
      </div>
      <sy-segmented
        look="even"
        label="Effort"
        [options]="choices()"
        [value]="shown()"
        [disabled]="chat()?.state !== 'READY'"
        (valueChange)="pick($event)"
      />
      <div class="mo-note">Higher effort is slower and uses more tokens. It applies from your next message.</div>
    } @else if (answers()) {
      <div class="mo-note">This agent does not offer an effort setting over ACP.</div>
    }
  `,
  styleUrl: '../panels/section.css',
  styles: `
    sy-segmented {
      margin: 0 0 6px;
    }
  `,
})
export class Effort {
  readonly task = input.required<TaskDto>();

  private readonly requests = inject(Requests);
  private readonly chats = inject(ChatStore);

  protected readonly chat = computed(() => this.chats.of(this.task().id));
  protected readonly choices = computed(() =>
    (this.chat()?.usage?.efforts ?? []).map((e) => ({ id: e.id, label: e.name, tip: e.description })),
  );
  protected readonly answers = computed(() => ['READY', 'WORKING', 'WAITING'].includes(this.chat()?.state ?? ''));

  /** Chosen here and not yet confirmed by the agent. It belongs to a Task, as another one may be on screen by the time it is sent. */
  private readonly picked = signal<EffortChoice | null>(null);
  protected readonly shown = computed(() => {
    const picked = this.picked();
    return picked?.taskId === this.task().id ? picked.value : (this.chat()?.usage?.effortId ?? null);
  });
  private waiting: { timer: ReturnType<typeof setTimeout>; pick: EffortChoice } | null = null;

  constructor() {
    // Someone who chooses and goes elsewhere at once has still chosen.
    inject(DestroyRef).onDestroy(() => this.sendNow());
  }

  protected pick(value: string): void {
    const taskId = this.task().id;
    if (this.waiting?.pick.taskId === taskId) clearTimeout(this.waiting.timer);
    else this.sendNow();
    const pick = { taskId, value, name: this.choices().find((c) => c.id === value)?.label ?? value };
    this.picked.set(pick);
    this.waiting = { pick, timer: setTimeout(() => this.sendNow(), SETTLED_MS) };
  }

  private sendNow(): void {
    if (!this.waiting) return;
    const { pick, timer } = this.waiting;
    clearTimeout(timer);
    this.waiting = null;
    void this.send(pick); // shows its own error
  }

  private async send(pick: EffortChoice): Promise<void> {
    const { taskId, value, name } = pick;
    if (this.chats.of(taskId)?.usage?.effortId !== value) {
      await this.requests.run('chatSetEffort', { taskId, value }, 'Effort set to ' + name);
      await this.chats.load(taskId);
    }
    // From here on the agent's own value shows, which is the old one if it refused. A newer choice stays.
    this.picked.update((now) => (now === pick ? null : now));
  }
}
