import { Component, ElementRef, afterRenderEffect, inject, output, viewChildren } from '@angular/core';
import { GhostDto } from '../../core/models/chat';
import { GhostStore } from '../../core/state/ghost-store';
import { Navigation } from '../../core/state/navigation';

/** The ghost chats that are open, each with a button to close it. */
@Component({
  selector: 'sy-ghost-list',
  template: `
    @if (ghosts.ghosts().length) {
      <ul aria-label="Ghost chats">
        @for (g of ghosts.ghosts(); track g.id) {
          <li class="grow">
            <button
              #opener
              class="gn cover"
              [title]="ghosts.title(g) + ' · ' + g.agentLabel"
              [attr.aria-current]="isShown(g) ? 'page' : null"
              (click)="navigation.openGhost(g.id)"
            >
              <span aria-hidden="true">👻</span> {{ ghosts.title(g) }}</button
            ><span class="mu gl">{{ g.agent === 'claude' ? 'Claude' : 'Copilot' }}</span
            ><button
              class="x"
              title="Close and delete this ghost chat"
              [attr.aria-label]="'Close ghost chat ' + ghosts.title(g)"
              (click)="close(g.id)"
            >
              ✕
            </button>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    ul {
      display: contents;
      list-style: none;
    }
    .grow {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 5px 8px;
      margin: 2px 0;
      border-radius: 6px;
      font-size: 12px;
    }
    .grow:hover,
    .grow:has([aria-current]) {
      background: color-mix(in srgb, var(--neutral) 18%, transparent);
    }
    .gn {
      display: block;
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .gl {
      flex: none;
      font-size: 10.5px;
    }
    .x {
      position: relative; /* above the button that covers the row */
      background: none;
      border: 0;
      color: var(--qfg);
    }
    .x:hover {
      color: var(--fg);
    }
  `,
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
      if (!closing || this.ghosts.ghosts().some((g) => g.id === closing.id)) return;
      this.closing = null;
      if (document.activeElement !== document.body) return; // the person has moved on
      if (left.length) left[Math.min(closing.at, left.length - 1)].nativeElement.focus();
      else this.closedLast.emit();
    });
  }

  protected isShown(g: GhostDto): boolean {
    return this.navigation.page() === 'ghost' && this.ghosts.currentId() === g.id;
  }

  protected close(id: string): void {
    this.closing = { id, at: this.ghosts.ghosts().findIndex((g) => g.id === id) };
    void this.navigation.closeGhost(id); // shows its own error
  }
}
