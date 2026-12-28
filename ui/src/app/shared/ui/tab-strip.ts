import { Directive, ElementRef, inject } from '@angular/core';

/**
 * Arrow keys, Home and End for a row of tabs that also holds other buttons, such as a close button beside each tab.
 *
 * Angular Aria's tab list cannot do this: it owns everything inside it, and a tab list may own only tabs. So here the row is a plain element
 * with an empty `role="tablist"` in it, which names its tabs with `aria-owns`. For a row of nothing but tabs, use `ngTabList`.
 *
 * Moving focus does not open a tab: opening a Task changes the whole page, so that takes Enter or Space.
 */
@Directive({ selector: '[syTabStrip]', host: { '(keydown)': 'move($event)' } })
export class TabStrip {
  private readonly row = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected move(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const tabs = [...this.row.querySelectorAll<HTMLElement>('[role=tab]')];
    const at = tabs.findIndex((tab) => tab === event.target);
    if (at < 0) return;
    const to = {
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      ArrowRight: (at + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    tabs[to]?.focus();
  }
}
