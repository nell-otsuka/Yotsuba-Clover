import { Languages, Settings, Subtitles } from 'lucide-react';
import { PopoverPanel } from '../../components/ui/PopoverPanel';
import { AUDIO_TRACKS, PLAYBACK_SPEEDS, SUB_TRACKS } from '../../hooks/usePlayer';

export type PlayerPopoverId = 'sub' | 'audio' | 'settings' | 'external' | null;

export interface TrackOption {
  id: string;
  label: string;
  shortLabel: string;
}

interface PlayerMenusProps {
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  subOptions?: TrackOption[];
  audioOptions?: TrackOption[];
  subTrack: string;
  onSelectSub: (trackId: string) => void;
  audioTrack: string;
  onSelectAudio: (trackId: string) => void;
  speedIdx: number;
  onSelectSpeedIdx: (idx: number) => void;
  autoPlay: boolean;
  onToggleAutoPlay: () => void;
  autoSkipIntro: boolean;
  onToggleAutoSkipIntro: () => void;
  autoNext: boolean;
  onToggleAutoNext: () => void;
}

const DEFAULT_SUB_OPTIONS: TrackOption[] = SUB_TRACKS.map((t) => ({
  id: t,
  label: t,
  shortLabel: t === 'Off' ? 'Off' : t.includes('ASS') ? 'EN ASS' : 'EN SRT',
}));

const DEFAULT_AUDIO_OPTIONS: TrackOption[] = AUDIO_TRACKS.map((a) => ({
  id: a,
  label: a,
  shortLabel: a.startsWith('Japanese') ? 'JP' : 'EN',
}));

export function PlayerMenus({
  openMenu,
  onToggleMenu,
  subOptions = DEFAULT_SUB_OPTIONS,
  audioOptions = DEFAULT_AUDIO_OPTIONS,
  subTrack,
  onSelectSub,
  audioTrack,
  onSelectAudio,
  speedIdx,
  onSelectSpeedIdx,
  autoPlay,
  onToggleAutoPlay,
  autoSkipIntro,
  onToggleAutoSkipIntro,
  autoNext,
  onToggleAutoNext,
}: PlayerMenusProps) {
  const activeSub = subOptions.find((s) => s.id === subTrack);
  const activeAudio = audioOptions.find((a) => a.id === audioTrack);

  return (
    <>
      {/* Subtitles */}
      <div className="relative">
        <button
          onClick={() => onToggleMenu(openMenu === 'sub' ? null : 'sub')}
          title="Subtitles"
          className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors ${
            subTrack !== 'Off' && subTrack !== 'off'
              ? 'bg-white/15 text-white'
              : 'text-zinc-400 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Subtitles className="h-4 w-4" />
          <span className="hidden md:inline">{activeSub?.shortLabel || 'Off'}</span>
        </button>
        <PopoverPanel
          open={openMenu === 'sub'}
          direction="up"
          className="absolute bottom-10 right-0 z-50 max-h-64 w-60 origin-bottom-right overflow-y-auto rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl"
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Subtitles
          </div>
          {subOptions.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                onSelectSub(t.id);
                onToggleMenu(null);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                subTrack === t.id
                  ? 'bg-accent text-accent-fg'
                  : 'text-zinc-200 hover:bg-white/10'
              }`}
            >
              <span className="truncate">{t.label}</span>
            </button>
          ))}
        </PopoverPanel>
      </div>

      {/* Audio */}
      <div className="relative">
        <button
          onClick={() => onToggleMenu(openMenu === 'audio' ? null : 'audio')}
          title="Audio Track"
          className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/15 hover:text-white"
        >
          <Languages className="h-4 w-4" />
          <span className="hidden md:inline">{activeAudio?.shortLabel || 'AUD'}</span>
        </button>
        <PopoverPanel
          open={openMenu === 'audio'}
          direction="up"
          className="absolute bottom-10 right-0 z-50 max-h-64 w-56 origin-bottom-right overflow-y-auto rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl"
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Audio Track
          </div>
          {audioOptions.map((a) => (
            <button
              key={a.id}
              onClick={() => {
                onSelectAudio(a.id);
                onToggleMenu(null);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                audioTrack === a.id
                  ? 'bg-accent text-accent-fg'
                  : 'text-zinc-200 hover:bg-white/10'
              }`}
            >
              <span className="truncate">{a.label}</span>
            </button>
          ))}
        </PopoverPanel>
      </div>

      {/* Playback Settings */}
      <div className="relative">
        <button
          onClick={() => onToggleMenu(openMenu === 'settings' ? null : 'settings')}
          title="Playback Settings"
          className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
            openMenu === 'settings'
              ? 'bg-white/20 text-white'
              : 'text-zinc-200 hover:bg-white/15 hover:text-white'
          }`}
        >
          <Settings className="h-4 w-4" />
        </button>
        <PopoverPanel
          open={openMenu === 'settings'}
          direction="up"
          className="absolute bottom-10 right-0 z-50 w-64 origin-bottom-right rounded-xl border border-white/15 bg-[#111117] p-2 shadow-2xl"
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Playback
          </div>
          <button
            onClick={onToggleAutoPlay}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
          >
            <span>Autoplay</span>
            <span className={`font-semibold ${autoPlay ? 'text-accent' : 'text-zinc-500'}`}>
              {autoPlay ? 'On' : 'Off'}
            </span>
          </button>
          <button
            onClick={onToggleAutoSkipIntro}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
          >
            <span>Auto Skip Intro</span>
            <span className={`font-semibold ${autoSkipIntro ? 'text-accent' : 'text-zinc-500'}`}>
              {autoSkipIntro ? 'On' : 'Off'}
            </span>
          </button>
          <button
            onClick={onToggleAutoNext}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
          >
            <span>Auto Next Episode</span>
            <span className={`font-semibold ${autoNext ? 'text-accent' : 'text-zinc-500'}`}>
              {autoNext ? 'On' : 'Off'}
            </span>
          </button>
          <div className="my-1.5 h-px bg-white/[0.08]" />
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-xs text-zinc-400">Speed</span>
            <div className="flex items-center gap-1">
              {PLAYBACK_SPEEDS.map((s, idx) => (
                <button
                  key={s}
                  onClick={() => onSelectSpeedIdx(idx)}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                    speedIdx === idx
                      ? 'bg-accent text-accent-fg'
                      : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>
        </PopoverPanel>
      </div>
    </>
  );
}
