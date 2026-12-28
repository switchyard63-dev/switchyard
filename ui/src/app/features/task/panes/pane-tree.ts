import { Component, OnChanges, computed, inject, input, signal } from '@angular/core';
import { LayoutStore } from '../../../core/state/layout/layout-store';
import { Navigation } from '../../../core/state/layout/navigation';
import { AppStore } from '../../../core/state/app-store';
import { DraggableTask } from '../../../core/state/tasks/draggable-task';
import { TaskDrag } from '../../../core/state/tasks/task-drag';
import { Separator } from '../../../shared/ui/separator';
import { PaneCommands } from './pane-commands';
import { PaneMenu } from './pane-menu';
import { TaskView } from '../task-view';
import { LayoutNode, leaves, previewStyle } from '../../../core/models/layout-node';
import { DropPreview } from '../../../shared/ui/drop-preview';

/** The smallest and largest share of a split that its first side can have, in percent, so that both sides stay usable. */
const LEAST = 15;
const MOST = 85;

/** One node of the tiling tree: a task pane, or a split of two nodes with a draggable divider between them. */
@Component({
  selector: 'sy-node',
  imports: [DraggableTask, DropPreview, PaneMenu, Separator, TaskView],
  templateUrl: './pane-tree.html',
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
