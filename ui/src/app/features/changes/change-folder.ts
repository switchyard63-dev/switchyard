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
  templateUrl: './change-folder.html',
  styleUrl: './change-folder.css',
})
export class ChangeFolder {
  readonly folder = input.required<FolderNode>();
  readonly repoId = input.required<string>();
  /** The path of the file. */
  readonly opened = output<string>();

  protected readonly closed = inject(ClosedGroups);
  protected readonly key = computed(() => folderKey(this.repoId(), this.folder().key));
}
