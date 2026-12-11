/** Runs work with the same key one after another, and everything else at the same time. */
export class KeyedQueue {
  private readonly last = new Map<string, Promise<unknown>>();

  run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const result = (this.last.get(key) ?? Promise.resolve()).then(work, work);
    this.last.set(key, result);
    void result
      .catch(() => {})
      .finally(() => {
        if (this.last.get(key) === result) this.last.delete(key);
      });
    return result;
  }
}
