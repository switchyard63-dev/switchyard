import { DestroyRef, Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { Bridge } from './bridge';
import { CommandName, Req, Res } from './bridge-commands';
import { ToolView } from './tool-rows';
import { DEFAULT_THEME, THEME_KEY, ThemeId, isTheme } from './themes';
import { CHANGE_VIEW_KEY, ChangeView, isChangeView } from './change-groups';
import { AppState, CatalogDto, DailyUsageDto, GhostDto, TaskDto, TaskUsageDto } from './types';
import { AppStore } from './core/state/app-store';
import { ChatStore } from './core/state/chat-store';
import { GhostStore } from './core/state/ghost-store';
import { MessageQueue, QueuedMsg } from './core/state/message-queue';
import { Notifications } from './core/state/notifications';
import { Pin, PinStore } from './core/state/pin-store';
import { Requests } from './core/state/requests';
import {
  MAX_PANES,
  zoneAt,
  TreeNode,
  Zone,
  leaf,
  leaves,
  mapLeaf,
  prune,
  removeLeaf,
  setRatioAt,
  swapLeaves,
} from './layouts';

export type Dialog = null | 'newTask' | 'workspace' | 'repo' | 'settings' | 'instructions';

@Service()
export class Store {
  readonly bridge = inject(Bridge);
  // Chats, the queue, pins and ghost chats live in core/state. What is left of them here only passes through, for callers that still use Store.
  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  private readonly notifications = inject(Notifications);
  private readonly chatStore = inject(ChatStore);
  private readonly messages = inject(MessageQueue);
  private readonly pinStore = inject(PinStore);
  private readonly ghostStore = inject(GhostStore);

  readonly state = this.app.state;
  readonly selectedTaskId = signal<string | null>(null);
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
  /** Asks a task's side panel to show a tab (used by the /model command). */
  readonly sideTab = signal<{ taskId: string; tab: 'models' | 'repos' } | null>(null);
  readonly toast = this.notifications.toast;
  /** How changed files are laid out, on the Changes tab and on the Reviews page. One choice for both, remembered in this browser. */
  readonly changesView = signal<ChangeView>(Store.loadChangesView());
  setChangesView(v: ChangeView) {
    this.changesView.set(v);
    try {
      localStorage.setItem(CHANGE_VIEW_KEY, v);
    } catch {
      /* storage can be unavailable */
    }
  }
  private static loadChangesView(): ChangeView {
    try {
      const v = localStorage.getItem(CHANGE_VIEW_KEY);
      if (isChangeView(v)) return v;
    } catch {
      /* storage can be unavailable */
    }
    return 'tree';
  }
  /** The colour theme. Chosen in Settings, remembered in this browser, and set on <html> so the stylesheet can switch. */
  readonly theme = signal<ThemeId>(Store.loadTheme());
  setTheme(id: ThemeId) {
    this.theme.set(id);
    document.documentElement.setAttribute('data-theme', id);
    try {
      localStorage.setItem(THEME_KEY, id);
    } catch {
      /* storage can be unavailable */
    }
  }
  private static loadTheme(): ThemeId {
    try {
      const v = localStorage.getItem(THEME_KEY);
      if (isTheme(v)) return v;
    } catch {
      /* storage can be unavailable */
    }
    return DEFAULT_THEME;
  }
  /** How runs of commands are drawn in every chat. Chosen in Settings and remembered in this browser. */
  readonly toolView = signal<ToolView>(Store.loadToolView());
  setToolView(v: ToolView) {
    this.toolView.set(v);
    try {
      localStorage.setItem('switchyard.toolView', v);
    } catch {
      /* storage can be unavailable */
    }
  }
  private static loadToolView(): ToolView {
    try {
      const v = localStorage.getItem('switchyard.toolView');
      if (v === 'classic' || v === 'summary' || v === 'timeline' || v === 'chips') return v;
    } catch {
      /* storage can be unavailable */
    }
    return 'summary';
  }
  readonly view = signal<'board' | 'task' | 'stats' | 'dash' | 'ghost' | 'reviews'>('board');
  readonly ghostId = this.ghostStore.currentId;
  readonly ghostAgent = this.ghostStore.agent;
  readonly ghosts = this.ghostStore.ghosts;
  readonly ghostCurrent = this.ghostStore.current;
  setGhostAgent(agent: GhostDto['agent']) {
    this.ghostStore.useAgent(agent);
  }
  ghostTitle(g: GhostDto) {
    return this.ghostStore.title(g);
  }
  ghostChat(g: GhostDto) {
    return this.ghostStore.chatOf(g);
  }
  async newGhost() {
    if (await this.ghostStore.create()) this.view.set('ghost');
  }
  openGhost(id: string) {
    this.ghostStore.open(id);
    this.view.set('ghost');
  }
  async closeGhost(id: string) {
    if (await this.ghostStore.close(id)) this.view.set('board');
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
  readonly sidebar = signal(true);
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
  /** Task ids shown as tabs, in tab order. Closing a tab only hides it: the task and its agent keep running. */
  readonly openIds = signal<string[]>(Store.loadTabs());
  /** The tiling layout of the task view: a tree of panes. Null until a task is opened. */
  readonly root = signal<TreeNode | null>(Store.loadTree());
  readonly layout = computed(() => leaves(this.root()).length);
  /** The pane that has focus (a task id). Its task is the "selected" one. */
  readonly focus = signal<string | null>(null);
  /** Task being dragged (from the task list, a tab or a pane header) and where it would land. */
  readonly dragging = signal<string | null>(null);
  readonly dropHint = signal<{ leaf: string | null; zone: Zone } | null>(null);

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
  readonly openTasks = computed(() =>
    this.openIds()
      .map((id) => this.tasks().find((t) => t.id === id))
      .filter((t): t is TaskDto => !!t),
  );
  readonly selected = computed<TaskDto | null>(() => this.tasks().find((t) => t.id === this.selectedTaskId()) ?? null);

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
    document.documentElement.setAttribute('data-theme', this.theme());
    const gone = inject(DestroyRef);
    gone.onDestroy(this.bridge.on('state', (s) => this.setState(s)));
    // Runs when the IDE connects, however late that is.
    effect(() => {
      if (this.bridge.status() === 'ready') untracked(() => this.bridge.state().then((s) => this.setState(s)));
    });
  }

  setState(s: AppState) {
    this.app.receive(s);
    const ids = new Set(s.tasks.map((t) => t.id));
    const cur = this.root();
    const pruned = prune(cur, (id) => ids.has(id));
    if (pruned !== cur) this.setRoot(pruned);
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

  say(msg: string) {
    this.notifications.say(msg);
  }

  open(t: TaskDto) {
    if (this.justDragged()) return;
    if (!this.openIds().includes(t.id)) this.setTabs([...this.openIds(), t.id]);
    const root = this.root();
    const shown = leaves(root);
    if (!root || shown.length <= 1) this.setRoot(leaf(t.id));
    else if (!shown.includes(t.id)) {
      const at = shown.includes(this.focus() ?? '') ? this.focus()! : shown[0];
      this.setRoot(mapLeaf(root, at, () => leaf(t.id)));
    }
    this.focus.set(t.id);
    this.selectedTaskId.set(t.id);
    this.view.set('task');
  }

  /** Whether another pane may be created for [dragged] (it may already be one of the panes). */
  canSplit(dragged: string): boolean {
    return leaves(this.root()).filter((x) => x !== dragged).length < MAX_PANES;
  }

  /**
   * Drops task [id] on [target] (a pane, or null for the empty board). An edge zone splits that pane and puts the task on that side;
   * the centre swaps with the pane's task if [id] is already shown, otherwise replaces it.
   */
  dropTask(id: string, target: string | null, zone: Zone) {
    if (!this.openIds().includes(id)) this.setTabs([...this.openIds(), id]);
    let root = this.root();
    if (!root || target === null || !leaves(root).includes(target)) root = leaf(id);
    else if (id !== target) {
      const shown = leaves(root).includes(id);
      if (zone === 'center') {
        root = shown ? swapLeaves(root, id, target) : mapLeaf(root, target, () => leaf(id));
      } else {
        const without = shown ? removeLeaf(root, id)! : root;
        const dir = zone === 'left' || zone === 'right' ? 'h' : 'v';
        const first = zone === 'left' || zone === 'top';
        root = mapLeaf(without, target, (l) => ({
          t: 'split',
          dir,
          ratio: 0.5,
          a: first ? leaf(id) : l,
          b: first ? l : leaf(id),
        }));
      }
    }
    this.setRoot(root);
    this.focus.set(id);
    this.selectedTaskId.set(id);
    this.view.set('task');
  }

  /** Takes a task out of the layout. The task and its tab stay. */
  closePane(id: string) {
    const root = removeLeaf(this.root(), id);
    this.setRoot(root);
    const next = leaves(root)[0] ?? null;
    this.focus.set(next);
    this.selectedTaskId.set(next);
    if (!next) this.view.set('board');
  }

  focusPane(id: string) {
    this.focus.set(id);
    this.selectedTaskId.set(id);
  }

  setRatio(path: string, ratio: number) {
    const root = this.root();
    if (root) this.setRoot(setRatioAt(root, path, ratio));
  }

  readonly cursor = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  readonly tabOver = signal<string | null>(null);
  private suppressUntil = 0;

  /** Mouse-based drag (HTML5 drag-and-drop is unreliable inside the embedded browser). Starts after 6px of movement. */
  press(e: PointerEvent, id: string) {
    if (e.button !== 0) return;
    const sx = e.clientX,
      sy = e.clientY;
    let active = false;
    const move = (m: PointerEvent) => {
      if (!active) {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) < 6) return;
        active = true;
        this.dragging.set(id);
        document.body.classList.add('dragging-any');
      }
      this.cursor.set({ x: m.clientX, y: m.clientY });
      this.hover(m.clientX, m.clientY, id);
    };
    const up = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      if (!active) return;
      this.suppressUntil = Date.now() + 150; // the click that follows a drag must not open/select anything
      const h = this.dropHint(),
        over = this.tabOver();
      if (h) this.dropTask(id, h.leaf, h.zone);
      else if (over && over !== id && this.openIds().includes(id)) this.moveTab(id, over);
      this.dragEnd();
    };
    const cancel = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      this.dragEnd();
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
  }

  private hover(x: number, y: number, id: string) {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const tab = el?.closest('[data-tab]') as HTMLElement | null;
    this.tabOver.set(tab ? tab.dataset['tab']! : null);
    const pane = el?.closest('[data-pane]') as HTMLElement | null;
    if (pane) {
      const leafId = pane.dataset['pane']!;
      if (leafId === id) {
        this.dropHint.set(null);
        return;
      } // dropping a pane on itself does nothing
      const r = pane.getBoundingClientRect();
      const zone = zoneAt((x - r.left) / r.width, (y - r.top) / r.height, this.canSplit(id));
      const cur = this.dropHint();
      if (!cur || cur.leaf !== leafId || cur.zone !== zone) this.dropHint.set({ leaf: leafId, zone });
    } else if (!tab && !this.root() && el?.closest('.body')) {
      this.dropHint.set({ leaf: null, zone: 'center' });
    } else if (this.dropHint()) this.dropHint.set(null);
  }

  /** True just after a drag ended, so the click it produces can be ignored. */
  justDragged() {
    return Date.now() < this.suppressUntil;
  }

  dragEnd() {
    this.dragging.set(null);
    this.dropHint.set(null);
    this.tabOver.set(null);
    document.body.classList.remove('dragging-any');
  }

  private setRoot(r: TreeNode | null) {
    this.root.set(r);
    try {
      localStorage.setItem('switchyard.tree', JSON.stringify(r));
    } catch {
      /* storage can be unavailable */
    }
  }

  closeTab(id: string) {
    const ids = this.openIds();
    const i = ids.indexOf(id);
    if (i < 0) return;
    const rest = ids.filter((x) => x !== id);
    this.setTabs(rest);
    if (leaves(this.root()).includes(id)) this.setRoot(removeLeaf(this.root(), id));
    if (this.selectedTaskId() === id) {
      const next = leaves(this.root())[0] ?? rest[Math.min(i, rest.length - 1)];
      this.selectedTaskId.set(next ?? null);
      this.focus.set(next ?? null);
      if (next && !this.root()) this.setRoot(leaf(next));
      if (!next) this.view.set('board');
    }
  }

  /** Moves the tab [id] to where [before] is. */
  moveTab(id: string, before: string) {
    if (id === before) return;
    const ids = this.openIds().filter((x) => x !== id);
    const at = ids.indexOf(before);
    if (at < 0) return;
    ids.splice(at, 0, id);
    this.setTabs(ids);
  }

  private setTabs(ids: string[]) {
    this.openIds.set(ids);
    try {
      localStorage.setItem('switchyard.tabs', JSON.stringify(ids));
    } catch {
      /* storage can be unavailable */
    }
  }

  private static loadTree(): TreeNode | null {
    const ok = (v: unknown, depth = 0): v is TreeNode => {
      if (typeof v !== 'object' || v === null || depth >= 5) return false;
      const n: Partial<Record<string, unknown>> = { ...v };
      return n['t'] === 'leaf'
        ? typeof n['id'] === 'string'
        : n['t'] === 'split' &&
            (n['dir'] === 'h' || n['dir'] === 'v') &&
            typeof n['ratio'] === 'number' &&
            ok(n['a'], depth + 1) &&
            ok(n['b'], depth + 1);
    };
    try {
      const v: unknown = JSON.parse(localStorage.getItem('switchyard.tree') ?? 'null');
      return ok(v) && leaves(v).length <= MAX_PANES ? v : null;
    } catch {
      return null;
    }
  }

  private static loadTabs(): string[] {
    try {
      const v: unknown = JSON.parse(localStorage.getItem('switchyard.tabs') ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }
}
