import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  input,
  output,
  viewChild,
} from '@angular/core';

let shells = 0;

/**
 * A modal box on the native dialog element, named by its heading. It opens as soon as it is rendered.
 * The browser keeps focus inside, closes it on Escape, and returns focus to the opener, but only when it is closed with close() before it is removed.
 * Focus starts on the element marked `autofocus`, otherwise on the first control.
 */
@Component({
  selector: 'sy-dialog-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<dialog #box class="dlg" [attr.aria-labelledby]="headingId" (close)="closed.emit()">
    <h2 [id]="headingId">{{ heading() }}</h2>
    <ng-content />
  </dialog>`,
})
export class DialogShell {
  readonly heading = input.required<string>();
  /** Closed in any way, so the owner can stop rendering it. */
  readonly closed = output<void>();
  protected readonly headingId = 'dialog-heading-' + ++shells;
  private readonly box = viewChild.required<ElementRef<HTMLDialogElement>>('box');

  constructor() {
    afterNextRender(() => this.box().nativeElement.showModal());
  }

  close(): void {
    this.box().nativeElement.close();
  }
}
