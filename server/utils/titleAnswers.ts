/** Remembers slow answers about titles for a while, and asks only once at the same time. */
export class TitleAnswers<T> {
  private readonly known = new Map<string, { at: number; answer: Promise<T> }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxTitles = 200
  ) {}

  /** `forget` is for answers that miss something, so the next visit asks again. */
  get(id: string, find: (forget: () => void) => Promise<T>): Promise<T> {
    const known = this.known.get(id);
    if (known && Date.now() - known.at < this.ttlMs) return known.answer;
    this.known.delete(id);
    const forget = () => this.known.delete(id);
    const answer = find(forget);
    this.known.set(id, { at: Date.now(), answer });
    answer.catch(forget);
    if (this.known.size > this.maxTitles) this.known.delete(this.known.keys().next().value as string);
    return answer;
  }
}
