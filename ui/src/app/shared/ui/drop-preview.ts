import { Component } from '@angular/core';

/** Where a dragged Task would land. The owner says how much of the space around it that is. */
@Component({
  selector: 'sy-drop-preview',
  host: { class: 'snapprev' },
  templateUrl: './drop-preview.html',
  styleUrl: './drop-preview.css',
})
export class DropPreview {}
