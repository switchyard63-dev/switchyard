import { NgTemplateOutlet } from '@angular/common';
import { Component, input } from '@angular/core';
import { MdInline } from './md-inline';
import { ListGroup } from './md-structure';

/** One list, with the lists inside its items. The bullets and numbers are the agent's own, so the browser's are off. */
@Component({
  selector: 'sy-md-list',
  imports: [NgTemplateOutlet, MdInline],
  template: `
    @if (list().ordered) {
      <ol>
        <ng-container [ngTemplateOutlet]="items" />
      </ol>
    } @else {
      <ul>
        <ng-container [ngTemplateOutlet]="items" />
      </ul>
    }
    <ng-template #items>
      @for (entry of list().items; track $index) {
        @let it = entry.item;
        <li [style.margin-left.px]="entry.steps * 18">
          <div class="md-li">
            @if (it.checked !== null) {
              <span
                class="md-box"
                [class.on]="it.checked"
                role="img"
                [attr.aria-label]="it.checked ? 'Done' : 'Not done'"
                >{{ it.checked ? '✓' : '' }}</span
              >
            } @else {
              <span class="md-mark" [attr.aria-hidden]="list().ordered ? null : true">{{ it.mark }}</span>
            }
            <span [class.done]="it.checked === true"><sy-md-inline [parts]="it.inl" /></span>
          </div>
          @for (inner of entry.lists; track $index) {
            <sy-md-list [list]="inner" />
          }
        </li>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    ol,
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .md-li {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      margin: 3px 0;
    }
    .md-mark {
      flex: none;
      min-width: 14px;
      text-align: right;
      color: var(--mfg);
    }
    .md-box {
      flex: none;
      width: 15px;
      height: 15px;
      margin-top: 3px;
      border: 1.5px solid var(--bd2);
      border-radius: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      line-height: 1;
    }
    .md-box.on {
      background: var(--ok);
      border-color: var(--ok);
      color: var(--on-ok);
    }
    .done {
      color: var(--mfg);
      text-decoration: line-through;
    }
  `,
})
export class MdList {
  readonly list = input.required<ListGroup>();
}
