import { Component, computed, inject, input, output } from '@angular/core';
import { ChangeCounts } from './change-counts';
import { FolderNode } from './change-groups';
import { ChangedFiles } from './changed-files';
import { ClosedGroups } from './closed-groups';
import { GroupButton } from './group-button';

/** The keys of a repo's folders all start with this, so that a folder and a group of the same name do not close together. */
export const folderKey = (repoId: string, folder: string) => `${repoId}|t|${folder}`;

/** One folder of the Folders layout, with the folders and changed files in it. */
@Component({
  selector: 'sy-change-folder',
  imports: [ChangeCounts, ChangedFiles, GroupButton],
  template: `
    @let f = folder();
    <div class="chv-node">
      <sy-group-button [key]="key()" [totals]="f.totals">
        <b>{{ f.label }}/</b>&ngsp;<sy-change-counts [short]="true" [counts]="f.counts" />
      </sy-group-button>
      @if (!closed.has(key())) {
        <div class="chv-kids">
          @for (d of f.dirs; track d.key) {
            <sy-change-folder [folder]="d" [repoId]="repoId()" (opened)="opened.emit($event)" />
          }
          @if (f.files.length) {
            <sy-changed-files [files]="f.files" (opened)="opened.emit($event)" />
          }
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    b {
      color: var(--group-name, inherit);
    }
    .chv-kids {
      margin-left: 10px;
      padding-left: 6px;
      border-left: 1px solid var(--bd);
    }
  `,
})
export class ChangeFolder {
  readonly folder = input.required<FolderNode>();
  readonly repoId = input.required<string>();
  /** The path of the file. */
  readonly opened = output<string>();

  protected readonly closed = inject(ClosedGroups);
  protected readonly key = computed(() => folderKey(this.repoId(), this.folder().key));
}
