import { DestroyRef, Service, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { Zone, leaves } from '../../models/layout-node';
import { AppStore } from '../app-store';
import { GhostStore } from '../ghost-store';
import { LayoutStore } from './layout-store';

export type Page = 'board' | 'task' | 'stats' | 'dash' | 'ghost' | 'reviews';

/** The first part of each page's address. A Task and a ghost chat have their ID after it. */
const PATHS: Record<Page, string> = {
  board: 'board',
  task: 'tasks',
  stats: 'stats',
  dash: 'dashboard',
  ghost: 'ghosts',
  reviews: 'reviews',
};
const pageAt = (path: string | undefined) =>
  (Object.keys(PATHS) as Page[]).find((page) => PATHS[page] === path) ?? 'board';

/** Marks a change of address that nobody asked for: what was on screen went by itself. */
const BY_ITSELF = 'by itself';

/**
 * Which page is showing, and every action that can lead to another one. The address says which page and which Task or ghost chat;
 * LayoutStore holds the panes around that Task, which do not fit in an address. An action here changes both.
 */
@Service()
export class Navigation {
  private readonly router = inject(Router);
  private readonly app = inject(AppStore);
  private readonly layout = inject(LayoutStore);
  private readonly ghosts = inject(GhostStore);

  /** The parts of the address showing. While the app starts it is the one on its way, so the board is not named by mistake. */
  private readonly address = computed(() => {
    const navigation = this.router.lastSuccessfulNavigation() ?? this.router.currentNavigation();
    const url = navigation?.finalUrl ?? navigation?.extractedUrl;
    return url?.root.children['primary']?.segments.map((segment) => segment.path) ?? [];
  });
  readonly page = computed(() => pageAt(this.address()[0]));
  private readonly id = computed(() => this.address()[1] ?? null);

  /** The Task on screen, the focused one if there are several. Null on any other page. */
  readonly task = computed(() => (this.page() === 'task' ? this.layout.focused() : null));
  /** The ghost chat on screen. Null on any other page. */
  readonly ghost = computed(() => {
    const ghost = this.page() === 'ghost' && this.ghosts.ghosts().find((ghost) => ghost.id === this.id());
    return ghost ? this.ghosts.chatOf(ghost) : null;
  });

  /** How often the person has gone somewhere. */
  private moves = 0;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart && this.router.currentNavigation()?.extras.info !== BY_ITSELF) this.moves++;
      if (event instanceof NavigationEnd) this.arrive();
    });
    inject(DestroyRef).onDestroy(
      // On the way elsewhere it is looked at on arrival.
      this.app.onReceive(() => this.router.currentNavigation() || this.leaveWhatIsGone()),
    );
  }

  /** Back and a reload change the address alone, and the panes have to show the Task it names. */
  private arrive(): void {
    const id = this.id();
    if (this.page() === 'task' && id !== null && id !== this.layout.focused()) this.layout.open(id);
    this.leaveWhatIsGone();
  }

  /** The Task or ghost chat on screen can go by a pushed state, which is no action of the person. */
  private leaveWhatIsGone(): void {
    if (!this.app.state()) return;
    const page = this.page();
    const taskGone = page === 'task' && !this.app.tasks().some((task) => task.id === this.id());
    if (!taskGone && !(page === 'ghost' && !this.ghost())) return;
    const next = taskGone ? this.layout.focusedTask() : null;
    const to = next ? [PATHS.task, next.id] : [PATHS.board];
    void this.router.navigate(['/', ...to], { replaceUrl: true, info: BY_ITSELF }); // its errors are shown
  }

  goTo(page: Exclude<Page, 'task' | 'ghost'>): void {
    this.show([PATHS[page]]);
  }

  /** For work that ends on the board but takes a while: the function it returns goes there, unless the person has gone elsewhere since. */
  boardFromHere(): () => void {
    const moves = this.moves;
    return () => {
      if (this.moves === moves) this.goTo('board');
    };
  }

  openTask(id: string): void {
    this.layout.open(id);
    this.showFocused();
  }

  /** Puts a Task in a pane: see LayoutStore.drop. */
  dropTask(id: string, target: string | null, zone: Zone): void {
    this.layout.drop(id, target, zone);
    this.showFocused();
  }

  /** Makes a pane the one in use. */
  focusPane(id: string): void {
    if (id === this.layout.focused()) return;
    this.layout.focus(id);
    this.showFocused();
  }

  closePane(id: string): void {
    this.afterClosing(this.layout.closePane(id));
  }

  closeTab(id: string): void {
    this.afterClosing(this.layout.closeTab(id));
  }

  async newGhost(): Promise<void> {
    const id = await this.ghosts.create();
    if (id !== null) this.openGhost(id);
  }

  openGhost(id: string): void {
    this.show([PATHS.ghost, id]);
  }

  async closeGhost(id: string): Promise<void> {
    await this.ghosts.close(id);
    if (this.page() === 'ghost' && this.id() === id) this.show([PATHS.board], true);
  }

  /** Going to another pane is no new page, so Back passes it by. */
  private showFocused(): void {
    const id = this.layout.focused();
    const from = this.id();
    const stillShown = this.page() === 'task' && from !== null && leaves(this.layout.tree()).includes(from);
    if (id !== null) this.show([PATHS.task, id], stillShown);
  }

  /** What was closed gives up its place in the history too, or Back would open it again. */
  private afterClosing(nothingLeft: boolean): void {
    const wasShowing = this.page() === 'task';
    const next = this.layout.focused();
    if (nothingLeft) this.show([PATHS.board], wasShowing);
    else if (wasShowing && next !== null) this.show([PATHS.task, next], true);
  }

  private show(address: string[], replaceUrl = false): void {
    void this.router.navigate(['/', ...address], { replaceUrl }); // its errors are shown: see app.config.ts
  }
}
