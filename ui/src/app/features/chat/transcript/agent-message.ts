import { Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { Requests } from '../../../core/state/requests';
import { MdView } from '../../../shared/markdown/md-view';

/** One reply from the agent, with the button that opens a side thread about it. */
@Component({
  selector: 'sy-agent-message',
  imports: [MdView],
  host: { class: 'amsg', role: 'article', '[attr.aria-label]': 'agentLabel()', '[class.sel]': 'threadOpen()' },
  template: `
    @if (canBranch()) {
      <div class="act">
        <button
          #threadButton
          class="ghost thbtn"
          title="Ask in thread: ask about this message without touching the main chat"
          [attr.aria-label]="questions() === null ? 'Ask in thread' : 'Ask in thread, ' + questions() + ' so far'"
          (click)="threadAsked.emit()"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="4" cy="3.5" r="1.6" />
            <circle cx="4" cy="12.5" r="1.6" />
            <circle cx="12" cy="6.5" r="1.6" />
            <path d="M4 5.1v5.8M12 8.1c0 2.4-2.4 2.9-8 3.6" />
          </svg>
          @if (questions() !== null) {
            <span class="thn">{{ questions() }}</span>
          }
        </button>
      </div>
    }
    <sy-md [text]="text()" (linkClicked)="openLink($event)" />
  `,
  styles: `
    :host {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      column-gap: 10px;
      max-width: 880px;
      padding: 4px 8px 2px 10px;
      margin-left: -10px;
      border-left: 3px solid transparent;
      border-radius: 6px;
      line-height: 1.55;
      word-break: break-word;
      animation: sy-in 0.22s ease-out both;
      transition:
        background 0.15s,
        border-color 0.15s;
    }
    :host(:hover) {
      background: color-mix(in srgb, var(--neutral) 7%, transparent);
      border-left-color: var(--bd2);
    }
    :host(.sel) {
      border-left-color: var(--thread);
      background: color-mix(in srgb, var(--thread) 7%, transparent);
    }
    sy-md {
      grid-column: 1;
      grid-row: 1;
      min-width: 0;
    }
    .act {
      grid-column: 2;
      grid-row: 1;
      align-self: start;
      position: sticky;
      top: 6px;
      display: flex;
    }
    .thbtn {
      gap: 4px;
      padding: 4px 6px;
      font-size: 11px;
    }
    :host(:not(:hover, .sel)) .thbtn {
      color: var(--qfg);
    }
    .thn {
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class AgentMessage {
  private readonly requests = inject(Requests);

  readonly text = input.required<string>();
  /** Who wrote it. */
  readonly agentLabel = input.required<string>();
  /** Whether a side thread can be opened here now. */
  readonly canBranch = input.required<boolean>();
  /** How many questions its side thread has, or null when there is none. */
  readonly questions = input.required<number | null>();
  readonly threadOpen = input.required<boolean>();
  readonly threadAsked = output<void>();

  private readonly threadButton = viewChild<ElementRef<HTMLButtonElement>>('threadButton');

  focusThreadButton(): void {
    this.threadButton()?.nativeElement.focus();
  }

  /** In the system browser: following it here would replace the app. */
  protected openLink(url: string): void {
    this.requests.tell('openLink', { url });
  }
}
