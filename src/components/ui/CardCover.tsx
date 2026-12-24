import { ReactNode } from 'react';
import { Play } from 'lucide-react';
import { MediaImage } from './MediaImage';

/** The one look of every round button on a card. */
export const CARD_BUTTON_CLASS =
  'pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full shadow-xl transition-[scale,background-color,border-color] duration-200 hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black';

export function PlayIcon() {
  return <Play className="ml-0.5 h-5 w-5 fill-current" />;
}

interface CardCoverProps {
  src?: string | null;
  /** Shape of the picture, such as `aspect-video`. */
  className: string;
  progressPct?: number;
  /** Buttons in the middle, shown on hover. */
  actions?: ReactNode;
  /** Also show them on touch screens, where nothing can hover. */
  actionsOnTouch?: boolean;
  /** Badges on the picture. */
  children?: ReactNode;
}

/** The picture of a card. Its parent needs `group`, so the zoom and the buttons follow the hover. */
export function CardCover({
  src,
  className,
  progressPct = 0,
  actions,
  actionsOnTouch = false,
  children,
}: CardCoverProps) {
  return (
    <div
      className={`pointer-events-none relative z-10 w-full overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-900/90 transition-[border-color,box-shadow] duration-300 group-hover:border-white/25 group-hover:shadow-[0_14px_38px_-12px_rgba(0,0,0,0.85)] ${className}`}
    >
      <MediaImage
        src={src}
        loading="lazy"
        imgClassName="h-full w-full object-cover transition-[scale,opacity] duration-500 ease-out group-hover:scale-[1.04]"
      />
      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
      {children}
      {actions && (
        <div
          className={`card-actions absolute inset-0 [@media(hover:hover)]:bg-black/35 items-center justify-center gap-2.5 transition-opacity duration-200 ${
            actionsOnTouch ? 'flex' : 'hidden'
          }`}
        >
          {actions}
        </div>
      )}
      {progressPct > 0 && (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
          <div className="bg-accent h-full" style={{ width: `${progressPct}%` }} />
        </div>
      )}
    </div>
  );
}
