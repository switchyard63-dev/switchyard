/**
 * Replies can land in a different order from the requests. Take a check with `ask()` as each request goes out, and call it when the reply
 * lands: it says false if a newer request about the same thing has already been answered. An older reply that lands first still counts,
 * so a list that is refreshed faster than it loads is not left empty.
 */
export class ReplyOrder {
  private asked = 0;
  private readonly answered = new Map<string, number>();

  ask(about: string): () => boolean {
    const mine = ++this.asked;
    return () => {
      if (mine < (this.answered.get(about) ?? 0)) return false;
      this.answered.set(about, mine);
      return true;
    };
  }
}
