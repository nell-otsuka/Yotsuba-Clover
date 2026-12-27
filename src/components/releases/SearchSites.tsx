import { Check, Loader2, TriangleAlert } from 'lucide-react';
import type { ReleaseSearchState } from '../../types';

interface SearchSitesProps {
  sites: ReleaseSearchState['sites'];
  isSearching: boolean;
}

export function SearchSites({ sites, isSearching }: SearchSitesProps) {
  return (
    <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-zinc-400">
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
          {state === 'failed' && <TriangleAlert className="h-3 w-3 shrink-0 text-amber-400" />}
          {state === 'done' && <Check className="h-3 w-3 text-emerald-400" />}
          {/* The reason waits for the results, so that nothing below moves before them */}
          <span>{state === 'failed' && !isSearching ? `${name} did not answer` : name}</span>
        </li>
      ))}
    </ul>
  );
}
