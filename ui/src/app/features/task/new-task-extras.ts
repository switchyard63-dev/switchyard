import { Component, computed, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { AppStore } from '../../core/state/app-store';
import { Requests } from '../../core/state/requests';
import { Field, FieldControl } from '../../shared/ui/field';
import { NewTaskForm } from './new-task-form';

/** What a new Task may also get: a folder of designs, and the IDE's database tools. */
@Component({
  selector: 'sy-new-task-extras',
  imports: [Field, FieldControl, FormField],
  template: `
    <div class="k">Extras</div>
    <div class="nt-card">
      <div class="nt-line">
        <div>
          <label for="nt-design">Design folder</label>
          <div class="mu" id="nt-design-hint">Images the agent should look at</div>
        </div>
      </div>
      <div class="bar">
        <input
          id="nt-design"
          aria-describedby="nt-design-hint"
          class="w sp"
          placeholder="C:\\designs\\checkout"
          [formField]="fields.designDir"
        />
        <button type="button" class="out" (click)="browse()">Browse</button>
      </div>
    </div>
    <div class="nt-card">
      <div class="nt-line">
        <div>
          <label for="nt-database">Database access</label>
          <div class="mu" id="nt-database-hint">
            WebStorm's database tools through the IDE MCP server, read-only by instruction
          </div>
        </div>
        <input
          type="checkbox"
          role="switch"
          id="nt-database"
          aria-describedby="nt-database-hint"
          [formField]="fields.database"
        />
      </div>
      @if (fields.database().value()) {
        <sy-field label="Data source name in WebStorm (optional)">
          <input syControl class="w" [formField]="fields.dataSource" />
        </sy-field>
        @if (noServer()) {
          <div class="err above" role="alert">
            No WebStorm MCP server URL is set yet. Add it in Settings, or the agent will not get the tools.
          </div>
        }
      }
    </div>
  `,
  styleUrls: ['../../shared/ui/dialog-form.css', './new-task-extras.css'],
})
export class NewTaskExtras {
  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  protected readonly fields = inject(NewTaskForm).fields;
  protected readonly noServer = computed(() => !this.app.state()?.hooks?.ideMcpUrl);

  protected async browse(): Promise<void> {
    const r = await this.requests.run('pickFolder', {});
    if (r) this.fields.designDir().value.set(r.path);
  }
}
