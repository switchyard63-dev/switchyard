import { Component, inject, viewChild } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { Bridge } from '../../../core/backend/bridge';
import { AppStore } from '../../../core/state/app-store';
import { Dialogs } from '../../../core/state/layout/dialogs';
import { lateFailure } from '../../../core/state/late-failure';
import { Navigation } from '../../../core/state/layout/navigation';
import { AgentId, Preferences } from '../../../core/state/preferences';
import { DialogShell } from '../../../shared/ui/dialog/dialog-shell';
import { Field, FieldControl, FormProblems } from '../../../shared/ui/form/field';
import { Form, SendResult } from '../../../shared/ui/form/form';
import { Choice, Segmented } from '../../../shared/ui/form/segmented';
import { NewTaskExtras } from './new-task-extras';
import { NewTaskForm } from './new-task-form';
import { NewTaskRepos } from './new-task-repos';

@Component({
  selector: 'sy-new-task',
  imports: [DialogShell, Form, Field, FieldControl, FormField, FormProblems, NewTaskExtras, NewTaskRepos, Segmented],
  providers: [NewTaskForm],
  templateUrl: './new-task-dialog.html',
  styleUrls: ['../../../shared/ui/dialog/dialog-form.css', './new-task-dialog.css'],
})
export class NewTaskDialog {
  private readonly app = inject(AppStore);
  private readonly bridge = inject(Bridge);
  private readonly navigation = inject(Navigation);
  private readonly failed = lateFailure();
  private readonly shell = viewChild.required(DialogShell);
  protected readonly dialogs = inject(Dialogs);
  protected readonly preferences = inject(Preferences);
  protected readonly task = inject(NewTaskForm);
  protected readonly agents: readonly Choice<AgentId>[] = [
    { id: 'copilot', label: 'GitHub Copilot CLI', note: 'Uses your Copilot Enterprise login' },
    { id: 'claude', label: 'Claude Code', note: 'Uses your Claude sign-in' },
  ];

  protected readonly create = async (): Promise<SendResult> => {
    try {
      const { taskId } = await this.bridge.call('createTask', { ...this.task.request(), start: true });
      this.shell().close();
      if (this.app.state()?.tasks.some((task) => task.id === taskId)) this.navigation.openTask(taskId);
    } catch (error) {
      return this.failed(error);
    }
  };
}
