import { Component, computed, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { AppStore } from '../../../core/state/app-store';
import { Requests } from '../../../core/state/requests';
import { Field, FieldControl } from '../../../shared/ui/form/field';
import { NewTaskForm } from './new-task-form';

/** What a new Task may also get: a folder of designs, and the IDE's database tools. */
@Component({
  selector: 'sy-new-task-extras',
  imports: [Field, FieldControl, FormField],
  templateUrl: './new-task-extras.html',
  styleUrls: ['../../../shared/ui/dialog/dialog-form.css', './new-task-extras.css'],
})
export class NewTaskExtras {
  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  protected readonly fields = inject(NewTaskForm).fields;
  protected readonly noServer = computed(() => !this.app.state()?.hooks?.ideMcpUrl);

  protected async browse(): Promise<void> {
    const picked = await this.requests.run('pickFolder', {});
    if (picked) this.fields.designDir().value.set(picked.path);
  }
}
