import { DestroyRef, Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { Bridge } from '../backend/bridge';
import { AppState } from '../models/app-state';
import { Listeners } from './listeners';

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
    const state = this.state();
    return (
      state?.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId) ?? state?.workspaces[0] ?? null
    );
  });
  /** The Tasks of the active Workspace. */
  readonly tasks = computed(() =>
    (this.state()?.tasks ?? []).filter((task) => task.workspaceId === this.workspace()?.id),
  );

  private readonly loadFailure = signal('');
  /** Why the first state could not be loaded, or '' while it is on its way. It no longer matters once there is a state. */
  readonly loadError = this.loadFailure.asReadonly();

  private readonly received = new Listeners<[AppState]>();

  private markLoaded!: () => void;
  /** Settles when the first state has arrived. */
  readonly loaded = new Promise<void>((done) => (this.markLoaded = done));

  constructor() {
    inject(DestroyRef).onDestroy(this.bridge.on('state', (state) => this.receive(state)));
    // The IDE connects by itself, however late, and its status is a signal: only an effect hears of it. This sends a request.
    effect(() => {
      if (this.connection() === 'ready') untracked(() => void this.fetch()); // keeps its own error
    });
  }

  /** Asks for the state again. */
  async load(): Promise<void> {
    this.loadFailure.set('');
    await this.fetch();
  }

  /** Tells of every state that arrives, pushed or asked for, once it is here. Returns a function that stops it. */
  onReceive(listener: (state: AppState) => void): () => void {
    return this.received.add(listener);
  }

  private async fetch(): Promise<void> {
    try {
      this.receive(await this.bridge.state());
    } catch (error) {
      this.loadFailure.set((error as Error).message);
    }
  }

  receive(state: AppState): void {
    this.current.set(state);
    this.markLoaded();
    this.received.tell(state);
  }
}
