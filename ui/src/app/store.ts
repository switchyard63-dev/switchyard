import { Injectable, computed, signal } from '@angular/core';
import { Bridge } from './bridge';
import { AppState, ChatDto, TaskDto } from './types';
import { MAX_PANES, zoneAt, TreeNode, Zone, leaf, leaves, mapLeaf, prune, removeLeaf, setRatioAt, swapLeaves } from './layouts';

export type Dialog = null | 'newTask' | 'workspace' | 'repo' | 'settings' | 'complete' | 'instructions';

@Injectable({ providedIn: 'root' })
export class Store {
  readonly state = signal<AppState | null>(null);
  readonly selectedTaskId = signal<string | null>(null);
  readonly dialog = signal<Dialog>(null);
  /** Repo to show first when the instructions dialog opens. */
  readonly instrRepo = signal<string | null>(null);
  openInstructions(repoId: string | null = null) { this.instrRepo.set(repoId); this.dialog.set('instructions'); }
  readonly toast = signal<string>('');
  readonly view = signal<'board' | 'task'>('board');
  readonly sidebar = signal(true);
  readonly chats = signal<Record<string, ChatDto>>({});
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
  readonly needsYou = computed(() => this.tasks().filter((t) => t.status === 'WAITING' || t.status === 'ERROR'));
  readonly inProgress = computed(() => this.tasks().filter((t) => t.status === 'WORKING' || t.status === 'IDLE' || t.status === 'STOPPED'));
  readonly done = computed(() => this.tasks().filter((t) => t.status === 'DONE'));
  readonly openTasks = computed(() => this.openIds().map((id) => this.tasks().find((t) => t.id === id)).filter((t): t is TaskDto => !!t));
  readonly selected = computed<TaskDto | null>(() => this.tasks().find((t) => t.id === this.selectedTaskId()) ?? null);

  constructor(readonly bridge: Bridge) {
    bridge.on('state', (s: AppState) => this.setState(s));
    bridge.on('chat', (m: { taskId: string; chat: ChatDto }) => this.setChat(m.taskId, m.chat));
    bridge.state().then((s) => this.setState(s));
  }

  private setState(s: AppState) {
    this.state.set(s);
    const ids = new Set(s.tasks.map((t) => t.id));
    const cur = this.root();
    const pruned = prune(cur, (id) => ids.has(id));
    if (pruned !== cur) this.setRoot(pruned);
  }

  private setChat(taskId: string, chat: ChatDto) {
    this.chats.update((c) => ({ ...c, [taskId]: chat }));
  }

  async loadChat(taskId: string) {
    const chat = await this.run<ChatDto>('chatGet', { taskId });
    if (chat) this.setChat(taskId, chat);
  }

  async run<T>(type: string, payload: Record<string, unknown> = {}, ok?: string): Promise<T | undefined> {
    try {
      const r = await this.bridge.call<T>(type, payload);
      if (ok) this.say(ok);
      return r;
    } catch (e) {
      this.say((e as Error).message);
      return undefined;
    }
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
        root = mapLeaf(without, target, (l) => ({ t: 'split', dir, ratio: 0.5, a: first ? leaf(id) : l, b: first ? l : leaf(id) }));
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
    const sx = e.clientX, sy = e.clientY;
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
      const h = this.dropHint(), over = this.tabOver();
      if (h) this.dropTask(id, h.leaf, h.zone);
      else if (over && over !== id && this.openIds().includes(id)) this.moveTab(id, over);
      this.dragEnd();
    };
    const cancel = () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', cancel, true); this.dragEnd(); };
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
      if (leafId === id) { this.dropHint.set(null); return; } // dropping a pane on itself does nothing
      const r = pane.getBoundingClientRect();
      const zone = zoneAt((x - r.left) / r.width, (y - r.top) / r.height, this.canSplit(id));
      const cur = this.dropHint();
      if (!cur || cur.leaf !== leafId || cur.zone !== zone) this.dropHint.set({ leaf: leafId, zone });
    } else if (!tab && !this.root() && el?.closest('.body')) {
      this.dropHint.set({ leaf: null, zone: 'center' });
    } else if (this.dropHint()) this.dropHint.set(null);
  }

  /** True just after a drag ended, so the click it produces can be ignored. */
  justDragged() { return Date.now() < this.suppressUntil; }

  dragEnd() {
    this.dragging.set(null);
    this.dropHint.set(null);
    this.tabOver.set(null);
    document.body.classList.remove('dragging-any');
  }

  private setRoot(r: TreeNode | null) {
    this.root.set(r);
    try { localStorage.setItem('switchyard.tree', JSON.stringify(r)); } catch { /* storage can be unavailable */ }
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
    try { localStorage.setItem('switchyard.tabs', JSON.stringify(ids)); } catch { /* storage can be unavailable */ }
  }

  private static loadTree(): TreeNode | null {
    const ok = (n: any, depth = 0): boolean =>
      !!n && depth < 5 && ((n.t === 'leaf' && typeof n.id === 'string') ||
        (n.t === 'split' && (n.dir === 'h' || n.dir === 'v') && typeof n.ratio === 'number' && ok(n.a, depth + 1) && ok(n.b, depth + 1)));
    try {
      const v = JSON.parse(localStorage.getItem('switchyard.tree') ?? 'null');
      return ok(v) && leaves(v).length <= MAX_PANES ? v : null;
    } catch { return null; }
  }

  private static loadTabs(): string[] {
    try {
      const v = JSON.parse(localStorage.getItem('switchyard.tabs') ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch { return []; }
  }
}
