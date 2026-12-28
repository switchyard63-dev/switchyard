import { Service, signal } from '@angular/core';

export interface Pin {
  id: string;
  anchorId: string;
  anchorText: string;
  q: string;
  a: string;
  sent: boolean;
}

/** Pinned side-thread answers as one block of text for the agent: each message that was branched from, with its questions and answers. */
export function pinnedText(pins: readonly Pin[]): string {
  const groups = new Map<string, Pin[]>();
  for (const p of pins) groups.set(p.anchorId, [...(groups.get(p.anchorId) ?? []), p]);
  return [...groups.values()]
    .map(
      (g) =>
        'Context from a side thread about your earlier message "' +
        (g[0]?.anchorText ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) +
        '":\n' +
        g.map((p) => 'Q: ' + p.q.trim() + '\nA: ' + p.a.trim().slice(0, 1500)).join('\n'),
    )
    .join('\n\n');
}

/** Answers pinned from side threads, by chat ID. They ride along, unseen by the transcript, with the next message sent to the agent. */
@Service()
export class PinStore {
  private readonly all = signal<Record<string, readonly Pin[] | undefined>>({});
  readonly pins = this.all.asReadonly();

  isPinned(chatId: string, id: string): boolean {
    return (this.pins()[chatId] ?? []).some((p) => p.id === id);
  }

  /** Pinned again, an answer replaces the earlier copy and will be sent again. */
  pin(chatId: string, p: Omit<Pin, 'sent'>): void {
    this.change(chatId, (pins) => [...pins.filter((x) => x.id !== p.id), { ...p, sent: false }]);
  }

  unpin(chatId: string, id: string): void {
    this.change(chatId, (pins) => pins.filter((x) => x.id !== id));
  }

  /** The pins the next message should carry. */
  unsent(chatId: string): readonly Pin[] {
    return (this.pins()[chatId] ?? []).filter((p) => !p.sent);
  }

  /** Marks the pins a message carried. One pinned while that message was on its way was not in it, so it stays unsent. */
  markSent(chatId: string, carried: readonly Pin[]): void {
    this.change(chatId, (pins) => pins.map((p) => (carried.includes(p) ? { ...p, sent: true } : p)));
  }

  clear(chatId: string): void {
    this.all.update((all) => ({ ...all, [chatId]: undefined }));
  }

  private change(chatId: string, to: (pins: readonly Pin[]) => readonly Pin[]): void {
    this.all.update((all) => ({ ...all, [chatId]: to(all[chatId] ?? []) }));
  }
}
