import { MonitorPlay } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import type { MpvScreenOptions } from '../../hooks/useMpvScreen';
import { useMpvScreen } from '../../hooks/useMpvScreen';

interface MpvScreenProps {
  image: string;
  options: MpvScreenOptions;
  /** Go back to watching in the app. */
  onWatchHere: () => void;
}

/** Takes the video's place while the episode plays in MPV. */
export function MpvScreen({ image, options, onWatchHere }: MpvScreenProps) {
  useMpvScreen(options);
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <MediaImage
        src={image}
        skeleton={false}
        className="absolute inset-0 h-full w-full bg-black"
        imgClassName="h-full w-full object-cover opacity-20"
      />
      <div className="relative flex flex-col items-center gap-3 px-4 text-center">
        <MonitorPlay className="h-9 w-9 text-zinc-300" />
        <p className="font-display text-base font-bold text-white">
          {options.itemId ? 'Playing in MPV' : 'Opening MPV'}
        </p>
        <button
          type="button"
          onClick={onWatchHere}
          className="glass-pill h-9 rounded-xl px-4 text-xs font-medium text-zinc-200 hover:text-white"
        >
          Watch Here Instead
        </button>
      </div>
    </div>
  );
}
