import { Service, signal } from '@angular/core';
import { Zone } from '../../models/layout-node';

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
    equal: (previous, next) => previous?.leaf === next?.leaf && previous?.zone === next?.zone,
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
