import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Requests } from '../../core/state/requests';
import { Dialogs } from '../../core/state/dialogs';

@Component({
  selector: 'sy-workspace-dialog',
  imports: [DialogShell],
  template: `<sy-dialog-shell #shell heading="New Workspace" [unsaved]="unsaved" (closed)="closed()">
    <div class="sub">A named group of repos that belong together.</div>
    <!-- eslint-disable @angular-eslint/template/no-autofocus -->
    <input
      class="w"
      autofocus
      aria-label="Name"
      placeholder="Name, for example Shop"
      [value]="name()"
      (input)="name.set(val($event))"
    /><!-- eslint-enable @angular-eslint/template/no-autofocus -->
    <div class="bar buttons">
      <span class="sp"></span><button (click)="shell.close()">Cancel</button>
      <button class="pri" [disabled]="!name().trim()" (click)="save()">Create</button>
    </div>
  </sy-dialog-shell>`,
  styleUrl: '../../shared/ui/dialog-form.css',
})
export class WorkspaceDialog {
  private readonly requests = inject(Requests);
  private readonly dialogs = inject(Dialogs);
  name = signal('');
  val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  readonly unsaved = computed(() => !!this.name().trim());
  private readonly shell = viewChild.required(DialogShell);
  closed() {
    this.dialogs.close();
  }
  async save() {
    if (await this.requests.run('createWorkspace', { name: this.name() })) this.shell().close();
  }
}
