import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { ChatItemDto, ChatSubject, isBusy, isInterruption } from '../../core/models/chat';
import { ChatStore } from '../../core/state/chat/chat-store';
import { Clock } from '../../core/state/clock';
import { DraftStore } from '../../core/state/chat/draft-store';
import { PinStore } from '../../core/state/chat/pin-store';
import { Preferences } from '../../core/state/preferences';
import { ElapsedPipe } from '../../shared/format/duration';
import { ImagePreview } from '../../shared/ui/image-preview';
import { AgentMessage } from './transcript/agent-message';
import { firstWords } from './transcript/first-words';
import { SideThread } from './side-thread';
import { Thought } from './transcript/thought';
import { ToolCall } from './tools/tool-call';
import { Row, groupRows } from './tools/tool-rows';
import { ToolRun } from './tools/tool-run';
import { UserMessage } from './transcript/user-message';
import { Spinner } from '../../shared/ui/status/spinner';

/** Empty thoughts, empty messages and tool calls with nothing to show would only add blank gaps. */
function isWorthShowing(item: ChatItemDto): boolean {
  if (item.kind === 'thought' || item.kind === 'agent') return item.text.trim().length > 0;
  if (item.kind === 'tool')
    return !!(item.title || item.toolKind || item.diffs.length || item.output || item.permission);
  return true;
}

/**
 * The conversation, oldest first. It keeps the newest in view unless the reader has scrolled up.
 * A log that says nothing by itself: AgentAnnouncements tells screen readers about replies, and a live log would read them twice.
 */
@Component({
  selector: 'sy-chat-feed',
  imports: [AgentMessage, ElapsedPipe, ImagePreview, SideThread, Spinner, Thought, ToolCall, ToolRun, UserMessage],
  templateUrl: './chat-feed.html',
  styleUrl: './chat-feed.css',
})
export class ChatFeed {
  private readonly chats = inject(ChatStore);
  private readonly drafts = inject(DraftStore);
  protected readonly pins = inject(PinStore);
  protected readonly toolView = inject(Preferences).toolView;

  readonly task = input.required<ChatSubject>();
  /** The user wants the agent started, or with `fresh` a new conversation. */
  readonly started = output<{ fresh: boolean }>();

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
      ? items.map((item, index) => ({ key: item.id, item, last: index === items.length - 1 }))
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
        side.items.filter((item) => item.kind === 'user').length,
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
    // Where the feed is scrolled to is kept by the browser, and its height is known only once the new content is drawn.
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

  protected planMark(status: string): string {
    if (status === 'completed') return '✓';
    return status === 'in_progress' ? '…' : '';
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
