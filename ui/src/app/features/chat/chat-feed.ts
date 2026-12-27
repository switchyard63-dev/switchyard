import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  TemplateRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { ChatItemDto, ChatSubject, SideDto, isBusy, isInterruption } from '../../core/models/chat';
import { ChatStore } from '../../core/state/chat-store';
import { Clock } from '../../core/state/clock';
import { DraftStore } from '../../core/state/draft-store';
import { PinStore } from '../../core/state/pin-store';
import { Preferences } from '../../core/state/preferences';
import { ElapsedPipe } from '../../shared/format/duration';
import { ImagePreview } from '../../shared/ui/image-preview';
import { AgentMessage } from './agent-message';
import { firstWords } from './first-words';
import { Thought } from './thought';
import { ToolCall } from './tool-call';
import { Row, groupRows } from './tool-rows';
import { ToolRun } from './tool-run';
import { UserMessage } from './user-message';

/** What the feed hands to the template that draws the side thread under an agent message. */
export interface ThreadContext {
  it: ChatItemDto;
  sd: SideDto | null;
}

/** Empty thoughts, empty messages and tool calls with nothing to show would only add blank gaps. */
function isWorthShowing(it: ChatItemDto): boolean {
  if (it.kind === 'thought' || it.kind === 'agent') return it.text.trim().length > 0;
  if (it.kind === 'tool') return !!(it.title || it.toolKind || it.diffs.length || it.output || it.permission);
  return true;
}

/**
 * The conversation, oldest first. It keeps the newest in view unless the reader has scrolled up.
 * A log that says nothing by itself: AgentAnnouncements tells screen readers about replies, and a live log would read them twice.
 */
@Component({
  selector: 'sy-chat-feed',
  imports: [NgTemplateOutlet, AgentMessage, ElapsedPipe, ImagePreview, Thought, ToolCall, ToolRun, UserMessage],
  templateUrl: './chat-feed.html',
  styleUrl: './chat-feed.css',
})
export class ChatFeed {
  private readonly chats = inject(ChatStore);
  private readonly drafts = inject(DraftStore);
  protected readonly pins = inject(PinStore);
  protected readonly toolView = inject(Preferences).toolView;

  readonly task = input.required<ChatSubject>();
  /** Draws the side thread of an agent message, or nothing when it has none. */
  readonly thread = input.required<TemplateRef<ThreadContext>>();
  /** The user wants the agent started, or with `fresh` a new conversation. */
  readonly started = output<{ fresh: boolean }>();
  /** The user wants to ask about the agent message with this ID. */
  readonly threadAsked = output<string>();

  protected readonly chatId = computed(() => this.task().id);
  protected readonly chat = computed(() => this.chats.of(this.chatId()));
  protected readonly now = inject(Clock).everySecond(() => this.chat()?.state === 'WORKING');
  protected readonly busy = computed(() => isBusy(this.chat()?.state));
  protected readonly notRunning = computed(() => {
    const chat = this.chat();
    return !chat || (chat.state === 'STOPPED' && !chat.items.length);
  });
  protected readonly rows = computed<Row[]>(() => {
    const items = (this.chat()?.items ?? []).filter(isWorthShowing);
    return this.toolView() === 'classic'
      ? items.map((it, i) => ({ key: it.id, it, last: i === items.length - 1 }))
      : groupRows(items);
  });
  protected readonly canBranch = computed(() => {
    const state = this.chat()?.state;
    return !this.task().ghost && !this.task().inTerminal && !!state && state !== 'STOPPED' && state !== 'ERROR';
  });
  /** How many questions each side thread has, by the message it is about. */
  protected readonly questions = computed<Record<string, number | undefined>>(() =>
    Object.fromEntries(
      Object.entries(this.chat()?.sides ?? {}).map(([id, side]) => [
        id,
        side.items.filter((i) => i.kind === 'user').length,
      ]),
    ),
  );
  protected readonly openThreads = computed(() => this.drafts.of(this.chatId()).threads);
  /** The picture shown large. */
  protected readonly picture = linkedSignal<string, string | null>({ source: this.chatId, computation: () => null });
  protected readonly isInterruption = isInterruption;
  protected readonly firstWords = firstWords;

  private readonly feed = viewChild.required<ElementRef<HTMLElement>>('feed');
  /** Where the reader stopped, by chat ID. A chat that is not in here follows new content. */
  private readonly stoppedAt = new Map<string, number>();
  private showing = '';

  constructor() {
    afterRenderEffect(() => {
      const id = this.chatId();
      this.chat();
      untracked(() => this.keepPlace(id));
    });
  }

  /** Goes on following new content, also when the reader had scrolled up. */
  follow(): void {
    this.stoppedAt.delete(this.chatId());
  }

  protected scrolled(feed: HTMLElement): void {
    if (feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80) this.follow();
    else this.stoppedAt.set(this.chatId(), feed.scrollTop);
  }

  private keepPlace(id: string): void {
    const feed = this.feed().nativeElement;
    const place = this.stoppedAt.get(id);
    if (place === undefined) feed.scrollTop = feed.scrollHeight;
    else if (this.showing !== id) feed.scrollTop = place;
    this.showing = id;
  }
}
