import { useEffect, useRef, useState } from 'react';
import { Clapperboard, ExternalLink, X } from 'lucide-react';
import { ModalShell } from '../../components/modals/ModalShell';
import { CLOSE_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import { usePresence } from '../../hooks/usePresence';
import { MediaItem } from '../../types';

const PLAYER_ORIGIN = 'https://www.youtube-nocookie.com';

interface TrailerButtonProps {
  item: MediaItem;
  /** On small screens there is only an icon, unless nothing else stands in the row. */
  isAlone?: boolean;
}

export function TrailerButton({ item, isAlone = false }: TrailerButtonProps) {
  const [open, setOpen] = useState(false);
  const { mounted, closing } = usePresence(open, 140);
  const { trailers } = item;

  if (trailers?.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Trailer"
        title="Trailer"
        // Keeps its place until the trailers are known, so the buttons beside it do not move
        className={`${SECONDARY_BUTTON_CLASS} ${isAlone ? '' : 'max-lg:w-11 max-lg:px-0'} ${
          trailers ? '' : 'invisible'
        }`}
      >
        <Clapperboard className="h-4 w-4 text-zinc-400" />
        <span className={isAlone ? '' : 'max-lg:hidden'}>Trailer</span>
      </button>
      <ModalShell
        mounted={mounted}
        closing={closing}
        onClose={() => setOpen(false)}
        ariaLabelledBy="trailer-title"
        zIndexClass="z-[70]"
        backdropClassName="items-center justify-center p-3 sm:p-6"
        // As large as fits, with room for the title above the picture
        panelClassName="w-full max-w-[min(72rem,calc((100dvh-6.5rem)*16/9))] overflow-hidden rounded-2xl border border-white/15 bg-[#111117] shadow-2xl"
      >
        <Trailer title={item.title} trailers={trailers ?? []} onClose={() => setOpen(false)} />
      </ModalShell>
    </>
  );
}

interface TrailerProps {
  title: string;
  trailers: string[];
  onClose: () => void;
}

function Trailer({ title, trailers, onClose }: TrailerProps) {
  const [index, setIndex] = useState(0);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const key = trailers[index];

  // Some may not be shown outside of YouTube, or were taken down
  useEffect(() => {
    const send = (message: object) =>
      frameRef.current?.contentWindow?.postMessage(JSON.stringify(message), PLAYER_ORIGIN);
    // The player says nothing until it is asked, and only hears it once it has started
    const asking = window.setInterval(() => send({ event: 'listening' }), 250);
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== PLAYER_ORIGIN || e.source !== frameRef.current?.contentWindow) return;
      window.clearInterval(asking);
      if (typeof e.data !== 'string') return;
      if (e.data.includes('"onReady"')) {
        send({ event: 'command', func: 'addEventListener', args: ['onError'] });
      } else if (e.data.includes('"onError"')) {
        setIndex((i) => Math.min(i + 1, trailers.length - 1));
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.clearInterval(asking);
      window.removeEventListener('message', onMessage);
    };
  }, [key, trailers.length]);

  return (
    <>
      <div className="flex items-center gap-2 py-2 pl-4 pr-2">
        <h2
          id="trailer-title"
          className="min-w-0 flex-1 truncate font-display text-base font-bold text-white"
        >
          {title}
        </h2>
        <a
          href={`https://www.youtube.com/watch?v=${key}`}
          target="_blank"
          rel="noreferrer"
          aria-label="Open on YouTube"
          title="Open on YouTube"
          className={CLOSE_BUTTON_CLASS}
        >
          <ExternalLink className="h-4 w-4" />
        </a>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <iframe
        key={key}
        ref={frameRef}
        title={`Trailer of ${title}`}
        src={`${PLAYER_ORIGIN}/embed/${key}?autoplay=1&enablejsapi=1&playsinline=1&rel=0&origin=${encodeURIComponent(window.location.origin)}`}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="block aspect-video w-full bg-black"
      />
    </>
  );
}
