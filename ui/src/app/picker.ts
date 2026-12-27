import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ModelOpt } from './types';

/** A small themed dropdown that opens upwards, for the chat footer where a native select would be clipped by the window edge. */
@Component({
  selector: 'sy-pick',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'position:relative;display:inline-flex' },
  template: ` <button
      type="button"
      class="pk-b"
      [class.open]="open()"
      [disabled]="disabled()"
      [title]="title()"
      (click)="toggle($event)"
    >
      <span class="pk-l">{{ label() }}</span><svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
        <path
          d="M2 6.5 5 3.5 8 6.5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
    @if (open()) {
      <div class="pk-m" [class.dn]="dir() === 'down'" role="listbox">
        @for (o of options(); track o.id) {
          <button
            type="button"
            role="option"
            class="pk-o"
            [class.on]="o.id === value()"
            [attr.aria-selected]="o.id === value()"
            (click)="choose(o, $event)"
          >
            <span class="pk-n">{{ o.name }}</span>
            @if (o.description) {
              <span class="pk-d">{{ o.description }}</span>
            }
          </button>
        }
      </div>
    }`,
})
export class Pick {
  readonly options = input.required<ModelOpt[]>();
  readonly value = input<string | null | undefined>(null);
  readonly fallback = input('');
  readonly title = input('');
  readonly disabled = input(false);
  readonly dir = input<'up' | 'down'>('up');
  readonly picked = output<ModelOpt>();
  readonly open = signal(false);
  private readonly el = inject(ElementRef<HTMLElement>);
  readonly label = computed(() => this.options().find((o) => o.id === this.value())?.name ?? this.fallback());

  /** No stopPropagation: the other dropdown's document-click handler must see this click so it closes itself. */
  toggle(_e: Event) {
    this.open.update((v) => !v);
  }
  choose(o: ModelOpt, _e: Event) {
    this.open.set(false);
    if (o.id !== this.value()) this.picked.emit(o);
  }
  @HostListener('document:click', ['$event']) away(e: Event) {
    if (this.open() && !this.el.nativeElement.contains(e.target)) this.open.set(false);
  }
  @HostListener('document:keydown.escape') esc() {
    this.open.set(false);
  }
}
