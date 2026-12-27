import { Component, input } from '@angular/core';
import { Inline } from './md';

/** Text with its code, emphasis and links. Links share one bundled icon: fetching a site's own would tell others which hosts a chat mentions. */
@Component({
  selector: 'sy-md-inline',
  template: `
    @for (t of parts(); track $index) {
      @switch (t.k) {
        @case ('code') {
          <code>{{ t.v }}</code>
        }
        @case ('b') {
          <b>{{ t.v }}</b>
        }
        @case ('i') {
          <i>{{ t.v }}</i>
        }
        @case ('s') {
          <s>{{ t.v }}</s>
        }
        @case ('a') {
          <a class="md-a" [href]="t.href" [title]="t.href"
            ><svg class="md-ic" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
              <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></svg
            >{{ t.v }}</a
          >
        }
        @default {
          {{ t.v }}
        }
      }
    }
  `,
  styles: `
    code {
      background: var(--md-code-bg, var(--mut));
      border-radius: 4px;
      padding: var(--md-code-pad, 1px 5px);
    }
    .md-a {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--highlight);
      text-decoration: none;
      border-radius: 4px;
      vertical-align: baseline;
    }
    .md-a:hover {
      text-decoration: underline;
    }
    .md-ic {
      width: 14px;
      height: 14px;
      flex: none;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.7;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class MdInline {
  readonly parts = input.required<readonly Inline[]>();
}
