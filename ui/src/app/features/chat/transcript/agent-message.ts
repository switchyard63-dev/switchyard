import { Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { Requests } from '../../../core/state/requests';
import { MdView } from '../../../shared/markdown/md-view';

/** One reply from the agent, with the button that opens a side thread about it. */
@Component({
  selector: 'sy-agent-message',
  imports: [MdView],
  host: { class: 'amsg', role: 'article', '[attr.aria-label]': 'agentLabel()', '[class.sel]': 'threadOpen()' },
  templateUrl: './agent-message.html',
  styleUrl: './agent-message.css',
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
