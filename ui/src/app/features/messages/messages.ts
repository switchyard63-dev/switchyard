import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { AgentAnnouncements } from '../../core/state/agent-announcements';
import { Announcer } from '../../core/state/announcer';
import { Notifications } from '../../core/state/notifications';
import { OpenDialogs } from '../../shared/ui/open-dialogs';

/**
 * The messages on screen, and apart from them the text for screen readers. Apart, because this element moves into whichever dialog is on top,
 * as the rest of the page is out of reach then, and an alert that moves is read out again.
 */
@Component({
  selector: 'sy-messages',
  host: { style: 'display:contents' },
  template: `
    <div class="sr-only" role="status" aria-atomic="false">
      @for (a of polite(); track a.id) {
        <div>{{ a.text }}</div>
      }
    </div>
    @for (a of urgent(); track a.id) {
      <div class="sr-only" role="alert">{{ a.text }}</div>
    }
    @if (notifications.messages().length) {
      <!-- As a popover it shows above an open dialog. -->
      <div #box class="toasts" popover="manual" role="group" aria-label="Messages" (focusin)="entered($event, box)">
        @for (notice of notifications.messages(); track notice.id) {
          <div class="toast" [class.er]="notice.kind === 'error'">
            <span>{{ notice.text }}</span>
            @if (notice.kind === 'error') {
              <button
                class="ghost"
                title="Dismiss"
                [attr.aria-label]="'Dismiss: ' + notice.text"
                (click)="dismiss(notice.id, box)"
              >
                ×
              </button>
            }
          </div>
        }
      </div>
    }
  `,
})
export class Messages {
  protected readonly notifications = inject(Notifications);
  private readonly announcer = inject(Announcer);
  private readonly injector = inject(Injector);
  private readonly place = inject(OpenDialogs).top;
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  /** Where focus was before it came to the messages. */
  private cameFrom: HTMLElement | null = null;

  /** The last announcement made before the move to where this is now. It and those before it have been read, and must not move along. */
  private readonly readBefore = linkedSignal({
    source: this.place,
    computation: () => untracked(this.announcer.announcements).at(-1)?.id ?? 0,
  });
  private readonly unread = computed(() => {
    const before = this.readBefore(); // read even while there is nothing to filter, or the first announcement would count as read
    return this.announcer.announcements().filter((a) => a.id > before);
  });
  protected readonly polite = computed(() => this.unread().filter((a) => a.how === 'status'));
  protected readonly urgent = computed(() => this.unread().filter((a) => a.how === 'alert'));

  constructor() {
    inject(AgentAnnouncements); // starts it: nothing else asks for it
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let home: HTMLElement | null = null;
    let showing: HTMLElement | undefined;
    afterRenderEffect(() => {
      home ??= host.parentElement;
      const place = this.place() ?? home;
      const box = this.box()?.nativeElement;
      if (place && host.parentElement !== place) {
        place.append(host);
        showing = undefined; // leaving the page closes a popover
      }
      if (box && box !== showing) box.showPopover();
      showing = box;
    });
  }

  protected entered(e: FocusEvent, box: HTMLElement): void {
    const from = e.relatedTarget;
    if (from instanceof HTMLElement && !box.contains(from)) this.cameFrom = from;
  }

  /** The button that had focus goes away, so focus moves to the next message, or back to where it was. */
  protected dismiss(id: number, box: HTMLElement): void {
    const at = [...box.querySelectorAll('button')].findIndex((b) => b === document.activeElement);
    this.notifications.dismiss(id);
    if (at < 0) return;
    afterNextRender(
      () => {
        const left = box.isConnected ? [...box.querySelectorAll('button')] : [];
        (left[Math.min(at, left.length - 1)] ?? this.cameFrom)?.focus();
      },
      { injector: this.injector },
    );
  }
}
