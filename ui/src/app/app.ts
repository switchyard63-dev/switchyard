import { Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppStore } from './core/state/app-store';
import { Dialogs } from './core/state/layout/dialogs';
import { TaskDrag } from './core/state/tasks/task-drag';
import { Messages } from './features/messages/messages';
import { SettingsDialog } from './features/settings/settings-dialog';
import { NavRail } from './features/shell/nav-rail';
import { PageArrival } from './features/shell/page-arrival';
import { shownTab } from './features/shell/shown-tab';
import { Sidebar } from './features/shell/sidebar';
import { StatusBar } from './features/shell/status-bar';
import { TabBar } from './features/shell/tab-bar';
import { Starting } from './features/startup/starting';
import { Unreachable } from './features/startup/unreachable';
import { NewTaskDialog } from './features/task/new-task/new-task-dialog';
import { InstructionsDialog } from './features/workspace/instructions-dialog';
import { RepoDialog } from './features/workspace/repo-dialog';
import { WorkspaceDialog } from './features/workspace/workspace-dialog';
import { DropPreview } from './shared/ui/drop-preview';

/** The frame of the app: what is around the page, the page itself, and the dialog that is open. */
@Component({
  selector: 'sy-root',
  imports: [
    DropPreview,
    InstructionsDialog,
    Messages,
    NavRail,
    NewTaskDialog,
    PageArrival,
    RepoDialog,
    RouterOutlet,
    SettingsDialog,
    Sidebar,
    Starting,
    StatusBar,
    TabBar,
    Unreachable,
    WorkspaceDialog,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly app = inject(AppStore);
  protected readonly dialogs = inject(Dialogs);
  protected readonly drag = inject(TaskDrag);

  /** The tab the page belongs to, and is named by. */
  protected readonly tab = shownTab();
  protected readonly dragged = computed(() => this.app.tasks().find((task) => task.id === this.drag.taskId()));
}
