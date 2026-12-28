import { Component, inject } from '@angular/core';
import { Navigation } from '../../core/state/layout/navigation';
import { Chat } from '../chat/chat';

/** The page of one ghost chat. */
@Component({
  selector: 'sy-ghost-view',
  imports: [Chat],
  templateUrl: './ghost-view.html',
  styleUrl: './ghost-view.css',
})
export class GhostView {
  protected readonly navigation = inject(Navigation);
}
