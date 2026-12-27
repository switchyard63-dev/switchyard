import { Service, computed, inject, signal } from '@angular/core';
import {
  MAX_PANES,
  LayoutNode,
  Zone,
  leaf,
  leaves,
  mapLeaf,
  prune,
  removeLeaf,
  setRatioAt,
  swapLeaves,
} from '../models/layout-node';
import { TaskDto } from '../models/task';
import { AppStore } from './app-store';
import { Preferences } from './preferences';

export type SideTab = 'models' | 'repos';

/**
 * Which Tasks have a tab, how their panes are arranged, and which pane has focus. Preferences keeps the tabs and the panes, so both survive a restart.
 * It does not know about pages: where a change also means going to another page, Navigation makes it.
 */
@Service()
export class LayoutStore {
  private readonly app = inject(AppStore);
  private readonly preferences = inject(Preferences);

  /** Null until the first state arrives: before that nobody can tell which saved Tasks are gone. */
  private readonly live = computed(() => {
    const s = this.app.state();
    return s && new Set(s.tasks.map((t) => t.id));
  });
  private readonly isLive = (id: string) => this.live()?.has(id) ?? true;

  /** IDs of the Tasks shown as tabs, in tab order. A Task that no longer exists has no tab, even if an earlier session saved one. */
  readonly openTabs = computed(() => this.preferences.openTabs().filter(this.isLive));
  /** The panes, without those of Tasks that no longer exist. Null until a Task is opened. */
  readonly tree = computed(() => prune(this.preferences.paneTree(), this.isLive));
  readonly paneCount = computed(() => leaves(this.tree()).length);

  private readonly focusedId = signal<string | null>(null);
  /** The Task that was gone to last, even if it has gone since. Use `focused` for what is on screen. */
  readonly lastFocused = this.focusedId.asReadonly();
  /** The Task whose pane has focus. When that Task goes, focus falls to the first pane left. */
  readonly focused = computed(() => {
    const id = this.focusedId();
    if (id === null) return null;
    const shown = leaves(this.tree());
    return shown.includes(id) ? id : (shown[0] ?? null);
  });
  readonly focusedTask = computed(() => this.app.tasks().find((t) => t.id === this.focused()) ?? null);
  readonly openTasks = computed(() =>
    this.openTabs()
      .map((id) => this.app.tasks().find((t) => t.id === id))
      .filter((t): t is TaskDto => !!t),
  );

  /** The open Tasks that no pane shows, so the ones a split can show. */
  readonly tasksNotShown = computed(() => {
    const shown = leaves(this.tree());
    return this.openTasks().filter((t) => !shown.includes(t.id));
  });

  private readonly sidePanelShown = signal(true);
  /** Whether a Task that has the whole page shows its side panel. */
  readonly sidePanel = this.sidePanelShown.asReadonly();
  private readonly wantedSideTab = signal<{ taskId: string; tab: SideTab } | null>(null);
  /** A Task's side panel being asked to show a tab, until that Task's view has done it. */
  readonly sideTabRequest = this.wantedSideTab.asReadonly();

  /** Gives a Task a tab and shows it: in its own pane if it has one, otherwise in the focused one. */
  open(id: string): void {
    this.addTab(id);
    const tree = this.tree();
    const shown = leaves(tree);
    if (!tree || shown.length <= 1) this.setTree(leaf(id));
    else if (!shown.includes(id)) this.setTree(mapLeaf(tree, this.focused() ?? shown[0], () => leaf(id)));
    this.focusedId.set(id);
  }

  focus(id: string): void {
    this.focusedId.set(id);
  }

  /** Whether another pane may be created for a Task (it may already be in one of the panes). */
  canSplit(id: string): boolean {
    return leaves(this.tree()).filter((x) => x !== id).length < MAX_PANES;
  }

  /**
   * Drops a Task on [target] (a pane, or null for the empty board). An edge zone splits that pane and puts the Task on that side;
   * the centre swaps with the pane's Task if this one is already shown, otherwise replaces it.
   */
  drop(id: string, target: string | null, zone: Zone): void {
    this.addTab(id);
    this.setTree(this.dropped(id, target, zone));
    this.focusedId.set(id);
  }

  private dropped(id: string, target: string | null, zone: Zone): LayoutNode {
    const tree = this.tree();
    if (!tree || target === null || !leaves(tree).includes(target)) return leaf(id);
    if (id === target) return tree;
    const shown = leaves(tree).includes(id);
    if (zone === 'center') return shown ? swapLeaves(tree, id, target) : mapLeaf(tree, target, () => leaf(id));
    const first = zone === 'left' || zone === 'top';
    return mapLeaf(removeLeaf(tree, id) ?? tree, target, (there) => ({
      t: 'split',
      dir: zone === 'left' || zone === 'right' ? 'h' : 'v',
      ratio: 0.5,
      a: first ? leaf(id) : there,
      b: first ? there : leaf(id),
    }));
  }

  /** Takes a Task out of the panes; its tab stays and its agent keeps running. Returns true when no pane is left. */
  closePane(id: string): boolean {
    const tree = removeLeaf(this.tree(), id);
    this.setTree(tree);
    this.focusedId.set(leaves(tree)[0] ?? null);
    return tree === null;
  }

  /** Closes a tab, and the Task's pane with it; its agent keeps running. Returns true when that leaves nothing to show in its place. */
  closeTab(id: string): boolean {
    const tabs = this.openTabs();
    const at = tabs.indexOf(id);
    if (at < 0) return false;
    const hadFocus = this.focused() === id;
    const rest = tabs.filter((x) => x !== id);
    const tree = removeLeaf(this.tree(), id);
    this.preferences.setOpenTabs(rest);
    if (!hadFocus) {
      this.setTree(tree);
      return false;
    }
    // A tab of another Workspace is not drawn, so it cannot take the place.
    const left = rest.filter((x) => !this.isElsewhere(x));
    const before = tabs.slice(0, at).filter((x) => !this.isElsewhere(x)).length;
    const next = leaves(tree).find((x) => !this.isElsewhere(x)) ?? left[Math.min(before, left.length - 1)] ?? null;
    this.setTree(tree ?? (next === null ? null : leaf(next)));
    this.focusedId.set(next);
    return next === null;
  }

  /** Moves a tab to where the tab [before] is. A Task without a tab does not get one. */
  moveTab(id: string, before: string): void {
    const tabs = this.openTabs();
    if (id === before || !tabs.includes(id) || !tabs.includes(before)) return;
    const rest = tabs.filter((x) => x !== id);
    rest.splice(rest.indexOf(before), 0, id);
    this.preferences.setOpenTabs(rest);
  }

  /** Moves a tab one place to the left (-1) or to the right (1), if there is a place. */
  shiftTab(id: string, by: -1 | 1): void {
    const tabs = [...this.openTabs()];
    const at = tabs.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= tabs.length) return;
    [tabs[at], tabs[to]] = [tabs[to], tabs[at]];
    this.preferences.setOpenTabs(tabs);
  }

  /** Sets how a split shares its space. [path] is the way to it from the root: see setRatioAt. */
  setRatio(path: string, ratio: number): void {
    const tree = this.tree();
    if (tree) this.setTree(setRatioAt(tree, path, ratio));
  }

  toggleSidePanel(): void {
    this.sidePanelShown.update((shown) => !shown);
  }

  requestSideTab(taskId: string, tab: SideTab): void {
    this.wantedSideTab.set({ taskId, tab });
  }

  sideTabDone(): void {
    this.wantedSideTab.set(null);
  }

  private isElsewhere(id: string): boolean {
    const task = this.app.state()?.tasks.find((t) => t.id === id);
    return !!task && !this.app.tasks().includes(task);
  }

  private addTab(id: string): void {
    const tabs = this.openTabs();
    if (!tabs.includes(id)) this.preferences.setOpenTabs([...tabs, id]);
  }

  private setTree(tree: LayoutNode | null): void {
    if (tree !== this.tree()) this.preferences.setPaneTree(tree);
  }
}
