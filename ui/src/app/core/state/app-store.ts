import { DestroyRef, Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { Bridge } from '../backend/bridge';
import { AppState } from '../models/app-state';

/** What the plugin last said about Workspaces, Tasks and ghost chats. */
@Service()
export class AppStore {
  private readonly bridge = inject(Bridge);
  /** Whether the IDE can be reached. */
  readonly connection = this.bridge.status;

  private readonly current = signal<AppState | null>(null);
  /** Null until the first state arrives. */
  readonly state = this.current.asReadonly();
  readonly workspace = computed(() => {
    const s = this.state();
    return s?.workspaces.find((w) => w.id === s.activeWorkspaceId) ?? s?.workspaces[0] ?? null;
  });
  /** The Tasks of the active Workspace. */
  readonly tasks = computed(() => (this.state()?.tasks ?? []).filter((t) => t.workspaceId === this.workspace()?.id));

  private readonly loadFailure = signal('');
  /** Why the first state could not be loaded, or '' while it is on its way. It no longer matters once there is a state. */
  readonly loadError = this.loadFailure.asReadonly();

  private markLoaded!: () => void;
  /** Settles when the first state has arrived. */
  readonly loaded = new Promise<void>((done) => (this.markLoaded = done));

  constructor() {
    inject(DestroyRef).onDestroy(this.bridge.on('state', (s) => this.receive(s)));
    // Runs when the IDE connects, however late that is.
    effect(() => {
      if (this.connection() === 'ready') untracked(() => void this.load()); // keeps its own error
    });
  }

  async load(): Promise<void> {
    this.loadFailure.set('');
    try {
      this.receive(await this.bridge.state());
    } catch (e) {
      this.loadFailure.set((e as Error).message);
    }
  }

  receive(s: AppState): void {
    this.current.set(s);
    this.markLoaded();
  }
}
