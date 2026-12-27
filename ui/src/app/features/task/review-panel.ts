import { Component, computed, inject, input, output } from '@angular/core';
import { CommentDto } from '../../core/models/changes';
import { TaskDto } from '../../core/models/task';
import { Notifications } from '../../core/state/notifications';
import { Requests } from '../../core/state/requests';

/** The Review tab: the comments made in the diff, and the button that sends them to the agent. */
@Component({
  selector: 'sy-review-panel',
  template: `
    @if (comments().length) {
      <ul aria-label="Comments">
        @for (c of comments(); track c.id) {
          <li class="cm">
            <span class="mono mu">{{ place(c) }}</span><span>{{ c.text }}</span>
            @if (c.sent) {
              <span class="ok">sent</span>
            } @else {
              <button class="ghost" [attr.aria-label]="'Remove the comment on ' + place(c)" (click)="remove(c.id)">
                Remove
              </button>
            }
          </li>
        }
      </ul>
    } @else {
      <div class="empty">No comments yet.</div>
    }
    <div class="send">
      <button class="pri" [disabled]="!unsent()" (click)="send()">Send {{ unsent() }} to agent</button>
      <div class="mu">Sent as a chat message when the agent is ready, otherwise typed into the agent terminal.</div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .cm {
      border: 1px solid var(--bd);
      border-radius: var(--rs);
      padding: 6px 8px;
      margin: 6px 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .cm button {
      align-self: flex-start;
      padding: 0;
    }
    .send {
      margin-top: 10px;
    }
    .send .mu {
      margin-top: 6px;
    }
  `,
})
export class ReviewPanel {
  readonly task = input.required<TaskDto>();
  readonly comments = input.required<readonly CommentDto[]>();
  /** A comment was removed or sent, so the list has to be read again. */
  readonly changed = output<void>();

  private readonly requests = inject(Requests);
  private readonly notifications = inject(Notifications);

  protected readonly unsent = computed(() => this.comments().filter((c) => !c.sent).length);

  protected place(c: CommentDto): string {
    const repo = this.task().repos.find((r) => r.repoId === c.repoId);
    return `${repo?.name ?? c.repoId}/${c.filePath}:${c.line}`;
  }

  protected async remove(id: string): Promise<void> {
    await this.requests.run('removeComment', { id });
    this.changed.emit();
  }

  protected async send(): Promise<void> {
    const sent = await this.requests.run('sendReview', { taskId: this.task().id });
    if (sent)
      this.notifications.info(
        sent.via === 'chat'
          ? 'Sent to the agent in the chat.'
          : 'Typed into the agent terminal. Press Enter there to send.',
      );
    this.changed.emit();
  }
}
