import { Component, ElementRef, afterNextRender, input, output, signal, viewChild } from '@angular/core';

let shells = 0;

const CONTROLS = 'a[href], button, input, select, textarea, [tabindex]';
const isRadio = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'radio';

/**
 * A modal box on the native dialog element, named by its heading. It opens as soon as it is rendered.
 * The browser keeps the page behind out of reach and returns focus to the opener, but only when the box is closed before it is removed.
 * Focus starts on the element marked `autofocus`, otherwise on the first control.
 *
 * Escape and a click outside call dismiss(), which asks first when `unsaved` is set. close() never asks: it is for Cancel and for work that is done.
 */
@Component({
  selector: 'sy-dialog-shell',
  host: {
    // On the document, because a click on plain text in the box leaves focus on the body.
    '(document:keydown.escape)': 'escape($event)',
  },
  // The click is the mouse way to do what Escape does, so the box itself needs no focus.
  template: `<!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -->
    <dialog
      #box
      [class]="look()"
      [attr.aria-labelledby]="headingId"
      (close)="closed.emit()"
      (cancel)="cancelled($event)"
      (keydown.tab)="wrap($event)"
      (keydown.shift.tab)="wrap($event)"
      (pointerdown)="pressedOutside = isOutside($event)"
      (click)="clicked($event)"
    >
      <h2 [id]="headingId">{{ heading() }}</h2>
      <ng-content />
    </dialog>
    @if (asking()) {
      <sy-dialog-shell #ask heading="Discard your changes?" look="dlg ask" (closed)="asking.set(false)">
        <div class="sub">What you entered has not been saved.</div>
        <div class="bar" style="margin-top:14px">
          <span class="sp"></span>
          <!-- eslint-disable-next-line @angular-eslint/template/no-autofocus -->
          <button autofocus (click)="ask.close()">Keep editing</button>
          <button class="dng out" (click)="discard(ask)">Discard changes</button>
        </div>
      </sy-dialog-shell>
    }`,
})
export class DialogShell {
  readonly heading = input.required<string>();
  /** CSS classes of the box. */
  readonly look = input('dlg');
  /** Closing now would lose something the user entered. */
  readonly unsaved = input(false);
  /** Closed in any way, so the owner can stop rendering it. */
  readonly closed = output<void>();
  protected readonly headingId = 'dialog-heading-' + ++shells;
  protected readonly asking = signal(false);
  protected pressedOutside = false;
  private readonly box = viewChild.required<ElementRef<HTMLDialogElement>>('box');

  constructor() {
    afterNextRender(() => {
      const box = this.box().nativeElement;
      box.showModal();
      // The browser would start on the first radio button even when another one is chosen.
      if (!box.querySelector('[autofocus]')) this.controls()[0]?.focus();
    });
  }

  close(): void {
    this.box().nativeElement.close();
  }

  /** Closes, or asks first when that would lose something. */
  dismiss(): void {
    if (this.unsaved()) this.asking.set(true);
    else this.close();
  }

  protected discard(ask: DialogShell): void {
    ask.close();
    this.close();
  }

  // Not left to the browser: Chrome stops sending `cancel`, and closes anyway, when Escape is pressed twice with nothing typed between.
  protected escape(e: Event): void {
    if (this.asking() || e.defaultPrevented || (e as KeyboardEvent).isComposing) return;
    e.preventDefault();
    this.dismiss();
  }

  /** The browser wants to close it some other way than with the key. */
  protected cancelled(e: Event): void {
    if (e.target !== this.box().nativeElement) return;
    e.preventDefault();
    this.dismiss();
  }

  /** The browser alone would let Tab leave the page at either end, and in the IDE that means leaving the tool window. */
  protected wrap(e: Event): void {
    const controls = this.controls();
    const back = (e as KeyboardEvent).shiftKey;
    if (document.activeElement !== (back ? controls[0] : controls.at(-1))) return;
    e.preventDefault();
    (back ? controls.at(-1) : controls[0])?.focus();
  }

  /** Where Tab stops, in order. A group of radio buttons is one stop: the chosen one. */
  private controls(): HTMLElement[] {
    const all = [...this.box().nativeElement.querySelectorAll<HTMLElement>(CONTROLS)];
    const chosen = new Set(all.filter((el) => isRadio(el) && el.checked).map((el) => (el as HTMLInputElement).name));
    return all.filter(
      (el) =>
        el.tabIndex >= 0 &&
        !el.matches(':disabled') &&
        el.checkVisibility() &&
        !(isRadio(el) && !el.checked && chosen.has(el.name)),
    );
  }

  /** A press that starts inside and ends outside, as when selecting text, is not a click outside. */
  protected clicked(e: MouseEvent): void {
    if (this.pressedOutside && this.isOutside(e)) this.dismiss();
  }

  /** The backdrop belongs to the dialog element, so its position tells it from the padding of the box. */
  protected isOutside(e: MouseEvent): boolean {
    const box = this.box().nativeElement;
    if (e.target !== box) return false;
    const { left, right, top, bottom } = box.getBoundingClientRect();
    return e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
  }
}
