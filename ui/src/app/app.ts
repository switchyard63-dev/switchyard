import { Component, computed, inject } from '@angular/core';
import { AppStore } from './core/state/app-store';
import { Dialogs } from './core/state/dialogs';
import { GhostStore } from './core/state/ghost-store';
import { LayoutStore } from './core/state/layout-store';
import { Navigation } from './core/state/navigation';
import { TaskDrag } from './core/state/task-drag';
import { Board } from './features/board/board';
import { Dashboard } from './features/dashboard/dashboard';
import { GhostView } from './features/ghost/ghost-view';
import { Messages } from './features/messages/messages';
import { Reviews } from './features/reviews/reviews';
import { SettingsDialog } from './features/settings/settings-dialog';
import { NavRail } from './features/shell/nav-rail';
import { shownTab } from './features/shell/shown-tab';
import { Sidebar } from './features/shell/sidebar';
import { StatusBar } from './features/shell/status-bar';
import { TabBar } from './features/shell/tab-bar';
import { Starting } from './features/startup/starting';
import { Unreachable } from './features/startup/unreachable';
import { ProjectStats } from './features/stats/project-stats';
import { NewTaskDialog } from './features/task/new-task-dialog';
import { PaneTree } from './features/task/pane-tree';
import { InstructionsDialog } from './features/workspace/instructions-dialog';
import { RepoDialog } from './features/workspace/repo-dialog';
import { WorkspaceDialog } from './features/workspace/workspace-dialog';
import { DropPreview } from './shared/ui/drop-preview';

/** The frame of the app: what is around the page, the page itself, and the dialog that is open. */
@Component({
  selector: 'sy-root',
  imports: [
    Board,
    Dashboard,
    DropPreview,
    GhostView,
    InstructionsDialog,
    Messages,
    NavRail,
    NewTaskDialog,
    PaneTree,
    ProjectStats,
    RepoDialog,
    Reviews,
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
  protected readonly layout = inject(LayoutStore);
  protected readonly navigation = inject(Navigation);
  protected readonly ghosts = inject(GhostStore);
  protected readonly drag = inject(TaskDrag);

  /** The tab the page belongs to, and is named by. */
  protected readonly tab = shownTab();
  protected readonly dragged = computed(() => this.app.tasks().find((t) => t.id === this.drag.taskId()));
}
