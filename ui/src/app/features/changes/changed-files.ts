import { Component, input, output } from '@angular/core';
import { ChangedFileDto } from '../../core/models/changes';
import { baseName, dirName, statusName } from './change-groups';

/** A list of changed files. Each opens its diff in the IDE. */
@Component({
  selector: 'sy-changed-files',
  template: `
    <ul>
      @for (f of files(); track f.path) {
        <li>
          <button
            class="fr"
            [class.gone]="f.kind === 'D'"
            [title]="f.oldPath ? f.oldPath + ' → ' + f.path : f.path"
            (click)="opened.emit(f.path)"
          >
            <span [class]="'L ' + f.kind" aria-hidden="true">{{ f.kind }}</span><span class="sr-only">{{
              name(f.kind)
            }}</span
            >&ngsp;<span class="nm">
              @if (path() === 'full') {
                {{ f.path }}
              } @else {
                <span class="fn">{{ base(f.path) }}</span>
                @if (path() === 'beside' && folder(f.path)) {
                  <span class="fd">{{ folder(f.path) }}</span>
                }
              }</span
            >&ngsp;<span class="ok">+{{ f.added }}</span
            >&ngsp;<span class="bad">-{{ f.removed }}</span>
          </button>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .fr {
      display: flex;
      gap: 8px;
      width: 100%;
      border: 0;
      padding: 4px 6px;
      text-align: left;
      font-family: var(--mono);
      font-size: 11.5px;
      transition: none;
      --press: none;
      --focus-offset: -2px;
    }
    :host(.indented) .fr {
      padding-left: 22px;
    }
    .nm {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .fd {
      color: var(--mfg);
      margin-left: 8px;
      font-size: 11px;
    }
    .gone .nm,
    .gone .fn {
      text-decoration: line-through;
      color: var(--mfg);
    }
    .L {
      width: 10px;
      text-align: center;
    }
    .A {
      color: var(--change-added);
    }
    .M {
      color: var(--change-modified);
    }
    .D {
      color: var(--change-deleted);
    }
  `,
})
export class ChangedFiles {
  readonly files = input.required<readonly ChangedFileDto[]>();
  /** What to show of the path: all of it, the folder after the name, or no folder because it is above the list already. */
  readonly path = input<'full' | 'beside' | 'name'>('name');
  /** The path of the file. */
  readonly opened = output<string>();

  protected readonly base = baseName;
  protected readonly folder = dirName;
  protected readonly name = statusName;
}
