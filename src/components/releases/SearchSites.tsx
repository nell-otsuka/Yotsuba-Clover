import { useId, useState } from 'react';
import { Check, Loader2, TriangleAlert } from 'lucide-react';
import { ReleaseSearchState } from '../../types';

interface SearchSitesProps {
  sites: ReleaseSearchState['sites'];
  isSearching: boolean;
}

function FailedSiteTooltip({ name, tooltipId }: { name: string; tooltipId: string }) {
  const [align, setAlign] = useState<'left' | 'right'>('left');

  const updateAlign = (el: HTMLElement) => {
    if (typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const dialogRect = el.closest('[role="dialog"]')?.getBoundingClientRect();
    const boundaryLeft = dialogRect?.left ?? 0;
    const boundaryRight = dialogRect?.right ?? window.innerWidth;
    setAlign(
      rect.left + 120 > boundaryRight && rect.right - 120 >= boundaryLeft ? 'right' : 'left'
    );
  };

  return (
    <span className="group relative inline-flex items-center">
      <button
        type="button"
        aria-label={`${name}: did not answer`}
        aria-describedby={tooltipId}
        onMouseEnter={(e) => updateAlign(e.currentTarget)}
        onFocus={(e) => updateAlign(e.currentTarget)}
        className="peer inline-flex h-4 w-4 items-center justify-center rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60"
      >
        <TriangleAlert className="h-3 w-3 text-amber-400" />
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className={`pointer-events-none absolute top-full z-40 mt-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#111117] px-2.5 py-1 text-[11px] font-medium text-amber-200 opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100 peer-focus-visible:opacity-100 ${
          align === 'right' ? 'right-0' : 'left-0'
        }`}
      >
        Did not answer
      </span>
    </span>
  );
}

export function SearchSites({ sites, isSearching }: SearchSitesProps) {
  const baseId = useId();

  return (
    <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs sm:pt-1 text-zinc-400">
      {sites.length === 0 && isSearching && (
        <li className="inline-flex items-center gap-1.5">
          <Loader2 className="h-3 w-3 animate-spin" />
          Starting the search
        </li>
      )}
      {sites.map(({ name, state }, index) => (
        <li
          key={name}
          className={`inline-flex items-center gap-1.5 ${state === 'failed' ? 'text-amber-300' : ''}`}
        >
          {state === 'searching' && <Loader2 className="h-3 w-3 animate-spin" />}
          {state === 'failed' && <FailedSiteTooltip name={name} tooltipId={`${baseId}-${index}`} />}
          {state === 'done' && <Check className="h-3 w-3 text-emerald-400" />}
          <span>{name}</span>
        </li>
      ))}
    </ul>
  );
}
