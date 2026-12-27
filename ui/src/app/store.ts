import { DestroyRef, Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { Bridge } from './bridge';
import { CommandName, Req, Res } from './bridge-commands';
import { ToolView } from './tool-rows';
import { DEFAULT_THEME, THEME_KEY, ThemeId, isTheme } from './themes';
import { CHANGE_VIEW_KEY, ChangeView, isChangeView } from './change-groups';
import { AppState, CatalogDto, ChatDto, DailyUsageDto, GhostChat, GhostDto, TaskDto, TaskUsageDto } from './types';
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

export interface QueuedMsg {
  id: number;
  text: string;
  images: {
    name: string;
    mime: string;
    data: string;
  }[];
}

export type Dialog = null | 'newTask' | 'workspace' | 'repo' | 'settings' | 'instructions';

export interface Pin {
  id: string;
  anchorId: string;
  anchorText: string;
  q: string;
  a: string;
  sent: boolean;
}

/** Pinned side-thread answers as one block of text for the agent: each message that was branched from, with its questions and answers. */
export function pinnedText(pins: Pin[]): string {
  const groups = new Map<string, Pin[]>();
  for (const p of pins) groups.set(p.anchorId, [...(groups.get(p.anchorId) ?? []), p]);
  return [...groups.values()]
    .map(
      (g) =>
        'Context from a side thread about your earlier message "' +
        g[0].anchorText.replace(/\s+/g, ' ').trim().slice(0, 80) +
        '":\n' +
        g.map((p) => 'Q: ' + p.q.trim() + '\nA: ' + p.a.trim().slice(0, 1500)).join('\n'),
    )
    .join('\n\n');
}

@Service()
export class Store {
  readonly bridge = inject(Bridge);
  readonly state = signal<AppState | null>(null);
  readonly selectedTaskId = signal<string | null>(null);
  readonly dialog = signal<Dialog>(null);
  /** Repo to show first when the instructions dialog opens. */
  readonly instrRepo = signal<string | null>(null);
  openInstructions(repoId: string | null = null) {
    this.instrRepo.set(repoId);
    this.dialog.set('instructions');
  }
  /** Asks a task's side panel to show a tab (used by the /model command). */
  /** Data URLs of images sent from this window, by Task and file name (pasted pictures all share one name), so the chat can show them again. */
  readonly thumbs = signal<Record<string, string>>({});
  private thumbAsked = new Set<string>();
  thumb(taskId: string, name: string): string | null {
    return this.thumbs()[taskId + '/' + name] ?? null;
  }
  setThumb(taskId: string, name: string, url: string) {
    this.thumbs.update((m) => ({ ...m, [taskId + '/' + name]: url }));
  }
  /** Fetches the saved copy of an image from disk, once, when the chat shows it after a reload. */
  async wantThumb(taskId: string, name: string) {
    const k = taskId + '/' + name;
    if (this.thumbs()[k] || this.thumbAsked.has(k)) return;
    this.thumbAsked.add(k);
    const url = await this.run('attachmentData', { taskId, name });
    if (url) this.setThumb(taskId, name, url);
  }
  readonly sideTab = signal<{ taskId: string; tab: 'models' | 'repos' } | null>(null);
  readonly toast = signal<string>('');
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
  // ---- Ghost chats: throwaway chats with no Task, repos or context. They live until closed or the IDE closes. ----
  readonly ghostId = signal<string | null>(null);
  readonly ghostAgent = signal<'copilot' | 'claude'>('copilot');
  readonly ghosts = computed(() => this.state()?.ghosts ?? []);
  /** A ghost chat is named after what it is about: the start of the first thing you asked. */
  ghostTitle(g: GhostDto): string {
    const first = this.chats()[g.id]?.items.find((i) => i.kind === 'user' && (i.text ?? '').trim());
    const t = (first?.text ?? '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s#>*\-]+/, '')
      .trim();
    if (!t) return 'New chat';
    if (t.length <= 34) return t;
    const cut = t.slice(0, 34),
      sp = cut.lastIndexOf(' ');
    return (sp > 18 ? cut.slice(0, sp) : cut).replace(/[\s,.;:\-]+$/, '') + '…';
  }
  ghostChat(g: GhostDto): GhostChat {
    return { ...g, title: this.ghostTitle(g), ghost: true };
  }
  readonly ghostCurrent = computed(() => {
    const g = this.ghosts().find((x) => x.id === this.ghostId());
    return g ? this.ghostChat(g) : null;
  });
  async newGhost() {
    const r = await this.run('ghostOpen', { agent: this.ghostAgent() });
    if (r) {
      await this.loadChat(r.id);
      this.ghostId.set(r.id);
      this.view.set('ghost');
    }
  }
  openGhost(id: string) {
    this.ghostId.set(id);
    this.view.set('ghost');
  }
  async closeGhost(id: string) {
    await this.run('ghostClose', { id });
    this.chats.update((m) => {
      const { [id]: _gone, ...rest } = m;
      return rest;
    });
    if (this.ghostId() === id) {
      this.ghostId.set(null);
      this.view.set('board');
    }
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
  readonly chats = signal<Record<string, ChatDto>>({});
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

  readonly workspace = computed(() => {
    const s = this.state();
    return s?.workspaces.find((w) => w.id === s.activeWorkspaceId) ?? s?.workspaces[0] ?? null;
  });
  readonly tasks = computed(() => (this.state()?.tasks ?? []).filter((t) => t.workspaceId === this.workspace()?.id));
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

  /** Messages typed while the agent is busy. They go out one by one as the agent becomes ready, or at once through sendNow(). */
  readonly queue = signal<Record<string, QueuedMsg[]>>({});
  private qSeq = 0;
  private readonly flushing = new Set<string>();
  /** Tasks whose next queued message was refused; held until the chat changes state so a refusal cannot loop. */
  private readonly held = new Set<string>();
  enqueue(taskId: string, text: string, images: QueuedMsg['images']) {
    this.queue.update((q) => ({ ...q, [taskId]: [...(q[taskId] ?? []), { id: ++this.qSeq, text, images }] }));
  }
  unqueue(taskId: string, id: number) {
    this.queue.update((q) => ({ ...q, [taskId]: (q[taskId] ?? []).filter((m) => m.id !== id) }));
  }
  /** Sends a queued message ahead of the rest: stops the agent's current turn, and the message goes out as soon as it is ready. */
  async sendNow(taskId: string, id: number) {
    this.held.delete(taskId);
    this.queue.update((q) => {
      const l = q[taskId] ?? [];
      const m = l.find((x) => x.id === id);
      return m ? { ...q, [taskId]: [m, ...l.filter((x) => x.id !== id)] } : q;
    });
    const st = this.chats()[taskId]?.state;
    if (st === 'READY') return; // nothing running: the flush picks it up
    await this.run('chatCancel', { taskId });
  }
  private async flush(taskId: string) {
    const msg = this.queue()[taskId]?.[0];
    if (!msg) return;
    this.flushing.add(taskId);
    this.unqueue(taskId, msg.id);
    // A queued /clear (or /new) is Switchyard's own command: it starts a fresh conversation instead of being sent as text. An agent that has its own /clear gets it as text.
    const w = /^\/(clear|new)\s*$/i.exec(msg.text)?.[1]?.toLowerCase();
    if (w && !msg.images.length && !(this.chats()[taskId]?.commands ?? []).some((c) => c.name.toLowerCase() === w)) {
      try {
        const c = await this.run('chatOpen', { taskId, fresh: true });
        if (c) this.chats.update((m) => ({ ...m, [taskId]: c }));
      } finally {
        this.flushing.delete(taskId);
      }
      return;
    }
    try {
      await this.bridge.call('chatSend', {
        taskId,
        text: msg.text,
        images: msg.images,
        context: this.contextFor(taskId),
      });
      this.markSent(taskId);
    } catch (e) {
      this.queue.update((q) => ({ ...q, [taskId]: [msg, ...(q[taskId] ?? [])] }));
      this.held.add(taskId);
      this.say('Could not send the queued message: ' + (e as Error).message);
    } finally {
      await this.loadChat(taskId); // so the effect sees the agent as busy before it looks again
      this.flushing.delete(taskId);
    }
  }

  /** Answers pinned from side threads. They ride along, unseen by the transcript, with the next message sent to the agent. */
  readonly pins = signal<Record<string, Pin[] | undefined>>({});
  isPinned(taskId: string, id: string) {
    return (this.pins()[taskId] ?? []).some((p) => p.id === id);
  }
  pin(taskId: string, p: Omit<Pin, 'sent'>) {
    this.pins.update((all) => ({
      ...all,
      [taskId]: [...(all[taskId] ?? []).filter((x) => x.id !== p.id), { ...p, sent: false }],
    }));
  }
  unpin(taskId: string, id: string) {
    this.pins.update((all) => ({ ...all, [taskId]: (all[taskId] ?? []).filter((x) => x.id !== id) }));
  }
  /** The text for the agent that carries the pinned answers not yet sent, or '' when there are none. */
  contextFor(taskId: string): string {
    return pinnedText((this.pins()[taskId] ?? []).filter((p) => !p.sent));
  }
  private markSent(taskId: string) {
    this.pins.update((all) => ({ ...all, [taskId]: (all[taskId] ?? []).map((p) => ({ ...p, sent: true })) }));
  }
  /** Sends a chat message together with any pinned side-thread answers. Returns false when the send failed (the error is shown). */
  async chatSend(taskId: string, text: string, images: QueuedMsg['images']): Promise<boolean> {
    const r = await this.run('chatSend', { taskId, text, images, context: this.contextFor(taskId) });
    if (r === undefined) return false;
    this.markSent(taskId);
    return true;
  }

  private readonly peeked = new Set<string>();
  constructor() {
    document.documentElement.setAttribute('data-theme', this.theme());
    // A waiting task needs its chat state to tell a real question from a finished reply.
    effect(() => {
      for (const t of this.tasks())
        if (t.status === 'WAITING' && !this.chats()[t.id] && !this.peeked.has(t.id)) {
          this.peeked.add(t.id);
          void this.loadChat(t.id); // shows its own error
        }
    });
    effect(() => {
      const q = this.queue(),
        chats = this.chats();
      for (const [id, list] of Object.entries(q)) {
        if (list.length && chats[id]?.state === 'READY' && !this.flushing.has(id) && !this.held.has(id))
          void this.flush(id); // shows its own error
      }
    });
    const gone = inject(DestroyRef);
    gone.onDestroy(this.bridge.on('state', (s) => this.setState(s)));
    gone.onDestroy(this.bridge.on('chat', (m) => this.setChat(m.taskId, m.chat)));
    // Runs when the IDE connects, however late that is.
    effect(() => {
      if (this.bridge.status() === 'ready') untracked(() => void this.load()); // keeps its own error
    });
  }

  /** Why the first state could not be loaded, or '' while it is on its way. It no longer matters once there is a state. */
  readonly loadError = signal('');
  async load() {
    this.loadError.set('');
    try {
      this.setState(await this.bridge.state());
    } catch (e) {
      this.loadError.set((e as Error).message);
    }
  }

  private setState(s: AppState) {
    this.state.set(s);
    const ids = new Set(s.tasks.map((t) => t.id));
    const cur = this.root();
    const pruned = prune(cur, (id) => ids.has(id));
    if (pruned !== cur) this.setRoot(pruned);
  }

  private setChat(taskId: string, chat: ChatDto) {
    if (chat.state !== 'READY') this.held.delete(taskId);
    this.chats.update((c) => ({ ...c, [taskId]: chat }));
  }

  async loadChat(taskId: string) {
    const chat = await this.run('chatGet', { taskId });
    if (chat) this.setChat(taskId, chat);
  }

  /** Sends a command and shows its error, or [ok] when it worked. Undefined means it failed. Never rejects. */
  async run<K extends CommandName>(type: K, payload: Req<K>, ok?: string): Promise<Res<K> | undefined> {
    try {
      const r = await this.bridge.call(type, payload);
      if (ok) this.say(ok);
      return r;
    } catch (e) {
      this.say((e as Error).message);
      return undefined;
    }
  }

  /** Sends a command nobody waits for. Its promise is dropped on purpose: run() has shown any error by then, so nothing is left to handle. */
  tell<K extends CommandName>(type: K, payload: Req<K>, ok?: string): void {
    void this.run(type, payload, ok);
  }

  say(msg: string) {
    this.toast.set(msg);
    setTimeout(() => this.toast() === msg && this.toast.set(''), 5000);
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
