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

let groups = 0;

/**
 * Pick one of a few choices that are all in view. Native radio buttons, so the browser supplies the arrow keys and what is announced.
 * The look comes from a class on the element (`ps-seg`, `seg`, `themes` and so on), which styles `label` and `label:has(:checked)`.
 */
@Component({
  selector: 'sy-segmented',
  host: { role: 'radiogroup', '[attr.aria-label]': 'label()' },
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
          <b>{{ o.label }}</b><span class="mu">{{ o.note }}</span>
        } @else {
          {{ o.label }}
        }
      </label>
    }
  `,
})
export class Segmented<T extends string> {
  readonly options = input.required<readonly Choice<T>[]>();
  readonly value = input.required<T | null>();
  /** What is being chosen, for screen readers. */
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly valueChange = output<T>();

  protected readonly name = 'segmented-' + groups++;
  private readonly radios = viewChildren<ElementRef<HTMLInputElement>>('radio');

  protected pick(id: T): void {
    this.valueChange.emit(id);
    // Show the owner's value, not the browser's: a change the plugin refuses must not look accepted.
    for (const { nativeElement: radio } of this.radios()) radio.checked = radio.value === this.value();
  }
}
