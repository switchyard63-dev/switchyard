import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { Bridge } from '../../core/backend/bridge';
import { Dialogs } from '../../core/state/dialogs';
import { lateFailure } from '../../core/state/late-failure';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Field, FieldControl } from '../../shared/ui/field';
import { Form, SendResult, filledIn } from '../../shared/ui/form';

@Component({
  selector: 'sy-workspace-dialog',
  imports: [DialogShell, Form, Field, FieldControl, FormField],
  template: `<sy-dialog-shell #shell heading="New Workspace" [unsaved]="unsaved" (closed)="dialogs.close()">
    <form [syForm]="workspace" [send]="create">
      <div class="sub">A named group of repos that belong together.</div>
      <sy-field label="Name">
        <!-- eslint-disable-next-line @angular-eslint/template/no-autofocus -->
        <input syControl class="w" autofocus placeholder="For example Shop" [formField]="workspace.name" />
      </sy-field>
      <div class="bar buttons">
        <span class="sp"></span><button type="button" (click)="shell.close()">Cancel</button>
        <button type="submit" class="pri" [disabled]="workspace().submitting()">Create</button>
      </div>
    </form>
  </sy-dialog-shell>`,
  styleUrl: '../../shared/ui/dialog-form.css',
})
export class WorkspaceDialog {
  private readonly bridge = inject(Bridge);
  protected readonly dialogs = inject(Dialogs);
  private readonly failed = lateFailure();
  private readonly shell = viewChild.required(DialogShell);

  protected readonly workspace = form(signal({ name: '' }), (p) => filledIn(p.name, 'Give the Workspace a name.'));
  protected readonly unsaved = computed(() => !!this.workspace.name().value().trim());

  protected readonly create = async (): Promise<SendResult> => {
    try {
      await this.bridge.call('createWorkspace', this.workspace().value());
      this.shell().close();
    } catch (e) {
      const failure = this.failed(e);
      return failure && { ...failure, field: this.workspace.name };
    }
  };
}
