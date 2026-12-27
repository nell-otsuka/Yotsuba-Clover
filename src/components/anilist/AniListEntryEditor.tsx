import { ReactNode, useRef } from 'react';
import type {
  AniListEntry,
  AniListMedia,
  AniListScoreFormat,
  AniListStatus,
} from '../../api/anilistApi';
import { ordinal, SCORES, STATUS_LABELS, withProgress, withStatus } from '../../utils/anilist';
import { NumberStepper } from '../ui/NumberStepper';
import { SelectMenu } from '../ui/SelectMenu';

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

function Row({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col">
        <span className="text-sm text-zinc-300">{label}</span>
        {note && <span className="text-xs text-zinc-500">{note}</span>}
      </span>
      <div className="w-44">{children}</div>
    </div>
  );
}

/** Status, progress, rewatches and score of one entry on the user's list. */
export function AniListEntryEditor({
  media,
  entry,
  scoreFormat,
  isMovie,
  onChange,
}: AniListEntryEditorProps) {
  const total = media.episodes;
  const isRewatching = entry?.status === 'REPEATING';
  const { max, step, names } = SCORES[scoreFormat];
  const score = entry?.score ?? 0;
  // Completed changes the progress and the rewatches, so changing one's mind brings both back
  const beforeRef = useRef<AniListEntry | null>(null);
  const isCompleted = entry?.status === 'COMPLETED';
  const before = isCompleted && beforeRef.current ? { ...beforeRef.current, score } : null;

  const change = (next: AniListEntry) => {
    if (next.status === 'COMPLETED' && !isCompleted) beforeRef.current = entry;
    onChange(next);
  };

  const setStatus = (status: AniListStatus) => {
    if (status === entry?.status) return;
    if (before && status === before.status) return change(before);
    // What was just completed starts over, anything else goes on where it was
    const isRewatch = status === 'REPEATING' && before?.status !== 'REPEATING';
    change(withStatus(isRewatch ? entry : (before ?? entry), status, total));
  };

  const setProgress = (progress: number) =>
    change(withProgress(before?.status === 'REPEATING' ? before : entry, progress, total));

  const setRepeat = (repeat: number) => {
    if (!entry) return;
    beforeRef.current = null;
    onChange({ ...entry, repeat });
  };

  return (
    <div className="mt-4 flex flex-col gap-3">
      <Row label="Status">
        <SelectMenu<AniListStatus | ''>
          ariaLabel="Status on AniList"
          value={entry?.status ?? ''}
          valueLabel={entry ? undefined : 'Not on Your List'}
          options={STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] }))}
          onChange={(status) => status && setStatus(status)}
          isField
        />
      </Row>
      {!isMovie && total !== 1 && (
        <Row label="Episode">
          <NumberStepper
            ariaLabel="Episode"
            value={entry?.progress ?? 0}
            max={total ?? undefined}
            suffix={total ? `/ ${total}` : undefined}
            onChange={setProgress}
          />
        </Row>
      )}
      <Row
        label="Rewatches"
        note={isRewatching ? `${ordinal((entry.repeat ?? 0) + 1)} Rewatch Running` : undefined}
      >
        <NumberStepper
          ariaLabel="Rewatches"
          value={entry?.repeat ?? 0}
          disabled={!entry}
          onChange={setRepeat}
        />
      </Row>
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
