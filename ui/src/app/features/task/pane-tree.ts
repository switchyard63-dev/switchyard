import { Component, OnChanges, computed, inject, input, signal } from '@angular/core';
import { LayoutStore } from '../../core/state/layout-store';
import { Navigation } from '../../core/state/navigation';
import { AppStore } from '../../core/state/app-store';
import { DraggableTask } from '../../core/state/draggable-task';
import { TaskDrag } from '../../core/state/task-drag';
import { Separator } from '../../shared/ui/separator';
import { PaneCommands } from './pane-commands';
import { PaneMenu } from './pane-menu';
import { TaskView } from './task-view';
import { LayoutNode, leaves, previewStyle } from '../../core/models/layout-node';
import { DropPreview } from '../../shared/ui/drop-preview';

/** The smallest and largest share of a split that its first side can have, in percent, so that both sides stay usable. */
const LEAST = 15;
const MOST = 85;

/** One node of the tiling tree: a task pane, or a split of two nodes with a draggable divider between them. */
@Component({
  selector: 'sy-node',
  imports: [DraggableTask, DropPreview, PaneMenu, Separator, TaskView],
  template: ` @if (leafId(); as id) {
      <div
        class="pane"
        [attr.data-pane]="id"
        [class.focus]="multi() && layout.focused() === id"
        (mousedown)="navigation.focusPane(id)"
      >
        @if (multi()) {
          <div
            class="phead"
            title="Drag to move this task. Drop on an edge of another pane to split it."
            [syDraggableTask]="id"
          >
            <span class="grip">⋮⋮</span><span class="pt">{{ task()?.ticket }}</span
            ><span class="sp"></span>
            @if (task(); as t) {
              <sy-pane-menu [task]="t" />
            }
            <button
              class="ghost"
              (pointerdown)="$event.stopPropagation()"
              title="Remove this task from the pane (it keeps running)"
              [attr.aria-label]="'Remove ' + (task()?.ticket ?? 'this task') + ' from the pane'"
              (click)="commands.close(id)"
            >
              ×
            </button>
          </div>
        }
        @if (task(); as t) {
          <sy-task [task]="t" [compact]="multi()" />
        }
        @if (hint(); as z) {
          <sy-drop-preview [style]="style(z)" />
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
          [sySeparator]="percent()"
          [min]="least"
          [max]="most"
          [step]="5"
          unit="%"
          [line]="s.dir === 'h' ? 'vertical' : 'horizontal'"
          [attr.aria-label]="dividerLabel()"
          (moved)="layout.setRatio(path(), $event / 100)"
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
  styleUrl: './pane-tree.css',
})
export class PaneTree implements OnChanges {
  private readonly app = inject(AppStore);
  protected readonly layout = inject(LayoutStore);
  protected readonly navigation = inject(Navigation);
  protected readonly commands = inject(PaneCommands);
  private readonly drag = inject(TaskDrag);
  readonly node = input.required<LayoutNode>();
  readonly path = input('');
  readonly multi = input(false);

  protected readonly leafId = computed(() => {
    const n = this.node();
    return n.t === 'leaf' ? n.id : null;
  });
  protected readonly split = computed(() => {
    const n = this.node();
    return n.t === 'split' ? n : null;
  });
  protected readonly task = computed(() => this.app.tasks().find((t) => t.id === this.leafId()) ?? null);
  protected readonly hint = computed(() => {
    const h = this.drag.dropHint();
    return h && h.leaf === this.leafId() ? h.zone : null;
  });
  protected readonly style = previewStyle;

  /** The divider being dragged, and where it has got to. Saved when the drag ends, not on every movement. */
  private readonly resize = signal<{ ratio: number | null } | null>(null);
  protected readonly ratio = computed(() => this.resize()?.ratio ?? this.split()?.ratio ?? 0.5);
  protected readonly percent = computed(() => Math.round(this.ratio() * 100));
  protected readonly least = LEAST;
  protected readonly most = MOST;
  protected readonly dividerLabel = computed(() => {
    const s = this.split();
    return s && `Divider between ${this.tickets(s.a)} and ${this.tickets(s.b)}`;
  });

  /** One side can close while the divider is held. This component then shows the other side, and may be a split again later. */
  ngOnChanges(): void {
    if (!this.split()) this.resize.set(null);
  }

  protected down(e: PointerEvent) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId); // the browser lets go by itself when the button is released
    this.resize.set({ ratio: null });
  }
  protected move(e: PointerEvent, dir: 'h' | 'v', host: HTMLElement) {
    if (!this.resize()) return;
    const b = host.getBoundingClientRect();
    const r = dir === 'h' ? (e.clientX - b.left) / b.width : (e.clientY - b.top) / b.height;
    this.resize.set({ ratio: Math.min(MOST / 100, Math.max(LEAST / 100, r)) });
  }
  protected up() {
    const ratio = this.resize()?.ratio;
    this.resize.set(null);
    if (ratio !== undefined && ratio !== null) this.layout.setRatio(this.path(), ratio);
  }

  private tickets(node: LayoutNode): string {
    const tasks = this.app.tasks();
    return leaves(node)
      .map((id) => tasks.find((t) => t.id === id)?.ticket ?? 'a task')
      .join(', ');
  }
}
