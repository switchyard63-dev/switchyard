import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { Bridge } from '../../core/backend/bridge';
import { Dialogs } from '../../core/state/layout/dialogs';
import { lateFailure } from '../../core/state/late-failure';
import { DialogShell } from '../../shared/ui/dialog/dialog-shell';
import { Field, FieldControl } from '../../shared/ui/form/field';
import { Form, SendResult, filledIn } from '../../shared/ui/form/form';

@Component({
  selector: 'sy-workspace-dialog',
  imports: [DialogShell, Form, Field, FieldControl, FormField],
  templateUrl: './workspace-dialog.html',
  styleUrl: '../../shared/ui/dialog/dialog-form.css',
})
export class WorkspaceDialog {
  private readonly bridge = inject(Bridge);
  protected readonly dialogs = inject(Dialogs);
  private readonly failed = lateFailure();
  private readonly shell = viewChild.required(DialogShell);

  protected readonly workspace = form(signal({ name: '' }), (path) =>
    filledIn(path.name, 'Give the Workspace a name.'),
  );
  protected readonly unsaved = computed(() => !!this.workspace.name().value().trim());

  protected readonly create = async (): Promise<SendResult> => {
    try {
      await this.bridge.call('createWorkspace', this.workspace().value());
      this.shell().close();
    } catch (error) {
      return this.failed(error, this.workspace.name);
    }
  };
}
