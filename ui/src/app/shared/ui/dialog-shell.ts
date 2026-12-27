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
  // The click is the mouse way to do what Escape does, so the boxes themselves need no focus.
  // The question is always there, only closed, so that a quick second Escape never finds it half drawn.
  template: `<!-- eslint-disable @angular-eslint/template/interactive-supports-focus -->
    <dialog
      #box
      [class]="look() === 'picture' ? 'picture' : 'box ' + look()"
      [attr.aria-labelledby]="headingId"
      (close)="report()"
      (cancel)="cancelled($event)"
      (keydown.tab)="wrap($event, box)"
      (keydown.shift.tab)="wrap($event, box)"
      (pointerdown)="pressedOutside = isOutside($event, box)"
      (click)="clicked($event, box)"
    >
      <h2 [id]="headingId">{{ heading() }}</h2>
      <ng-content />
    </dialog>
    <dialog
      #question
      class="box question"
      [attr.aria-labelledby]="headingId + '-ask'"
      (keydown.tab)="wrap($event, question)"
      (keydown.shift.tab)="wrap($event, question)"
      (pointerdown)="pressedOutside = isOutside($event, question)"
      (click)="clicked($event, question)"
      (close)="question.open || openDialogs.closed(question)"
    >
      <h2 [id]="headingId + '-ask'">Discard your changes?</h2>
      <div class="sub">What you entered has not been saved.</div>
      <div class="bar buttons">
        <span class="sp"></span>
        <button autofocus (click)="stopAsking()">Keep editing</button>
        <button class="dng out" (click)="close()">Discard changes</button>
      </div>
    </dialog>
    <!-- eslint-enable @angular-eslint/template/interactive-supports-focus -->`,
  styleUrl: './dialog-form.css',
  styles: `
    dialog::backdrop {
      background: rgba(0, 0, 0, 0.65);
    }
    .box {
      color: inherit;
      background: var(--card);
      border: 1px solid var(--bd2);
      border-radius: 12px;
      width: 600px;
      max-width: 94vw;
      max-height: 92vh;
      overflow: auto;
      padding: 18px 20px;
    }
    .box h2 {
      margin: 0 0 2px;
      font-size: 15px;
      font-weight: 600;
    }
    .box.form {
      width: 640px;
      padding: 22px 24px;
    }
    .box.form h2 {
      font-size: 17px;
    }
    .box.wide {
      width: 700px;
    }
    .box.question {
      width: 440px;
      overflow-wrap: anywhere;
    }
    .picture {
      color: #fff;
      padding: 0;
      border: 0;
      background: none;
      overflow: visible;
    }
    .picture::backdrop {
      background: rgba(0, 0, 0, 0.85);
      cursor: zoom-out;
    }
    .picture h2 {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: 0;
      overflow: hidden;
      clip-path: inset(50%);
    }
  `,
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
  protected escape(e: Event): void {
    if (e.defaultPrevented || (e as KeyboardEvent).isComposing) return;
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
  protected wrap(e: Event, box: HTMLElement): void {
    const controls = controlsIn(box);
    const back = (e as KeyboardEvent).shiftKey;
    if (document.activeElement !== (back ? controls[0] : controls.at(-1))) return;
    e.preventDefault();
    (back ? controls.at(-1) : controls[0])?.focus();
  }

  /** A press that starts inside and ends outside, as when selecting text, is not a click outside. */
  protected clicked(e: MouseEvent, box: HTMLElement): void {
    if (this.pressedOutside && this.isOutside(e, box)) this.dismiss();
  }

  /** The backdrop belongs to the dialog element, so its position tells it from the padding of the box. */
  protected isOutside(e: MouseEvent, box: HTMLElement): boolean {
    if (e.target !== box) return false;
    const { left, right, top, bottom } = box.getBoundingClientRect();
    return e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
  }
}

/** Where Tab stops, in order. A group of radio buttons is one stop: the chosen one. */
function controlsIn(box: HTMLElement): HTMLElement[] {
  const all = [...box.querySelectorAll<HTMLElement>(CONTROLS)];
  const chosen = new Set(all.filter(isRadio).flatMap((el) => (el.checked ? [el.name] : [])));
  return all.filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      el.checkVisibility() &&
      !(isRadio(el) && !el.checked && chosen.has(el.name)),
  );
}
