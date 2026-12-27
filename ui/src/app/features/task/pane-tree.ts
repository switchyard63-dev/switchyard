import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { LayoutStore } from '../../core/state/layout-store';
import { Navigation } from '../../core/state/navigation';
import { AppStore } from '../../core/state/app-store';
import { DraggableTask } from '../../core/state/draggable-task';
import { TaskDrag } from '../../core/state/task-drag';
import { TaskView } from './task-view';
import { LayoutNode, previewStyle } from '../../core/models/layout-node';

/** One node of the tiling tree: a task pane, or a split of two nodes with a draggable divider. */
@Component({
  selector: 'sy-node',
  imports: [DraggableTask, TaskView],
  host: { style: 'display:flex;flex:1;min-width:0;min-height:0' },
  template: ` @if (leafId(); as id) {
      <div
        class="pane"
        [attr.data-pane]="id"
        [class.focus]="multi() && layout.focused() === id"
        (mousedown)="layout.focus(id)"
      >
        @if (multi()) {
          <div
            class="phead"
            title="Drag to move this task. Drop on an edge of another pane to split it."
            [syDraggableTask]="id"
          >
            <span class="grip">⋮⋮</span><span class="pt">{{ task()?.ticket }}</span
            ><span class="sp"></span>
            <button
              class="ghost"
              (pointerdown)="$event.stopPropagation()"
              title="Remove this task from the pane (it keeps running)"
              [attr.aria-label]="'Remove ' + (task()?.ticket ?? 'this task') + ' from the pane'"
              (click)="navigation.closePane(id)"
            >
              ×
            </button>
          </div>
        }
        @if (task(); as t) {
          <sy-task [task]="t" [compact]="multi()" />
        }
        @if (hint(); as z) {
          <div class="snapprev" [style]="style(z)"></div>
        }
      </div>
    } @else if (split(); as s) {
      <div class="tsplit" [class.col]="s.dir === 'v'" #host>
        <div class="tchild" [style.flex]="ratio() + ' 1 0px'">
          <sy-node [node]="s.a" [path]="path() + 'a'" [multi]="multi()" />
        </div>
        <div
          class="tdiv"
          [class.col]="s.dir === 'v'"
          (pointerdown)="down($event)"
          (pointermove)="move($event, s.dir, host)"
          (pointerup)="up()"
          (pointercancel)="up()"
        ></div>
        <div class="tchild" [style.flex]="1 - ratio() + ' 1 0px'">
          <sy-node [node]="s.b" [path]="path() + 'b'" [multi]="multi()" />
        </div>
      </div>
    }`,
})
export class PaneTree {
  private readonly app = inject(AppStore);
  protected readonly layout = inject(LayoutStore);
  protected readonly navigation = inject(Navigation);
  private readonly drag = inject(TaskDrag);
  readonly node = input.required<LayoutNode>();
  readonly path = input('');
  readonly multi = input(false);

  readonly leafId = computed(() => {
    const n = this.node();
    return n.t === 'leaf' ? n.id : null;
  });
  readonly split = computed(() => {
    const n = this.node();
    return n.t === 'split' ? n : null;
  });
  readonly task = computed(() => this.app.tasks().find((t) => t.id === this.leafId()) ?? null);
  readonly hint = computed(() => {
    const h = this.drag.dropHint();
    return h && h.leaf === this.leafId() ? h.zone : null;
  });
  style = previewStyle;

  /** The divider being dragged, and where it has got to. Saved when the drag ends, not on every movement. */
  private readonly resize = signal<{ ratio: number | null } | null>(null);
  protected readonly ratio = computed(() => this.resize()?.ratio ?? this.split()?.ratio ?? 0.5);

  constructor() {
    // One side can close while the divider is held. This component then shows the other side, and may be a split again later.
    effect(() => {
      if (!this.split()) this.resize.set(null);
    });
  }

  down(e: PointerEvent) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId); // the browser lets go by itself when the button is released
    this.resize.set({ ratio: null });
  }
  move(e: PointerEvent, dir: 'h' | 'v', host: HTMLElement) {
    if (!this.resize()) return;
    const b = host.getBoundingClientRect();
    const r = dir === 'h' ? (e.clientX - b.left) / b.width : (e.clientY - b.top) / b.height;
    this.resize.set({ ratio: Math.min(0.85, Math.max(0.15, r)) });
  }
  up() {
    const ratio = this.resize()?.ratio;
    this.resize.set(null);
    if (ratio !== undefined && ratio !== null) this.layout.setRatio(this.path(), ratio);
  }
}
