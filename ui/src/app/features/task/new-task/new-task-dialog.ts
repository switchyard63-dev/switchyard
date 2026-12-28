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
  template: `<sy-dialog-shell #shell heading="New task" look="form" [unsaved]="task.unsaved" (closed)="dialogs.close()">
    <form [syForm]="task.fields" [send]="create">
      <div class="sub">One worktree per repo you edit, all on the same branch, and one agent session.</div>

      <sy-segmented
        look="cards"
        label="Agent"
        [options]="agents"
        [value]="preferences.agent()"
        (valueChange)="preferences.setAgent($event)"
      />

      <div class="nt-two">
        <sy-field label="Ticket id or short name">
          <!-- eslint-disable-next-line @angular-eslint/template/no-autofocus -->
          <input syControl class="w" autofocus placeholder="TB-101" [formField]="task.fields.ticket" />
        </sy-field>
        <sy-field label="Title (becomes the branch name)">
          <input syControl class="w" placeholder="Add checkout page" [formField]="task.fields.title" />
        </sy-field>
      </div>

      <sy-new-task-repos />
      <sy-new-task-extras />

      @if (task.plan.plan(); as p) {
        <pre class="nt-plan">branch {{ p.branch }}   (fixed once the task is created)
@for (w of p.worktrees; track w.repoId) {{{ w.repoName }} → {{ w.path }}
}</pre>
      }
      @if (task.plan.problem(); as problem) {
        <div class="err" role="alert">{{ problem }}</div>
      }
      <sy-form-problems />
      <div class="bar nt-foot">
        <span class="sp"></span><button type="button" (click)="shell.close()">Cancel</button>
        <button type="submit" class="pri" [disabled]="task.fields().submitting()">
          Create and start {{ preferences.agent() === 'claude' ? 'Claude Code' : 'Copilot' }}
        </button>
      </div>
    </form>
  </sy-dialog-shell>`,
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
      if (this.app.state()?.tasks.some((t) => t.id === taskId)) this.navigation.openTask(taskId);
    } catch (e) {
      return this.failed(e);
    }
  };
}
