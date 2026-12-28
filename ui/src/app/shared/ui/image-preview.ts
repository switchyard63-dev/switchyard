import { Component, input, output, signal } from '@angular/core';
import { DialogShell } from './dialog/dialog-shell';

/** One picture, as large as the window allows. */
@Component({
  selector: 'sy-image-preview',
  imports: [DialogShell],
  templateUrl: './image-preview.html',
  styleUrl: './image-preview.css',
})
export class ImagePreview {
  readonly url = input.required<string>();
  readonly closed = output<void>();
  protected readonly bad = signal(false);
}
