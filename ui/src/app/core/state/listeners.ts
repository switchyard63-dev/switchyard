/** Whoever wants to be told of something at once, each time. An effect would run later, and only once for several changes in a row. */
export class Listeners<Arguments extends unknown[]> {
  private readonly all = new Set<(...news: Arguments) => void>();

  /** Returns a function that stops the listening. */
  add(listener: (...news: Arguments) => void): () => void {
    this.all.add(listener);
    return () => this.all.delete(listener);
  }

  tell(...news: Arguments): void {
    for (const listener of [...this.all]) listener(...news);
  }
}
