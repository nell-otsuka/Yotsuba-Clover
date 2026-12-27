import type { AniListEdit, AniListEntry } from './anilistProgress.js';

/**
 * AniList can have one season as several entries, one after the other. Here it is always one: what
 * they say is added up, and a change is spread over all of them.
 */
export interface SeasonPart {
  mediaId: number;
  /** How many episodes of the season come before it. */
  offset: number;
  episodes: number | null;
  entry: AniListEntry | null;
}

type Edits = Map<number, AniListEdit>;

const toEdit = (entry: AniListEntry): AniListEdit => ({
  status: entry.status,
  progress: entry.progress,
  repeat: entry.repeat ?? 0,
  score: entry.score ?? 0,
});

/** The part someone is at: the one that is watched again, or else the last one that was started. */
function findCurrent(parts: SeasonPart[]): SeasonPart | undefined {
  return (
    parts.find(({ entry }) => entry?.status === 'REPEATING') ??
    parts
      .filter(({ entry }) => entry && (entry.status !== 'PLANNING' || entry.progress > 0))
      .at(-1)
  );
}

/** The one entry of the whole season. */
export function joinEntries(parts: SeasonPart[]): AniListEdit | null {
  const listed = parts.flatMap(({ entry }) => entry ?? []);
  if (listed.length === 0) return null;
  const shared = {
    // While a part is still to be seen again, the season is too
    repeat: Math.min(...listed.map((entry) => entry.repeat ?? 0)),
    score: listed.find((entry) => entry.score)?.score ?? 0,
  };
  const current = findCurrent(parts);
  if (!current) return { status: 'PLANNING', progress: 0, ...shared };
  const { status, progress } = current.entry!;
  const next = parts[parts.indexOf(current) + 1];
  if (status !== 'COMPLETED' || !next) {
    return { status, progress: current.offset + progress, ...shared };
  }
  // Between two parts
  return { status: next.entry?.status ?? 'CURRENT', progress: next.offset, ...shared };
}

/**
 * What every part has to say, so together they are what the user set. `seen` are the parts that a
 * running rewatch is through with.
 */
export function splitEdit(edit: AniListEdit, parts: SeasonPart[]): { edits: Edits; seen: number[] } {
  const before = joinEntries(parts);
  const at =
    edit.status === 'COMPLETED'
      ? parts.length
      : Math.max(1, parts.filter((part) => part.offset <= edit.progress).length) - 1;
  const isRewatch = edit.status === 'REPEATING';
  const isMoved = edit.status !== before?.status || edit.progress !== before.progress;
  const isRecounted =
    edit.repeat !== before?.repeat || (isMoved && (isRewatch || before.status === 'REPEATING'));

  const edits: Edits = new Map();
  parts.forEach((part, i) => {
    const { mediaId, entry, episodes, offset } = part;
    const old = entry && toEdit(entry);
    const end = episodes ?? Math.max(old?.progress ?? 0, edit.progress - offset);
    const next: AniListEdit = old ? { ...old } : { ...edit, repeat: 0 };
    if (isMoved) {
      if (i < at || (i > at && isRewatch)) {
        Object.assign(next, { status: 'COMPLETED', progress: end });
      } else if (i === at) {
        Object.assign(next, { status: edit.status, progress: edit.progress - offset });
      } else if (old) {
        Object.assign(next, { status: 'PLANNING', progress: 0 });
      }
    }
    // A later part comes on the list once it is reached
    if (!old && (!isMoved || i > at)) return;
    if (isRecounted) next.repeat = edit.repeat + (isRewatch && i < at ? 1 : 0);
    if (edit.score !== before?.score) next.score = edit.score;
    const isSame =
      old && (Object.keys(next) as (keyof AniListEdit)[]).every((key) => next[key] === old[key]);
    if (!isSame) edits.set(mediaId, next);
  });

  const isOver = !['REPEATING', 'PAUSED', 'DROPPED'].includes(edit.status);
  const seen = parts.filter((_, i) => isOver || (isRewatch && i < at)).map((part) => part.mediaId);
  return { edits, seen };
}
