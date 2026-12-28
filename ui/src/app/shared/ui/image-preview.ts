import { Component, input, output, signal } from '@angular/core';
import { DialogShell } from './dialog/dialog-shell';

/** One picture, as large as the window allows. */
@Component({
  selector: 'sy-image-preview',
  imports: [DialogShell],
  template: `<sy-dialog-shell #shell heading="Image preview" look="picture" (closed)="closed.emit()">
    <img [src]="url()" alt="" (error)="bad.set(true)" (load)="bad.set(false)" />
    @if (bad()) {
      <div class="zbad" role="alert">This image could not be shown.</div>
    }
    <button class="zclose" title="Close (Esc)" aria-label="Close" (click)="shell.close()">✕</button>
  </sy-dialog-shell>`,
  styles: `
    img {
      display: block;
      max-width: calc(100vw - 80px);
      max-height: calc(100vh - 80px);
      border-radius: 8px;
      box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6);
    }
    .zbad {
      font-size: 13px;
    }
    .zclose {
      position: fixed;
      top: 12px;
      right: 14px;
      width: 30px;
      height: 30px;
      justify-content: center;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.14);
      color: #fff;
      font-size: 14px;
      padding: 0;
      cursor: pointer;
    }
    .zclose:hover {
      background: rgba(255, 255, 255, 0.28);
    }
  `,
})
export class ImagePreview {
  readonly url = input.required<string>();
  readonly closed = output<void>();
  protected readonly bad = signal(false);
}
