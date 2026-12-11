import { useEffect, useRef, useState } from 'react';
import { Check, Download } from 'lucide-react';
import { usePresence } from '../../hooks/usePresence';
import { MediaItem } from '../../types';
import { findSeasonDownload, isRunning } from '../../utils/downloads';
import { findNextSeason, groupEpisodesBySeason, SeasonGroup } from '../../utils/seasons';

interface SeasonPickerModalProps {
  item: MediaItem | null;
  onClose: () => void;
  onDownload: (item: MediaItem, seasons: number[]) => void;
}

function describeState(group: SeasonGroup, downloading: boolean): string {
  if (downloading) return 'Downloading';
  if (group.allReady) return 'Installed';
  return group.partial ? `${group.downloadedCount} of ${group.total} installed` : '';
}

function isDownloading(item: MediaItem, season: number): boolean {
  const download = findSeasonDownload(item.downloads, season);
  return Boolean(download && isRunning(download));
}

export function SeasonPickerModal({ item, onClose, onDownload }: SeasonPickerModalProps) {
  const lastItemRef = useRef(item);
  if (item) lastItemRef.current = item;
  const { mounted, closing } = usePresence(Boolean(item), 140);
  const [selected, setSelected] = useState<number[]>([]);
  const shown = item ?? lastItemRef.current;

  useEffect(() => {
    if (!item) return;
    const groups = groupEpisodesBySeason(item.episodes);
    const taken = groups.map((g) => g.seasonNum).filter((season) => isDownloading(item, season));
    const next = findNextSeason(groups, taken);
    setSelected(next === undefined ? [] : [next]);
  }, [item]);

  if (!mounted || !shown) return null;

  const toggle = (season: number) =>
    setSelected((prev) =>
      prev.includes(season) ? prev.filter((s) => s !== season) : [...prev, season]
    );

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md ${
        closing ? 'backdrop-exit' : 'backdrop-enter'
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="season-picker-title"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#111117] shadow-2xl ${
          closing ? 'modal-exit' : 'modal-enter'
        }`}
      >
        <div className="border-b border-white/[0.08] px-5 py-4">
          <h2 id="season-picker-title" className="font-display text-base font-bold text-white">
            Download {shown.title}
          </h2>
        </div>

        <div className="flex flex-col gap-1.5 overflow-y-auto p-3">
          {groupEpisodesBySeason(shown.episodes).map((group) => {
            const downloading = isDownloading(shown, group.seasonNum);
            const unavailable = group.allReady || downloading;
            const checked = selected.includes(group.seasonNum);
            return (
              <button
                key={group.seasonNum}
                role="checkbox"
                aria-checked={checked}
                disabled={unavailable}
                onClick={() => toggle(group.seasonNum)}
                className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                  checked
                    ? 'border-white/25 bg-white/[0.08]'
                    : 'border-white/[0.06] bg-white/[0.02] enabled:hover:border-white/15 enabled:hover:bg-white/[0.05]'
                } disabled:opacity-55`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                    checked ? 'bg-accent text-accent-fg border-transparent' : 'border-white/20'
                  }`}
                >
                  {checked && <Check className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-zinc-100">
                    Season {group.seasonNum}
                  </span>
                  <span className="block text-[11px] text-zinc-500">
                    {[group.year, group.total === 1 ? '1 episode' : `${group.total} episodes`]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-zinc-400">
                  {describeState(group, downloading)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex justify-end gap-2 border-t border-white/[0.08] px-5 py-4">
          <button
            onClick={onClose}
            className="glass-pill h-10 rounded-xl px-4 text-xs font-medium text-zinc-200"
          >
            Close
          </button>
          <button
            disabled={selected.length === 0 || closing}
            onClick={() => {
              onDownload(shown, [...selected].sort((a, b) => a - b));
              onClose();
            }}
            className="bg-accent text-accent-fg inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-opacity disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
        </div>
      </div>
    </div>
  );
}
