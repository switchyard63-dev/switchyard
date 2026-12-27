import { Component, ElementRef, afterRenderEffect, inject, input, output } from '@angular/core';
import { SlashCommand } from './slash-commands';

/** The ID of a command in the menu, for the message box's aria-activedescendant. */
export const optionId = (menuId: string, index: number) => `${menuId}-${index}`;

/**
 * The commands that fit the "/word" being typed. The message box is its combobox: it keeps the focus, handles the keys and says which one is active.
 * Not Angular Aria's combobox, which takes the whole text of its input for the search, and on a closed list takes the down arrow, which here has to move through the lines of the message.
 */
@Component({
  selector: 'sy-slash-menu',
  host: {
    // Pressing the mouse here must not take the focus from the message box.
    '(mousedown)': '$event.preventDefault()',
  },
  template: `
    <div role="listbox" aria-label="Commands" [id]="menuId()">
      @for (c of commands(); track c.name) {
        <div
          role="option"
          class="cmd"
          [id]="optionId(menuId(), $index)"
          [attr.aria-selected]="$index === active()"
          (mousedown)="picked.emit(c)"
        >
          <span class="mono">/{{ c.name }}</span
          >&ngsp;<span class="mu">{{ c.hint ? c.hint + ' · ' : '' }}{{ c.description }}</span>
          @if (c.own) {
            <i class="tag">Switchyard</i>
          }
        </div>
      }
    </div>
    <div class="note">
      Commands the agent does not advertise here (for example /resume, /mcp, /theme) only work in the terminal. Type
      /terminal to switch.
    </div>
  `,
  styleUrl: './slash-menu.css',
})
export class SlashMenu {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly menuId = input.required<string>();
  readonly commands = input.required<readonly SlashCommand[]>();
  /** The place in the list of the command that Enter would pick. */
  readonly active = input.required<number>();
  readonly picked = output<SlashCommand>();

  protected readonly optionId = optionId;

  constructor() {
    // Scrolling is up to the browser, and it can only scroll to what has been drawn.
    afterRenderEffect({
      write: () => {
        const option = this.host.nativeElement.querySelectorAll('[role=option]')[this.active()];
        this.commands();
        option?.scrollIntoView({ block: 'nearest' });
      },
    });
  }
}
