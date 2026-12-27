import { Component, inject, input } from '@angular/core';
import { Totals } from './change-groups';
import { ClosedGroups } from './closed-groups';

/** The line above a repo, a group or a folder: opens and closes it, and says how many lines changed in it. Its name goes between the tags. */
@Component({
  selector: 'sy-group-button',
  template: `
    <button
      [class]="look() === 'repo' ? 'chv-rh' : 'chv-gh'"
      [attr.aria-expanded]="!closed.has(key())"
      (click)="closed.toggle(key())"
    >
      <span class="chev" aria-hidden="true">›</span><ng-content /><span class="sp"></span>&ngsp;<span class="ok"
        >+{{ totals().added }}</span
      >&ngsp;<span class="bad">-{{ totals().removed }}</span>
    </button>
  `,
  styles: `
    .chev {
      display: inline-block;
      width: 12px;
      flex: none;
      color: var(--mfg);
      transition: transform 0.12s;
    }
    :host {
      display: block;
    }
    button {
      display: flex;
      width: 100%;
      min-height: 24px;
      border: 0;
      text-align: left;
      transition: none;
      --press: none;
      --focus-offset: -2px;
    }
    .chv-rh {
      gap: 8px;
      padding: 4px 2px;
      color: var(--mfg);
      font-size: 11.5px;
    }
    .chv-gh {
      gap: 7px;
      padding: 3px 4px;
      color: inherit;
      font-size: 12px;
    }
    [aria-expanded='true'] .chev {
      transform: rotate(90deg);
    }
  `,
})
export class GroupButton {
  readonly key = input.required<string>();
  readonly totals = input.required<Totals>();
  readonly look = input<'repo' | 'group'>('group');

  protected readonly closed = inject(ClosedGroups);
}
