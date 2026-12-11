import { Check, Loader2, TriangleAlert } from 'lucide-react';
import { ReleaseSearchState } from '../../types';

interface SearchSitesProps {
  sites: ReleaseSearchState['sites'];
  isSearching: boolean;
}

export function SearchSites({ sites, isSearching }: SearchSitesProps) {
  return (
    <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-zinc-400">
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
          {state === 'failed' && <TriangleAlert className="h-3 w-3" />}
          {state === 'done' && <Check className="h-3 w-3 text-emerald-400" />}
          {state === 'failed' ? `${name} did not answer` : name}
        </li>
      ))}
    </ul>
  );
}
