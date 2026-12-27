import { Component, inject, model } from '@angular/core';
import { DEFAULT_PANEL_WIDTH, Preferences } from '../../core/state/preferences';

const NARROWEST = 300;
const WIDEST = 1000;
/** What the window keeps for the rest of the page. */
const LEFT_FOR_PAGE = 420;

/** The left edge of the side panel, which resizes it. The width is saved when the drag ends, not on every movement. */
@Component({
  selector: 'sy-panel-grip',
  template: '',
  host: {
    title: 'Drag to resize the panel. Double-click to reset.',
    '(pointerdown)': 'grab($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'letGo()',
    '(pointercancel)': 'letGo()',
    '(dblclick)': 'reset()',
  },
  styles: `
    :host {
      position: absolute;
      left: -3px;
      top: 0;
      bottom: 0;
      width: 7px;
      cursor: col-resize;
      z-index: 5;
      touch-action: none;
    }
    :host(:hover),
    :host(:active) {
      background: var(--blue2);
      opacity: 0.45;
    }
  `,
})
export class PanelGrip {
  readonly width = model.required<number>();
  private readonly preferences = inject(Preferences);
  private from: { x: number; width: number } | null = null;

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

  protected reset(): void {
    this.set(DEFAULT_PANEL_WIDTH);
    this.preferences.setPanelWidth(this.width());
  }

  private set(width: number): void {
    const widest = Math.max(320, Math.min(WIDEST, window.innerWidth - LEFT_FOR_PAGE));
    this.width.set(Math.round(Math.max(NARROWEST, Math.min(widest, width))));
  }
}
