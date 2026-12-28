import { Component, ElementRef, afterRenderEffect, inject, output, viewChildren } from '@angular/core';
import { GhostDto } from '../../core/models/chat';
import { GhostStore } from '../../core/state/ghost-store';
import { Navigation } from '../../core/state/layout/navigation';

/** The ghost chats that are open, each with a button to close it. */
@Component({
  selector: 'sy-ghost-list',
  templateUrl: './ghost-list.html',
  styleUrl: './ghost-list.css',
})
export class GhostList {
  protected readonly ghosts = inject(GhostStore);
  protected readonly navigation = inject(Navigation);
  /** The last chat was closed, and its button with it, so the owner has to say where the focus goes. */
  readonly closedLast = output<void>();
  private readonly openers = viewChildren<ElementRef<HTMLElement>>('opener');
  /** The chat being closed from here, and where it was in the list. */
  private closing: { id: string; at: number } | null = null;

  constructor() {
    // Closing removes the button that was pressed, so focus moves to the chat that takes its place. That is once the plugin says it has gone.
    afterRenderEffect(() => {
      const left = this.openers();
      const closing = this.closing;
      if (!closing || this.ghosts.ghosts().some((ghost) => ghost.id === closing.id)) return;
      this.closing = null;
      if (document.activeElement !== document.body) return; // the person has moved on
      if (left.length) left[Math.min(closing.at, left.length - 1)]?.nativeElement.focus();
      else this.closedLast.emit();
    });
  }

  protected isShown(ghost: GhostDto): boolean {
    return this.navigation.ghost()?.id === ghost.id;
  }

  protected close(id: string): void {
    this.closing = { id, at: this.ghosts.ghosts().findIndex((ghost) => ghost.id === id) };
    void this.navigation.closeGhost(id); // shows its own error
  }
}
