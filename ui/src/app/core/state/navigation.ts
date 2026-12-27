import { Service, computed, inject, signal } from '@angular/core';
import { Zone } from '../models/layout-node';
import { GhostStore } from './ghost-store';
import { LayoutStore } from './layout-store';

export type Page = 'board' | 'task' | 'stats' | 'dash' | 'ghost' | 'reviews';

/** Which page is showing, and every action that can lead to another one. */
@Service()
export class Navigation {
  private readonly layout = inject(LayoutStore);
  private readonly ghosts = inject(GhostStore);

  private readonly current = signal<Page>('board');
  /** The last open Task can go by itself. There is then nothing to show but the board. */
  readonly page = computed<Page>(() => (this.current() === 'task' && !this.layout.tree() ? 'board' : this.current()));

  /** The Task on screen, the focused one if there are several. Null on any other page. */
  readonly task = computed(() => (this.page() === 'task' ? this.layout.focused() : null));

  goTo(page: Page): void {
    this.current.set(page);
  }

  /** For work that ends on the board but takes a while: the function it returns goes there, unless the person has gone elsewhere since. */
  boardFromHere(): () => void {
    const page = this.current();
    const task = this.layout.lastFocused();
    return () => {
      if (this.current() === page && this.layout.lastFocused() === task) this.goTo('board');
    };
  }

  openTask(id: string): void {
    this.layout.open(id);
    this.goTo('task');
  }

  /** Puts a Task in a pane: see LayoutStore.drop. */
  dropTask(id: string, target: string | null, zone: Zone): void {
    this.layout.drop(id, target, zone);
    this.goTo('task');
  }

  closePane(id: string): void {
    if (this.layout.closePane(id)) this.goTo('board');
  }

  closeTab(id: string): void {
    if (this.layout.closeTab(id)) this.goTo('board');
  }

  async newGhost(): Promise<void> {
    if (await this.ghosts.create()) this.goTo('ghost');
  }

  openGhost(id: string): void {
    this.ghosts.open(id);
    this.goTo('ghost');
  }

  async closeGhost(id: string): Promise<void> {
    if (await this.ghosts.close(id)) this.goTo('board');
  }
}
