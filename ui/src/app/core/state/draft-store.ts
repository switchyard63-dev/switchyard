import { Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { AppStore } from './app-store';

export interface DraftFile {
  id: number;
  name: string;
  mime: string;
  url: string;
}
export interface DraftPaste {
  id: number;
  name: string;
  text: string;
  lines: number;
}

/** A message being written. */
export interface DraftMessage {
  text: string;
  files: DraftFile[];
  /** Long pastes and dropped text files, shown as chips so the box stays small and the chat history stays readable. */
  pastes: DraftPaste[];
}

/** Everything typed, attached or opened in one chat and not sent yet. */
export interface ChatDraft extends DraftMessage {
  /** Questions typed in side threads, by the id of the message the thread branches from. */
  questions: Record<string, string | undefined>;
  /** The open comment box on a changed file, and what is typed in it. */
  comment: {
    key: string;
    text: string;
  } | null;
  /** The paste chip whose text is showing. */
  peek: number | null;
  /** Tool calls and thoughts that are expanded. */
  open: ReadonlySet<string>;
  /** Runs of tool calls flipped away from their automatic open or closed state. */
  flipped: ReadonlySet<string>;
  /** The kind of step picked in each run, by run key. */
  chips: Record<string, string>;
  /** Pasted blocks expanded in sent messages. */
  blocks: ReadonlySet<string>;
  threads: ReadonlySet<string>;
  /** The thread whose "Add to main" choices (short summary / whole thread) are showing. */
  threadMenu: string | null;
}

const EMPTY: ChatDraft = {
  text: '',
  files: [],
  pastes: [],
  questions: {},
  comment: null,
  peek: null,
  open: new Set(),
  flipped: new Set(),
  chips: {},
  blocks: new Set(),
  threads: new Set(),
  threadMenu: null,
};

/**
 * Unsent work by chat ID (a Task's or a ghost chat's), so that it can never turn up in, or be sent to, another agent.
 * Kept in memory only, because it can hold sensitive text: it lasts until the IDE window closes.
 */
@Service()
export class DraftStore {
  private readonly app = inject(AppStore);
  private readonly drafts = signal<Record<string, ChatDraft | undefined>>({});
  /** Counts for the whole window, not per chat view: a draft outlives the view it was made in, and its ids must stay unique. */
  private seq = 0;
  private known = new Set<string>();
  /** Chats that have ended. A file still being read for one of them must not bring its draft back. */
  private readonly ended = new Set<string>();

  private readonly liveIds = computed(() => {
    const s = this.app.state();
    return s && new Set([...s.tasks.map((t) => t.id), ...(s.ghosts ?? []).map((g) => g.id)]);
  });

  constructor() {
    // Follows the plugin's state rather than the Discard and Close buttons, so a refused request keeps the draft and any other way of ending a chat drops it.
    effect(() => {
      const live = this.liveIds();
      if (live) untracked(() => this.dropEnded(live));
    });
  }

  of(chatId: string): ChatDraft {
    return this.drafts()[chatId] ?? EMPTY;
  }

  /** Changes part of one chat's draft; the rest stays as it is. */
  change(chatId: string, part: (d: ChatDraft) => Partial<ChatDraft>): void {
    if (this.ended.has(chatId)) return;
    this.drafts.update((all) => {
      const d = all[chatId] ?? EMPTY;
      return { ...all, [chatId]: { ...d, ...part(d) } };
    });
  }

  /** Opens what is shut and shuts what is open. */
  toggle(chatId: string, what: 'open' | 'flipped' | 'blocks', key: string): void {
    this.change(chatId, (d) => {
      const next = new Set(d[what]);
      if (!next.delete(key)) next.add(key);
      return { [what]: next };
    });
  }

  addFile(chatId: string, f: Omit<DraftFile, 'id'>): void {
    this.change(chatId, (d) => ({ files: [...d.files, { ...f, id: ++this.seq }] }));
  }

  addPaste(chatId: string, name: string, text: string): void {
    const body = text.replace(/\s+$/, '');
    this.change(chatId, (d) => ({
      pastes: [...d.pastes, { id: ++this.seq, name, text: body, lines: body.split('\n').length }],
    }));
  }

  /** Empties the message box and returns what was in it. What is open in the chat, and anything typed in side threads, is not part of the message and stays. */
  takeMessage(chatId: string): DraftMessage {
    const { text, files, pastes } = this.of(chatId);
    this.change(chatId, () => ({ text: '', files: [], pastes: [], peek: null }));
    return { text, files, pastes };
  }

  /** Puts a message that could not be sent back in the box, unless a new one has been started there. Files added since are kept with it. */
  giveBack(chatId: string, m: DraftMessage): void {
    this.change(chatId, (d) =>
      d.text.trim() ? {} : { text: m.text, files: [...m.files, ...d.files], pastes: [...m.pastes, ...d.pastes] },
    );
  }

  /** Drops the draft of a chat that is closed for good. */
  drop(chatId: string): void {
    this.dropAll([chatId]);
  }

  private dropEnded(live: Set<string>): void {
    for (const id of live) this.ended.delete(id);
    const gone = [...this.known].filter((id) => !live.has(id));
    this.known = live;
    if (gone.length) this.dropAll(gone);
  }

  private dropAll(gone: string[]): void {
    for (const id of gone) this.ended.add(id);
    this.drafts.update((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !this.ended.has(id))));
  }
}
