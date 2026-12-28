import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { ChatState, ChatSubject, isBusy } from '../../../core/models/chat';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { DraftPaste, DraftStore } from '../../../core/state/chat/draft-store';
import { MessageQueue } from '../../../core/state/chat/message-queue';
import { Requests } from '../../../core/state/requests';
import { AttachmentList } from './attachment-list';
import { Attachments } from './attachments';
import { ChatUsage } from './chat-usage';
import { OwnCommands } from './own-commands';
import { QueuedMessages } from './queued-messages';
import { SlashCommand, allCommands, complete, matchingCommands, slashWordAt } from './slash-commands';
import { SlashMenu, optionId } from './slash-menu';

const PLACEHOLDERS: Partial<Record<ChatState, string>> = {
  READY: 'Ask anything…',
  STARTING: 'The agent is working. Type to queue a message…',
  WORKING: 'The agent is working. Type to queue a message…',
  WAITING: 'Waiting for your answer above. You can queue a message too',
};

/** A longer paste is held beside the message, so the box stays small. */
const isLong = (text: string) => text.length > 1200 || text.split('\n').length > 12;

function asBlock(paste: DraftPaste): string {
  const fence = paste.text.includes('```') ? '~~~~' : '```';
  return `${paste.name} (${paste.lines} lines):\n${fence}\n${paste.text}\n${fence}`;
}

let composers = 0;

/** Where the user writes to the agent: the message box, what goes with the message, and what is still waiting to be sent. */
@Component({
  selector: 'sy-composer',
  imports: [AttachmentList, ChatUsage, QueuedMessages, SlashMenu],
  templateUrl: './composer.html',
  styleUrl: './composer.css',
})
export class Composer {
  private readonly attachments = inject(Attachments);
  private readonly chats = inject(ChatStore);
  private readonly drafts = inject(DraftStore);
  private readonly messages = inject(MessageQueue);
  private readonly ownCommands = inject(OwnCommands);
  private readonly requests = inject(Requests);

  readonly task = input.required<ChatSubject>();
  /** A message was sent or queued. */
  readonly sent = output<void>();
  /** The Models tab is wanted, by a command that was typed. */
  readonly modelsAsked = output<void>();

  /** The ID on its own: a state push replaces the Task object many times a second, and per-Task state must not reset with it. */
  protected readonly chatId = computed(() => this.task().id);
  private readonly chat = computed(() => this.chats.of(this.chatId()));
  private readonly draft = computed(() => this.drafts.of(this.chatId()));
  protected readonly text = computed(() => this.draft().text);
  protected readonly busy = computed(() => isBusy(this.chat()?.state));
  protected readonly canType = computed(() => this.chat()?.state === 'READY' || this.busy());
  protected readonly canSend = computed(() => {
    const { text, files, pastes } = this.draft();
    return this.canType() && (!!text.trim() || files.length > 0 || pastes.length > 0);
  });
  protected readonly placeholder = computed(
    () => PLACEHOLDERS[this.chat()?.state ?? 'STOPPED'] ?? 'Start the agent to chat',
  );

  private readonly box = viewChild.required<ElementRef<HTMLTextAreaElement>>('box');
  /** Where the text cursor is, so that a "/command" can be completed anywhere in the message. */
  private readonly cursor = linkedSignal({
    source: this.chatId,
    computation: () => untracked(this.text).length,
  });

  protected readonly menuId = `slash-menu-${++composers}`;
  protected readonly optionId = optionId;
  private readonly slashWord = computed(() => slashWordAt(this.text(), this.cursor()));
  /** Start of a "/word" whose menu was closed with Escape. Typing again opens it. */
  private readonly closedAt = linkedSignal({ source: this.chatId, computation: () => -1 });
  private readonly commands = computed(() => allCommands(this.chat()?.commands ?? []));
  /** The commands in the menu, which is open when there are any. It works while the agent is busy too: the message is queued. */
  protected readonly slash = computed(() => {
    const at = this.slashWord();
    if (!at || at.start === this.closedAt() || !this.canType()) return [];
    return matchingCommands(this.commands(), this.text(), at);
  });
  private readonly chosen = linkedSignal({ source: this.chatId, computation: () => 0 });
  protected readonly active = computed(() => Math.min(this.chosen(), this.slash().length - 1));

  protected typed(box: HTMLTextAreaElement): void {
    this.write(box.value);
    this.followCursor(box);
    this.closedAt.set(-1);
  }

  protected followCursor(box: HTMLTextAreaElement): void {
    if (box.value !== this.text()) return; // the box has not caught up with a change made in code yet: its cursor is stale
    this.cursor.set(box.selectionStart);
  }

  protected keydown(event: KeyboardEvent): void {
    if (this.slash().length && this.menuKey(event)) event.preventDefault();
    else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void this.send(); // shows its own error
    }
  }

  /** Returns false for a key that the open menu has no use for. */
  private menuKey(event: KeyboardEvent): boolean {
    const list = this.slash();
    const at = this.active();
    const word = this.slashWord();
    const marked = list[at];
    if (!marked) return false;
    if (event.key === 'ArrowDown') this.chosen.set((at + 1) % list.length);
    else if (event.key === 'ArrowUp') this.chosen.set((at - 1 + list.length) % list.length);
    else if (event.key === 'Escape') this.closedAt.set(word?.start ?? -1);
    else if (event.key === 'Tab') this.pick(marked);
    // A command that is typed in full is sent.
    else if (event.key === 'Enter' && !event.shiftKey && word?.word.toLowerCase() !== marked.name.toLowerCase())
      this.pick(marked);
    else return false;
    return true;
  }

  protected pick(command: SlashCommand): void {
    const at = this.slashWord();
    if (!at) return;
    if (command.own) {
      this.write('');
      this.ownCommands.run(command.name, this.task(), this.showModels);
      return;
    }
    const { text, cursor } = complete(this.text(), at, command);
    this.write(text);
    this.chosen.set(0);
    this.cursor.set(cursor);
    this.focusBox();
    this.box().nativeElement.setSelectionRange(cursor, cursor);
  }

  protected paste(event: ClipboardEvent): void {
    const pictures = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (pictures.length) this.attachments.add(this.chatId(), pictures);
    else if (isLong(text)) this.drafts.addPaste(this.chatId(), 'Pasted text', text);
    else return;
    event.preventDefault();
  }

  protected attach(picker: HTMLInputElement): void {
    this.attachments.add(this.chatId(), [...(picker.files ?? [])]);
    picker.value = ''; // so that the same file can be picked again
  }

  protected async send(): Promise<void> {
    if (!this.canSend() || this.ranOwnCommand()) return;
    const chatId = this.chatId(); // the Task can change while the message is on its way
    const message = this.drafts.takeMessage(chatId);
    this.showText();
    const text = [message.text.trim(), ...message.pastes.map(asBlock)].filter(Boolean).join('\n\n');
    for (const file of message.files)
      if (file.mime.startsWith('image/')) this.chats.setThumbnail(chatId, file.name, file.url);
    const images = message.files.map(({ name, mime, url }) => ({ name, mime, data: url.slice(url.indexOf(',') + 1) }));
    this.sent.emit();
    if (this.chat()?.state !== 'READY') this.messages.enqueue(chatId, text, images);
    else if (!(await this.messages.send(chatId, text, images))) this.drafts.giveBack(chatId, message);
  }

  /** Does what the message says when it is a command of Switchyard's own, and nothing else. */
  private ranOwnCommand(): boolean {
    const { text, files, pastes } = this.draft();
    const name = /^\/(\S+)$/.exec(text.trim())?.[1]?.toLowerCase();
    if (!name || files.length || pastes.length) return false;
    if (this.chat()?.commands?.some((command) => command.name.toLowerCase() === name)) return false;
    if (!this.ownCommands.run(name, this.task(), this.showModels)) return false;
    this.write('');
    return true;
  }

  protected stop(): void {
    this.requests.tell('chatCancel', { taskId: this.chatId() });
  }

  /** Also for when a button beside the box has taken itself away, and the focus with it. */
  protected focusBox(): void {
    this.box().nativeElement.focus();
  }

  private readonly showModels = (): void => this.modelsAsked.emit();

  private write(text: string): void {
    this.drafts.change(this.chatId(), () => ({ text }));
    this.showText();
  }

  /** Puts the draft in the box without waiting for the next render, or a key pressed before it would bring the old text back. */
  private showText(): void {
    const box = this.box().nativeElement;
    if (box.value !== this.text()) box.value = this.text();
  }
}
