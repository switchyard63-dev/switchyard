import { Component, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { Dialogs } from '../../core/state/dialogs';
import { GhostStore } from '../../core/state/ghost-store';
import { Navigation } from '../../core/state/navigation';
import { Requests } from '../../core/state/requests';
import { TaskGroups } from '../../core/state/task-groups';
import { OptionPicker } from '../../shared/ui/option-picker';
import { Choice, Segmented } from '../../shared/ui/segmented';
import { GhostList } from './ghost-list';
import { TaskList } from './task-list';

/** The panel beside the rail: the Workspace, what can be added to it, the ghost chats and the Tasks. */
@Component({
  selector: 'sy-sidebar',
  host: { style: 'flex:none' },
  imports: [GhostList, OptionPicker, Segmented, TaskList],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.css',
})
export class Sidebar {
  protected readonly app = inject(AppStore);
  protected readonly dialogs = inject(Dialogs);
  protected readonly ghosts = inject(GhostStore);
  protected readonly groups = inject(TaskGroups);
  protected readonly navigation = inject(Navigation);
  private readonly requests = inject(Requests);

  protected readonly ghostAgents: readonly Choice<'copilot' | 'claude'>[] = [
    { id: 'copilot', label: 'Copilot' },
    { id: 'claude', label: 'Claude' },
  ];

  protected switchWorkspace(id: string): void {
    this.requests.tell('setActiveWorkspace', { id });
  }
}
