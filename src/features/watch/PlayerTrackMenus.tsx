import { useState } from 'react';
import { AudioLines, ChevronLeft, Settings, Subtitles } from 'lucide-react';
import type { SubtitleSize } from '../../types';
import { SUBTITLE_SIZES } from '../../utils/subtitles';
import type { PlayerPopoverId, TrackOption } from './PlayerMenuPrimitives';
import {
  MenuPanel,
  MenuTriggerButton,
  ToggleRow,
  TrackOptionButton,
} from './PlayerMenuPrimitives';

export interface PlayerSubtitleMenuState {
  options?: TrackOption[];
  track: string;
  size: SubtitleSize;
  keepHonorifics: boolean;
  keepSoundDescriptions: boolean;
  onSelect: (trackId: string) => void;
  onSelectSize: (size: SubtitleSize) => void;
  onToggleHonorifics: (keep: boolean) => void;
  onToggleSoundDescriptions: (keep: boolean) => void;
  onManage?: () => void;
}

export interface PlayerAudioMenuState {
  options?: TrackOption[];
  track: string;
  onSelect: (trackId: string) => void;
}

export function SubtitleMenu({
  openMenu,
  onToggleMenu,
  isLoading,
  subtitles,
}: {
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  isLoading: boolean;
  subtitles: PlayerSubtitleMenuState;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const options = subtitles.options ?? [];
  const activeSub = options.find((s) => s.id === subtitles.track);
  const subtitleLabel = `Subtitles: ${activeSub?.label || 'Off'}`;

  return (
    <div>
      <MenuTriggerButton
        label={subtitleLabel}
        active={openMenu === 'sub'}
        onClick={() => {
          setSettingsOpen(false);
          onToggleMenu(openMenu === 'sub' ? null : 'sub');
        }}
      >
        <Subtitles className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
      </MenuTriggerButton>
      <MenuPanel
        open={openMenu === 'sub' && !isLoading}
        title={settingsOpen ? 'Subtitle Settings' : 'Subtitles'}
        onClose={() => onToggleMenu(null)}
        onBack={settingsOpen ? () => setSettingsOpen(false) : undefined}
        action={
          !settingsOpen && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Subtitle Settings"
              className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:text-white"
            >
              <Settings className="h-5 w-5" />
            </button>
          )
        }
        className="flex w-60 flex-col overflow-hidden p-1.5"
      >
        {settingsOpen ? (
          <SubtitleSettings
            subtitles={subtitles}
            onBack={() => setSettingsOpen(false)}
          />
        ) : (
          <SubtitleList
            options={options}
            track={subtitles.track}
            onSelect={(id) => {
              subtitles.onSelect(id);
              onToggleMenu(null);
            }}
            onOpenSettings={() => setSettingsOpen(true)}
            onManage={
              subtitles.onManage
                ? () => {
                    subtitles.onManage?.();
                    onToggleMenu(null);
                  }
                : undefined
            }
          />
        )}
      </MenuPanel>
    </div>
  );
}

export function AudioMenu({
  openMenu,
  onToggleMenu,
  isLoading,
  audio,
}: {
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  isLoading: boolean;
  audio: PlayerAudioMenuState;
}) {
  const options = audio.options ?? [];
  const activeAudio = options.find((a) => a.id === audio.track);
  const label = `Audio Track: ${activeAudio?.label || 'Default'}`;

  return (
    <div>
      <MenuTriggerButton
        label={label}
        active={openMenu === 'audio'}
        onClick={() => onToggleMenu(openMenu === 'audio' ? null : 'audio')}
      >
        <AudioLines className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
      </MenuTriggerButton>
      <MenuPanel
        open={openMenu === 'audio' && !isLoading}
        title="Audio Track"
        onClose={() => onToggleMenu(null)}
        className="w-56 overflow-y-auto p-1.5"
      >
        <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 pointer-coarse:hidden">
          Audio Track
        </div>
        {options.map((a) => (
          <TrackOptionButton
            key={a.id}
            label={a.label}
            selected={audio.track === a.id}
            onSelect={() => {
              audio.onSelect(a.id);
              onToggleMenu(null);
            }}
          />
        ))}
      </MenuPanel>
    </div>
  );
}

function SubtitleList({
  options,
  track,
  onSelect,
  onOpenSettings,
  onManage,
}: {
  options: TrackOption[];
  track: string;
  onSelect: (id: string) => void;
  onOpenSettings: () => void;
  onManage?: () => void;
}) {
  return (
    <>
      <div className="flex shrink-0 items-center justify-between pb-1 pl-2.5 pointer-coarse:hidden">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          Subtitles
        </span>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Subtitle Settings"
          title="Subtitle Settings"
          className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {options.length === 0 && (
          <p className="px-2.5 py-1.5 text-xs text-zinc-500 pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm">
            No Subtitles
          </p>
        )}
        {options.map((t) => (
          <TrackOptionButton
            key={t.id}
            label={t.label}
            selected={track === t.id}
            onSelect={() => onSelect(t.id)}
          />
        ))}
      </div>
      {onManage && (
        <div className="shrink-0">
          <div className="my-1.5 h-px bg-white/[0.08]" />
          <button
            type="button"
            onClick={onManage}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-300 pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm transition-colors hover:bg-white/10 hover:text-white"
          >
            <Subtitles className="h-3.5 w-3.5 text-zinc-400" />
            Manage Subtitles
          </button>
        </div>
      )}
    </>
  );
}

function SubtitleSettings({
  subtitles,
  onBack,
}: {
  subtitles: PlayerSubtitleMenuState;
  onBack: () => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex items-center gap-1 pb-1 pointer-coarse:hidden">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Subtitles"
          className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          Subtitle Settings
        </span>
      </div>
      <div className="px-2.5 pb-1 text-[11px] text-zinc-400">Size</div>
      <div className="grid grid-cols-2 gap-1 px-1 pb-2">
        {SUBTITLE_SIZES.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => subtitles.onSelectSize(s.id)}
            className={`rounded-lg border px-2 py-1.5 text-xs font-medium pointer-coarse:py-3 pointer-coarse:text-sm transition-colors ${
              subtitles.size === s.id
                ? 'bg-accent text-accent-fg border-transparent'
                : 'border-white/10 text-zinc-200 hover:bg-white/10'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <ToggleRow
        label="Honorifics"
        help="Keeps -san and -chan in subtitles"
        checked={subtitles.keepHonorifics}
        onChange={subtitles.onToggleHonorifics}
      />
      <ToggleRow
        label="Sound Descriptions"
        help="Shows lines like [door slams]"
        checked={subtitles.keepSoundDescriptions}
        onChange={subtitles.onToggleSoundDescriptions}
      />
    </div>
  );
}
