import { Component, computed, input, output } from '@angular/core';
import { Inline, parseMd } from './md';
import { MdInline } from './md-inline';
import { MdList } from './md-list';
import { structure } from './md-structure';
import { CodeBlock } from '../../shared/ui/code-block';

/**
 * Renders an agent reply: headings, lists, task checkboxes, tables, quotes, code, and links, which the owner opens.
 * The owner can set --md-gap (space under a paragraph), --md-code-bg and --md-code-pad.
 */
@Component({
  selector: 'sy-md',
  imports: [CodeBlock, MdInline, MdList],
  host: { '(click)': 'open($event)' },
  template: `
    @for (b of sections(); track $index) {
      @switch (b.k) {
        @case ('code') {
          <div class="md-code">
            @if (b.lang) {
              <span class="md-lang">{{ b.lang }}</span>
            }
            <sy-code-block [text]="b.v" />
          </div>
        }
        @case ('h') {
          @let look = 'md-h md-h' + b.level;
          @switch (b.tag) {
            @case (2) {
              <h2 [class]="look"><sy-md-inline [parts]="b.inl" /></h2>
            }
            @case (3) {
              <h3 [class]="look"><sy-md-inline [parts]="b.inl" /></h3>
            }
            @case (4) {
              <h4 [class]="look"><sy-md-inline [parts]="b.inl" /></h4>
            }
            @case (5) {
              <h5 [class]="look"><sy-md-inline [parts]="b.inl" /></h5>
            }
            @default {
              <h6 [class]="look"><sy-md-inline [parts]="b.inl" /></h6>
            }
          }
        }
        @case ('hr') {
          <hr class="md-hr" />
        }
        @case ('quote') {
          <blockquote class="md-q"><sy-md-inline [parts]="b.inl" /></blockquote>
        }
        @case ('list') {
          <div class="md-list">
            @for (list of b.lists; track $index) {
              <sy-md-list [list]="list" />
            }
          </div>
        }
        @case ('table') {
          <div class="md-tw">
            <table class="md-t">
              <thead>
                <tr>
                  @for (c of b.head; track $index) {
                    <th [style.text-align]="b.align[$index]"><sy-md-inline [parts]="c" /></th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (r of b.rows; track $index) {
                  <tr>
                    @for (c of r; track $index) {
                      <td [class.nw]="short(c)" [style.text-align]="b.align[$index]"><sy-md-inline [parts]="c" /></td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @case ('p') {
          <p><sy-md-inline [parts]="b.inl" /></p>
        }
      }
    }
  `,
  styleUrl: './md-view.css',
})
export class MdView {
  readonly text = input.required<string>();
  /** The address of a link that was clicked. It never opens here, because that would replace the app. */
  readonly linkClicked = output<string>();
  protected readonly sections = computed(() => structure(parseMd(this.text())));
  /** Short cells (a number, an id, "01, 02") must not wrap, or they break mid-word in a narrow column. */
  protected short(cell: readonly Inline[]): boolean {
    return cell.map((x) => x.v).join('').length <= 16;
  }
  /** One listener for the links of every part. Enter on a link arrives as a click too. */
  protected open(e: Event): void {
    const link = (e.target as Element).closest('a');
    if (!link) return;
    e.preventDefault();
    this.linkClicked.emit(link.getAttribute('href') ?? '');
  }
}
