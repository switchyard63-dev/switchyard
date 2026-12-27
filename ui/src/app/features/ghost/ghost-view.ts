import { Component, inject, input } from '@angular/core';
import { GhostChat } from '../../core/models/chat';
import { Navigation } from '../../core/state/navigation';
import { Chat } from '../chat/chat';

/** The page of one ghost chat. */
@Component({
  selector: 'sy-ghost-view',
  imports: [Chat],
  template: `
    <div class="ghostview">
      <div class="ghosthd">
        <h1><span aria-hidden="true">👻</span> {{ chat().title }}</h1>
        <span class="mu">Not tied to any repo or Task. Disappears when you close it or close the IDE.</span
        ><span class="sp"></span
        ><button class="out" (click)="navigation.closeGhost(chat().id)">Close ghost chat</button>
      </div>
      <sy-chat [task]="chat()" />
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      min-width: 0;
    }
    .ghostview {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      min-height: 0;
    }
    .ghosthd {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-bottom: 1px solid color-mix(in srgb, var(--neutral) 25%, transparent);
    }
    h1 {
      margin: 0;
      font-size: inherit;
      flex: none;
      max-width: 45%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mu {
      font-size: 12px;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class GhostView {
  readonly chat = input.required<GhostChat>();
  protected readonly navigation = inject(Navigation);
}
