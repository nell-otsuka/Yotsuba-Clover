import { ChevronLeft, ChevronRight } from 'lucide-react';
import { buildPageTokens } from '../../utils/pagination';

interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export function Pagination({ page, totalPages, onPageChange }: PaginationProps) {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  if (safeTotal <= 1) return null;

  const currentPage = Math.min(Math.max(1, Math.floor(page)), safeTotal);
  const tokens = buildPageTokens(currentPage, safeTotal);

  return (
    <nav
      aria-label="Pagination"
      className="mt-2 flex items-center justify-center gap-1.5 select-none"
    >
      <button
        type="button"
        onClick={() => onPageChange(Math.max(1, currentPage - 1))}
        disabled={currentPage <= 1}
        aria-label="Previous page"
        className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:pointer-events-none disabled:opacity-35"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Previous</span>
      </button>

      <div className="hidden items-center gap-1 sm:flex">
        {tokens.map((token, index) =>
          token === 'ellipsis' ? (
            <span
              key={`ellipsis-${index}`}
              aria-hidden="true"
              className="flex h-9 w-8 items-center justify-center text-xs text-zinc-500"
            >
              ...
            </span>
          ) : (
            <button
              key={token}
              type="button"
              onClick={() => onPageChange(token)}
              aria-current={token === currentPage ? 'page' : undefined}
              aria-label={`Page ${token}`}
              className={`flex h-9 min-w-9 items-center justify-center rounded-xl border px-2.5 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 ${
                token === currentPage
                  ? 'bg-accent text-accent-fg border-transparent'
                  : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {token}
            </button>
          )
        )}
      </div>

      <span className="flex h-9 items-center px-3 text-xs font-medium tabular-nums text-zinc-300 sm:hidden">
        Page {currentPage} of {safeTotal}
      </span>

      <button
        type="button"
        onClick={() => onPageChange(Math.min(safeTotal, currentPage + 1))}
        disabled={currentPage >= safeTotal}
        aria-label="Next page"
        className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:pointer-events-none disabled:opacity-35"
      >
        <span className="hidden sm:inline">Next</span>
        <ChevronRight className="h-3.5 w-3.5" />
      </button>
    </nav>
  );
}
