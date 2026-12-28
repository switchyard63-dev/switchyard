import { Directive, input, linkedSignal, output } from '@angular/core';

/**
 * Makes the line between two parts of the screen something the keyboard can move: the ARIA "window splitter" pattern.
 * The arrow keys move the line, and Home and End take it as far as it goes. Dragging it is up to the owner, which also keeps the value.
 */
@Directive({
  selector: '[sySeparator]',
  host: {
    role: 'separator',
    tabindex: '0',
    '[attr.aria-orientation]': 'line()',
    '[attr.aria-valuenow]': 'value()',
    '[attr.aria-valuemin]': 'min()',
    '[attr.aria-valuemax]': 'max()',
    '[attr.aria-valuetext]': 'value() + unit()',
    '(keydown)': 'press($event)',
  },
})
export class Separator {
  readonly value = input.required<number>({ alias: 'sySeparator' });
  readonly min = input.required<number>();
  readonly max = input.required<number>();
  /** How far one press of an arrow key goes. */
  readonly step = input.required<number>();
  /** Which way the line itself runs. A vertical one moves left and right. */
  readonly line = input<'vertical' | 'horizontal'>('vertical');
  /** The value is the size of what comes after the line, so it grows as the line moves left or up. */
  readonly sizesNext = input(false);
  /** Read out after the value. */
  readonly unit = input('');
  readonly moved = output<number>();
  /** Two presses can come before the owner's new value is back here, and the second goes on from the first. */
  private readonly at = linkedSignal(() => this.value());

  protected press(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const [back, on] = this.line() === 'vertical' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const step = this.sizesNext() ? -this.step() : this.step();
    const to = {
      [back]: this.at() - step,
      [on]: this.at() + step,
      Home: this.min(),
      End: this.max(),
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    this.at.set(Math.max(this.min(), Math.min(this.max(), to)));
    this.moved.emit(this.at());
  }
}
