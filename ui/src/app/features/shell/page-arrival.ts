import { Directive, ElementRef, Injector, afterNextRender, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { LayoutStore } from '../../core/state/layout/layout-store';
import { Navigation, Page } from '../../core/state/layout/navigation';

const NAMES: Record<Exclude<Page, 'task' | 'ghost'>, string> = {
  board: 'Board',
  stats: 'Project stats',
  dash: 'Dashboard',
  reviews: 'Reviews',
};

/**
 * Tells a person that another page has opened, on the element that holds the pages. A browser does this for a new document, but not here:
 * the title names the page, and focus moves to its heading, so a screen reader reads that and Tab goes on from there.
 */
@Directive({ selector: '[syPageArrival]' })
export class PageArrival {
  private readonly navigation = inject(Navigation);
  private readonly layout = inject(LayoutStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly name = computed(() => {
    const page = this.navigation.page();
    if (page === 'ghost') return this.navigation.ghost()?.title ?? 'Ghost chat';
    if (page !== 'task') return NAMES[page];
    const task = this.layout.focusedTask();
    return task ? `${task.ticket} ${task.title}`.trim() : 'Task';
  });

  constructor() {
    const title = inject(Title);
    // The document is not drawn by Angular, so its title has to be set by hand.
    effect(() => title.setTitle(`${this.name()} · Switchyard`));

    const router = inject(Router);
    let from = router.lastSuccessfulNavigation() ? this.navigation.page() : null;
    router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (!(event instanceof NavigationEnd)) return;
      const to = this.navigation.page();
      const first = from === null;
      const samePage = from === to;
      from = to;
      if (first) return; // the app has just started, and a browser starts at the top by itself
      if (!router.lastSuccessfulNavigation()?.extras.replaceUrl) return this.focusHeading();
      // What was on screen has closed, or only the pane in use has changed. Whoever closed it says where focus goes, unless nobody did.
      if (!samePage) this.focusHeading(() => document.activeElement === document.body);
    });
  }

  private focusHeading(wanted = () => true): void {
    afterNextRender(
      () => {
        const page = this.host.nativeElement;
        const panes = [...page.querySelectorAll<HTMLElement>('[data-pane]')];
        const pane = panes.find((pane) => pane.dataset['pane'] === this.navigation.task());
        if (wanted()) (pane ?? page).querySelector<HTMLElement>('h1')?.focus();
      },
      { injector: this.injector },
    );
  }
}
