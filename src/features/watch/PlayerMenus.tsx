import { Languages, Settings, Subtitles } from 'lucide-react';
import { AUDIO_TRACKS, PLAYBACK_SPEEDS, SUB_TRACKS } from '../../hooks/usePlayer';

export type PlayerPopoverId = 'sub' | 'audio' | 'settings' | 'external' | null;

interface PlayerMenusProps {
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  subTrack: string;
  onSelectSub: (track: string) => void;
  audioTrack: string;
  onSelectAudio: (track: string) => void;
  speedIdx: number;
  onSelectSpeedIdx: (idx: number) => void;
  autoPlay: boolean;
  onToggleAutoPlay: () => void;
  autoSkipIntro: boolean;
  onToggleAutoSkipIntro: () => void;
  autoNext: boolean;
  onToggleAutoNext: () => void;
}

export function PlayerMenus({
  openMenu,
  onToggleMenu,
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
  return (
    <>
      {/* Subtitles */}
      <div className="relative">
        <button
          onClick={() => onToggleMenu(openMenu === 'sub' ? null : 'sub')}
          title="Subtitles"
          className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors ${
            subTrack !== 'Off'
              ? 'bg-white/15 text-white'
              : 'text-zinc-400 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Subtitles className="h-4 w-4" />
          <span className="hidden md:inline">
            {subTrack === 'Off' ? 'Off' : subTrack.includes('ASS') ? 'EN ASS' : 'EN SRT'}
          </span>
        </button>
        {openMenu === 'sub' && (
          <div className="absolute bottom-10 right-0 z-50 w-52 rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl">
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Subtitles
            </div>
            {SUB_TRACKS.map((t) => (
              <button
                key={t}
                onClick={() => {
                  onSelectSub(t);
                  onToggleMenu(null);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                  subTrack === t
                    ? 'bg-accent text-accent-fg font-semibold'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <span>{t}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Audio */}
      <div className="relative">
        <button
          onClick={() => onToggleMenu(openMenu === 'audio' ? null : 'audio')}
          title="Audio Track"
          className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/15 hover:text-white"
        >
          <Languages className="h-4 w-4" />
          <span className="hidden md:inline">
            {audioTrack.startsWith('Japanese') ? 'JP' : 'EN'}
          </span>
        </button>
        {openMenu === 'audio' && (
          <div className="absolute bottom-10 right-0 z-50 w-48 rounded-xl border border-white/15 bg-[#111117] p-1.5 shadow-2xl">
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Audio Track
            </div>
            {AUDIO_TRACKS.map((a) => (
              <button
                key={a}
                onClick={() => {
                  onSelectAudio(a);
                  onToggleMenu(null);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                  audioTrack === a
                    ? 'bg-accent text-accent-fg font-semibold'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <span>{a}</span>
              </button>
            ))}
          </div>
        )}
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
        {openMenu === 'settings' && (
          <div className="absolute bottom-10 right-0 z-50 w-64 rounded-xl border border-white/15 bg-[#111117] p-2 shadow-2xl">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Playback
            </div>
            <button
              onClick={onToggleAutoPlay}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
            >
              <span>Autoplay</span>
              <span className={autoPlay ? 'text-accent font-semibold' : 'text-zinc-500'}>
                {autoPlay ? 'On' : 'Off'}
              </span>
            </button>
            <button
              onClick={onToggleAutoSkipIntro}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
            >
              <span>Auto Skip Intro</span>
              <span className={autoSkipIntro ? 'text-accent font-semibold' : 'text-zinc-500'}>
                {autoSkipIntro ? 'On' : 'Off'}
              </span>
            </button>
            <button
              onClick={onToggleAutoNext}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
            >
              <span>Auto Next Episode</span>
              <span className={autoNext ? 'text-accent font-semibold' : 'text-zinc-500'}>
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
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      speedIdx === idx
                        ? 'bg-accent text-accent-fg font-bold'
                        : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
