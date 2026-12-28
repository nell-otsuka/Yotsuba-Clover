import type { KeyboardEvent, MutableRefObject } from 'react';
import { AlertTriangle, Check, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { ManagedSubtitleTrack, SubtitleProviderStatus } from '../../api/subtitlesApi';
import type { SubtitleScope } from '../../hooks/useSubtitlesModalActions';
import type { EpisodeItem, MediaItem } from '../../types';
import { deleteSubtitleRequest } from '../../utils/confirmations';
import { nameSeason } from '../../utils/downloads';
import { shownNumber } from '../../utils/format';
import type { SeasonGroup } from '../../utils/seasons';
import { MetaLine } from '../ui/MetaLine';
import { SelectMenu } from '../ui/SelectMenu';
import { ToggleSwitch } from '../ui/ToggleSwitch';
import type { ConfirmRequest } from './ConfirmDialog';

const FIT_LABELS: Partial<Record<NonNullable<ManagedSubtitleTrack['fit']>, string>> = {
  fits: 'In Sync',
  fixed: 'Timing Fixed',
  wrong: 'Does Not Fit',
};

const PROVIDER_PROBLEMS: Record<string, string> = {
  DownloadLimitExceeded: 'daily limit reached',
  AuthenticationError: 'login failed',
};

function describeProvider({ name, status, retry }: SubtitleProviderStatus): string {
  const reason = PROVIDER_PROBLEMS[status] ?? 'not available';
  return `${name}, ${reason}${retry ? ` (${retry})` : ''}`;
}

/** Renders season and episode selectors for the subtitles modal header. */
export function renderSubtitlePickers(args: {
  item: MediaItem;
  seasons: SeasonGroup[];
  downloadedEpisodes: EpisodeItem[];
  season: number | undefined;
  episode: number | undefined;
  showSeasonPicker: boolean;
  showEpisodePicker: boolean;
  onSelectSeason: (season: number) => void;
  onSelectEpisode: (episode: number) => void;
}) {
  return (
    <>
      {args.showSeasonPicker && (
        <SelectMenu
          fullWidth
          ariaLabel="Season"
          value={String(args.season)}
          options={args.seasons.map((s) => ({
            value: String(s.seasonNum),
            label: nameSeason(args.item, s.seasonNum),
          }))}
          onChange={(value) => args.onSelectSeason(Number(value))}
        />
      )}
      {args.showEpisodePicker && (
        <SelectMenu
          fullWidth
          ariaLabel={args.season === 0 ? 'Special' : 'Episode'}
          value={String(args.episode)}
          options={args.downloadedEpisodes.map((ep) => ({
            value: String(ep.number),
            label: `${args.season === 0 ? 'Special' : 'Episode'} ${shownNumber(args.item, ep.number, args.season)}`,
          }))}
          onChange={(value) => args.onSelectEpisode(Number(value))}
        />
      )}
    </>
  );
}

/** Renders scope tabs directly so accessibility traversal sees tablist and tab buttons inline. */
export function renderSubtitleScopeTabs(args: {
  scopeTabs: { id: SubtitleScope; label: string }[];
  scope: SubtitleScope;
  tabRefs: MutableRefObject<Partial<Record<SubtitleScope, HTMLButtonElement | null>>>;
  onSelectScope: (scope: SubtitleScope) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Subtitle management scope"
      onKeyDown={args.onKeyDown}
      className="mt-3 grid w-full auto-cols-fr grid-flow-col rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:inline-flex sm:w-auto sm:items-center"
    >
      {args.scopeTabs.map((tab) => {
        const active = args.scope === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              args.tabRefs.current[tab.id] = el;
            }}
            id={`subtitles-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls="subtitles-scope-panel"
            tabIndex={active ? 0 : -1}
            onClick={() => args.onSelectScope(tab.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              active ? 'bg-accent text-accent-fg' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** Renders provider status text and the search-again button directly inside the manager tree. */
export function renderSubtitleProvidersRow(args: {
  providers: SubtitleProviderStatus[];
  searching: boolean;
  onSearchAgain: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-zinc-400">
        {args.providers.length > 0 ? (
          args.providers.map((p) =>
            p.healthy ? (
              <span key={p.name} className="inline-flex items-center gap-1.5">
                <Check className="h-3 w-3 text-emerald-400" />
                <span>{p.name}</span>
              </span>
            ) : (
              <span key={p.name} className="inline-flex items-center gap-1.5 text-amber-300">
                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                <span>{describeProvider(p)}</span>
              </span>
            )
          )
        ) : (
          <span className="text-zinc-500">Checking sites...</span>
        )}
      </div>
      <button
        type="button"
        disabled={args.searching}
        onClick={args.onSearchAgain}
        className="glass-pill inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-zinc-200 disabled:opacity-50"
      >
        <RefreshCw className={`h-3 w-3 ${args.searching ? 'animate-spin' : ''}`} />
        Search Again
      </button>
    </div>
  );
}

function SubtitleTrackRow({
  track,
  subtitleSearch,
  deleting,
  onAskConfirm,
  onDelete,
  onToggle,
}: {
  track: ManagedSubtitleTrack;
  subtitleSearch: boolean;
  deleting: boolean;
  onAskConfirm: (request: ConfirmRequest) => void;
  onDelete: (track: ManagedSubtitleTrack) => void;
  onToggle: (track: ManagedSubtitleTrack, enabled: boolean) => void;
}) {
  const isMuted = track.hidden || track.fit === 'wrong';
  const fitLabel = track.fit ? FIT_LABELS[track.fit] : undefined;
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className={`truncate text-xs font-medium ${isMuted ? 'text-zinc-500' : 'text-zinc-100'}`}>
          {track.label}
        </div>
        <MetaLine tight className="mt-1 h-4 text-[11px] leading-4 text-zinc-500">
          <span>{track.isExternal ? 'Downloaded' : 'In the Video'}</span>
          {track.hidden && track.fit !== 'wrong' && <span>Hidden</span>}
          {fitLabel && <span>{fitLabel}</span>}
        </MetaLine>
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        {subtitleSearch && track.isExternal && track.path && (
          <button
            type="button"
            disabled={deleting}
            onClick={() => onAskConfirm(deleteSubtitleRequest(track.label, () => onDelete(track)))}
            title="Delete Subtitle"
            aria-label={`Delete ${track.label}`}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-red-300 transition-colors hover:border-red-400/30 hover:bg-red-500/15 disabled:opacity-50"
          >
            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          </button>
        )}
        <span className="flex" title={isMuted ? 'Hidden in Player' : 'Shown in Player'}>
          <ToggleSwitch
            checked={!isMuted}
            disabled={track.fit === 'wrong'}
            onChange={(enabled) => onToggle(track, enabled)}
            ariaLabel={`${track.hidden ? 'Show' : 'Hide'} ${track.label}`}
          />
        </span>
      </div>
    </div>
  );
}

/** Renders the installed subtitle tracks section for one item. */
export function renderInstalledSubtitlesSection(args: {
  loadingState: boolean;
  tracks: ManagedSubtitleTrack[];
  subtitleSearch: boolean;
  deletingKey: string | null;
  onAskConfirm: (request: ConfirmRequest) => void;
  onDelete: (track: ManagedSubtitleTrack) => void;
  onToggle: (track: ManagedSubtitleTrack, enabled: boolean) => void;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold text-zinc-300">Installed Subtitles</h3>
      {args.loadingState ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading subtitles...
        </div>
      ) : args.tracks.length === 0 ? (
        <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-500">
          No subtitles installed
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02]">
          {args.tracks.map((track) => (
            <SubtitleTrackRow
              key={track.trackKey}
              track={track}
              subtitleSearch={args.subtitleSearch}
              deleting={args.deletingKey === track.trackKey}
              onAskConfirm={args.onAskConfirm}
              onDelete={args.onDelete}
              onToggle={args.onToggle}
            />
          ))}
        </div>
      )}
    </section>
  );
}
