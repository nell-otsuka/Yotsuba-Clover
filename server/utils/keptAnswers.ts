/** How long lists and searches are kept, for everyone on this server. */
export const LIST_TTL_MS = 10 * 60_000;
export const SEARCH_TTL_MS = 60 * 60_000;

/** The same search for the same words, whatever the keyboard made of them. */
export const normalizeSearch = (query: string) =>
  query.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

interface Kept<T> {
  at: number;
  value: T;
}

/**
 * Keeps answers for a while, and asks only once when several want the same at the same time. When
 * there is no new answer, the last one is better than none.
 */
export class KeptAnswers<T> {
  private readonly kept = new Map<string, Kept<T>>();
  private readonly running = new Map<string, Promise<T>>();

  constructor(private readonly maxAnswers = 200) {}

  async get(key: string, ttlMs: number, ask: () => Promise<T>): Promise<T> {
    const known = this.kept.get(key);
    if (known && Date.now() - known.at < ttlMs) return known.value;
    let answer = this.running.get(key);
    if (!answer) {
      answer = ask().finally(() => this.running.delete(key));
      this.running.set(key, answer);
    }
    try {
      const value = await answer;
      this.keep(key, value);
      return value;
    } catch (err) {
      if (known) return known.value;
      throw err;
    }
  }

  private keep(key: string, value: T): void {
    this.kept.delete(key);
    this.kept.set(key, { at: Date.now(), value });
    if (this.kept.size > this.maxAnswers) this.kept.delete(this.kept.keys().next().value as string);
  }
}

/** Seerr refuses these signs as they are, and `encodeURIComponent` leaves them. */
export const encodeQuery = (text: string): string =>
  encodeURIComponent(text).replace(/[!'()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);
