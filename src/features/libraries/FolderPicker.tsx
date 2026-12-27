import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, CornerLeftUp, Folder } from 'lucide-react';
import type { FolderListing, MediaLibrary } from '../../api/settingsApi';
import { CLOSE_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { OVERLAY_HEADER_CLASS, OVERLAY_TITLE_CLASS } from '../../components/ui/overlayClasses';
import { getFolders } from '../../hooks/useHostAdmin';

interface FolderPickerProps {
  /** Folder of another library. New ones are mostly next to it. */
  near?: string;
  libraries: MediaLibrary[];
  chosen: string[];
  onPick: (path: string) => void;
  onBack: () => void;
}

const ROW =
  'flex h-12 w-full items-center gap-3 px-4 text-left text-xs text-zinc-200 transition-colors hover:bg-white/[0.04] hover:text-white';

/** `/media/tv` to `/media`, and `D:\Shows` to `D:\`. */
function parentOf(path: string): string {
  const parent = path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '');
  return /^[a-z]:$/i.test(parent) ? `${parent}\\` : parent;
}

/** Walks through the folders Jellyfin can see. Stands in the place of the library form. */
export function FolderPicker({ near, libraries, chosen, onPick, onBack }: FolderPickerProps) {
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState('');
  const requestRef = useRef(0);

  const open = useCallback(async (path: string, fallback?: string) => {
    const request = ++requestRef.current;
    setError('');
    try {
      const next = await getFolders(path).catch((err) =>
        fallback === undefined ? Promise.reject(err) : getFolders('')
      );
      if (request === requestRef.current) setListing(next);
    } catch (err) {
      if (request !== requestRef.current) return;
      setError(err instanceof Error ? err.message : 'Jellyfin does not answer');
    }
  }, []);

  useEffect(() => {
    void open(near ? parentOf(near) : '', '');
    return () => {
      requestRef.current += 1;
    };
  }, [open, near]);

  const path = listing?.path ?? '';
  const owner = libraries.find(({ folders }) => folders.includes(path));
  const isAdded = chosen.includes(path);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={`${OVERLAY_HEADER_CLASS} pt-3 pb-3 pl-3.5`}>
        <button type="button" onClick={onBack} aria-label="Back" className={CLOSE_BUTTON_CLASS}>
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className={`${OVERLAY_TITLE_CLASS} leading-tight`}>Add Folder</h2>
          <p className="truncate text-xs text-zinc-400" title={path}>
            {path || 'Drives'}
          </p>
        </div>
      </div>

      <div className="h-80 min-h-0 overflow-y-auto">
        {listing && (
          <ul className="flex flex-col divide-y divide-white/[0.06]">
            {listing.parent !== null && (
              <li>
                <button type="button" onClick={() => void open(listing.parent!)} className={ROW}>
                  <CornerLeftUp className="h-4 w-4 shrink-0 text-zinc-400" />
                  Up
                </button>
              </li>
            )}
            {listing.folders.map((folder) => {
              const usedBy = libraries.find(({ folders }) => folders.includes(folder.path));
              return (
                <li key={folder.path}>
                  <button type="button" onClick={() => void open(folder.path)} className={ROW}>
                    <Folder className="h-4 w-4 shrink-0 text-zinc-400" />
                    <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                    {usedBy && (
                      <span className="max-w-[40%] shrink-0 truncate text-[11px] text-zinc-500">
                        {usedBy.name}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {listing && listing.folders.length === 0 && (
          <p className="px-4 py-4 text-xs text-zinc-500">No folders in here</p>
        )}
        {error && (
          <p role="alert" className="px-4 py-4 text-xs text-red-300">
            {error}
          </p>
        )}
      </div>

      <div className="border-t border-white/[0.08] p-4">
        <button
          type="button"
          disabled={!path || Boolean(owner) || isAdded}
          onClick={() => onPick(path)}
          className="bg-accent text-accent-fg h-11 w-full truncate rounded-xl px-4 text-sm font-semibold transition-opacity disabled:opacity-50"
        >
          {owner ? `Already in ${owner.name}` : isAdded ? 'Already Added' : 'Use This Folder'}
        </button>
      </div>
    </div>
  );
}
