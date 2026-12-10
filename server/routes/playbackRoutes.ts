import { Readable } from 'node:stream';
import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import {
  extractSegmentsFromChapters,
  extractSegmentsFromMediaSegments,
  JellyfinMediaSegmentDto,
} from '../services/chapterSegments.js';
import { launchLocalMpv, launchLocalSyncplay } from '../services/externalLauncher.js';
import { JellyfinClient, JellyfinMediaSourceDto } from '../services/jellyfinClient.js';
import { UserProfileStore } from '../store/userProfileStore.js';

interface PlaybackRoutesDeps {
  jellyfin: JellyfinClient;
  profiles: UserProfileStore;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

const TICKS_PER_SEC = 10_000_000;

const BITMAP_SUB_CODECS = new Set([
  'pgssub',
  'hdmv_pgs_subtitle',
  'dvdsub',
  'dvd_subtitle',
  'vobsub',
  'dvbsub',
]);

const LANG_NAMES: Record<string, string> = {
  en: 'English',
  eng: 'English',
  ja: 'Japanese',
  jpn: 'Japanese',
  fr: 'French',
  fre: 'French',
  fra: 'French',
  de: 'German',
  ger: 'German',
  deu: 'German',
  es: 'Spanish',
  spa: 'Spanish',
  it: 'Italian',
  ita: 'Italian',
  pt: 'Portuguese',
  por: 'Portuguese',
  ko: 'Korean',
  kor: 'Korean',
  zh: 'Chinese',
  zho: 'Chinese',
  chi: 'Chinese',
  ru: 'Russian',
  rus: 'Russian',
};

function formatLangName(code?: string): string {
  if (!code) return 'Unknown';
  const c = code.toLowerCase();
  return LANG_NAMES[c] || code.toUpperCase();
}

function formatAudioLabel(s: {
  Language?: string;
  Codec?: string;
  Channels?: number;
  Title?: string;
}): string {
  const lang = formatLangName(s.Language);
  const ch =
    s.Channels === 6
      ? '5.1'
      : s.Channels === 8
      ? '7.1'
      : s.Channels === 2
      ? '2.0'
      : s.Channels
      ? `${s.Channels}ch`
      : '';
  const codec = (s.Codec || '').toUpperCase();
  const extra = [ch, codec].filter(Boolean).join(' ');
  return extra ? `${lang} · ${extra}` : lang;
}

function formatSubtitleLabel(s: {
  Language?: string;
  Title?: string;
  DisplayTitle?: string;
  IsForced?: boolean;
}): { label: string; isSignsOrForced: boolean } {
  const lang = formatLangName(s.Language);
  const rawTitle = (s.Title || s.DisplayTitle || '')
    .replace(/\s*-\s*(Default|Forced|ASS|SSA|SUBRIP|SRT|VTT|PGSSUB|English|Japanese|French|German|Spanish)/gi, '')
    .trim();
  const isSignsOrForced =
    Boolean(s.IsForced) || /signs|songs|forced|lyrics/i.test(`${s.Title || ''} ${s.DisplayTitle || ''}`);

  if (!rawTitle || rawTitle.toLowerCase() === lang.toLowerCase() || /^english\s*subs?$/i.test(rawTitle)) {
    return {
      label: isSignsOrForced ? `${lang} · Signs & Songs` : lang,
      isSignsOrForced,
    };
  }
  const cleanTitle = rawTitle.replace(/^english\s*subs?\s*/i, '').trim();
  const prefix = isSignsOrForced && !/signs|songs/i.test(cleanTitle) ? `${lang} · Signs - ` : `${lang} · `;
  return {
    label: cleanTitle ? `${prefix}${cleanTitle}` : lang,
    isSignsOrForced,
  };
}

export function createPlaybackRoutes({
  jellyfin,
  profiles,
  requireAuth,
  requireAdmin,
}: PlaybackRoutesDeps): Router {
  const router = Router();

  // Fetch stream URLs, audio/subtitle tracks, duration, and intro markers for a Jellyfin item
  router.get('/:itemId/info', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const itemId = String(req.params.itemId);
    const baseUrl = jellyfin.getBaseUrl();

    try {
      let jfItem = await jellyfin.getItem(session.userId, session.jellyfinToken, itemId);
      // If called with a Series ID before episodes finished hydrating, resolve its first playable episode
      if (jfItem.Type === 'Series') {
        const eps = await jellyfin.getSeriesEpisodes(session.userId, session.jellyfinToken, itemId);
        const firstEp = eps.find((e) => !e.UserData?.Played) || eps[0];
        if (firstEp) {
          jfItem = await jellyfin.getItem(session.userId, session.jellyfinToken, firstEp.Id);
        }
      }
      const resolvedId = jfItem.Id;
      const source: JellyfinMediaSourceDto | undefined = jfItem.MediaSources?.[0];
      const mediaSourceId = source?.Id || resolvedId;
      const streams = source?.MediaStreams || [];

      const videoStream = streams.find((s) => s.Type === 'Video');
      const videoCodec = (videoStream?.Codec || '').toLowerCase();
      const videoBitDepth = videoStream?.BitDepth || 8;
      const container = (source?.Container || '').toLowerCase();

      const audioTracks = streams
        .filter((s) => s.Type === 'Audio')
        .map((s) => ({
          index: s.Index,
          language: s.Language || 'und',
          codec: (s.Codec || '').toLowerCase(),
          label: formatAudioLabel(s),
          isDefault: Boolean(s.IsDefault),
        }));

      const rawSubTracks = streams
        .filter((s) => s.Type === 'Subtitle')
        .filter((s) => !BITMAP_SUB_CODECS.has((s.Codec || '').toLowerCase()))
        .filter((s) => !/commentary|trivia/i.test(`${s.Title || ''} ${s.DisplayTitle || ''}`))
        .map((s) => {
          const { label, isSignsOrForced } = formatSubtitleLabel(s);
          return {
            index: s.Index,
            language: s.Language || 'und',
            codec: (s.Codec || 'srt').toLowerCase(),
            label,
            isDefault: Boolean(s.IsDefault),
            isSignsOrForced,
            vttUrl: `/api/playback/proxy/sub/${encodeURIComponent(resolvedId)}/${encodeURIComponent(mediaSourceId)}/${s.Index}/Stream.vtt`,
            assUrl: `/api/playback/proxy/sub/${encodeURIComponent(resolvedId)}/${encodeURIComponent(mediaSourceId)}/${s.Index}/Stream.ass`,
          };
        });

      // Rank Full English dialogue first, then English signs/songs, then other languages
      const subtitleTracks = rawSubTracks.sort((a, b) => {
        const rank = (t: (typeof rawSubTracks)[number]) => {
          const isEn = /^(en|eng)/i.test(t.language);
          if (isEn && !t.isSignsOrForced) return 0;
          if (isEn && t.isSignsOrForced) return 1;
          return 2;
        };
        return rank(a) - rank(b);
      });

      const defaultAudioIdx =
        audioTracks.find((a) => a.isDefault)?.index ?? audioTracks[0]?.index ?? 1;

      const durationSec = jfItem.RunTimeTicks
        ? Math.round(jfItem.RunTimeTicks / TICKS_PER_SEC)
        : 0;
      const resumeSec = jfItem.UserData?.PlaybackPositionTicks
        ? Math.round(jfItem.UserData.PlaybackPositionTicks / TICKS_PER_SEC)
        : 0;

      // Intro & Outro detection: prefer Jellyfin MediaSegments, fall back to MKV Chapters (OP / ED)
      let segIntro: { startSec: number; endSec: number } | null = null;
      let segOutro: { startSec: number; endSec: number } | null = null;
      try {
        const segRes = await fetch(
          `${baseUrl}/MediaSegments/${encodeURIComponent(resolvedId)}?includeSegmentTypes=Intro&includeSegmentTypes=Outro`,
          {
            headers: {
              Authorization: `MediaBrowser Client="Mieru Stream", Device="Web", DeviceId="mieru-stream-server", Version="0.2.0", Token="${session.jellyfinToken}"`,
            },
          }
        );
        if (segRes.ok) {
          const segData = (await segRes.json()) as { Items?: JellyfinMediaSegmentDto[] };
          const parsed = extractSegmentsFromMediaSegments(segData.Items);
          segIntro = parsed.intro;
          segOutro = parsed.outro;
        }
      } catch {
        // MediaSegments plugin optional
      }

      const chapterSegs = extractSegmentsFromChapters(jfItem.Chapters, durationSec);
      const intro = segIntro ?? chapterSegs.intro;
      const outro = segOutro ?? chapterSegs.outro;

      // Extract Jellyfin Trickplay sprite metadata if available for seekbar hover previews
      let trickplay: {
        width: number;
        height: number;
        tileWidth: number;
        tileHeight: number;
        thumbnailCount: number;
        intervalMs: number;
        tileBaseUrl: string;
      } | null = null;
      const tpMap =
        jfItem.Trickplay?.[mediaSourceId] ||
        (jfItem.Trickplay ? Object.values(jfItem.Trickplay)[0] : undefined);
      if (tpMap) {
        const widths = Object.keys(tpMap)
          .map(Number)
          .filter((w) => Number.isFinite(w) && w > 0)
          .sort((a, b) => a - b);
        const chosenWidth = widths.find((w) => w >= 300) ?? widths[widths.length - 1];
        const tp = chosenWidth ? tpMap[String(chosenWidth)] : undefined;
        if (tp && tp.Width > 0 && tp.Height > 0 && tp.ThumbnailCount > 0 && tp.Interval > 0) {
          trickplay = {
            width: tp.Width,
            height: tp.Height,
            tileWidth: tp.TileWidth || 10,
            tileHeight: tp.TileHeight || 10,
            thumbnailCount: tp.ThumbnailCount,
            intervalMs: tp.Interval,
            tileBaseUrl: `/api/playback/proxy/trickplay/${encodeURIComponent(resolvedId)}/${tp.Width}`,
          };
        }
      }

      res.json({
        itemId: resolvedId,
        mediaSourceId,
        title: jfItem.Name,
        videoCodec,
        videoBitDepth,
        container,
        durationSec,
        resumeSec,
        directUrl: `/api/playback/proxy/stream/${encodeURIComponent(resolvedId)}?mediaSourceId=${encodeURIComponent(mediaSourceId)}`,
        hlsBaseUrl: `/api/playback/proxy/hls/${encodeURIComponent(resolvedId)}/master.m3u8?mediaSourceId=${encodeURIComponent(mediaSourceId)}&audioStreamIndex=${defaultAudioIdx}`,
        audioTracks,
        subtitleTracks,
        intro,
        outro,
        trickplay,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load playback info';
      res.status(502).json({ error: message });
    }
  });

  // Direct stream proxy with HTTP Range support (for instant seeking & Direct Play)
  router.get('/proxy/stream/:itemId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const itemId = String(req.params.itemId);
    const mediaSourceId = String(req.query.mediaSourceId || itemId);
    const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/stream?static=true&mediaSourceId=${encodeURIComponent(mediaSourceId)}&api_key=${encodeURIComponent(session.jellyfinToken)}`;

    try {
      const headers: Record<string, string> = {};
      if (req.headers.range) headers.Range = req.headers.range;
      const upstream = await fetch(upstreamUrl, { headers });
      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (upstream.body) {
        Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
      } else {
        res.end();
      }
    } catch {
      res.status(502).end();
    }
  });

  // HLS master/playlist/segment proxy (NVENC hardware transcoding / remuxing via Jellyfin)
  router.use('/proxy/hls/:itemId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const itemId = String(req.params.itemId);
    const subPath = req.path.replace(/^\/+/, '') || 'master.m3u8';
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (typeof v === 'string') params.set(k, v);
    }
    if (subPath === 'master.m3u8') {
      const allowHevc = params.get('allowHevc') === '1';
      params.delete('allowHevc');
      params.set('VideoCodec', allowHevc ? 'hevc,h264' : 'h264');
      params.set('AudioCodec', 'aac,mp3');
      params.set('TranscodingMaxAudioChannels', '2');
      params.set('SegmentContainer', 'mp4');
      params.set('MinSegments', '1');
      params.set('AllowVideoStreamCopy', 'true');
      params.set('EnableVideoStreamCopy', 'true');
      params.set('BreakOnNonKeyFrames', 'true');
      params.set('MaxStreamingBitrate', '120000000');
      params.set('DeviceId', 'mieru-stream-web');
      params.set('PlaySessionId', `mieru-${session.userId}-${itemId}`);
    }
    params.set('api_key', session.jellyfinToken);

    const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/${subPath}?${params.toString()}`;
    try {
      const upstream = await fetch(upstreamUrl, {
        headers: {
          Authorization: `MediaBrowser Client="Mieru Stream", Device="Web", DeviceId="mieru-stream-server", Version="0.2.0", Token="${session.jellyfinToken}"`,
        },
      });
      res.status(upstream.status);
      const ct = upstream.headers.get('content-type');
      if (ct) res.setHeader('Content-Type', ct);

      if (subPath.endsWith('.m3u8')) {
        const text = await upstream.text();
        // Strip api_key from rewritten playlist lines (proxy injects api_key server-side)
        const cleaned = text.replace(/([?&])api_key=[^&\r\n]+/g, '$1').replace(/\?&/g, '?');
        res.send(cleaned);
      } else if (upstream.body) {
        Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
      } else {
        res.end();
      }
    } catch {
      res.status(502).end();
    }
  });

  // Subtitle proxy (.vtt or .ass converted cleanly by Jellyfin)
  router.get(
    '/proxy/sub/:itemId/:mediaSourceId/:index/Stream.:ext',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const session = req.session!;
      const { itemId, mediaSourceId, index, ext } = req.params;
      const safeExt = ext === 'ass' ? 'ass' : 'vtt';
      const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(String(itemId))}/${encodeURIComponent(String(mediaSourceId))}/Subtitles/${encodeURIComponent(String(index))}/0/Stream.${safeExt}?api_key=${encodeURIComponent(session.jellyfinToken)}`;

      try {
        const upstream = await fetch(upstreamUrl);
        if (!upstream.ok) {
          res.status(upstream.status).end();
          return;
        }
        res.setHeader(
          'Content-Type',
          safeExt === 'vtt' ? 'text/vtt; charset=utf-8' : 'text/plain; charset=utf-8'
        );
        res.send(await upstream.text());
      } catch {
        res.status(502).end();
      }
    }
  );

  // Proxy Jellyfin Trickplay sprite sheet JPEGs for seekbar hover previews
  router.get('/proxy/trickplay/:itemId/:width/:tileIndex.jpg', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const itemId = String(req.params.itemId);
    const width = Number(req.params.width);
    const tileIndex = Number(req.params.tileIndex);
    if (!Number.isFinite(width) || !Number.isFinite(tileIndex) || tileIndex < 0) {
      res.status(400).end();
      return;
    }
    const upstreamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/Trickplay/${width}/${tileIndex}.jpg`;
    try {
      const upstream = await fetch(upstreamUrl, {
        headers: {
          Authorization: `MediaBrowser Client="Mieru Stream", Device="Web", DeviceId="mieru-stream-server", Version="0.2.0", Token="${session.jellyfinToken}"`,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // Report live playback progress to Jellyfin (keeps Continue Watching & Watched synced)
  router.post('/progress', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { itemId, mediaSourceId, positionSec, isPaused, stopped } = req.body as {
      itemId?: string;
      mediaSourceId?: string;
      positionSec?: number;
      isPaused?: boolean;
      stopped?: boolean;
    };
    if (!itemId) {
      res.status(400).json({ error: 'itemId required' });
      return;
    }

    const positionTicks = Math.max(0, Math.floor((positionSec || 0) * TICKS_PER_SEC));
    const endpoint = stopped ? '/Sessions/Playing/Stopped' : '/Sessions/Playing/Progress';

    try {
      await fetch(`${jellyfin.getBaseUrl()}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `MediaBrowser Client="Mieru Stream", Device="Web", DeviceId="mieru-stream-server", Version="0.2.0", Token="${session.jellyfinToken}"`,
        },
        body: JSON.stringify({
          ItemId: itemId,
          MediaSourceId: mediaSourceId || itemId,
          PositionTicks: positionTicks,
          IsPaused: Boolean(isPaused),
          PlayMethod: 'Transcode',
        }),
      });
      res.json({ ok: true });
    } catch {
      res.status(502).json({ error: 'Failed to report progress' });
    }
  });

  // Authenticated direct stream URL for embedded native Tauri MPV player
  router.get('/:itemId/native-source', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const itemId = String(req.params.itemId);
    const mediaSourceId = String(req.query.mediaSourceId || itemId);
    const streamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/stream?static=true&mediaSourceId=${encodeURIComponent(mediaSourceId)}&api_key=${encodeURIComponent(session.jellyfinToken)}`;
    res.json({ streamUrl });
  });

  // Admin: launch external local mpv.exe on host PC
  router.post('/external/mpv', requireAdmin, (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const prefs = profiles.getPrefs(session.userId, session.isAdmin);
    const { itemId, title, startSec } = req.body as {
      itemId?: string;
      title?: string;
      startSec?: number;
    };
    if (!itemId) {
      res.status(400).json({ error: 'itemId required' });
      return;
    }

    const streamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/stream?static=true&api_key=${encodeURIComponent(session.jellyfinToken)}`;
    try {
      launchLocalMpv({
        mpvPath: prefs.mpvPath,
        streamUrl,
        title: title || 'Mieru Stream',
        startSec: Number(startSec || 0),
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to launch MPV' });
    }
  });

  // Admin: launch external local Syncplay.exe on host PC
  router.post('/external/syncplay', requireAdmin, (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const prefs = profiles.getPrefs(session.userId, session.isAdmin);
    const { itemId } = req.body as { itemId?: string };
    if (!itemId) {
      res.status(400).json({ error: 'itemId required' });
      return;
    }

    const streamUrl = `${jellyfin.getBaseUrl()}/Videos/${encodeURIComponent(itemId)}/stream?static=true&api_key=${encodeURIComponent(session.jellyfinToken)}`;
    try {
      launchLocalSyncplay({
        syncplayPath: prefs.syncplayPath,
        mpvPath: prefs.mpvPath,
        server: prefs.syncplayServer,
        room: prefs.syncplayRoom,
        username: prefs.displayName || session.username,
        streamUrl,
      });
      res.json({ ok: true });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Failed to launch Syncplay' });
    }
  });

  return router;
}
