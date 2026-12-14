export interface WatchSpot {
  itemId: string;
  season?: number;
  episode?: number;
}

export interface PeerPick extends WatchSpot {
  /** Picked on purpose, rather than what they had open when joining. */
  chosen: boolean;
}

export type PickReaction =
  { kind: 'follow'; season: number; episode: number } | { kind: 'tell' } | { kind: 'none' };

/**
 * What to do when someone else in the room picks something: follow a picked episode of the
 * show playing here, say what they watch when it is something else, and nothing when it is
 * what plays here already.
 */
export function reactToPick(pick: PeerPick, here: WatchSpot): PickReaction {
  if (pick.itemId !== here.itemId) return { kind: 'tell' };
  if (pick.episode === undefined) return { kind: 'none' };
  const season = pick.season ?? 1;
  if (season === (here.season ?? 1) && pick.episode === here.episode) return { kind: 'none' };
  return pick.chosen ? { kind: 'follow', season, episode: pick.episode } : { kind: 'tell' };
}
