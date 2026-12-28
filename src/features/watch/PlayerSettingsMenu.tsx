import { Settings } from 'lucide-react';
import type { PlaybackQuality } from '../../api/playbackApi';
import { PLAYBACK_SPEEDS } from '../../hooks/usePlayer';
import type { PlayerPopoverId } from './PlayerMenuPrimitives';
import { MenuPanel, MenuTriggerButton, ToggleRow } from './PlayerMenuPrimitives';

export interface PlayerSettingsMenuState {
  qualities?: PlaybackQuality[];
  quality: string;
  speedIdx: number;
  speedLocked?: boolean;
  autoSkipSegments: boolean;
  skipRecaps: boolean;
  autoNext: boolean;
  onSelectQuality: (id: string) => void;
  onSelectSpeedIdx: (idx: number) => void;
  onToggleAutoSkipSegments: () => void;
  onToggleSkipRecaps: () => void;
  onToggleAutoNext: () => void;
}

export function PlaybackSettingsMenu({
  openMenu,
  onToggleMenu,
  isLoading,
  hideTrackMenus,
  settings,
}: {
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  isLoading: boolean;
  hideTrackMenus: boolean;
  settings: PlayerSettingsMenuState;
}) {
  const qualities = settings.qualities ?? [];
  return (
    <div>
      <MenuTriggerButton
        label="Playback Settings"
        active={openMenu === 'settings'}
        onClick={() => onToggleMenu(openMenu === 'settings' ? null : 'settings')}
      >
        <Settings className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
      </MenuTriggerButton>
      <MenuPanel
        open={openMenu === 'settings' && !isLoading}
        title="Playback Settings"
        onClose={() => onToggleMenu(null)}
        className="w-64 overflow-y-auto p-1.5"
      >
        {/* In a room everyone stays together, so nothing is skipped or sped up */}
        {!settings.speedLocked && (
          <>
            <SpeedRow speedIdx={settings.speedIdx} onSelect={settings.onSelectSpeedIdx} />
            <ToggleRow
              label="Skip Openings & Endings"
              checked={settings.autoSkipSegments}
              onChange={settings.onToggleAutoSkipSegments}
            />
            <ToggleRow
              label="Skip Recaps"
              checked={settings.skipRecaps}
              onChange={settings.onToggleSkipRecaps}
            />
          </>
        )}
        <ToggleRow
          label="Auto Next Episode"
          checked={settings.autoNext}
          onChange={settings.onToggleAutoNext}
        />
        {!hideTrackMenus && qualities.length > 1 && (
          <QualityList
            qualities={qualities}
            quality={settings.quality}
            onSelect={settings.onSelectQuality}
          />
        )}
      </MenuPanel>
    </div>
  );
}

function SpeedRow({ speedIdx, onSelect }: { speedIdx: number; onSelect: (idx: number) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 pointer-coarse:flex-col pointer-coarse:items-stretch pointer-coarse:px-3 pointer-coarse:py-2">
      <span className="text-xs text-zinc-200 pointer-coarse:text-sm">Speed</span>
      <div className="flex flex-wrap items-center gap-1 pointer-coarse:grid pointer-coarse:grid-cols-3">
        {PLAYBACK_SPEEDS.map((s, idx) => (
          <button
            key={s}
            type="button"
            aria-pressed={speedIdx === idx}
            onClick={() => onSelect(idx)}
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold pointer-coarse:rounded-lg pointer-coarse:py-2.5 pointer-coarse:text-xs transition-colors ${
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
  );
}

function QualityList({
  qualities,
  quality,
  onSelect,
}: {
  qualities: PlaybackQuality[];
  quality: string;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <div className="px-2.5 pb-1 pt-1.5 text-xs text-zinc-200 pointer-coarse:px-3 pointer-coarse:text-sm">
        Quality
      </div>
      {qualities.map((q) => (
        <button
          key={q.id}
          type="button"
          aria-pressed={quality === q.id}
          onClick={() => onSelect(q.id)}
          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm transition-colors ${
            quality === q.id
              ? 'bg-accent text-accent-fg'
              : 'text-zinc-200 hover:bg-white/10'
          }`}
        >
          <span>{q.label}</span>
          {q.detail && <span className="opacity-60">{q.detail}</span>}
        </button>
      ))}
    </>
  );
}
