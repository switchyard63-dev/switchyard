import { Component, input, output, signal } from '@angular/core';
import { DialogShell } from './dialog-shell';

/** One picture, as large as the window allows. */
@Component({
  selector: 'sy-image-preview',
  imports: [DialogShell],
  template: `<sy-dialog-shell #shell heading="Image preview" look="zoomv" (closed)="closed.emit()">
    <img [src]="url()" alt="" (error)="bad.set(true)" (load)="bad.set(false)" />
    @if (bad()) {
      <div class="zbad" role="alert">This image could not be shown.</div>
    }
    <button class="zclose" title="Close (Esc)" aria-label="Close" (click)="shell.close()">✕</button>
  </sy-dialog-shell>`,
})
export class ImagePreview {
  readonly url = input.required<string>();
  readonly closed = output<void>();
  protected readonly bad = signal(false);
}
