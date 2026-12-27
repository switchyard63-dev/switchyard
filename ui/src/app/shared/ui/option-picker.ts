import { Component, afterRenderEffect, computed, input, output, signal, viewChild } from '@angular/core';
import { Combobox, ComboboxPopup, ComboboxWidget } from '@angular/aria/combobox';
import { Listbox, Option } from '@angular/aria/listbox';

export interface PickerOption {
  id: string;
  name: string;
  description?: string | null;
}

/**
 * A themed dropdown that follows the ARIA "select-only combobox" pattern. Focus stays on the button; the arrow keys, Home, End and typing
 * move through the list, Enter or Space picks, and Escape or Tab closes it.
 * It opens upwards by default, for the chat footer where a native select would be clipped by the window edge.
 */
@Component({
  selector: 'sy-pick',
  imports: [Combobox, ComboboxPopup, ComboboxWidget, Listbox, Option],
  template: ` <button
      type="button"
      ngCombobox
      #box="ngCombobox"
      [class]="sidebar() ? 'wsm-b' : 'pk-b'"
      [class.keys]="byKeyboard()"
      [(expanded)]="open"
      [disabled]="disabled()"
      [softDisabled]="false"
      [attr.aria-label]="label()"
      [title]="title()"
      (pointerdown)="byKeyboard.set(false)"
      (keydown)="byKeyboard.set(true)"
    >
      <span [class]="sidebar() ? 'wsm-n' : 'pk-l'">{{ current() }}</span>
      @if (sidebar()) {
        <svg
          class="wsm-c"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      } @else {
        <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
          <path
            d="M2 6.5 5 3.5 8 6.5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      }
    </button>
    <ng-template ngComboboxPopup [combobox]="box">
      <!-- Pressing the mouse here must not take focus from the button, or the list would close before the click. -->
      <div [class]="sidebar() ? 'wsm-l' : 'pk-m'" [class.dn]="dir() === 'down'" (mousedown)="$event.preventDefault()">
        <div
          ngComboboxWidget
          ngListbox
          #list="ngListbox"
          focusMode="activedescendant"
          selectionMode="explicit"
          tabindex="-1"
          [attr.aria-label]="label()"
          [activeDescendant]="list.activeDescendant()"
          [value]="chosen()"
          (valueChange)="commit($event)"
        >
          @for (o of options(); track o.id) {
            <div ngOption [class]="sidebar() ? 'wsm-i' : 'pk-o'" [value]="o.id" [label]="o.name">
              <span [class]="sidebar() ? 'wsm-t' : 'pk-n'">{{ o.name }}</span>
              @if (o.description) {
                <span class="pk-d">{{ o.description }}</span>
              }
              @if (sidebar() && o.id === value()) {
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="m3.5 8.5 3 3 6-7" />
                </svg>
              }
            </div>
          }
        </div>
        @if (!options().length) {
          <div class="wsm-e mu">{{ empty() }}</div>
        }
      </div>
    </ng-template>`,
  styleUrl: './option-picker.css',
})
export class OptionPicker<T extends PickerOption> {
  readonly options = input.required<readonly T[]>();
  readonly value = input<string | null | undefined>(null);
  /** What is being picked, for screen readers: the button itself only shows the current choice. */
  readonly label = input.required<string>();
  readonly fallback = input('');
  readonly title = input('');
  /** Shown in the list when there is nothing to pick. */
  readonly empty = input('Nothing to pick');
  readonly disabled = input(false);
  readonly dir = input<'up' | 'down'>('up');
  readonly look = input<'footer' | 'sidebar'>('footer');
  readonly picked = output<T>();

  protected readonly open = signal(false);
  /** The option the keys are on gets an outline, but only for people using the keys. */
  protected readonly byKeyboard = signal(false);
  protected readonly sidebar = computed(() => this.look() === 'sidebar');
  protected readonly current = computed(() => this.selected()?.name ?? this.fallback());
  protected readonly chosen = computed(() => {
    const o = this.selected();
    return o ? [o.id] : [];
  });
  private readonly selected = computed(() => this.options().find((o) => o.id === this.value()));
  private readonly list = viewChild<Listbox<string>>('list');

  constructor() {
    // Scrolling is up to the browser, and it can only scroll to what has been drawn.
    afterRenderEffect(() => {
      const list = this.list();
      if (list?.activeDescendant()) list.scrollActiveItemIntoView();
    });
  }

  /** Picking the current option again empties the listbox's own selection; for a dropdown that just means "close". */
  protected commit([id]: string[]): void {
    this.open.set(false);
    const o = this.options().find((x) => x.id === id);
    if (o && o.id !== this.value()) this.picked.emit(o);
  }
}
