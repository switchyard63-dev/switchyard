import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Store } from './store';
import { Inline, parseMd } from './md';

/** Renders an agent reply: headings, lists, task checkboxes, tables, quotes, code, and links that open in the browser. Links share one bundled icon: fetching a site's own would tell others which hosts a chat mentions. */
@Component({
  selector: 'sy-md',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet],
  template: `
    @for (b of blocks(); track $index) {
      @switch (b.k) {
        @case ('code') {
          <div class="md-code">
            @if (b.lang) {
              <span class="md-lang">{{ b.lang }}</span>
            }
            <pre class="codeblk">{{ b.v }}</pre>
          </div>
        }
        @case ('h') {
          <div class="md-h" [class]="'md-h md-h' + b.level">
            <ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ list: b.inl }" />
          </div>
        }
        @case ('hr') {
          <hr class="md-hr" />
        }
        @case ('quote') {
          <blockquote class="md-q">
            <ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ list: b.inl }" />
          </blockquote>
        }
        @case ('list') {
          <div class="md-list">
            @for (it of b.items; track $index) {
              <div class="md-li" [style.margin-left.px]="it.d * 18">
                @if (it.checked !== null) {
                  <span class="md-box" [class.on]="it.checked">{{ it.checked ? '✓' : '' }}</span>
                } @else {
                  <span class="md-mark">{{ it.mark }}</span>
                }
                <span class="md-lt" [class.done]="it.checked === true"
                  ><ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ list: it.inl }"
                /></span>
              </div>
            }
          </div>
        }
        @case ('table') {
          <div class="md-tw">
            <table class="md-t">
              <thead>
                <tr>
                  @for (c of b.head; track $index) {
                    <th [style.text-align]="b.align[$index]">
                      <ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ list: c }" />
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (r of b.rows; track $index) {
                  <tr>
                    @for (c of r; track $index) {
                      <td [class.nw]="short(c)" [style.text-align]="b.align[$index]">
                        <ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ list: c }" />
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @default {
          <p><ng-container [ngTemplateOutlet]="inl" [ngTemplateOutletContext]="{ list: $any(b).inl }" /></p>
        }
      }
    }
    <ng-template #inl let-list="list">
      @for (t of list; track $index) {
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
            <a class="md-a" [href]="t.href" [title]="t.href" (click)="open($event, t.href)"
              ><svg class="ic md-ic" viewBox="0 0 24 24" aria-hidden="true">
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
    </ng-template>
  `,
})
export class MdView {
  private readonly store = inject(Store);
  readonly text = input.required<string>();
  readonly blocks = computed(() => parseMd(this.text()));
  /** Short cells (a number, an id, "01, 02") must not wrap, or they break mid-word in a narrow column. */
  short(c: { v: string }[]) {
    return c.map((x) => x.v).join('').length <= 16;
  }
  open(e: Event, href: string) {
    e.preventDefault();
    this.store.run('openLink', { url: href });
  }
}

export type { Inline };
