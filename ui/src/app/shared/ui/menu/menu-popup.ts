import { DOCUMENT, Directive, ElementRef, effect, inject, input } from '@angular/core';

/** The gap between a menu and the edge of the window, in pixels. */
const MARGIN = 8;

/** Shows a menu above everything else, beside what opened it. As a popover it is not cut off by the pane or the row it is written in. */
@Directive({ selector: '[syMenuPopup]', host: { popover: 'manual' } })
export class MenuPopup {
  readonly open = input.required<boolean>({ alias: 'syMenuPopup' });
  readonly anchor = input.required<HTMLElement | undefined>();
  readonly side = input<'below' | 'beside'>('below');

  private readonly box = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly window = inject(DOCUMENT).defaultView;

  constructor() {
    let shown = false;
    // Not after the render: the menu gives focus to its first item then, and something hidden cannot take it.
    effect(() => {
      if (this.open() === shown) return;
      shown = this.open();
      if (!shown) return this.box.hidePopover();
      this.box.showPopover();
      this.place();
    });
  }

  private place(): void {
    const at = this.anchor()?.getBoundingClientRect();
    if (!at) return;
    const { offsetWidth: width, offsetHeight: height } = this.box;
    const { innerWidth, innerHeight } = this.window ?? { innerWidth: 0, innerHeight: 0 };
    const below = this.side() === 'below';
    // These buttons sit at the right of what they belong to, so there is more room on their left.
    const wanted = below ? at.right - width : at.left - width;
    const otherSide = below ? at.left : at.right;
    const left = wanted >= MARGIN ? wanted : otherSide;
    const top = below ? at.bottom + 4 : at.top - 5;
    this.box.style.left = Math.max(MARGIN, Math.min(left, innerWidth - width - MARGIN)) + 'px';
    this.box.style.top = Math.max(MARGIN, Math.min(top, innerHeight - height - MARGIN)) + 'px';
  }
}
