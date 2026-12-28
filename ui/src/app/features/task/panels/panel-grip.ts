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
  templateUrl: './panel-grip.html',
  styleUrl: './panel-grip.css',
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

  protected grab(event: PointerEvent): void {
    (event.target as HTMLElement).setPointerCapture(event.pointerId); // the browser lets go by itself when the button is released
    this.from = { x: event.clientX, width: this.width() };
    event.preventDefault();
  }

  protected move(event: PointerEvent): void {
    if (this.from) this.set(this.from.width + this.from.x - event.clientX);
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
