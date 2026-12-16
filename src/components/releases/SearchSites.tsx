import { Check, Loader2, TriangleAlert } from 'lucide-react';
import { ReleaseSearchState } from '../../types';

interface SearchSitesProps {
  sites: ReleaseSearchState['sites'];
  isSearching: boolean;
}

export function SearchSites({ sites, isSearching }: SearchSitesProps) {
  return (
    <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-1.5 pt-1 text-xs text-zinc-400">
      {sites.length === 0 && isSearching && (
        <li className="inline-flex items-center gap-1.5">
          <Loader2 className="h-3 w-3 animate-spin" />
          Starting the search
        </li>
      )}
      {sites.map(({ name, state }) => (
        <li
          key={name}
          className={`inline-flex items-center gap-1.5 ${state === 'failed' ? 'text-amber-300' : ''}`}
        >
          {state === 'searching' && <Loader2 className="h-3 w-3 animate-spin" />}
          {state === 'failed' && (
            <span className="group relative inline-flex items-center">
              <TriangleAlert className="h-3 w-3 text-amber-400" />
              <span
                role="tooltip"
                className="pointer-events-none absolute left-0 top-full z-40 mt-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#111117] px-2.5 py-1 text-[11px] font-medium text-amber-200 opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100"
              >
                Did not answer
              </span>
            </span>
          )}
          {state === 'done' && <Check className="h-3 w-3 text-emerald-400" />}
          <span>{name}</span>
        </li>
      ))}
    </ul>
  );
}
