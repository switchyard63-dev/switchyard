import { Component, computed, input, output } from '@angular/core';
import { CommentDto } from '../../../core/models/changes';
import { TaskDto } from '../../../core/models/task';
import { Empty } from '../../../shared/ui/empty';

/** The Review tab: the comments made in the diff, and the button that sends them to the agent. */
@Component({
  selector: 'sy-review-panel',
  imports: [Empty],
  templateUrl: './review-panel.html',
  styleUrl: './review-panel.css',
})
export class ReviewPanel {
  readonly task = input.required<TaskDto>();
  readonly comments = input.required<readonly CommentDto[]>();
  // The side panel does the work: this is gone as soon as another tab is chosen, and could not tell anyone when it is done.
  readonly removed = output<string>();
  readonly sent = output<void>();

  protected readonly unsent = computed(() => this.comments().filter((comment) => !comment.sent).length);

  protected place(comment: CommentDto): string {
    const repo = this.task().repos.find((repo) => repo.repoId === comment.repoId);
    return `${repo?.name ?? comment.repoId}/${comment.filePath}:${comment.line}`;
  }
}
