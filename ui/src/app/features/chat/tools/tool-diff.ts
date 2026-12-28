import { Component, computed, inject, input, output } from '@angular/core';
import { DiffDto } from '../../../core/models/chat';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { DraftStore } from '../../../core/state/chat/draft-store';
import { MessageQueue } from '../../../core/state/chat/message-queue';
import { Requests } from '../../../core/state/requests';

/** Lines shown before a change is expanded. */
export const FOLDED = 12;

/** One file a tool call changed: its lines, and a box to tell the agent what to change there. */
@Component({
  selector: 'sy-tool-diff',
  host: { class: 'diff' },
  template: `
    <div class="dh">
      <span class="dp" [title]="diff().path">{{ shortPath() }}</span>
      <button class="ghost" title="Open this file in the editor at the changed line" (click)="openFile()">
        Open at line {{ diff().line || 1 }}
      </button>
      <button
        class="ghost"
        title="Tell the agent what to change here"
        [attr.aria-expanded]="comment() !== null"
        (click)="toggleComment()"
      >
        Comment
      </button>
    </div>
    @if (comment() !== null) {
      <div class="cmtbox">
        <textarea
          #box
          rows="2"
          [attr.aria-label]="'What should the agent change in ' + shortPath() + '?'"
          [value]="comment()"
          (input)="keep(box.value)"
          placeholder="What should the agent change here? Ctrl+Enter sends."
          (keydown.control.enter)="send($event)"
          (keydown.meta.enter)="send($event)"
        ></textarea>
        <button class="pri" (click)="send($event)">Send to agent</button>
      </div>
    }
    @for (l of lines(); track $index) {
      <!-- White space shows here, so Prettier must not add any around the text. -->
      <!-- display: inline -->
      <div class="dl" [class.add]="l.t === '+'" [class.del]="l.t === '-'"
        ><span class="sg">{{ l.t }}</span
        >{{ l.text }}</div
      >
    }
    @if (hidden() > 0) {
      <button class="ghost more" (click)="moreAsked.emit()">Show {{ hidden() }} more lines</button>
    }
  `,
  styleUrl: './tool-diff.css',
})
export class ToolDiff {
  private readonly chats = inject(ChatStore);
  private readonly drafts = inject(DraftStore);
  private readonly messages = inject(MessageQueue);
  private readonly requests = inject(Requests);

  readonly chatId = input.required<string>();
  /** The tool call that made the change. */
  readonly callId = input.required<string>();
  readonly diff = input.required<DiffDto>();
  readonly expanded = input.required<boolean>();
  readonly moreAsked = output<void>();

  protected readonly shortPath = computed(() => this.diff().path.split(/[\\/]/).slice(-2).join('/'));
  protected readonly lines = computed(() => (this.expanded() ? this.diff().lines : this.diff().lines.slice(0, FOLDED)));
  protected readonly hidden = computed(() => this.diff().lines.length - this.lines().length);
  private readonly key = computed(() => this.callId() + this.diff().path);
  /** What is typed in the comment box, or null when it is shut. */
  protected readonly comment = computed(() => {
    const open = this.drafts.of(this.chatId()).comment;
    return open?.key === this.key() ? open.text : null;
  });

  protected toggleComment(): void {
    if (this.comment() === null) this.keep('');
    else this.shut();
  }
  protected keep(text: string): void {
    const comment = { key: this.key(), text };
    this.drafts.change(this.chatId(), () => ({ comment }));
  }
  /** Sends the comment as a message, or queues it while the agent is not ready for one. */
  protected async send(e: Event): Promise<void> {
    e.preventDefault();
    const comment = this.comment()?.trim();
    if (!comment) return;
    const chatId = this.chatId(),
      key = this.key();
    const { path, line } = this.diff();
    const text = `Change request for ${path}${line ? ` (around line ${line})` : ''}:\n${comment}`;
    this.shut();
    if (this.chats.of(chatId)?.state !== 'READY') {
      this.messages.enqueue(chatId, text, []);
      return;
    }
    if (await this.messages.send(chatId, text, [])) return;
    // Refused: open the box again with what was typed, unless another comment has been started.
    this.drafts.change(chatId, (d) => (d.comment?.text.trim() ? {} : { comment: { key, text: comment } }));
  }
  protected openFile(): void {
    const { path, line } = this.diff();
    this.requests.tell('openFile', { taskId: this.chatId(), path, line: line || 1 });
  }

  private shut(): void {
    this.drafts.change(this.chatId(), () => ({ comment: null }));
  }
}
