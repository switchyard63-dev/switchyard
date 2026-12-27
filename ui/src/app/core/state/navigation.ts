import { Service, inject, signal } from '@angular/core';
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
  readonly page = this.current.asReadonly();

  goTo(page: Page): void {
    this.current.set(page);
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
