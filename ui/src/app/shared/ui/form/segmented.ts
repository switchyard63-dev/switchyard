import { Component, ElementRef, input, output, viewChildren } from '@angular/core';

export interface Choice<Value extends string = string> {
  id: Value;
  label: string;
  /** Shown on hover. */
  tip?: string | null;
  /** A second line, for choices drawn as cards. */
  note?: string;
  swatch?: readonly string[];
}

/** One frame around all of them, a chip for each, equal shares of the row, or a card for each. */
export type SegmentedLook =
  'pill' | 'pill-small' | 'joined' | 'small' | 'quiet' | 'round' | 'round-small' | 'even' | 'cards' | 'themes';

let groups = 0;

/**
 * Pick one of a few choices that are all in view. Native radio buttons, so the browser supplies the arrow keys and what is announced.
 * In a form, bind it with `[formField]`; elsewhere with `[value]` and `(valueChange)`.
 */
@Component({
  selector: 'sy-segmented',
  host: { '[class]': 'look()', role: 'radiogroup', '[attr.aria-label]': 'label()' },
  templateUrl: './segmented.html',
  styleUrl: './segmented.css',
})
export class Segmented<Value extends string> {
  readonly options = input.required<readonly Choice<Value>[]>();
  readonly value = input.required<Value | null>();
  /** What is being chosen, for screen readers. */
  readonly label = input.required<string>();
  readonly disabled = input(false);
  /** How it is drawn. Space around it is up to the owner. */
  readonly look = input.required<SegmentedLook>();
  readonly valueChange = output<Value>();

  protected readonly name = 'segmented-' + groups++;
  private readonly radios = viewChildren<ElementRef<HTMLInputElement>>('radio');

  /** Where a form goes when this needs attention. */
  focus(): void {
    const radios = this.radios().map((ref) => ref.nativeElement);
    (radios.find((radio) => radio.checked) ?? radios.at(0))?.focus();
  }

  protected pick(id: Value): void {
    this.valueChange.emit(id);
    // Show the owner's value, not the browser's: a change the plugin refuses must not look accepted.
    for (const { nativeElement: radio } of this.radios()) radio.checked = radio.value === this.value();
  }
}
