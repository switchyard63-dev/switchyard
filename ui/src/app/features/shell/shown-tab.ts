import { Signal, computed, inject } from '@angular/core';
import { LayoutStore } from '../../core/state/layout/layout-store';
import { Navigation } from '../../core/state/layout/navigation';

/** Element ids of the tabs, which the page below them names itself by. */
export const BOARD_TAB = 'tab-board';
export const taskTab = (taskId: string) => 'tab-' + taskId;

/** The id of the tab whose page is showing. Pages opened from the rail, and ghost chats, have no tab. Call it where inject() works. */
export function shownTab(): Signal<string | null> {
  const navigation = inject(Navigation);
  const layout = inject(LayoutStore);
  return computed(() => {
    if (navigation.page() === 'board') return BOARD_TAB;
    const id = navigation.task();
    return id !== null && layout.openTabs().includes(id) ? taskTab(id) : null;
  });
}
