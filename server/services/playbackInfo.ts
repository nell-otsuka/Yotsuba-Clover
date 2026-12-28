import { pickSkipSegments } from './chapterSegments.js';
import {
  type JellyfinClient,
  type JellyfinItemDto,
  type JellyfinMediaSourceDto,
  type JellyfinMediaStreamDto,
  resolveWatchThresholds,
} from './jellyfinClient.js';
import { fetchMediaSegments } from './playbackProxy.js';
import type { Rewatches } from './rewatches.js';
import type { ServiceKeyLoader } from './serviceKeyLoader.js';
import { formatLangName, formatSubtitleLabel } from './subtitles/trackLabel.js';
import { readSourceVideo, videoQualities, writeSourceVideo } from './videoQuality.js';
import { isInProgress } from './watchState.js';
import type { SubtitleFitStore } from '../store/subtitleFitStore.js';
import {
  subtitleTrackKey,
  type SubtitleVisibilityStore,
} from '../store/subtitleVisibilityStore.js';
import { getLanguage, isLanguage } from '../utils/languages.js';
import { TICKS_PER_SEC } from '../utils/ticks.js';

/** Subtitles that are pictures, which only the server can put on the video. */
const PICTURE_SUB_CODECS = new Set([
  'pgssub',
  'hdmv_pgs_subtitle',
  'dvdsub',
  'dvd_subtitle',
  'vobsub',
  'dvbsub',
  'dvb_subtitle',
]);

export interface PlaybackInfoDeps {
  jellyfin: JellyfinClient;
  subtitleVisibility?: SubtitleVisibilityStore;
  subtitleFits?: SubtitleFitStore;
  keyLoader?: ServiceKeyLoader;
  getSubtitleLanguage: () => string;
  rewatches?: Rewatches;
}

/**
 * Ranks subtitle tracks so the server returns the preferred order:
 * full dialogue in the chosen language > SDH > pictures > signs/songs > other languages,
 * with ASS/SSA preferred over SRT/VTT within each tier.
 */
export function subtitleTrackRank(
  t: {
    language: string;
    label: string;
    codec: string;
    isSignsOrForced?: boolean;
    isPicture?: boolean;
  },
  wanted: string
): number {
  const isWanted =
    isLanguage(t.language, wanted) ||
    t.label.toLowerCase().includes(getLanguage(wanted).name.toLowerCase());
  const isSigns = Boolean(t.isSignsOrForced) || /forced|signs|songs|lyrics/i.test(t.label);
  const isSdh = /\bsdh\b/i.test(t.label);
  const codec = t.codec.toLowerCase();
  const codecRank =
    codec === 'ass' || codec === 'ssa'
      ? 0
      : codec === 'subrip' || codec === 'srt' || codec === 'vtt'
        ? 1
        : 2;
  const langTier = isWanted ? 0 : 1;
  // Pictures make the server convert the video, so text comes first
  const kindTier = (!isSigns && !isSdh ? 0 : !isSigns ? 1 : 4) + (t.isPicture ? 2 : 0);
  return langTier * 100 + kindTier * 10 + codecRank;
}

/** What an audio track is when it is not the plain one. */
function audioKind(title = ''): string {
  if (/commentary/i.test(title)) return 'Commentary';
  if (/audio description|descriptive|described/i.test(title)) return 'Audio Description';
  return '';
}

/** Where a track stands in the file among its own kind, counted from 1 like players do. */
function trackInFile(streams: JellyfinMediaStreamDto[], stream: JellyfinMediaStreamDto) {
  if (stream.IsExternal) return undefined;
  return streams.filter(
    (s) => s.Type === stream.Type && !s.IsExternal && s.Index <= stream.Index
  ).length;
}

function formatChannelLabel(channels?: number): string {
  if (channels === 6) return '5.1';
  if (channels === 8) return '7.1';
  if (channels === 2) return '2.0';
  if (channels === 1) return 'Mono';
  return channels ? `${channels}ch` : '';
}

function formatAudioLabel(s: JellyfinMediaStreamDto): string {
  return [formatLangName(s.Language), audioKind(s.Title), formatChannelLabel(s.Channels)]
    .filter(Boolean)
    .join(' ');
}

/** The names of all audio tracks. The codec only helps to tell two of the same name apart. */
export function labelAudioTracks(streams: JellyfinMediaStreamDto[]): string[] {
  const labels = streams.map(formatAudioLabel);
  return labels.map((label, i) =>
    labels.indexOf(label) === labels.lastIndexOf(label)
      ? label
      : [label, streams[i].Codec?.toUpperCase()].filter(Boolean).join(' ')
  );
}

/** Picks the first playable episode for a Series ID, preferring Season > 0 over Season 0 specials. */
export function pickFirstPlayableEpisode(eps: JellyfinItemDto[]): JellyfinItemDto | undefined {
  return (
    eps.find((e) => (e.ParentIndexNumber ?? 1) > 0 && !e.UserData?.Played) ||
    eps.find((e) => (e.ParentIndexNumber ?? 1) > 0) ||
    eps.find((e) => !e.UserData?.Played) ||
    eps[0]
  );
}

function buildAudioTracks(streams: JellyfinMediaStreamDto[]) {
  const audioStreams = streams.filter((s) => s.Type === 'Audio');
  const audioLabels = labelAudioTracks(audioStreams);
  return audioStreams.map((s, i) => ({
    index: s.Index,
    language: s.Language || 'und',
    codec: (s.Codec || '').toLowerCase(),
    label: audioLabels[i],
    isDefault: Boolean(s.IsDefault),
    isExtra: Boolean(audioKind(s.Title)),
    trackInFile: trackInFile(streams, s),
  }));
}

function buildSubtitleTracks(
  streams: JellyfinMediaStreamDto[],
  target: { resolvedId: string; mediaSourceId: string },
  deps: Pick<PlaybackInfoDeps, 'subtitleVisibility' | 'subtitleFits' | 'getSubtitleLanguage'>
) {
  const { resolvedId, mediaSourceId } = target;
  const rawSubTracks = streams
    .filter((s) => s.Type === 'Subtitle')
    .filter((s) => deps.subtitleFits?.get(resolvedId, subtitleTrackKey(s))?.status !== 'wrong')
    .filter((s) => !/commentary|trivia/i.test(`${s.Title || ''} ${s.DisplayTitle || ''}`))
    .map((s) => {
      const trackKey = subtitleTrackKey(s);
      const fit = deps.subtitleFits?.get(resolvedId, trackKey);
      const { label, isSignsOrForced } = formatSubtitleLabel(s, fit);
      const language = s.Language || fit?.language || 'und';
      const isPicture = PICTURE_SUB_CODECS.has((s.Codec || '').toLowerCase());
      return {
        index: s.Index,
        trackKey,
        language,
        codec: (s.Codec || 'srt').toLowerCase(),
        label: isPicture ? `${label}, Fixed Look` : label,
        isDefault: Boolean(s.IsDefault),
        isExternal: Boolean(s.IsExternal),
        isPicture,
        foreignIndex: undefined as number | undefined,
        trackInFile: trackInFile(streams, s),
        hidden: deps.subtitleVisibility ? deps.subtitleVisibility.isHidden(resolvedId, trackKey) : false,
        isSignsOrForced,
        isSdh: Boolean(s.IsHearingImpaired) || /\bsdh\b/i.test(label),
        vttUrl: isPicture
          ? null
          : `/api/playback/proxy/sub/${encodeURIComponent(resolvedId)}/${encodeURIComponent(mediaSourceId)}/${s.Index}/Stream.vtt?k=${encodeURIComponent(trackKey)}`,
      };
    });

  // A full subtitle often leaves out what is said in a foreign or made-up language
  const foreignLines = rawSubTracks.find(
    (t) => !t.isPicture && deps.subtitleFits?.get(resolvedId, t.trackKey)?.status === 'partial'
  );
  const fullTracks = rawSubTracks.filter(
    (t) =>
      foreignLines &&
      !t.isPicture &&
      !t.isSignsOrForced &&
      t.language.slice(0, 2) === foreignLines.language.slice(0, 2)
  );
  for (const t of fullTracks) {
    t.vttUrl += `&foreign=${foreignLines?.index}`;
    t.foreignIndex = foreignLines?.index;
  }

  const wanted = deps.getSubtitleLanguage();
  return rawSubTracks
    // Already part of the full subtitle, so it is not offered a second time
    .filter((t) => t !== foreignLines || !fullTracks.some((full) => !full.hidden))
    .sort((a, b) => subtitleTrackRank(a, wanted) - subtitleTrackRank(b, wanted));
}

function buildTrickplayInfo(
  jfItem: JellyfinItemDto,
  resolvedId: string,
  mediaSourceId: string
) {
  const tpMap =
    jfItem.Trickplay?.[mediaSourceId] ||
    (jfItem.Trickplay ? Object.values(jfItem.Trickplay)[0] : undefined);
  if (!tpMap) return null;
  const widths = Object.keys(tpMap)
    .map(Number)
    .filter((w) => Number.isFinite(w) && w > 0)
    .sort((a, b) => a - b);
  const chosenWidth = widths.find((w) => w >= 300) ?? widths[widths.length - 1];
  const tp = chosenWidth ? tpMap[String(chosenWidth)] : undefined;
  if (!tp || tp.Width <= 0 || tp.Height <= 0 || tp.ThumbnailCount <= 0 || tp.Interval <= 0) {
    return null;
  }
  return {
    width: tp.Width,
    height: tp.Height,
    tileWidth: tp.TileWidth || 10,
    tileHeight: tp.TileHeight || 10,
    thumbnailCount: tp.ThumbnailCount,
    intervalMs: tp.Interval,
    tileBaseUrl: `/api/playback/proxy/trickplay/${encodeURIComponent(resolvedId)}/${tp.Width}`,
  };
}

async function resolvePlayableItem(
  deps: Pick<PlaybackInfoDeps, 'jellyfin' | 'rewatches'>,
  session: { userId: string; jellyfinToken: string },
  found: JellyfinItemDto,
  itemId: string
): Promise<JellyfinItemDto> {
  let jfItem = found;
  // If called with a Series ID before episodes finished hydrating, resolve its first playable episode
  if (jfItem.Type === 'Series') {
    const eps = await deps.jellyfin.getSeriesEpisodes(session.userId, session.jellyfinToken, itemId);
    const firstEp = pickFirstPlayableEpisode(
      deps.rewatches?.view(session.userId, itemId, eps).items ?? eps
    );
    if (firstEp) {
      jfItem = await deps.jellyfin.getItem(session.userId, session.jellyfinToken, firstEp.Id);
    }
  }
  const titleId = jfItem.SeriesId ?? jfItem.Id;
  return deps.rewatches?.view(session.userId, titleId, [jfItem]).items[0] ?? jfItem;
}

/** Fetches stream URLs, audio/subtitle tracks, duration, skip markers, and trickplay info for an item. */
export async function buildPlaybackInfo(
  deps: PlaybackInfoDeps,
  session: { userId: string; jellyfinToken: string },
  itemId: string,
  segmentsSignal: AbortSignal
) {
  const [found, thresholds] = await Promise.all([
    deps.jellyfin.getItem(session.userId, session.jellyfinToken, itemId),
    resolveWatchThresholds(deps.jellyfin, deps.keyLoader, session.jellyfinToken),
  ]);
  const jfItem = await resolvePlayableItem(deps, session, found, itemId);
  const resolvedId = jfItem.Id;
  const source: JellyfinMediaSourceDto | undefined = jfItem.MediaSources?.[0];
  const mediaSourceId = source?.Id || resolvedId;
  const streams = source?.MediaStreams || [];
  const videoStream = streams.find((s) => s.Type === 'Video');
  const audioTracks = buildAudioTracks(streams);
  const subtitleTracks = buildSubtitleTracks(streams, { resolvedId, mediaSourceId }, deps);
  const defaultAudioIdx = audioTracks.find((a) => a.isDefault)?.index ?? audioTracks[0]?.index;
  const durationSec = jfItem.RunTimeTicks ? Math.round(jfItem.RunTimeTicks / TICKS_PER_SEC) : 0;
  // Like in the library: what was seen, or barely started, begins at the beginning
  const resumeSec = isInProgress(jfItem, thresholds)
    ? Math.round(jfItem.UserData!.PlaybackPositionTicks! / TICKS_PER_SEC)
    : 0;
  const mediaSegments = await fetchMediaSegments(
    deps.jellyfin,
    session.jellyfinToken,
    resolvedId,
    segmentsSignal
  );
  const { recap, intro, outro } = pickSkipSegments(jfItem.Chapters, mediaSegments, durationSec);
  const sourceVideo = readSourceVideo(videoStream);
  const hlsParams = new URLSearchParams({ mediaSourceId });
  writeSourceVideo(hlsParams, sourceVideo);
  if (defaultAudioIdx !== undefined) hlsParams.set('audioStreamIndex', String(defaultAudioIdx));

  return {
    itemId: resolvedId,
    mediaSourceId,
    title: jfItem.Name,
    videoCodec: (videoStream?.Codec || '').toLowerCase(),
    videoBitDepth: videoStream?.BitDepth || 8,
    container: (source?.Container || '').toLowerCase(),
    durationSec,
    resumeSec,
    directUrl: `/api/playback/proxy/stream/${encodeURIComponent(resolvedId)}?mediaSourceId=${encodeURIComponent(mediaSourceId)}`,
    hlsBaseUrl: `/api/playback/proxy/hls/${encodeURIComponent(resolvedId)}/master.m3u8?${hlsParams.toString()}`,
    qualities: videoQualities(sourceVideo),
    audioTracks,
    subtitleTracks,
    subtitlesInFile: streams.filter((s) => s.Type === 'Subtitle' && !s.IsExternal).length,
    recap,
    intro,
    outro,
    trickplay: buildTrickplayInfo(jfItem, resolvedId, mediaSourceId),
  };
}
