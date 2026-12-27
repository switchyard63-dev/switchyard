/** Whoever wants to be told of something at once, each time. An effect would run later, and only once for several changes in a row. */
export class Listeners<T extends unknown[]> {
  private readonly all = new Set<(...news: T) => void>();

  /** Returns a function that stops the listening. */
  add(listener: (...news: T) => void): () => void {
    this.all.add(listener);
    return () => this.all.delete(listener);
  }

  tell(...news: T): void {
    for (const listener of [...this.all]) listener(...news);
  }
}
