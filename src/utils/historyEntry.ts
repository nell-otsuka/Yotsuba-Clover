/** What the app keeps on each browser history entry. */
export interface HistoryEntry {
  idx: number;
  scrollY: number;
  /** Address of the entry right below this one, when the app added it. */
  from?: string;
  /** The extra entry of an open window, see `windowHistory.ts`. */
  isWindow?: true;
}

export function readHistoryEntry(raw: unknown): HistoryEntry {
  const value = (raw ?? {}) as Partial<HistoryEntry>;
  const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  return {
    idx: isNumber(value.idx) ? value.idx : 0,
    scrollY: isNumber(value.scrollY) ? value.scrollY : 0,
    ...(typeof value.from === 'string' ? { from: value.from } : {}),
  };
}

/**
 * Going "up" to a page, or to one of its seasons, is a step back when that is right below, so
 * history never loops.
 */
export function isRightBelow(entry: HistoryEntry, url: string): boolean {
  return entry.idx > 0 && (entry.from === url || Boolean(entry.from?.startsWith(`${url}?`)));
}
