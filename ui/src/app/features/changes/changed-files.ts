import { Component, input, output } from '@angular/core';
import { ChangedFileDto } from '../../core/models/changes';
import { fileName, folderPath, statusName } from './change-groups';

/** A list of changed files. Each opens its diff in the IDE. */
@Component({
  selector: 'sy-changed-files',
  templateUrl: './changed-files.html',
  styleUrl: './changed-files.css',
})
export class ChangedFiles {
  readonly files = input.required<readonly ChangedFileDto[]>();
  /** What to show of the path: all of it, the folder after the name, or no folder because it is above the list already. */
  readonly path = input<'full' | 'beside' | 'name'>('name');
  /** The path of the file. */
  readonly opened = output<string>();

  protected readonly fileName = fileName;
  protected readonly folder = folderPath;
  protected readonly name = statusName;
}
