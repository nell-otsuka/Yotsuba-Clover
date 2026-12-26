import { ReactNode, useRef } from 'react';
import {
  AniListEntry,
  AniListMedia,
  AniListScoreFormat,
  AniListStatus,
} from '../../api/anilistApi';
import { SCORES, STATUS_LABELS, withProgress, withStatus } from '../../utils/anilist';
import { NumberStepper } from '../ui/NumberStepper';

interface AniListEntryEditorProps {
  media: AniListMedia;
  entry: AniListEntry | null;
  scoreFormat: AniListScoreFormat;
  isMovie: boolean;
  onChange: (entry: AniListEntry) => void;
}

const STATUSES: AniListStatus[] = [
  'CURRENT',
  'PLANNING',
  'COMPLETED',
  'PAUSED',
  'DROPPED',
  'REPEATING',
];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-zinc-300">{label}</span>
      <div className="w-44">{children}</div>
    </div>
  );
}

/** Status, progress and score of one entry on the user's list. */
export function AniListEntryEditor({
  media,
  entry,
  scoreFormat,
  isMovie,
  onChange,
}: AniListEntryEditorProps) {
  const total = media.episodes;
  const { max, step, names } = SCORES[scoreFormat];
  const score = entry?.score ?? 0;
  // Completed raises the progress, so changing one's mind brings back what it was
  const progressBefore = useRef<number | null>(null);

  const setStatus = (status: AniListStatus) => {
    if (status === entry?.status) return;
    const next = withStatus(entry, status, total);
    if (status === 'COMPLETED') progressBefore.current = entry?.progress ?? 0;
    else if (
      entry?.status === 'COMPLETED' &&
      status !== 'REPEATING' &&
      progressBefore.current !== null
    ) {
      next.progress = progressBefore.current;
    }
    onChange(next);
  };

  return (
    <div className="mt-4 flex flex-col gap-3">
      <div role="radiogroup" aria-label="Status on AniList" className="grid grid-cols-3 gap-2">
        {STATUSES.map((status) => {
          const isActive = entry?.status === status;
          return (
            <button
              key={status}
              type="button"
              role="radio"
              aria-checked={isActive}
              onClick={() => setStatus(status)}
              className={`h-9 rounded-xl border px-1 text-xs font-medium transition-colors pointer-coarse:h-10 ${
                isActive
                  ? 'bg-accent text-accent-fg border-transparent'
                  : 'border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/10'
              }`}
            >
              {STATUS_LABELS[status]}
            </button>
          );
        })}
      </div>
      {!isMovie && total !== 1 && (
        <Row label="Episode">
          <NumberStepper
            ariaLabel="Episode"
            value={entry?.progress ?? 0}
            max={total ?? undefined}
            suffix={total ? `/ ${total}` : undefined}
            onChange={(progress) => onChange(withProgress(entry, progress, total))}
          />
        </Row>
      )}
      <Row label="Score">
        <NumberStepper
          ariaLabel="Score"
          value={score}
          max={max}
          step={step}
          valueLabel={names && (names[score - 1] ?? 'No Score')}
          emptyLabel="No Score"
          suffix={`/ ${max}`}
          disabled={!entry}
          onChange={(next) => entry && onChange({ ...entry, score: next })}
        />
      </Row>
    </div>
  );
}
