import { Check, CheckCheck, EyeOff } from 'lucide-react';
import type { MarkChoice } from '../../api/libraryApi';
import type { EpisodeItem } from '../../types';
import type { MenuAction } from '../ui/ActionMenu';

export const MARK_WATCHED = { label: 'Mark as Watched', icon: Check };
export const MARK_NOT_WATCHED = { label: 'Mark as Not Watched', icon: EyeOff };

/** What the menu of an installed episode offers. `earlier` is what comes before it in the list. */
export function listEpisodeMarks(
  episode: EpisodeItem,
  earlier: EpisodeItem[],
  onMark: (choice: MarkChoice) => void
): MenuAction[] {
  const place = (ep: EpisodeItem) => ({ season: ep.season ?? 1, number: ep.number });
  const actions: MenuAction[] = [];
  if (!episode.watched) {
    actions.push({
      ...MARK_WATCHED,
      onSelect: () => onMark({ watched: true, episodes: [place(episode)] }),
    });
  }
  const open = earlier.filter((ep) => ep.downloaded && !ep.watched);
  if (open.length > 0) {
    actions.push({
      label: 'Mark as Watched Up to Here',
      icon: CheckCheck,
      onSelect: () => onMark({ watched: true, episodes: [...open, episode].map(place) }),
    });
  }
  if (episode.watched || episode.progressPct) {
    actions.push({
      ...MARK_NOT_WATCHED,
      onSelect: () => onMark({ watched: false, episodes: [place(episode)] }),
    });
  }
  return actions;
}
