/**
 * Keeps a library reload from replacing watch progress that is newer than the reload.
 *
 * Every local change and every save is stamped with a rising number. A reload notes the number
 * when it starts; when it lands, a title that changed after that, or still has a save in flight,
 * keeps its local progress.
 */
export class WatchSaveGuard {
  private stamp = 0;
  private titles = new Map<string, { pending: number; changedAt: number }>();

  private entry(id: string) {
    let entry = this.titles.get(id);
    if (!entry) {
      entry = { pending: 0, changedAt: 0 };
      this.titles.set(id, entry);
    }
    return entry;
  }

  /** The progress of a title changed here. */
  changed(id: string): void {
    this.entry(id).changedAt = ++this.stamp;
  }

  /** A save for a title started. */
  saveStarted(id: string): void {
    this.entry(id).pending++;
    this.changed(id);
  }

  /** A save for a title finished, whether it worked or not. */
  saveEnded(id: string): void {
    const entry = this.entry(id);
    entry.pending = Math.max(0, entry.pending - 1);
    this.changed(id);
  }

  /** Call when a reload starts; pass the result to `keepsLocal` when it lands. */
  reloadStarted(): number {
    return this.stamp;
  }

  /** True when a reload that started at `since` must not replace this title's progress. */
  keepsLocal(id: string, since: number): boolean {
    const entry = this.titles.get(id);
    return Boolean(entry && (entry.pending > 0 || entry.changedAt > since));
  }
}
