import {
  Component,
  ElementRef,
  afterRenderEffect,
  booleanAttribute,
  input,
  output,
  viewChild,
  viewChildren,
} from '@angular/core';
import { Menu, MenuItem, MenuTrigger } from '@angular/aria/menu';
import { MenuPopup } from './menu-popup';

export interface MenuEntry {
  id: string;
  label: string;
  disabled?: boolean;
  /** Shown in a second menu. One of them is then what gets picked. */
  options?: readonly { id: string; label: string }[];
}
export interface MenuChoice {
  id: string;
  option?: string;
}

/** A "⋯" button with a menu of commands. The arrow keys move through it, the right arrow opens a second menu, and Escape closes it. */
@Component({
  selector: 'sy-menu-button',
  imports: [Menu, MenuItem, MenuPopup, MenuTrigger],
  // What is around the button may be draggable or do something of its own when pressed, and the menu is not part of that.
  host: { '(pointerdown)': '$event.stopPropagation()', '(auxclick)': '$event.stopPropagation()' },
  templateUrl: './menu-button.html',
  styleUrl: './menu-button.css',
})
export class MenuButton {
  /** What the menu is for: the button shows only dots. */
  readonly label = input.required<string>();
  readonly entries = input.required<readonly MenuEntry[]>();
  /** Shown under the commands, to say why some cannot be used. */
  readonly note = input('');
  readonly small = input(false, { transform: booleanAttribute });
  readonly picked = output<MenuChoice>();

  private readonly openers = viewChildren<MenuItem<MenuChoice>>('item');
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');

  constructor() {
    // Two keys within one frame, down and then right, and Angular Aria gives focus to the second menu and takes it back to the first.
    afterRenderEffect({
      read: () => {
        const opener = this.openers().find((item) => item.expanded())?.element;
        if (opener && opener === opener.ownerDocument.activeElement)
          opener.nextElementSibling?.querySelector<HTMLElement>('[data-active=true]')?.focus();
      },
    });
  }

  focus(): void {
    this.button().nativeElement.focus();
  }
}
