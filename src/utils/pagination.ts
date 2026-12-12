/**
 * Divisible by 2, 3, 4, 5, and 6 so every full page fills complete grid rows
 * at every responsive column count without orphan cards.
 */
export const COLLECTION_PAGE_SIZE = 60;

export type PageToken = number | 'ellipsis';

export interface PageSlice<T> {
  items: T[];
  page: number;
  totalPages: number;
}

export function getPageSlice<T>(items: T[], page: number, pageSize: number): PageSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const safePage = Math.min(totalPages, Math.max(1, Math.floor(page) || 1));
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page: safePage,
    totalPages,
  };
}

export function buildPageTokens(current: number, total: number): PageToken[] {
  const safeTotal = Math.max(1, Math.floor(total));
  const safeCurrent = Math.min(safeTotal, Math.max(1, Math.floor(current) || 1));

  if (safeTotal <= 7) {
    return Array.from({ length: safeTotal }, (_, i) => i + 1);
  }

  if (safeCurrent <= 4) {
    return [1, 2, 3, 4, 5, 'ellipsis', safeTotal];
  }

  if (safeCurrent >= safeTotal - 3) {
    return [1, 'ellipsis', safeTotal - 4, safeTotal - 3, safeTotal - 2, safeTotal - 1, safeTotal];
  }

  return [1, 'ellipsis', safeCurrent - 1, safeCurrent, safeCurrent + 1, 'ellipsis', safeTotal];
}
