import { Component, inject, input } from '@angular/core';
import { TaskRepoDto } from '../../core/models/task';
import { Navigation } from '../../core/state/layout/navigation';
import { TaskStatuses } from '../../core/state/tasks/task-statuses';
import { MoneyPipe } from '../../shared/format/money';
import { RelativeTimePipe } from '../../shared/format/relative-time';
import { StatusColourPipe } from '../../shared/format/status-colour';
import { TokensPipe } from '../../shared/format/tokens';
import { CardFacts } from './card-facts';
import { StatusDot } from '../../shared/ui/status/status-dot';
import { Chip } from '../../shared/ui/status/chip';
import { Spinner } from '../../shared/ui/status/spinner';
import { StepDot } from '../../shared/ui/status/step-dot';

/** One Task on the Dashboard: what its agent is doing now, and how far along it is. All of it opens the Task. */
@Component({
  selector: 'sy-task-card',
  imports: [Chip, MoneyPipe, RelativeTimePipe, Spinner, StatusColourPipe, StatusDot, StepDot, TokensPipe],
  host: { class: 'db-card', '[class.need]': 'facts().asks' },
  templateUrl: './task-card.html',
  styleUrl: './task-card.css',
})
export class TaskCard {
  readonly facts = input.required<CardFacts>();
  readonly now = input.required<number>();

  protected readonly navigation = inject(Navigation);
  protected readonly statuses = inject(TaskStatuses);

  protected stepState(status: string): string {
    if (status === 'failed') return 'Failed';
    return status === 'completed' ? 'Done' : 'Running';
  }

  protected repoText(repo: TaskRepoDto): string {
    return repo.error ?? `${repo.name}: ${repo.changed} changed, ${repo.ahead} ahead`;
  }
}
