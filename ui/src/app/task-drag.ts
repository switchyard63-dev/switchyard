import { DOCUMENT, DestroyRef, Directive, ElementRef, Service, inject, input, signal } from '@angular/core';
import { LayoutStore } from './core/state/layout-store';
import { Navigation } from './core/state/navigation';
import { Zone, zoneAt } from './layouts';

/** Where a Task would land: a pane, or null for the empty board. */
export interface DropHint {
  leaf: string | null;
  zone: Zone;
}

/** The drag going on, for the parts of the screen that draw it. Only DraggableTask changes it. */
@Service()
export class TaskDrag {
  private readonly task = signal<string | null>(null);
  /** The Task being dragged. */
  readonly taskId = this.task.asReadonly();
  private readonly at = signal({ x: 0, y: 0 });
  readonly pointer = this.at.asReadonly();
  private readonly landing = signal<DropHint | null>(null, {
    equal: (a, b) => a?.leaf === b?.leaf && a?.zone === b?.zone,
  });
  readonly dropHint = this.landing.asReadonly();
  private readonly tab = signal<string | null>(null);
  /** The Task whose tab is under the pointer. */
  readonly overTab = this.tab.asReadonly();

  move(taskId: string, pointer: { x: number; y: number }, dropHint: DropHint | null, overTab: string | null): void {
    this.task.set(taskId);
    this.at.set(pointer);
    this.landing.set(dropHint);
    this.tab.set(overTab);
  }

  end(): void {
    this.task.set(null);
    this.landing.set(null);
    this.tab.set(null);
  }
}

/** How far the pointer moves, in pixels, before a press becomes a drag. */
const DRAG_FROM = 6;
/** The click that follows a drag comes within this many milliseconds. */
const CLICK_AFTER_DRAG = 150;
const DRAGGING = 'dragging-any';

/** Lets a Task be dragged by this element to a pane or to another place among the tabs. Uses the pointer, because HTML5 drag and drop is unreliable inside the embedded browser. */
@Directive({ selector: '[syDraggableTask]', host: { '(pointerdown)': 'press($event)' } })
export class DraggableTask {
  readonly taskId = input.required<string>({ alias: 'syDraggableTask' });

  private readonly drag = inject(TaskDrag);
  private readonly layout = inject(LayoutStore);
  private readonly navigation = inject(Navigation);
  private readonly document = inject(DOCUMENT);
  /** Aborting it takes every listener of this press off the window. */
  private pressed: AbortController | null = null;
  private active = false;
  private endedAt = -Infinity;

  constructor() {
    // While capturing, so that it comes before the click handlers of this element and of the buttons in it.
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.addEventListener(
      'click',
      (e) => {
        if (Date.now() - this.endedAt < CLICK_AFTER_DRAG) e.stopPropagation();
      },
      true,
    );
    inject(DestroyRef).onDestroy(() => this.end());
  }

  protected press(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.end();
    const id = this.taskId();
    const from = { x: e.clientX, y: e.clientY };
    this.pressed = new AbortController();
    const listen = { capture: true, signal: this.pressed.signal };
    window.addEventListener('pointermove', (m) => this.move(m, id, from), listen);
    window.addEventListener('pointerup', () => this.release(id), listen);
    window.addEventListener('pointercancel', () => this.end(), listen);
  }

  private move(e: PointerEvent, id: string, from: { x: number; y: number }): void {
    const to = { x: e.clientX, y: e.clientY };
    if (!this.active) {
      if (Math.hypot(to.x - from.x, to.y - from.y) < DRAG_FROM) return;
      this.active = true;
      this.document.body.classList.add(DRAGGING);
    }
    const under = this.document.elementFromPoint(to.x, to.y);
    const tab = under?.closest<HTMLElement>('[data-tab]')?.dataset['tab'] ?? null;
    this.drag.move(id, to, this.landing(under, to, id, tab !== null), tab);
  }

  private landing(under: Element | null, at: { x: number; y: number }, id: string, onTab: boolean): DropHint | null {
    const pane = under?.closest<HTMLElement>('[data-pane]');
    const leaf = pane?.dataset['pane'];
    if (pane && leaf !== undefined) {
      if (leaf === id) return null; // dropping a pane on itself does nothing
      const box = pane.getBoundingClientRect();
      const zone = zoneAt((at.x - box.left) / box.width, (at.y - box.top) / box.height, this.layout.canSplit(id));
      return { leaf, zone };
    }
    return !onTab && !this.layout.tree() && under?.closest('.body') ? { leaf: null, zone: 'center' } : null;
  }

  private release(id: string): void {
    const wasDrag = this.active;
    const hint = this.drag.dropHint(),
      tab = this.drag.overTab();
    this.end();
    if (!wasDrag) return;
    this.endedAt = Date.now();
    if (hint) this.navigation.dropTask(id, hint.leaf, hint.zone);
    else if (tab !== null) this.layout.moveTab(id, tab);
  }

  private end(): void {
    this.pressed?.abort();
    this.pressed = null;
    if (!this.active) return; // the drag on screen, if any, is another element's
    this.active = false;
    this.drag.end();
    this.document.body.classList.remove(DRAGGING);
  }
}
