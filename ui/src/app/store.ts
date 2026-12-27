import { DestroyRef, Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { Bridge } from './bridge';
import { CommandName, Req, Res } from './bridge-commands';
import { Notifications } from './core/state/notifications';
import { Preferences } from './core/state/preferences';
import { ToolView } from './tool-rows';
import { ThemeId } from './themes';
import { ChangeView } from './change-groups';
import { AppState, CatalogDto, DailyUsageDto, GhostDto, TaskDto, TaskUsageDto } from './types';
import { AppStore } from './core/state/app-store';
import { ChatStore } from './core/state/chat-store';
import { GhostStore } from './core/state/ghost-store';
import { MessageQueue, QueuedMsg } from './core/state/message-queue';
import { Pin, PinStore } from './core/state/pin-store';
import { Requests } from './core/state/requests';

export type Dialog = null | 'newTask' | 'workspace' | 'repo' | 'settings' | 'instructions';

@Service()
export class Store {
  readonly bridge = inject(Bridge);
  // Chats, the queue, pins and ghost chats live in core/state. What is left of them here only passes through, for callers that still use Store.
  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  private readonly notifications = inject(Notifications);
  private readonly preferences = inject(Preferences);
  private readonly chatStore = inject(ChatStore);
  private readonly messages = inject(MessageQueue);
  private readonly pinStore = inject(PinStore);
  private readonly ghostStore = inject(GhostStore);

  readonly state = this.app.state;
  readonly dialog = signal<Dialog>(null);
  /** Repo to show first when the instructions dialog opens. */
  readonly instrRepo = signal<string | null>(null);
  openInstructions(repoId: string | null = null) {
    this.instrRepo.set(repoId);
    this.dialog.set('instructions');
  }
  thumb(taskId: string, name: string) {
    return this.chatStore.thumb(taskId, name);
  }
  setThumb(taskId: string, name: string, url: string) {
    this.chatStore.setThumb(taskId, name, url);
  }
  wantThumb(taskId: string, name: string) {
    return this.chatStore.wantThumb(taskId, name);
  }
  // Kept for callers not moved over yet; ticket 19 removes them with this store. New code injects Notifications or Preferences.
  readonly toast = computed(() => this.notifications.current()?.text ?? '');
  readonly changesView = this.preferences.changesView;
  setChangesView(v: ChangeView) {
    this.preferences.setChangesView(v);
  }
  readonly theme = this.preferences.theme;
  setTheme(id: ThemeId) {
    this.preferences.setTheme(id);
  }
  readonly toolView = this.preferences.toolView;
  setToolView(v: ToolView) {
    this.preferences.setToolView(v);
  }
  ghostChat(g: GhostDto) {
    return this.ghostStore.chatOf(g);
  }
  /** Usage per task (tokens, cost, time), recorded by the plugin across sessions and restarts. */
  readonly projectDaily = signal<Record<string, DailyUsageDto>>({});
  async loadProjectDaily() {
    const u = await this.run('dailyStats', {});
    if (u) this.projectDaily.set(u);
  }
  readonly projectUsage = signal<Record<string, TaskUsageDto>>({});
  async loadProjectUsage() {
    const u = await this.run('projectStats', {});
    if (u) this.projectUsage.set(u);
  }
  readonly chats = this.chatStore.chats;
  /** Public model specs from models.dev, fetched by the plugin on first use of the Models tab. */
  readonly catalog = signal<CatalogDto | null>(null);
  readonly catalogLoading = signal(false);
  async loadCatalog(refresh = false) {
    if (this.catalogLoading() || (this.catalog() && !refresh)) return;
    this.catalogLoading.set(true);
    try {
      const c = await this.run('modelCatalog', { refresh });
      if (c) this.catalog.set(c);
    } finally {
      this.catalogLoading.set(false);
    }
  }
  readonly workspace = this.app.workspace;
  readonly tasks = this.app.tasks;
  /** True when the agent is really asking something (a permission or a question). A finished reply only waits for your next message. */
  asks(t: TaskDto): boolean {
    const c = this.chats()[t.id];
    return t.status === 'ERROR' || (c ? c.state === 'WAITING' : t.status === 'WAITING');
  }
  /** The status word shown to the person: a finished reply reads "Ready for you", not "Waiting on you". */
  label(t: TaskDto): string {
    return t.status === 'WAITING' && !this.asks(t)
      ? 'Ready for you'
      : t.status === 'WAITING'
        ? 'Needs you'
        : t.statusLabel;
  }
  /** Dot colour: waiting-for-your-next-message gets its own colour, apart from "needs an answer". */
  dot(t: TaskDto): string {
    return t.status === 'WAITING' && !this.asks(t) ? 'READY' : t.status;
  }
  readonly needsYou = computed(() => this.tasks().filter((t) => this.asks(t)));
  readonly ready = computed(() => this.tasks().filter((t) => t.status === 'WAITING' && !this.asks(t)));
  readonly inProgress = computed(() =>
    this.tasks().filter((t) => t.status === 'WORKING' || t.status === 'IDLE' || t.status === 'STOPPED'),
  );
  readonly done = computed(() => this.tasks().filter((t) => t.status === 'DONE'));
  readonly queue = this.messages.queue;
  enqueue(taskId: string, text: string, images: QueuedMsg['images']) {
    this.messages.enqueue(taskId, text, images);
  }
  unqueue(taskId: string, id: number) {
    this.messages.unqueue(taskId, id);
  }
  sendNow(taskId: string, id: number) {
    return this.messages.sendNow(taskId, id);
  }
  chatSend(taskId: string, text: string, images: QueuedMsg['images']) {
    return this.messages.send(taskId, text, images);
  }

  readonly pins = this.pinStore.pins;
  isPinned(taskId: string, id: string) {
    return this.pinStore.isPinned(taskId, id);
  }
  pin(taskId: string, p: Omit<Pin, 'sent'>) {
    this.pinStore.pin(taskId, p);
  }
  unpin(taskId: string, id: string) {
    this.pinStore.unpin(taskId, id);
  }

  constructor() {
    const gone = inject(DestroyRef);
    gone.onDestroy(this.bridge.on('state', (s) => this.setState(s)));
    // Runs when the IDE connects, however late that is.
    effect(() => {
      if (this.bridge.status() === 'ready') untracked(() => void this.load()); // keeps its own error
    });
  }

  private readonly loadFailure = signal('');
  /** Why the first state could not be loaded, or '' while it is on its way. It no longer matters once there is a state. */
  readonly loadError = this.loadFailure.asReadonly();
  async load() {
    this.loadFailure.set('');
    try {
      this.setState(await this.bridge.state());
    } catch (e) {
      this.loadFailure.set((e as Error).message);
    }
  }

  setState(s: AppState) {
    this.app.receive(s);
  }

  loadChat(taskId: string) {
    return this.chatStore.load(taskId);
  }
  startChat(taskId: string, fresh: boolean) {
    return this.chatStore.start(taskId, fresh);
  }

  /** Sends a command and shows its error, or [ok] when it worked. Undefined means it failed. */
  run<K extends CommandName>(type: K, payload: Req<K>, ok?: string): Promise<Res<K> | undefined> {
    return this.requests.run(type, payload, ok);
  }

  /** Sends a command nobody waits for: see Requests. */
  tell<K extends CommandName>(type: K, payload: Req<K>, ok?: string): void {
    this.requests.tell(type, payload, ok);
  }

  say(msg: string) {
    this.notifications.info(msg);
  }
}
