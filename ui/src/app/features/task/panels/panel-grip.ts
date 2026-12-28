import { Component, computed, inject, model, signal } from '@angular/core';
import { DEFAULT_PANEL_WIDTH, Preferences } from '../../../core/state/preferences';
import { Separator } from '../../../shared/ui/separator';

const NARROWEST = 300;
const WIDEST = 1000;
/** What the window keeps for the rest of the page. */
const LEFT_FOR_PAGE = 420;

/** The left edge of the side panel, which resizes it. The width is saved when the drag ends, not on every movement. */
@Component({
  selector: 'sy-panel-grip',
  imports: [Separator],
  host: { '(window:resize)': 'widest.set(widestNow())' },
  template: `<div
    title="Drag to resize the panel. Double-click to reset."
    aria-label="Side panel width"
    [sySeparator]="width()"
    [min]="narrowest"
    [max]="most()"
    [step]="20"
    [sizesNext]="true"
    unit=" pixels"
    (moved)="save($event)"
    (pointerdown)="grab($event)"
    (pointermove)="move($event)"
    (pointerup)="letGo()"
    (pointercancel)="letGo()"
    (dblclick)="save(normal)"
  ></div>`,
  styles: `
    div {
      position: absolute;
      left: -3px;
      top: 0;
      bottom: 0;
      width: 7px;
      cursor: col-resize;
      z-index: 5;
      touch-action: none;
      --focus-offset: -2px;
    }
    div:hover,
    div:active {
      background: var(--highlight);
      opacity: 0.45;
    }
  `,
})
export class PanelGrip {
  readonly width = model.required<number>();
  private readonly preferences = inject(Preferences);
  private from: { x: number; width: number } | null = null;

  protected readonly narrowest = NARROWEST;
  protected readonly normal = DEFAULT_PANEL_WIDTH;
  protected readonly widest = signal(this.widestNow());
  /** A width saved in a larger window can be over what this one allows, and the value may not be above its own maximum. */
  protected readonly most = computed(() => Math.max(this.widest(), this.width()));

  protected grab(e: PointerEvent): void {
    (e.target as HTMLElement).setPointerCapture(e.pointerId); // the browser lets go by itself when the button is released
    this.from = { x: e.clientX, width: this.width() };
    e.preventDefault();
  }

  protected move(e: PointerEvent): void {
    if (this.from) this.set(this.from.width + this.from.x - e.clientX);
  }

  protected letGo(): void {
    if (this.from) this.preferences.setPanelWidth(this.width());
    this.from = null;
  }

  protected save(width: number): void {
    this.set(width);
    this.preferences.setPanelWidth(this.width());
  }

  private set(width: number): void {
    this.width.set(Math.round(Math.max(NARROWEST, Math.min(this.widest(), width))));
  }

  protected widestNow(): number {
    return Math.max(320, Math.min(WIDEST, window.innerWidth - LEFT_FOR_PAGE));
  }
}
