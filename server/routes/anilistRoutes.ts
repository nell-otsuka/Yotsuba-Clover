import { RequestHandler, Response, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { AniListApiError, AniListClient, mediaTitle } from '../services/anilistClient.js';
import { AniListHistory } from '../services/anilistHistory.js';
import { AniListMedia, MatchQuery, normalizeTitle, pickAniListMatch } from '../services/anilistMatcher.js';
import { findSavedPart, firstEpisodeOf, isSpecialsKey, partKey } from '../services/anilistParts.js';
import { AniListEntry, AniListUpdate, planAniListUpdate } from '../services/anilistProgress.js';
import { findSpecialEntry } from '../services/downloads/specials.js';
import { Rewatches } from '../services/rewatches.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { SavedAniListMatch } from '../types.js';

/** `<library item id>:<season>`, with `@<episode>` for a later part of that season */
const MATCH_KEY = /^[\w-]{1,100}:\d{1,3}$/;
const PART_KEY = /^[\w-]{1,100}:\d{1,3}(@\d{1,4})?$/;
/** More parts than any season has. */
const MAX_PARTS = 6;
/** More specials than any series has. */
const MAX_SPECIALS = 500;

type MatchState = 'confirmed' | 'auto' | 'unsure' | 'none' | 'ignored';

interface MatchResponse {
  state: MatchState;
  /** Where the user's choice for this episode is saved. */
  partKey: string;
  media?: AniListMedia;
  entry?: AniListEntry | null;
  /** What saving the current episode would change, or null when nothing would. */
  plan?: AniListUpdate | null;
  candidates?: AniListMedia[];
}

interface KeyedMatchQuery extends MatchQuery {
  key: string;
  legacyKey?: string;
  episode: number;
  /** The number the season starts at. */
  firstEpisode: number;
  /** Every special of the series, to tell which of them an entry covers. */
  specials: SpecialDate[];
}

interface SpecialDate {
  number: number;
  airDate: string;
  title: string;
}

function readSpecials(value: unknown): SpecialDate[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_SPECIALS).flatMap((raw) => {
    const { number, airDate, title } = (raw ?? {}) as Record<string, unknown>;
    return Number.isInteger(number) && typeof airDate === 'string'
      ? [{ number: Number(number), airDate: airDate.slice(0, 10), title: String(title ?? '').slice(0, 200) }]
      : [];
  });
}

/** The library number that would be episode 1 of the entry, so a special keeps its place in it. */
function startOfSpecial(media: AniListMedia, { specials, episode }: KeyedMatchQuery): number {
  const found = findSpecialEntry([media], specials, episode);
  return episode - (found?.position ?? 1) + 1;
}

/** Which entry a special belongs to, by the days they aired. Sure when the name fits as well. */
function pickSpecial(query: KeyedMatchQuery, candidates: AniListMedia[]) {
  const found = findSpecialEntry(candidates, query.specials, query.episode);
  if (!found) return { media: null, sure: false };
  const { title, synonyms } = found.entry;
  const known = [title.romaji, title.english, title.native, ...(synonyms ?? [])]
    .filter((name): name is string => Boolean(name))
    .map(normalizeTitle);
  const wanted = [query.title, query.originalTitle ?? '']
    .map(normalizeTitle)
    .filter(Boolean);
  return {
    media: found.entry,
    sure: known.some((name) => wanted.some((w) => name.startsWith(w))),
  };
}

/** The library episode an entry begins with. */
function startOf(media: AniListMedia, query: KeyedMatchQuery): number {
  return isSpecialsKey(query.key)
    ? startOfSpecial(media, query)
    : firstEpisodeOf(media, query.firstEpisode);
}

function readMatchQuery(body: unknown): KeyedMatchQuery | null {
  const b = (body || {}) as Record<string, unknown>;
  const key = typeof b.key === 'string' ? b.key : '';
  const legacyRaw = typeof b.legacyKey === 'string' ? b.legacyKey : '';
  const legacyKey =
    legacyRaw && legacyRaw !== key && MATCH_KEY.test(legacyRaw) ? legacyRaw : undefined;
  const title = typeof b.title === 'string' ? b.title.trim().slice(0, 300) : '';
  const season = Number(b.season);
  if (!MATCH_KEY.test(key) || !title || !Number.isInteger(season) || season < 0) return null;
  const year = Number(b.year);
  return {
    key,
    legacyKey,
    title,
    originalTitle: typeof b.originalTitle === 'string' ? b.originalTitle.slice(0, 300) : undefined,
    year: Number.isInteger(year) && year > 1900 ? year : undefined,
    isMovie: Boolean(b.isMovie),
    season,
    episode: Number(b.episode) || 1,
    firstEpisode: Number(b.firstEpisode) || 1,
    specials: readSpecials(b.specials),
  };
}

function savedFrom(
  media: AniListMedia,
  query: KeyedMatchQuery,
  confirmed: boolean,
  startsAt: number,
): SavedAniListMatch {
  return {
    mediaId: media.id,
    localTitle: query.title,
    season: query.season,
    title: mediaTitle(media),
    cover: media.cover,
    format: media.format,
    year: media.year,
    confirmed,
    ...(startsAt === 1 ? {} : { startsAt }),
  };
}

interface AniListRoutesDeps {
  anilist: AniListClient;
  profiles: UserProfileStore;
  history: AniListHistory;
  rewatches: Rewatches;
  requireAuth: RequestHandler;
  anilistClientId?: string;
}

export function createAniListRoutes({
  anilist,
  profiles,
  history,
  rewatches,
  requireAuth,
  anilistClientId = '',
}: AniListRoutesDeps): Router {
  const router = Router();

  // Public (non-secret) OAuth2 authorize link built from server ANILIST_CLIENT_ID
  router.get('/config', requireAuth, (_req, res) => {
    const cleanId = anilistClientId.trim();
    res.json({
      clientId: cleanId || null,
      authorizeUrl: cleanId
        ? `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(cleanId)}&response_type=token`
        : null,
    });
  });

  // Connect personal AniList OAuth token (verified live via GraphQL Viewer query)
  router.post('/connect', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { token } = req.body as { token?: string };
    const cleanToken = token?.trim();
    if (!cleanToken) {
      res.status(400).json({ error: 'AniList access token is required' });
      return;
    }

    try {
      const viewer = await anilist.getViewer(cleanToken);
      if (profiles.getPrefs(session.userId).anilistUsername !== viewer.name) {
        history.forgetList(session.userId);
        rewatches.forgetEntries(session.userId);
      }
      profiles.updatePrefs(session.userId, {
        anilistConnected: true,
        anilistUsername: viewer.name,
        anilistToken: cleanToken,
      });
      res.json({ ok: true, username: viewer.name });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid AniList token' });
    }
  });

  // Disconnect AniList & purge stored token
  router.post('/disconnect', requireAuth, (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    profiles.updatePrefs(session.userId, {
      anilistConnected: false,
      anilistUsername: undefined,
      anilistToken: undefined,
      anilistHistory: undefined,
    });
    history.forgetList(session.userId);
    rewatches.forgetEntries(session.userId);
    res.json({ ok: true });
  });

  const tokenFor = (req: AuthenticatedRequest, res: Response): string | null => {
    const prefs = profiles.getPrefs(req.session!.userId);
    if (!prefs.anilistConnected || !prefs.anilistToken) {
      res.status(409).json({ error: 'AniList is not connected' });
      return null;
    }
    return prefs.anilistToken;
  };

  const handleAniListError = (
    req: AuthenticatedRequest,
    res: Response,
    err: unknown,
    fallback: string
  ) => {
    if (err instanceof AniListApiError && err.status === 401) {
      profiles.updatePrefs(req.session!.userId, {
        anilistConnected: false,
        anilistUsername: undefined,
        anilistToken: undefined,
      });
      res.status(401).json({
        error: 'AniList token expired or revoked. Please reconnect.',
        tokenExpired: true,
      });
      return;
    }
    res.status(502).json({ error: err instanceof Error ? err.message : fallback });
  };

  // What was marked as seen from the user's list, and what would be
  router.get('/history', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!tokenFor(req, res)) return;
    try {
      res.json(await history.getOverview(req.session!));
    } catch (err) {
      handleAniListError(req, res, err, 'AniList is unavailable');
    }
  });

  router.put('/history', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { isOn, takeBack } = req.body as { isOn?: unknown; takeBack?: unknown };
    if (typeof isOn !== 'boolean') {
      res.status(400).json({ error: 'Invalid choice' });
      return;
    }
    if (isOn && !tokenFor(req, res)) return;
    try {
      if (isOn) await history.turnOn(req.session!);
      else await history.turnOff(req.session!, takeBack === true);
      res.json({ ok: true });
    } catch (err) {
      handleAniListError(req, res, err, 'AniList is unavailable');
    }
  });

  // What the user's AniList entry for this title and season is, and what watching would change
  router.post('/match', requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = tokenFor(req, res);
    if (!token) return;
    const query = readMatchQuery(req.body);
    if (!query) {
      res.status(400).json({ error: 'Invalid title' });
      return;
    }
    const userId = req.session!.userId;

    try {
      const part = findSavedPart(
        profiles.getAniListMatches(userId),
        query.key,
        query.legacyKey,
        query.episode
      );
      const saved = part?.match;
      const isSpecial = isSpecialsKey(query.key);
      const firstKey = isSpecial ? partKey(query.key, query.episode) : query.key;
      let key = part?.key ?? firstKey;
      if (saved?.mediaId === null) {
        res.json({ state: 'ignored', partKey: key } satisfies MatchResponse);
        return;
      }

      // Pages that only show the entry use the copy of the list, since AniList limits requests
      if (saved?.mediaId && part && req.body.fromCopy === true) {
        const entry = (await history.readList(userId)).find(({ id }) => id === saved.mediaId);
        const episodes = entry?.episodes ?? null;
        if (query.isMovie || !episodes || query.episode < part.startsAt + episodes) {
          res.json({
            state: saved.confirmed ? 'confirmed' : 'auto',
            partKey: key,
            media: {
              id: saved.mediaId,
              format: saved.format ?? null,
              episodes,
              year: saved.year ?? null,
              title: { english: saved.title },
              cover: saved.cover ?? null,
            },
            entry: entry ? { status: entry.status, progress: entry.progress } : null,
          } satisfies MatchResponse);
          return;
        }
      }

      let mediaId = saved?.mediaId ?? null;
      let state: MatchState = saved ? (saved.confirmed ? 'confirmed' : 'auto') : 'none';
      let candidates: AniListMedia[] | undefined;
      if (!saved) {
        const search = query.season > 1 ? `${query.title} season ${query.season}` : query.title;
        candidates = await anilist.searchAnime(token, search);
        const pick = isSpecial ? pickSpecial : pickAniListMatch;
        let picked = pick(query, candidates);
        if (!picked.media && isSpecial) {
          candidates = await anilist.searchAnime(token, `${query.title} OVA`);
          picked = pick(query, candidates);
        }
        if (!picked.media && query.season > 1) {
          candidates = await anilist.searchAnime(token, query.title);
          picked = pickAniListMatch(query, candidates);
        }
        if (picked.media) {
          mediaId = picked.media.id;
          state = picked.sure ? 'auto' : 'unsure';
          if (picked.sure) {
            profiles.setAniListMatch(
              userId,
              firstKey,
              savedFrom(picked.media, query, false, startOf(picked.media, query))
            );
          }
        }
      }
      if (mediaId === null) {
        res.json({ state: 'none', partKey: key, candidates } satisfies MatchResponse);
        return;
      }

      let { media, entry } = await anilist.getEntryState(token, mediaId);
      let startsAt = part?.startsAt ?? startOf(media, query);
      // Past the end of this entry, the season goes on in the one after it
      const isSaved = state === 'auto' || state === 'confirmed';
      for (let i = 0; isSaved && !query.isMovie && !isSpecial && i < MAX_PARTS; i += 1) {
        if (!media.episodes || query.episode < startsAt + media.episodes) break;
        startsAt += media.episodes;
        key = partKey(query.key, startsAt);
        const sequel = await anilist.getSequel(token, media.id);
        const isLater = query.year && sequel?.media.year && sequel.media.year > query.year + 1;
        if (!sequel || isLater) {
          res.json({ state: 'none', partKey: key } satisfies MatchResponse);
          return;
        }
        ({ media, entry } = sequel);
        state = 'unsure';
      }
      const plan = planAniListUpdate(entry, {
        episode: query.episode - startsAt + 1,
        totalEpisodes: media.episodes,
        isMovie: query.isMovie,
        isRewatch: rewatches.isNews(userId, query.key, media.id),
      });
      res.json({ state, partKey: key, media, entry, plan, candidates } satisfies MatchResponse);
    } catch (err) {
      handleAniListError(req, res, err, 'AniList is unavailable');
    }
  });

  router.get('/search', requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = tokenFor(req, res);
    if (!token) return;
    const q = String(req.query.q || '')
      .trim()
      .slice(0, 200);
    if (!q) {
      res.json({ results: [] });
      return;
    }
    try {
      res.json({ results: await anilist.searchAnime(token, q) });
    } catch (err) {
      handleAniListError(req, res, err, 'AniList is unavailable');
    }
  });

  // The user picks the entry for a title, or chooses not to sync it (mediaId null)
  router.put('/match', requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = tokenFor(req, res);
    if (!token) return;
    const query = readMatchQuery(req.body);
    const { mediaId, partKey: rawKey } = req.body as { mediaId?: unknown; partKey?: unknown };
    const isSpecial = Boolean(query && isSpecialsKey(query.key));
    const key = isSpecial
      ? partKey(query!.key, query!.episode)
      : typeof rawKey === 'string' && PART_KEY.test(rawKey)
        ? rawKey
        : query?.key;
    const isPart = key !== query?.key && key?.startsWith(`${query?.key}@`);
    if (!query || !key || !(mediaId === null || (Number.isInteger(mediaId) && Number(mediaId) > 0))) {
      res.status(400).json({ error: 'Invalid match' });
      return;
    }
    try {
      const partStart = isPart && !isSpecial ? Number(key.split('@')[1]) : undefined;
      let match: SavedAniListMatch = {
        mediaId: null,
        localTitle: query.title,
        season: query.season,
        confirmed: true,
        ...(partStart ? { startsAt: partStart } : {}),
      };
      if (mediaId !== null) {
        const { media } = await anilist.getEntryState(token, Number(mediaId));
        match = savedFrom(
          media,
          query,
          true,
          partStart ?? startOf(media, query)
        );
      }
      profiles.setAniListMatch(req.session!.userId, isPart ? key : query.key, match);
      res.json({ ok: true });
    } catch (err) {
      handleAniListError(req, res, err, 'AniList is unavailable');
    }
  });

  router.delete('/matches/:key', requireAuth, (req: AuthenticatedRequest, res) => {
    const key = String(req.params.key);
    if (!PART_KEY.test(key)) {
      res.status(400).json({ error: 'Invalid match' });
      return;
    }
    const legacyKey = typeof req.query.legacyKey === 'string' ? req.query.legacyKey : '';
    profiles.removeAniListMatch(req.session!.userId, key);
    if (legacyKey && legacyKey !== key && MATCH_KEY.test(legacyKey)) {
      profiles.removeAniListMatch(req.session!.userId, legacyKey);
    }
    res.json({ ok: true });
  });

  // Saves a watched episode, only for a title the user has a saved (sure or chosen) match for
  router.post('/scrobble', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.session!.userId;
    const prefs = profiles.getPrefs(userId);
    const { key, legacyKey, episodeNumber, isMovie, manual } = req.body as {
      key?: string;
      legacyKey?: string;
      episodeNumber?: number;
      isMovie?: boolean;
      manual?: boolean;
    };
    if (!prefs.anilistConnected || !prefs.anilistToken || (!manual && !prefs.anilistAutoSync)) {
      res.json({ skipped: true });
      return;
    }
    if (!key || !MATCH_KEY.test(key)) {
      res.status(400).json({ error: 'Invalid title' });
      return;
    }
    const cleanLegacyKey =
      typeof legacyKey === 'string' && legacyKey !== key && MATCH_KEY.test(legacyKey)
        ? legacyKey
        : undefined;
    const epNum = isMovie ? 1 : Number(episodeNumber);
    if (!Number.isInteger(epNum) || epNum <= 0) {
      res.status(400).json({ error: 'Invalid episode number' });
      return;
    }
    const part = findSavedPart(profiles.getAniListMatches(userId), key, cleanLegacyKey, epNum);
    const mediaId = part?.match.mediaId;
    if (!part || !mediaId) {
      res.json({ skipped: true });
      return;
    }

    try {
      const episode = epNum - part.startsAt + 1;
      let result = await rewatches.saveEpisode(userId, key, mediaId, episode);
      if (!result) {
        result = await anilist.saveWatched(prefs.anilistToken, mediaId, {
          episode,
          isMovie: Boolean(isMovie),
        });
        history.noteSaved(userId, mediaId, result.status, result.progress);
      }
      res.json({ ok: true, result });
    } catch (err) {
      handleAniListError(req, res, err, 'AniList scrobble failed');
    }
  });

  return router;
}
