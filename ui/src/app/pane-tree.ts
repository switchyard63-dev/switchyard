import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Store } from './store';
import { TaskView } from './task-view';
import { TreeNode, Zone, previewStyle } from './layouts';

/** One node of the tiling tree: a task pane, or a split of two nodes with a draggable divider. */
@Component({
  selector: 'sy-node',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TaskView],
  host: { style: 'display:flex;flex:1;min-width:0;min-height:0' },
  template: ` @if (leafId(); as id) {
      <div
        class="pane"
        [attr.data-pane]="id"
        [class.focus]="multi() && store.focus() === id"
        (mousedown)="store.focusPane(id)"
      >
        @if (multi()) {
          <div
            class="phead"
            title="Drag to move this task. Drop on an edge of another pane to split it."
            (pointerdown)="store.press($event, id)"
          >
            <span class="grip">⋮⋮</span><span class="pt">{{ task()?.ticket }}</span
            ><span class="sp"></span>
            <button
              class="ghost"
              (pointerdown)="$event.stopPropagation()"
              title="Remove this task from the pane (it keeps running)"
              (click)="store.closePane(id)"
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
        <div class="tchild" [style.flex]="s.ratio + ' 1 0'">
          <sy-node [node]="s.a" [path]="path() + 'a'" [multi]="multi()" />
        </div>
        <div
          class="tdiv"
          [class.col]="s.dir === 'v'"
          (pointerdown)="down($event)"
          (pointermove)="move($event, s.dir, host)"
          (pointerup)="up($event)"
        ></div>
        <div class="tchild" [style.flex]="1 - s.ratio + ' 1 0'">
          <sy-node [node]="s.b" [path]="path() + 'b'" [multi]="multi()" />
        </div>
      </div>
    }`,
})
export class PaneNode {
  readonly store = inject(Store);
  readonly node = input.required<TreeNode>();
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
  readonly task = computed(() => this.store.tasks().find((t) => t.id === this.leafId()) ?? null);
  readonly hint = computed<Zone | null>(() => {
    const h = this.store.dropHint();
    return h && h.leaf === this.leafId() ? h.zone : null;
  });
  style = previewStyle;

  down(e: PointerEvent) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  move(e: PointerEvent, dir: 'h' | 'v', host: HTMLElement) {
    if (!(e.target as HTMLElement).hasPointerCapture(e.pointerId)) return;
    const b = host.getBoundingClientRect();
    const r = dir === 'h' ? (e.clientX - b.left) / b.width : (e.clientY - b.top) / b.height;
    this.store.setRatio(this.path(), Math.min(0.85, Math.max(0.15, r)));
  }
  up(e: PointerEvent) {
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
  }
}
