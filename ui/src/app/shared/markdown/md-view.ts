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
  templateUrl: './md-view.html',
  styleUrl: './md-view.css',
})
export class MdView {
  readonly text = input.required<string>();
  /** The address of a link that was clicked. It never opens here, because that would replace the app. */
  readonly linkClicked = output<string>();
  protected readonly sections = computed(() => structure(parseMd(this.text())));
  /** Short cells (a number, an id, "01, 02") must not wrap, or they break mid-word in a narrow column. */
  protected short(cell: readonly Inline[]): boolean {
    return cell.map((part) => part.text).join('').length <= 16;
  }
  /** One listener for the links of every part. Enter on a link arrives as a click too. */
  protected open(event: Event): void {
    const link = (event.target as Element).closest('a');
    if (!link) return;
    event.preventDefault();
    this.linkClicked.emit(link.getAttribute('href') ?? '');
  }
}
