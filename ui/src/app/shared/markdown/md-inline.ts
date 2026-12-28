import { Component, input } from '@angular/core';
import { Inline } from './md';

/** Text with its code, emphasis and links. Links share one bundled icon: fetching a site's own would tell others which hosts a chat mentions. */
@Component({
  selector: 'sy-md-inline',
  templateUrl: './md-inline.html',
  styleUrl: './md-inline.css',
})
export class MdInline {
  readonly parts = input.required<readonly Inline[]>();
}
