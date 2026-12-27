import { ReactNode, useState } from 'react';
import { AudioLines, ChevronLeft, Settings, Subtitles } from 'lucide-react';
import type { PlaybackQuality } from '../../api/playbackApi';
import { PopoverPanel } from '../../components/ui/PopoverPanel';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useTouchDevice } from '../../hooks/useMediaQuery';
import { PLAYBACK_SPEEDS } from '../../hooks/usePlayer';
import type { SubtitleSize } from '../../types';
import { SUBTITLE_SIZES } from '../../utils/subtitles';
import { SheetPanel } from '../../components/ui/SheetPanel';

export type PlayerPopoverId = 'sub' | 'audio' | 'settings' | 'anilist' | null;

export interface TrackOption {
  id: string;
  label: string;
}

interface PlayerMenusProps {
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  subOptions?: TrackOption[];
  audioOptions?: TrackOption[];
  subTrack: string;
  onSelectSub: (trackId: string) => void;
  subtitleSize: SubtitleSize;
  onSelectSubtitleSize: (size: SubtitleSize) => void;
  keepHonorifics: boolean;
  keepSoundDescriptions: boolean;
  onToggleHonorifics: (keep: boolean) => void;
  onToggleSoundDescriptions: (keep: boolean) => void;
  audioTrack: string;
  onSelectAudio: (trackId: string) => void;
  qualities?: PlaybackQuality[];
  quality: string;
  onSelectQuality: (id: string) => void;
  speedIdx: number;
  speedLocked?: boolean;
  onSelectSpeedIdx: (idx: number) => void;
  autoSkipSegments: boolean;
  onToggleAutoSkipSegments: () => void;
  skipRecaps: boolean;
  onToggleSkipRecaps: () => void;
  autoNext: boolean;
  onToggleAutoNext: () => void;
  onManageSubtitles?: () => void;
  hideTrackMenus?: boolean;
  /** The menus open once the tracks and qualities are known, so they never grow while open. */
  isLoading?: boolean;
}

export function PlayerMenus({
  openMenu,
  onToggleMenu,
  subOptions = [],
  audioOptions = [],
  subTrack,
  onSelectSub,
  subtitleSize,
  onSelectSubtitleSize,
  keepHonorifics,
  keepSoundDescriptions,
  onToggleHonorifics,
  onToggleSoundDescriptions,
  audioTrack,
  onSelectAudio,
  qualities = [],
  quality,
  onSelectQuality,
  speedIdx,
  speedLocked = false,
  onSelectSpeedIdx,
  autoSkipSegments,
  onToggleAutoSkipSegments,
  skipRecaps,
  onToggleSkipRecaps,
  autoNext,
  onToggleAutoNext,
  onManageSubtitles,
  hideTrackMenus = false,
  isLoading = false,
}: PlayerMenusProps) {
  const [subSettingsOpen, setSubSettingsOpen] = useState(false);
  const showSubMenu = !hideTrackMenus && (subOptions.length > 1 || Boolean(onManageSubtitles));
  const showAudioMenu = !hideTrackMenus && audioOptions.length > 1;
  const activeSub = subOptions.find((s) => s.id === subTrack);
  const subtitleLabel = `Subtitles: ${activeSub?.label || 'Off'}`;
  const activeAudio = audioOptions.find((a) => a.id === audioTrack);

  const speedRow = (
    <div className="flex items-center justify-between px-2.5 py-1 pointer-coarse:px-3">
      <span className="text-xs text-zinc-200 pointer-coarse:text-sm">Speed</span>
      <div className="flex items-center gap-1">
        {PLAYBACK_SPEEDS.map((s, idx) => (
          <button
            key={s}
            onClick={() => onSelectSpeedIdx(idx)}
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold pointer-coarse:min-w-11 pointer-coarse:rounded-lg pointer-coarse:py-2.5 pointer-coarse:text-xs transition-colors ${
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

  return (
    <>
      {/* Subtitles (hidden when media has no subtitle tracks) */}
      {showSubMenu && (
        <div>
          <button
            type="button"
            onClick={() => {
              setSubSettingsOpen(false);
              onToggleMenu(openMenu === 'sub' ? null : 'sub');
            }}
            title={subtitleLabel}
            aria-label={subtitleLabel}
            className="flex h-8 w-8 items-center justify-center rounded-lg pointer-coarse:h-11 pointer-coarse:w-11 text-zinc-200 transition-colors hover:bg-white/15 hover:text-white"
          >
            <Subtitles className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
          </button>
          <MenuPanel
            open={openMenu === 'sub' && !isLoading}
            title={subSettingsOpen ? 'Subtitle Settings' : 'Subtitles'}
            onClose={() => onToggleMenu(null)}
            onBack={subSettingsOpen ? () => setSubSettingsOpen(false) : undefined}
            action={
              !subSettingsOpen && (
                <button
                  type="button"
                  onClick={() => setSubSettingsOpen(true)}
                  aria-label="Subtitle Settings"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:text-white"
                >
                  <Settings className="h-5 w-5" />
                </button>
              )
            }
            className="flex w-60 flex-col overflow-hidden p-1.5"
          >
            {subSettingsOpen ? (
              <SubtitleSettings
                size={subtitleSize}
                onSelectSize={onSelectSubtitleSize}
                keepHonorifics={keepHonorifics}
                keepSoundDescriptions={keepSoundDescriptions}
                onToggleHonorifics={onToggleHonorifics}
                onToggleSoundDescriptions={onToggleSoundDescriptions}
                onBack={() => setSubSettingsOpen(false)}
              />
            ) : (
              <>
                <div className="flex shrink-0 items-center justify-between pb-1 pl-2.5 pointer-coarse:hidden">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Subtitles
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubSettingsOpen(true)}
                    aria-label="Subtitle Settings"
                    title="Subtitle Settings"
                    className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Settings className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {subOptions.length === 0 && (
                    <p className="px-2.5 py-1.5 text-xs text-zinc-500 pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm">
                      No Subtitles
                    </p>
                  )}
                  {subOptions.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        onSelectSub(t.id);
                        onToggleMenu(null);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm transition-colors ${
                        subTrack === t.id
                          ? 'bg-accent text-accent-fg'
                          : 'text-zinc-200 hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">{t.label}</span>
                    </button>
                  ))}
                </div>
                {onManageSubtitles && (
                  <div className="shrink-0">
                    <div className="my-1.5 h-px bg-white/[0.08]" />
                    <button
                      onClick={() => {
                        onManageSubtitles();
                        onToggleMenu(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-300 pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <Subtitles className="h-3.5 w-3.5 text-zinc-400" />
                      Manage Subtitles
                    </button>
                  </div>
                )}
              </>
            )}
          </MenuPanel>
        </div>
      )}

      {/* Audio (hidden when media has only 1 audio track) */}
      {showAudioMenu && (
        <div>
          <button
            type="button"
            onClick={() => onToggleMenu(openMenu === 'audio' ? null : 'audio')}
            title={`Audio Track: ${activeAudio?.label || 'Default'}`}
            aria-label={`Audio Track: ${activeAudio?.label || 'Default'}`}
            className="flex h-8 w-8 items-center justify-center rounded-lg pointer-coarse:h-11 pointer-coarse:w-11 text-zinc-200 transition-colors hover:bg-white/15 hover:text-white"
          >
            <AudioLines className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
          </button>
          <MenuPanel
            open={openMenu === 'audio' && !isLoading}
            title="Audio Track"
            onClose={() => onToggleMenu(null)}
            className="w-56 overflow-y-auto p-1.5"
          >
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 pointer-coarse:hidden">
              Audio Track
            </div>
            {audioOptions.map((a) => (
              <button
                key={a.id}
                onClick={() => {
                  onSelectAudio(a.id);
                  onToggleMenu(null);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm transition-colors ${
                  audioTrack === a.id
                    ? 'bg-accent text-accent-fg'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <span className="truncate">{a.label}</span>
              </button>
            ))}
          </MenuPanel>
        </div>
      )}

      {/* Playback Settings */}
      <div>
        <button
          type="button"
          onClick={() => onToggleMenu(openMenu === 'settings' ? null : 'settings')}
          title="Playback Settings"
          aria-label="Playback Settings"
          className={`flex h-8 w-8 items-center justify-center rounded-lg pointer-coarse:h-11 pointer-coarse:w-11 transition-colors ${
            openMenu === 'settings'
              ? 'bg-white/20 text-white'
              : 'text-zinc-200 hover:bg-white/15 hover:text-white'
          }`}
        >
          <Settings className="h-4 w-4 pointer-coarse:h-6 pointer-coarse:w-6" />
        </button>
        <MenuPanel
          open={openMenu === 'settings' && !isLoading}
          title="Playback Settings"
          onClose={() => onToggleMenu(null)}
          className="w-64 overflow-y-auto p-1.5"
        >
          {!speedLocked && speedRow}
          {/* In a room everyone stays together, so nothing is skipped or sped up */}
          {!speedLocked && (
            <>
              <ToggleRow
                label="Skip Openings & Endings"
                checked={autoSkipSegments}
                onChange={onToggleAutoSkipSegments}
              />
              <ToggleRow
                label="Skip Recaps"
                checked={skipRecaps}
                onChange={onToggleSkipRecaps}
              />
            </>
          )}
          <ToggleRow label="Auto Next Episode" checked={autoNext} onChange={onToggleAutoNext} />
          {!hideTrackMenus && qualities.length > 1 && (
            <>
              <div className="px-2.5 pb-1 pt-1.5 text-xs text-zinc-200 pointer-coarse:px-3 pointer-coarse:text-sm">
                Quality
              </div>
              {qualities.map((q) => (
                <button
                  key={q.id}
                  onClick={() => onSelectQuality(q.id)}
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
          )}
        </MenuPanel>
      </div>
    </>
  );
}

interface MenuPanelProps {
  open: boolean;
  title: string;
  onClose: () => void;
  className: string;
  /** Sheets only: room for a list under a text field. */
  tall?: boolean;
  /** Sheets only: the popover has its own row for these. */
  onBack?: () => void;
  action?: ReactNode;
  children: ReactNode;
}

/** A small popover above the controls, or a sheet on phones and tablets. */
export function MenuPanel({
  open,
  title,
  onClose,
  className,
  tall,
  onBack,
  action,
  children,
}: MenuPanelProps) {
  const touch = useTouchDevice();
  if (touch) {
    return (
      <SheetPanel
        open={open}
        title={title}
        tall={tall}
        onClose={onClose}
        onBack={onBack}
        action={action}
        isPlayer
      >
        {children}
      </SheetPanel>
    );
  }
  return (
    <PopoverPanel
      open={open}
      direction="up"
      className={`absolute bottom-14 right-2 z-50 max-h-[min(22rem,60dvh,calc(100%-3.5rem))] max-w-[calc(100vw-1.5rem)] origin-bottom-right rounded-xl border border-white/15 bg-surface-elevated shadow-2xl sm:right-4 ${className}`}
    >
      {children}
    </PopoverPanel>
  );
}

interface SubtitleSettingsProps {
  size: SubtitleSize;
  onSelectSize: (size: SubtitleSize) => void;
  keepHonorifics: boolean;
  keepSoundDescriptions: boolean;
  onToggleHonorifics: (keep: boolean) => void;
  onToggleSoundDescriptions: (keep: boolean) => void;
  onBack: () => void;
}

function SubtitleSettings({
  size,
  onSelectSize,
  keepHonorifics,
  keepSoundDescriptions,
  onToggleHonorifics,
  onToggleSoundDescriptions,
  onBack,
}: SubtitleSettingsProps) {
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
            onClick={() => onSelectSize(s.id)}
            className={`rounded-lg border px-2 py-1.5 text-xs font-medium pointer-coarse:py-3 pointer-coarse:text-sm transition-colors ${
              size === s.id
                ? 'bg-accent text-accent-fg border-transparent'
                : 'border-white/10 text-zinc-200 hover:bg-white/10'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <ToggleRow label="Honorifics" help="Keeps -san and -chan in subtitles" checked={keepHonorifics} onChange={onToggleHonorifics} />
      <ToggleRow label="Sound Descriptions" help="Shows lines like [door slams]" checked={keepSoundDescriptions} onChange={onToggleSoundDescriptions} />
    </div>
  );
}

function ToggleRow({
  label,
  help,
  checked,
  onChange,
}: {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 pointer-coarse:px-3 pointer-coarse:py-3">
      <span className="min-w-0 text-xs text-zinc-200 pointer-coarse:text-sm">
        {label}
        {help && <span className="block text-[11px] text-zinc-500">{help}</span>}
      </span>
      <ToggleSwitch checked={checked} onChange={onChange} ariaLabel={label} />
    </div>
  );
}
