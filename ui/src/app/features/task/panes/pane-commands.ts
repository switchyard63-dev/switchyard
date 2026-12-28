import { DOCUMENT, EnvironmentInjector, Service, afterNextRender, inject } from '@angular/core';
import { Zone } from '../../../core/models/layout-node';
import { LayoutStore } from '../../../core/state/layout/layout-store';
import { Navigation } from '../../../core/state/layout/navigation';

/**
 * Splits and closes panes for someone who does not drag. The button that was used goes with its pane, or is drawn anew,
 * so focus moves on to the menu of the pane that is in use afterwards.
 */
@Service()
export class PaneCommands {
  private readonly layout = inject(LayoutStore);
  private readonly navigation = inject(Navigation);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(EnvironmentInjector);

  /** Shows a Task in a new pane on that side of the pane of Task [pane]. */
  split(pane: string, side: Zone, taskId: string): void {
    this.navigation.dropTask(taskId, pane, side);
    this.moveFocus();
  }

  close(pane: string): void {
    this.navigation.closePane(pane);
    this.moveFocus();
  }

  private moveFocus(): void {
    afterNextRender(
      () => {
        const panes = [...this.document.querySelectorAll<HTMLElement>('[data-pane]')];
        const pane = panes.find((pane) => pane.dataset['pane'] === this.layout.focused());
        // Without panes there is the board, whose tab is then the chosen one.
        const next =
          pane?.querySelector<HTMLElement>('sy-pane-menu button') ??
          this.document.querySelector('[role=tab][aria-selected=true]');
        if (next instanceof HTMLElement) next.focus();
      },
      { injector: this.injector },
    );
  }
}
