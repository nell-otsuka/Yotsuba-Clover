import { RequestHandler, Response, Router } from 'express';
import { AuthenticatedRequest, SESSION_COOKIE } from '../middleware/auth.js';
import { AniListClient, mediaTitle } from '../services/anilistClient.js';
import { AniListFinder, findStart, SeasonQuery } from '../services/anilistFinder.js';
import { AniListHistory } from '../services/anilistHistory.js';
import { AniListMedia, normalizeTitle } from '../services/anilistMatcher.js';
import { findSavedPart, firstEpisodeOf, isSpecialsKey, listSavedParts, partKey, SavedPart } from '../services/anilistParts.js';
import {
  AniListEdit,
  AniListEntry,
  AniListScoreFormat,
  AniListStatus,
  AniListUpdate,
  planAniListUpdate,
} from '../services/anilistProgress.js';
import { AniListApiError } from '../services/anilistRequest.js';
import { joinEntries, SeasonPart, splitEdit } from '../services/anilistSeason.js';
import { AniListSignIn } from '../services/anilistSignIn.js';
import { findSpecialEntry } from '../services/downloads/specials.js';
import { Rewatches } from '../services/rewatches.js';
import { SessionStore } from '../store/sessionStore.js';
import { UserProfileStore } from '../store/userProfileStore.js';
import { SavedAniListMatch } from '../types.js';

/** `<library item id>:<season>`, with `@<episode>` for a later part of that season */
const MATCH_KEY = /^[\w-]{1,100}:\d{1,3}$/;
const PART_KEY = /^[\w-]{1,100}:\d{1,3}(@\d{1,4})?$/;
/** More parts than any season has. */
const MAX_PARTS = 6;
/** More specials than any series has. */
const MAX_SPECIALS = 500;
/** More episodes than any season has. */
const MAX_EPISODES = 2000;
/** Points at an approved AniList account that waits for a yes in this browser. */
const TICKET_COOKIE = 'yotsuba_anilist';

type MatchState = 'confirmed' | 'auto' | 'unsure' | 'none' | 'ignored';

interface MatchResponse {
  state: MatchState;
  /** Where the user's choice is saved: for the season, or for the later part that is asked about. */
  partKey: string;
  media?: AniListMedia;
  entry?: AniListEntry | null;
  /** What saving the current episode would change, or null when nothing would. */
  plan?: AniListUpdate | null;
  scoreFormat?: AniListScoreFormat;
  candidates?: AniListMedia[];
}

interface KeyedMatchQuery extends SeasonQuery {
  key: string;
  legacyKey?: string;
  /** Every special of the series, to tell which of them an entry covers. */
  specials: SpecialDate[];
}

interface SpecialDate {
  number: number;
  airDate: string;
  title: string;
}

const STATUSES = new Set<unknown>([
  'CURRENT',
  'PLANNING',
  'COMPLETED',
  'DROPPED',
  'PAUSED',
  'REPEATING',
] satisfies AniListStatus[]);
/** The highest score of any score system. */
const MAX_SCORE = 100;
const MAX_PROGRESS = 100_000;

function readEdit(body: unknown): AniListEdit | null {
  const { status, progress, repeat, score } = (body || {}) as Record<string, unknown>;
  const isCount = (value: unknown): value is number =>
    Number.isInteger(value) && Number(value) >= 0 && Number(value) <= MAX_PROGRESS;
  const isScore = typeof score === 'number' && score >= 0 && score <= MAX_SCORE;
  if (!STATUSES.has(status) || !isCount(progress) || !isCount(repeat) || !isScore) return null;
  return { status: status as AniListStatus, progress, repeat, score };
}

const ITEM_ID = /^jf-([\w-]{1,100})$/;
/** The title in the library. Missing when it is not installed. */
const readItemId = (value: unknown) =>
  typeof value === 'string' ? ITEM_ID.exec(value)?.[1] : undefined;

function readSpecials(value: unknown): SpecialDate[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_SPECIALS).flatMap((raw) => {
    const { number, airDate, title } = (raw ?? {}) as Record<string, unknown>;
    return Number.isInteger(number) && typeof airDate === 'string'
      ? [{ number: Number(number), airDate: airDate.slice(0, 10), title: String(title ?? '').slice(0, 200) }]
      : [];
  });
}

function readEpisodes(value: unknown): SeasonQuery['episodes'] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_EPISODES).flatMap((raw) => {
    const { number, airDate } = (raw ?? {}) as Record<string, unknown>;
    return Number.isInteger(number) && typeof airDate === 'string'
      ? [{ number: Number(number), airDate: airDate.slice(0, 10) }]
      : [];
  });
}

function readBefore(value: unknown): SeasonQuery['before'] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_EPISODES).flatMap((raw) => {
    const { airDate, count } = (raw ?? {}) as Record<string, unknown>;
    return typeof airDate === 'string' && Number.isInteger(count) && Number(count) > 0
      ? [{ airDate: airDate.slice(0, 10), count: Number(count) }]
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
  const [, kind, tmdbId] = /^tmdb-(tv|movie)-(\d+):/.exec(key) ?? [];
  return {
    key,
    titleKey: kind && `${kind}:${tmdbId}`,
    legacyKey,
    title,
    originalTitle: typeof b.originalTitle === 'string' ? b.originalTitle.slice(0, 300) : undefined,
    year: Number.isInteger(year) && year > 1900 ? year : undefined,
    isMovie: Boolean(b.isMovie),
    season,
    episode: Number(b.episode) || 1,
    firstEpisode: Number(b.firstEpisode) || 1,
    specials: readSpecials(b.specials),
    episodes: readEpisodes(b.episodes),
    before: readBefore(b.before),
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
  sessions: Pick<SessionStore, 'get'>;
  signIn: AniListSignIn;
  finder: AniListFinder;
  requireAuth: RequestHandler;
  getClientId?: () => string;
}

export function createAniListRoutes({
  anilist,
  profiles,
  history,
  rewatches,
  sessions,
  signIn,
  finder,
  requireAuth,
  getClientId = () => '',
}: AniListRoutesDeps): Router {
  const router = Router();

  /** Checks the token with AniList, then saves it for the user. */
  const connect = async (userId: string, token: string, name?: string): Promise<string> => {
    const username = name ?? (await anilist.getViewer(token)).name;
    if (profiles.getPrefs(userId).anilistUsername !== username) {
      history.forgetList(userId);
      rewatches.forgetEntries(userId);
    }
    profiles.updatePrefs(userId, {
      anilistConnected: true,
      anilistUsername: username,
      anilistToken: token,
    });
    return username;
  };

  // How people connect here, and the account that is connected now
  router.get('/config', requireAuth, (req: AuthenticatedRequest, res) => {
    const cleanId = getClientId();
    const prefs = profiles.getPrefs(req.session!.userId);
    res.json({
      username: prefs.anilistConnected ? (prefs.anilistUsername ?? null) : null,
      signsIn: signIn.isOn(),
      authorizeUrl: cleanId
        ? `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(cleanId)}&response_type=token`
        : null,
    });
  });

  router.post('/sign-in', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!signIn.isOn()) {
      res.status(409).json({ error: 'Signing in on AniList is not set up' });
      return;
    }
    res.json(signIn.start(req.session!));
  });

  // AniList sends the browser back here
  router.get('/return', async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { code, state } = req.query;
    const request = signIn.take(state);
    const session = request && sessions.get(request.sessionId);
    if (!session) {
      res.redirect('/connect-anilist?problem=expired');
      return;
    }
    const isHere = sessions.get(req.cookies?.[SESSION_COOKIE])?.userId === session.userId;
    if (typeof code !== 'string') {
      res.redirect(isHere ? '/settings/anilist' : '/connect-anilist?problem=cancelled');
      return;
    }
    try {
      const token = await signIn.getToken(code);
      const { name } = await anilist.getViewer(token);
      if (isHere) {
        await connect(session.userId, token, name);
        res.redirect('/settings/anilist');
        return;
      }
      // The desktop app and some phones finish in another browser. Whoever approved has to see
      // whose account this is for, or a link from someone else could take their list.
      const { sessionId, userId } = session;
      const ticket = signIn.wait({ sessionId, userId, token, anilistName: name });
      res.cookie(TICKET_COOKIE, ticket, {
        httpOnly: true,
        sameSite: 'strict',
        path: '/api/anilist',
      });
      res.redirect('/connect-anilist');
    } catch (err) {
      console.warn('[anilist] sign-in failed:', err instanceof Error ? err.message : err);
      res.redirect('/connect-anilist?problem=failed');
    }
  });

  const findWaiting = (req: AuthenticatedRequest, res: Response) => {
    const ticket = req.cookies?.[TICKET_COOKIE] as string | undefined;
    const account = signIn.getWaiting(ticket);
    const session = account && sessions.get(account.sessionId);
    if (ticket && account && session) return { ticket, account, session };
    res.status(404).json({ error: 'This took too long. Start again in Yotsuba.' });
    return null;
  };

  router.get('/waiting', (req, res) => {
    const found = findWaiting(req, res);
    if (!found) return;
    const { account, session } = found;
    res.json({
      anilistName: account.anilistName,
      username: profiles.getPrefs(session.userId).displayName || session.username,
    });
  });

  router.post('/waiting', async (req, res) => {
    const found = findWaiting(req, res);
    if (!found) return;
    const { ticket, account } = found;
    signIn.stopWaiting(ticket);
    res.clearCookie(TICKET_COOKIE, { path: '/api/anilist' });
    await connect(account.userId, account.token, account.anilistName);
    res.json({ ok: true });
  });

  // Connect with a copied token
  router.post('/connect', requireAuth, async (req: AuthenticatedRequest, res) => {
    const session = req.session!;
    const { token } = req.body as { token?: string };
    const cleanToken = token?.trim();
    if (!cleanToken) {
      res.status(400).json({ error: 'AniList access token is required' });
      return;
    }

    try {
      res.json({ ok: true, username: await connect(session.userId, cleanToken) });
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
    const message = err instanceof Error ? err.message : fallback;
    if (err instanceof AniListApiError) {
      res.status(err.status === 429 ? 429 : 502).json({ error: message });
      return;
    }
    console.error('[anilist] failed in Yotsuba:', err);
    res.status(500).json({ error: message });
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

  const findSpecial = async (token: string, query: KeyedMatchQuery) => {
    let candidates = await anilist.searchAnime(token, query.title);
    let picked = pickSpecial(query, candidates);
    if (!picked.media) {
      candidates = await anilist.searchAnime(token, `${query.title} OVA`);
      picked = pickSpecial(query, candidates);
    }
    return { ...picked, candidates, parts: undefined };
  };

  /** The last saved entry of the season before. */
  const findPrevious = (userId: string, { key, legacyKey, season }: KeyedMatchQuery) => {
    const before = (own?: string) => own?.replace(/:\d+$/, `:${season - 1}`);
    const parts = listSavedParts(
      profiles.getAniListMatches(userId),
      before(key)!,
      before(legacyKey)
    );
    return parts.at(-1)?.match.mediaId ?? undefined;
  };

  /** The entries of a season that AniList has in several parts. Otherwise there is nothing to join. */
  const listParts = (userId: string, key: string, legacyKey: string | undefined): SavedPart[] => {
    if (isSpecialsKey(key)) return [];
    const parts = listSavedParts(profiles.getAniListMatches(userId), key, legacyKey);
    return parts.length > 1 && parts.every(({ match }) => match.mediaId) ? parts : [];
  };

  const offsetOf = (part: SavedPart, parts: SavedPart[]) => part.startsAt - parts[0].startsAt;

  /** A season in several parts as the one entry it is here. */
  const joinSeason = (
    query: KeyedMatchQuery,
    saved: SavedPart[],
    states: { media: AniListMedia; entry: AniListEntry | null }[]
  ) => {
    const parts = saved.map((part, i): SeasonPart => {
      const { media, entry } = states[i];
      return { mediaId: media.id, offset: offsetOf(part, saved), episodes: media.episodes, entry };
    });
    const last = parts.at(-1)!;
    const lastNumber = Math.max(0, ...query.episodes.map(({ number }) => number));
    const total = last.episodes
      ? last.offset + last.episodes
      : lastNumber - saved[0].startsAt + 1;
    return {
      partKey: query.key,
      media: { ...states[0].media, episodes: total > last.offset ? total : null },
      entry: joinEntries(parts),
    };
  };

  /** Saves the entries that go on after the one the user chose, as far as that is sure. */
  const saveFollowing = async (
    userId: string,
    token: string,
    query: KeyedMatchQuery,
    first: AniListMedia,
    startsAt: number
  ) => {
    const lastNumber = Math.max(0, ...query.episodes.map(({ number }) => number));
    let media = first;
    let start = startsAt;
    for (let i = 0; i < MAX_PARTS && media.episodes; i += 1) {
      start += media.episodes;
      if (start > lastNumber) return;
      const sequel = await anilist.getSequel(token, media.id);
      if (!sequel || findStart(sequel.media, query.episodes) !== start) return;
      media = sequel.media;
      profiles.setAniListMatch(userId, partKey(query.key, start), savedFrom(media, query, false, start));
    }
  };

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
        const list = await history.readList(userId);
        const read = ({ match }: SavedPart) => {
          const entry = list.find(({ id }) => id === match.mediaId);
          return {
            media: {
              id: match.mediaId!,
              format: match.format ?? null,
              episodes: entry?.episodes ?? null,
              year: match.year ?? null,
              title: { english: match.title },
              cover: match.cover ?? null,
            },
            entry: entry ? { status: entry.status, progress: entry.progress } : null,
          };
        };
        const parts = listParts(userId, query.key, query.legacyKey);
        const { media, entry } = read(part);
        if (query.isMovie || !media.episodes || query.episode < part.startsAt + media.episodes) {
          res.json({
            state: saved.confirmed ? 'confirmed' : 'auto',
            ...{ partKey: key, media, entry },
            ...(parts.length > 0 ? joinSeason(query, parts, parts.map(read)) : {}),
          } satisfies MatchResponse);
          return;
        }
      }

      let mediaId = saved?.mediaId ?? null;
      let savedStart = part?.startsAt;
      let state: MatchState = saved ? (saved.confirmed ? 'confirmed' : 'auto') : 'none';
      let candidates: AniListMedia[] | undefined;
      if (!saved) {
        const picked = isSpecial
          ? await findSpecial(token, query)
          : await finder.find(token, { ...query, previousId: findPrevious(userId, query) });
        candidates = picked.candidates;
        if (picked.media) {
          mediaId = picked.media.id;
          state = picked.sure ? 'auto' : 'unsure';
        }
        if (picked.sure && picked.media) {
          const found = picked.parts ?? [
            { media: picked.media, startsAt: startOf(picked.media, query) },
          ];
          found.forEach((own, i) => {
            const ownKey = i === 0 ? firstKey : partKey(query.key, own.startsAt);
            profiles.setAniListMatch(userId, ownKey, savedFrom(own.media, query, false, own.startsAt));
            if (own.media.id === mediaId) [key, savedStart] = [ownKey, own.startsAt];
          });
        }
      }
      if (mediaId === null) {
        res.json({ state: 'none', partKey: key, candidates } satisfies MatchResponse);
        return;
      }

      const first = await anilist.getEntryState(token, mediaId);
      let { media, entry } = first;
      let startsAt = savedStart ?? startOf(media, query);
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
        state = findStart(media, query.episodes) === startsAt ? 'auto' : 'unsure';
        if (state === 'unsure') break;
        profiles.setAniListMatch(userId, key, savedFrom(media, query, false, startsAt));
      }
      const plan = planAniListUpdate(entry, {
        episode: query.episode - startsAt + 1,
        totalEpisodes: media.episodes,
        isMovie: query.isMovie,
        isRewatch: rewatches.isNews(userId, query.key, media.id),
      });
      const answer = { state, partKey: key, media, entry, plan, candidates };
      const parts = listParts(userId, query.key, query.legacyKey);
      const current = parts.find(({ match }) => match.mediaId === media.id);
      if (current && state !== 'unsure') {
        const states = await Promise.all(
          parts.map(({ match }) =>
            match.mediaId === media.id
              ? { media, entry }
              : anilist.getEntryState(token, match.mediaId!)
          )
        );
        Object.assign(answer, joinSeason(query, parts, states));
        if (plan?.progress) {
          // The end of a part is not the end of the season
          const isEnd = current === parts.at(-1);
          answer.plan = {
            ...plan,
            progress: plan.progress + offsetOf(current, parts),
            ...(plan.status === 'COMPLETED' && !isEnd ? { status: undefined } : {}),
          };
        }
      }
      res.json({ ...answer, scoreFormat: first.scoreFormat } satisfies MatchResponse);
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
      let chosen: AniListMedia | undefined;
      if (mediaId !== null) {
        const { media } = await anilist.getEntryState(token, Number(mediaId));
        match = savedFrom(
          media,
          query,
          true,
          partStart ?? startOf(media, query)
        );
        chosen = media;
      }
      const { userId } = req.session!;
      if (!isPart) {
        // The choice is for the whole season, so the parts of the last one are gone
        const old = listSavedParts(profiles.getAniListMatches(userId), query.key, undefined);
        for (const part of old) profiles.removeAniListMatch(userId, part.key);
      }
      profiles.setAniListMatch(userId, isPart ? key : query.key, match);
      if (chosen && !isPart && !query.isMovie) {
        await saveFollowing(userId, token, query, chosen, match.startsAt ?? 1).catch((err) =>
          // The choice is saved, and the rest is looked for again once it is watched
          console.warn('[anilist] could not look for the rest of the season:', err)
        );
      }
      res.json({ ok: true });
    } catch (err) {
      handleAniListError(req, res, err, 'AniList is unavailable');
    }
  });

  /** The parts of the season that an entry stands for, or only the entry itself. */
  const readSeason = (userId: string, mediaId: number, from: Record<string, unknown>) => {
    const { key, legacyKey } = from;
    if (typeof key !== 'string' || !MATCH_KEY.test(key)) return [];
    const legacy = typeof legacyKey === 'string' && MATCH_KEY.test(legacyKey) ? legacyKey : undefined;
    const parts = listParts(userId, key, legacy);
    return parts.some(({ match }) => match.mediaId === mediaId) ? parts : [];
  };

  /** Only entries that belong to a title here can be changed. */
  const readSavedId = (req: AuthenticatedRequest, res: Response): number | null => {
    const mediaId = Number(req.params.mediaId);
    const matches = Object.values(profiles.getAniListMatches(req.session!.userId));
    if (mediaId > 0 && matches.some((match) => match.mediaId === mediaId)) return mediaId;
    res.status(404).json({ error: 'Confirm the AniList entry first' });
    return null;
  };

  // The user changes an entry by hand, which always counts
  router.put('/entries/:mediaId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = tokenFor(req, res);
    const mediaId = token && readSavedId(req, res);
    if (!token || !mediaId) return;
    const edit = readEdit(req.body);
    if (!edit) {
      res.status(400).json({ error: 'Invalid entry' });
      return;
    }
    const session = req.session!;
    try {
      const itemId = readItemId(req.body.itemId);
      const save = async (id: number, next: AniListEdit) => {
        const saved = await anilist.saveEdit(token, id, next);
        history.noteSaved(session.userId, id, saved);
        return saved;
      };
      const season = readSeason(session.userId, mediaId, req.body);
      if (season.length === 0) {
        const { status, progress, repeat, score } = await rewatches.change(
          session,
          [mediaId],
          itemId,
          () => save(mediaId, edit)
        );
        res.json({ entry: { status, progress, repeat, score } });
        return;
      }
      const parts = await Promise.all(
        season.map(async (part): Promise<SeasonPart> => {
          const { media, entry } = await anilist.getEntryState(token, part.match.mediaId!, true);
          const offset = offsetOf(part, season);
          return { mediaId: media.id, offset, episodes: media.episodes, entry };
        })
      );
      const { edits, seen } = splitEdit(edit, parts);
      const ids = parts.map((part) => part.mediaId);
      const saveAll = async () => {
        for (const part of parts) {
          const next = edits.get(part.mediaId);
          if (!next) continue;
          const { status, progress, repeat, score } = await save(part.mediaId, next);
          part.entry = status && { status, progress, repeat, score };
        }
        return { status: edit.status };
      };
      await rewatches.change(session, ids, itemId, saveAll, seen);
      res.json({ entry: joinEntries(parts) });
    } catch (err) {
      handleAniListError(req, res, err, 'AniList is unavailable');
    }
  });

  router.delete('/entries/:mediaId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const token = tokenFor(req, res);
    const mediaId = token && readSavedId(req, res);
    if (!token || !mediaId) return;
    const session = req.session!;
    try {
      const season = readSeason(session.userId, mediaId, req.query);
      const ids = season.length > 0 ? season.map(({ match }) => match.mediaId!) : [mediaId];
      await rewatches.change(session, ids, undefined, async () => {
        for (const id of ids) {
          await anilist.removeEntry(token, id);
          history.noteRemoved(session.userId, id);
        }
        return { status: null };
      });
      res.json({ entry: null });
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
      const season = listParts(userId, key, cleanLegacyKey);
      const episode = epNum - part.startsAt + 1;
      let result = await rewatches.saveEpisode(userId, key, mediaId, episode);
      if (!result) {
        result = await anilist.saveWatched(prefs.anilistToken, mediaId, {
          episode,
          isMovie: Boolean(isMovie),
        });
        history.noteSaved(userId, mediaId, result);
      }
      if (season.length > 0) {
        const [{ match }] = season;
        const progress = result.progress + offsetOf(part, season);
        result = { ...result, title: match.title ?? result.title, progress };
      }
      const { listed: _, ...answer } = result;
      res.json({ ok: true, result: answer });
    } catch (err) {
      handleAniListError(req, res, err, 'AniList scrobble failed');
    }
  });

  return router;
}
