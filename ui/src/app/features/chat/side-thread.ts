import {
  Component,
  ElementRef,
  Injector,
  Signal,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { ChatItemDto, SideDto } from '../../core/models/chat';
import { DraftStore } from '../../core/state/chat/draft-store';
import { PinStore } from '../../core/state/chat/pin-store';
import { Requests } from '../../core/state/requests';
import { MdView } from '../../shared/markdown/md-view';
import { firstWords } from './transcript/first-words';
import { Spinner } from '../../shared/ui/status/spinner';

type Button = ElementRef<HTMLButtonElement>;

/** How much of an answer goes into a short summary. */
const SHORT = 240;

/** The side thread of one agent message, under it: a read-only agent session that answers questions about that message. Draws nothing while there is none. */
@Component({
  selector: 'sy-side-thread',
  imports: [MdView, Spinner],
  templateUrl: './side-thread.html',
  styleUrl: './side-thread.css',
})
export class SideThread {
  private readonly injector = inject(Injector);
  private readonly drafts = inject(DraftStore);
  private readonly pins = inject(PinStore);
  private readonly requests = inject(Requests);

  readonly chatId = input.required<string>();
  /** The agent message it is about. */
  readonly message = input.required<ChatItemDto>();
  /** Null until the first question is asked. */
  readonly thread = input.required<SideDto | null>();
  /** The user closed it for good, which takes away the button they pressed. */
  readonly discarded = output<void>();

  private readonly draft = computed(() => this.drafts.of(this.chatId()));
  private readonly messageId = computed(() => this.message().id);
  protected readonly isOpen = computed(() => this.draft().threads.has(this.messageId()));
  protected readonly question = computed(() => this.draft().questions[this.messageId()] ?? '');
  /** Whether "Add to main" is showing its two choices. */
  protected readonly choosing = computed(() => this.draft().threadMenu === this.messageId());
  protected readonly about = computed(() => 'Side thread about: ' + firstWords(this.message().text));
  protected readonly answering = computed(() => ['WORKING', 'STARTING'].includes(this.thread()?.state ?? ''));
  private readonly answers = computed(() => (this.thread()?.items ?? []).filter((item) => item.kind === 'agent'));
  protected readonly hasAnswer = computed(() => this.answers().length > 0);
  protected readonly questionCount = computed(
    () => (this.thread()?.items ?? []).filter((item) => item.kind === 'user').length,
  );
  protected readonly lastAnswer = computed(() => firstWords(this.answers().at(-1)?.text ?? '…'));
  /** The answers of this thread that are in the main chat. */
  protected readonly pinned = computed(
    () =>
      new Set(
        (this.pins.pins()[this.chatId()] ?? []).filter((pin) => pin.anchorId === this.messageId()).map((pin) => pin.id),
      ),
  );

  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly summary = viewChild<Button>('summary');
  private readonly addToMain = viewChild<Button>('addToMain');
  private readonly firstChoice = viewChild<Button>('firstChoice');

  /** Shows the thread and puts the cursor in its input. */
  open(): void {
    this.drafts.change(this.chatId(), (draft) => ({ threads: new Set(draft.threads).add(this.messageId()) }));
    this.focusOnceDrawn(this.box);
  }

  protected collapse(): void {
    this.shut();
    this.focusOnceDrawn(this.summary);
  }

  protected discard(): void {
    this.shut();
    this.discarded.emit();
    this.requests.tell('sideClose', { taskId: this.chatId(), anchorId: this.messageId() });
  }

  protected type(text: string, chatId = this.chatId(), messageId = this.messageId()): void {
    this.drafts.change(chatId, (draft) => ({ questions: { ...draft.questions, [messageId]: text } }));
  }

  protected async ask(): Promise<void> {
    const chatId = this.chatId(),
      messageId = this.messageId(),
      text = this.question().trim();
    if (!text) return;
    this.type('');
    const reply = await this.requests.run('sideAsk', { taskId: chatId, anchorId: messageId, text });
    // Refused (still answering, agent stopped): give the question back, unless the next one has been started.
    if (reply === undefined && !this.drafts.of(chatId).questions[messageId]) this.type(text, chatId, messageId);
  }

  protected choose(): void {
    this.drafts.change(this.chatId(), () => ({ threadMenu: this.messageId() }));
    this.focusOnceDrawn(this.firstChoice);
  }

  /** Puts every question and answer in the main chat, for the agent to get with the next message. Done again, it replaces what was there. */
  protected addAll(mode: 'short' | 'whole'): void {
    for (const answer of this.answers()) {
      const line = answer.text.replace(/\s+/g, ' ').trim();
      const short = line.length > SHORT ? line.slice(0, SHORT) + '…' : line;
      this.pin(answer.id, mode === 'short' ? short : answer.text);
    }
    this.drafts.change(this.chatId(), () => ({ threadMenu: null }));
    this.focusOnceDrawn(this.addToMain);
  }

  protected togglePin(answer: { id: string; text: string }): void {
    if (this.pinned().has(this.pinId(answer.id))) this.pins.unpin(this.chatId(), this.pinId(answer.id));
    else this.pin(answer.id, answer.text);
  }

  protected pinId(answerId: string): string {
    return this.messageId() + ':' + answerId;
  }

  /** In the system browser: following it here would replace the app. */
  protected openLink(url: string): void {
    this.requests.tell('openLink', { url });
  }

  private pin(answerId: string, answer: string): void {
    const items = this.thread()?.items ?? [];
    const before = items.slice(
      0,
      items.findIndex((item) => item.id === answerId),
    );
    this.pins.pin(this.chatId(), {
      id: this.pinId(answerId),
      anchorId: this.messageId(),
      anchorText: this.message().text,
      question: before.filter((item) => item.kind === 'user').at(-1)?.text ?? '',
      answer,
    });
  }

  private shut(): void {
    this.drafts.change(this.chatId(), (draft) => ({
      threads: new Set([...draft.threads].filter((id) => id !== this.messageId())),
    }));
  }

  /** For a control that takes the place of the one just used, which would otherwise take the focus with it. */
  private focusOnceDrawn(control: Signal<ElementRef<HTMLElement> | undefined>): void {
    afterNextRender({ write: () => control()?.nativeElement.focus() }, { injector: this.injector });
  }
}
