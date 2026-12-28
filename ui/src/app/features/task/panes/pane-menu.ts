import { Component, computed, inject, input } from '@angular/core';
import { MAX_PANES, Zone } from '../../../core/models/layout-node';
import { TaskDto } from '../../../core/models/task';
import { LayoutStore } from '../../../core/state/layout/layout-store';
import { MenuButton, MenuChoice, MenuEntry } from '../../../shared/ui/menu/menu-button';
import { PaneCommands } from './pane-commands';

const SPLITS: readonly { id: Zone; label: string }[] = [
  { id: 'left', label: 'Split left' },
  { id: 'right', label: 'Split right' },
  { id: 'top', label: 'Split up' },
  { id: 'bottom', label: 'Split down' },
];

/** What can be done with a pane without dragging. A split asks which Task goes in the new pane: any open one that is not shown yet. */
@Component({
  selector: 'sy-pane-menu',
  imports: [MenuButton],
  templateUrl: './pane-menu.html',
})
export class PaneMenu {
  readonly task = input.required<TaskDto>();

  private readonly layout = inject(LayoutStore);
  private readonly commands = inject(PaneCommands);

  private readonly full = computed(() => this.layout.paneCount() >= MAX_PANES);
  private readonly others = computed(() =>
    this.layout.tasksNotShown().map((task) => ({ id: task.id, label: `${task.ticket} ${task.title}` })),
  );
  protected readonly entries = computed<MenuEntry[]>(() => [
    ...SPLITS.map((split) => ({ ...split, options: this.others(), disabled: this.full() || !this.others().length })),
    { id: 'close', label: 'Close' },
  ]);
  protected readonly note = computed(() => {
    if (this.full()) return `There is room for ${MAX_PANES} panes.`;
    return this.others().length ? '' : 'Open another Task to split with it.';
  });

  protected run({ id, option }: MenuChoice): void {
    const pane = this.task().id;
    const side = SPLITS.find((split) => split.id === id)?.id;
    if (side && option !== undefined) this.commands.split(pane, side, option);
    else if (id === 'close') this.commands.close(pane);
  }
}
