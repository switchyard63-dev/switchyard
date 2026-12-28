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
  template: `
    <button
      #button
      ngMenuTrigger
      #trigger="ngMenuTrigger"
      class="ghost"
      [class.small]="small()"
      [menu]="menu"
      [title]="label()"
      [attr.aria-label]="label()"
    >
      <span aria-hidden="true">⋯</span>
    </button>
    <div class="popup" [syMenuPopup]="trigger.expanded()" [anchor]="button">
      <div ngMenu #menu="ngMenu" [attr.aria-label]="label()" (itemSelected)="picked.emit($event)">
        @for (e of entries(); track e.id) {
          @if (e.options) {
            <div
              ngMenuItem
              #item="ngMenuItem"
              [value]="{ id: e.id }"
              [searchTerm]="e.label"
              [submenu]="more"
              [disabled]="!!e.disabled"
            >
              {{ e.label }}<span class="arrow" aria-hidden="true">▸</span>
            </div>
            <!-- Inside the first menu, which closes when the focus goes anywhere that is not in it. -->
            <div class="popup" [syMenuPopup]="!!item.expanded()" [anchor]="item.element" side="beside">
              <div ngMenu #more="ngMenu" [attr.aria-label]="e.label">
                @for (o of e.options; track o.id) {
                  <div ngMenuItem [value]="{ id: e.id, option: o.id }" [searchTerm]="o.label">
                    <span class="name">{{ o.label }}</span>
                  </div>
                }
              </div>
            </div>
          } @else {
            <div ngMenuItem [value]="{ id: e.id }" [searchTerm]="e.label" [disabled]="!!e.disabled">{{ e.label }}</div>
          }
        }
      </div>
      @if (note()) {
        <div class="note">{{ note() }}</div>
      }
    </div>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      flex: none;
    }
    .small {
      padding: 0;
      border: 0;
      /* Easy to hit, but it takes hardly more room than the sign. */
      width: 24px;
      height: 24px;
      margin: -4px -3px;
      justify-content: center;
      border-radius: 4px;
      line-height: 1;
    }
    .popup {
      position: fixed;
      inset: auto;
      margin: 0;
      padding: 4px;
      min-width: 150px;
      max-width: 320px;
      max-height: calc(100vh - 16px);
      overflow: auto;
      border: 1px solid var(--bd2);
      border-radius: 10px;
      background: var(--card);
      color: var(--fg);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
      font-size: 12px;
      cursor: default;
    }
    [role='menuitem'] {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 9px;
      border-radius: 7px;
      white-space: nowrap;
      cursor: pointer;
      --focus-offset: -2px;
    }
    [role='menuitem']:hover,
    [role='menuitem'][aria-expanded='true'] {
      background: var(--mut);
    }
    [role='menuitem'][aria-disabled='true'] {
      background: none;
      color: var(--qfg);
      cursor: not-allowed;
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .note {
      padding: 6px 9px;
      border-top: 1px solid var(--bd);
      margin-top: 4px;
      color: var(--mfg);
      font-size: 11.5px;
    }
  `,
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
        const opener = this.openers().find((i) => i.expanded())?.element;
        if (opener && opener === opener.ownerDocument.activeElement)
          opener.nextElementSibling?.querySelector<HTMLElement>('[data-active=true]')?.focus();
      },
    });
  }

  focus(): void {
    this.button().nativeElement.focus();
  }
}
