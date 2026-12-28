import { Component, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { Form } from '../../../shared/ui/form/form';
import { Choice, Segmented } from '../../../shared/ui/form/segmented';
import { NewTaskForm, RepoUse } from './new-task-form';

/** The repos in New task: which ones the Task edits or reads, where each branches from or is read from, and where the agent starts. */
@Component({
  selector: 'sy-new-task-repos',
  imports: [FormField, Segmented],
  templateUrl: './new-task-repos.html',
  styleUrls: ['../../../shared/ui/dialog/dialog-form.css', './new-task-repos.css'],
})
export class NewTaskRepos {
  protected readonly task = inject(NewTaskForm);
  protected readonly form = inject(Form);
  protected readonly uses: readonly Choice<RepoUse>[] = [
    { id: 'off', label: 'Skip', tip: 'Not part of this task' },
    { id: 'edit', label: 'Edit', tip: 'Gets a worktree; the agent can change it' },
    {
      id: 'read',
      label: 'Read only',
      tip: 'The agent can read it for context but not change it. No branch is created.',
    },
  ];
}
