import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { DialogShell } from './dialog-shell';
import { Store } from './store';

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
    <div class="bar" style="margin-top:14px">
      <span class="sp"></span><button (click)="shell.close()">Cancel</button>
      <button class="pri" [disabled]="!name().trim()" (click)="save()">Create</button>
    </div>
  </sy-dialog-shell>`,
})
export class WorkspaceDialog {
  private store = inject(Store);
  name = signal('');
  val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  readonly unsaved = computed(() => !!this.name().trim());
  private readonly shell = viewChild.required(DialogShell);
  closed() {
    this.store.dialog.set(null);
  }
  async save() {
    if (await this.store.run('createWorkspace', { name: this.name() })) this.shell().close();
  }
}
