import { Component, ElementRef, input, output, viewChildren } from '@angular/core';

export interface Choice<T extends string = string> {
  id: T;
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
  template: `
    @for (o of options(); track o.id) {
      <label [attr.title]="o.tip || null"
        ><input
          #radio
          type="radio"
          [name]="name"
          [value]="o.id"
          [checked]="o.id === value()"
          [disabled]="disabled()"
          (change)="pick(o.id)"
        />
        @if (o.swatch) {
          <span class="theme-sw">
            @for (c of o.swatch; track $index) {
              <i [style.background]="c"></i>
            }
          </span>
        }
        @if (o.note) {
          <b>{{ o.label }}</b><span class="mu note">{{ o.note }}</span>
        } @else {
          {{ o.label }}
        }
      </label>
    }
  `,
  styleUrl: './segmented.css',
})
export class Segmented<T extends string> {
  readonly options = input.required<readonly Choice<T>[]>();
  readonly value = input.required<T | null>();
  /** What is being chosen, for screen readers. */
  readonly label = input.required<string>();
  readonly disabled = input(false);
  /** How it is drawn. Space around it is up to the owner. */
  readonly look = input.required<SegmentedLook>();
  readonly valueChange = output<T>();

  protected readonly name = 'segmented-' + groups++;
  private readonly radios = viewChildren<ElementRef<HTMLInputElement>>('radio');

  /** Where a form goes when this needs attention. */
  focus(): void {
    const radios = this.radios().map((r) => r.nativeElement);
    (radios.find((r) => r.checked) ?? radios.at(0))?.focus();
  }

  protected pick(id: T): void {
    this.valueChange.emit(id);
    // Show the owner's value, not the browser's: a change the plugin refuses must not look accepted.
    for (const { nativeElement: radio } of this.radios()) radio.checked = radio.value === this.value();
  }
}
