import { useEffect, useState } from 'react';
import { CardCover } from '../../components/ui/CardCover';
import { useContextMenuTrigger } from '../../components/ui/contextMenuTrigger';
import { useMediaMenu } from '../../components/ui/MediaMenuContext';
import { ScrollRow } from '../../components/ui/ScrollRow';
import { CardWatchButton } from '../../components/ui/WatchButton';
import type { MediaItem } from '../../types';
import { describePart, formatAgo, RecentAddition } from '../../utils/downloads';
import { canWatch } from '../../utils/watchAction';

const REFRESH_NOW_MS = 30_000;

interface RecentAdditionsProps {
  additions: RecentAddition[];
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
}

function RecentAdditionTile({
  addition,
  now,
  onOpenItem,
  onWatchItem,
}: {
  addition: RecentAddition;
  now: number;
  onOpenItem: (item: MediaItem) => void;
  onWatchItem: (item: MediaItem) => void;
}) {
  const { item, title, season, episodes, addedAt } = addition;
  const mediaMenu = useMediaMenu();
  const parts = season === null ? ['Movie'] : describePart(season, [], episodes, item?.joined);
  const contextHandlers = useContextMenuTrigger(() =>
    item && mediaMenu
      ? mediaMenu.getTitleActions(item, {
          subtitle: parts.join(' '),
          onOpen: onOpenItem,
          onWatch: onWatchItem,
        })
      : null
  );

  return (
    <div {...contextHandlers} className="context-menu-target group relative w-[164px] shrink-0 sm:w-[168px]">
      <button
        type="button"
        onClick={() => item && onOpenItem(item)}
        disabled={!item}
        aria-label={`Open ${title}`}
        className="absolute inset-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
      />
      <CardCover
        src={item?.poster}
        className="aspect-[2/3]"
        actions={item && canWatch(item) && <CardWatchButton item={item} onWatch={onWatchItem} />}
      />
      <div className="pointer-events-none relative mt-2.5 flex flex-col gap-0.5 px-0.5">
        <h3 className="truncate text-[13px] font-medium text-zinc-100">
          {item?.title ?? title}
        </h3>
        <p className="flex gap-x-2 whitespace-nowrap text-[11px] text-zinc-400">
          {parts.map((part, i) => (
            <span key={part} className={i === 0 ? 'shrink-0' : 'truncate'}>
              {part}
            </span>
          ))}
        </p>
        <p className="text-[11px] text-zinc-500">
          {item ? formatAgo(addedAt, now) : 'Almost ready'}
        </p>
      </div>
    </div>
  );
}

export function RecentAdditions({ additions, onOpenItem, onWatchItem }: RecentAdditionsProps) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), REFRESH_NOW_MS);
    return () => window.clearInterval(id);
  }, []);

  return (
    <ScrollRow
      label="Recently added"
      className="gap-4"
      arrowOffsetClass="top-[114px] sm:top-[126px]"
    >
      {additions.map((addition) => (
        <RecentAdditionTile
          key={`${addition.title}-${addition.season}-${addition.addedAt}`}
          addition={addition}
          now={now}
          onOpenItem={onOpenItem}
          onWatchItem={onWatchItem}
        />
      ))}
    </ScrollRow>
  );
}
