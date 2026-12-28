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
  templateUrl: './option-picker.html',
  styleUrl: './option-picker.css',
})
export class OptionPicker<Picked extends PickerOption> {
  readonly options = input.required<readonly Picked[]>();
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
  readonly picked = output<Picked>();

  protected readonly open = signal(false);
  /** The option the keys are on gets an outline, but only for people using the keys. */
  protected readonly byKeyboard = signal(false);
  protected readonly sidebar = computed(() => this.look() === 'sidebar');
  protected readonly current = computed(() => this.selected()?.name ?? this.fallback());
  protected readonly chosen = computed(() => {
    const option = this.selected();
    return option ? [option.id] : [];
  });
  private readonly selected = computed(() => this.options().find((option) => option.id === this.value()));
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
    const option = this.options().find((candidate) => candidate.id === id);
    if (option && option.id !== this.value()) this.picked.emit(option);
  }
}
