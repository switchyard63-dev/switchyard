import { Service, computed, signal } from '@angular/core';
import { AppState } from '../../types';

/** What the plugin last said about Workspaces, Tasks and ghost chats. */
@Service()
export class AppStore {
  private readonly current = signal<AppState | null>(null);
  /** Null until the first state arrives. */
  readonly state = this.current.asReadonly();
  readonly workspace = computed(() => {
    const s = this.state();
    return s?.workspaces.find((w) => w.id === s.activeWorkspaceId) ?? s?.workspaces[0] ?? null;
  });
  /** The Tasks of the active Workspace. */
  readonly tasks = computed(() => (this.state()?.tasks ?? []).filter((t) => t.workspaceId === this.workspace()?.id));

  receive(s: AppState): void {
    this.current.set(s);
  }
}
