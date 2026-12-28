import {
  ApplicationRef,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { OpenDialogs } from './open-dialogs';

let shells = 0;

const CONTROLS = 'a[href], button, input, select, textarea, [tabindex]';
const isRadio = (element: Element): element is HTMLInputElement =>
  element instanceof HTMLInputElement && element.type === 'radio';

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
  templateUrl: './dialog-shell.html',
  styleUrls: ['./dialog-form.css', './dialog-shell.css'],
})
export class DialogShell {
  readonly heading = input.required<string>();
  /** The size of the box. A picture has none around it. */
  readonly look = input<'normal' | 'form' | 'wide' | 'question' | 'picture'>('normal');
  /**
   * Whether closing now would lose something the user entered. Pass the signal, not its value: `[unsaved]="unsaved"`.
   * A value would only arrive with the next render, too late for Escape straight after a key.
   */
  readonly unsaved = input<() => boolean>(() => false);
  /** Closed in any way, so the owner can stop rendering it. */
  readonly closed = output<void>();
  protected readonly headingId = 'dialog-heading-' + ++shells;
  protected pressedOutside = false;
  private reported = false;
  private readonly app = inject(ApplicationRef);
  protected readonly openDialogs = inject(OpenDialogs);
  private readonly box = viewChild.required<ElementRef<HTMLDialogElement>>('box');
  private readonly question = viewChild.required<ElementRef<HTMLDialogElement>>('question');

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const box = this.box().nativeElement;
      box.showModal();
      this.openDialogs.opened(box);
      // Also when it is only taken off the page.
      destroyed.onDestroy(() => {
        this.openDialogs.closed(this.question().nativeElement);
        this.openDialogs.closed(box);
      });
      // The browser would start on the first radio button even when another one is chosen.
      if (!box.querySelector('[autofocus]')) controlsIn(box)[0]?.focus();
    });
  }

  close(): void {
    // The question first: each box returns focus to where it was when it opened.
    this.stopAsking();
    this.box().nativeElement.close();
    this.report();
  }

  /** Closes, or asks first when that would lose something. While it asks, only the question closes. */
  dismiss(): void {
    const question = this.question().nativeElement;
    if (question.open) this.stopAsking();
    else if (this.unsaved()()) {
      question.showModal();
      this.openDialogs.opened(question);
    } else this.close();
  }

  protected stopAsking(): void {
    const question = this.question().nativeElement;
    question.close();
    this.openDialogs.closed(question);
  }

  // Not left to the browser's event and the next render, which come a moment later:
  // an opener pressed in between would ask for a dialog that still counts as shown, and get nothing.
  protected report(): void {
    if (this.reported) return;
    this.reported = true;
    this.openDialogs.closed(this.box().nativeElement);
    this.closed.emit();
    this.app.tick();
  }

  // Not left to the browser: Chrome stops sending `cancel`, and closes anyway, when Escape is pressed twice with nothing typed between.
  protected escape(event: Event): void {
    if (event.defaultPrevented || (event as KeyboardEvent).isComposing) return;
    event.preventDefault();
    this.dismiss();
  }

  /** The browser wants to close it some other way than with the key. */
  protected cancelled(event: Event): void {
    if (event.target !== this.box().nativeElement) return;
    event.preventDefault();
    this.dismiss();
  }

  /** The browser alone would let Tab leave the page at either end, and in the IDE that means leaving the tool window. */
  protected wrap(event: Event, box: HTMLElement): void {
    const controls = controlsIn(box);
    const back = (event as KeyboardEvent).shiftKey;
    if (document.activeElement !== (back ? controls[0] : controls.at(-1))) return;
    event.preventDefault();
    (back ? controls.at(-1) : controls[0])?.focus();
  }

  // A method, not an assignment in the template: a listener that gives back false has the event cancelled,
  // and a cancelled press focuses nothing and opens no drop-down.
  protected pressed(event: Event, box: HTMLElement): void {
    this.pressedOutside = this.isOutside(event as MouseEvent, box);
  }

  /** A press that starts inside and ends outside, as when selecting text, is not a click outside. */
  protected clicked(event: MouseEvent, box: HTMLElement): void {
    if (this.pressedOutside && this.isOutside(event, box)) this.dismiss();
  }

  /** The backdrop belongs to the dialog element, so its position tells it from the padding of the box. */
  protected isOutside(event: MouseEvent, box: HTMLElement): boolean {
    if (event.target !== box) return false;
    const { left, right, top, bottom } = box.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  }
}

/** Where Tab stops, in order. A group of radio buttons is one stop: the chosen one. */
function controlsIn(box: HTMLElement): HTMLElement[] {
  const all = [...box.querySelectorAll<HTMLElement>(CONTROLS)];
  const chosen = new Set(all.filter(isRadio).flatMap((element) => (element.checked ? [element.name] : [])));
  return all.filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      element.checkVisibility() &&
      !(isRadio(element) && !element.checked && chosen.has(element.name)),
  );
}
