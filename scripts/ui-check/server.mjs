// Stand-in server for looking at the app: made-up titles, generated artwork, one silent video.
// It serves a build of the app and never talks to the real services.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const now = Date.now(),
  day = 864e5,
  iso = (d) => new Date(now + d * day).toISOString();
const T = [
  ['Lanterns of the Quiet Sea', 'anime', 'anime-series'],
  ['Paper Moon Courier', 'anime', 'anime-series'],
  ["The Clockmaker's Orchard", 'anime', 'anime-series'],
  ['Saltwind Academy', 'anime', 'anime-series'],
  ['Ember & Ivy', 'anime', 'anime-series'],
  ['Snowbound Cartographers', 'anime', 'anime-series'],
  ['Hollow Crown Alchemist', 'anime', 'anime-series'],
  ['Glass Petal Requiem', 'anime', 'anime-movie'],
  ['A Tram to Nowhere in Particular', 'anime', 'anime-movie'],
  ['Kitefall', 'anime', 'anime-series'],
  ['Third Star Bakery', 'anime', 'anime-series'],
  ['Midnight Cicadas', 'anime', 'anime-series'],
  ['Rust Garden', 'anime', 'anime-series'],
  ['Blue Hour Detectives', 'anime', 'anime-series'],
  ['Northline', 'movies', 'movie'],
  ['The Last Ferry Home', 'movies', 'movie'],
  ['Copper Sky', 'movies', 'movie'],
  ['Harbour of Small Fires', 'movies', 'movie'],
  ['Undertow', 'movies', 'movie'],
  ['Eleven Winters', 'movies', 'movie'],
  ['The Archivist', 'movies', 'movie'],
  ['Static Bloom', 'movies', 'movie'],
  ['Tidewater County', 'tv', 'tv'],
  ['Signal & Noise', 'tv', 'tv'],
  ['The Long Shift', 'tv', 'tv'],
  ['Ashgrove', 'tv', 'tv'],
  ['Parallel Lines', 'tv', 'tv'],
  ['Winter Precinct', 'tv', 'tv'],
];
const G = {
  anime: ['Fantasy', 'Drama', 'Adventure', 'Mystery', 'Slice of Life'],
  movies: ['Thriller', 'Drama', 'Sci-Fi', 'Crime'],
  tv: ['Crime', 'Drama', 'Mystery'],
};
const TAGS = [
  ['Adventure', 'Drama', 'Fantasy', 'Travel', 'Magic', 'Philosophy', 'Medieval', 'Found Family'],
  ['Comedy', 'Slice of Life', 'Outdoor Activities', 'Camping', 'Iyashikei'],
];
/** Two titles have one season, the second of them with specials. */
const seasonCount = (i) => (i === 11 || i === 12 ? 1 : 2);
const eps = (i) =>
  [1, 2].slice(0, seasonCount(i)).flatMap((s) =>
    Array.from({ length: 12 }, (_, k) => ({
      jellyfinEpisodeId: `e${i}-${s}-${k + 1}`,
      season: s,
      number: k + 1,
      title: [
        'A Light on the Water',
        'The Letter That Came Late',
        'What the Gulls Know',
        'Salt and Paper',
        'An Unmarked Door',
        'The Second Bell',
      ][k % 6],
      overview:
        'The harbour goes quiet as the festival lamps drift out, and someone who should not be there waves from the far pier.',
      durationMin: 24,
      airDate: iso(-400 + s * 90 + k * 7).slice(0, 10),
      still: `/art/${i * 7 + k}/w`,
      downloaded: s === 1 || (i !== 3 && k < 8) || (i === 5 && k > 9),
      // The third title was seen completely, the fourth half of the season that is not installed
      watched: i === 2 || (i === 3 && (s === 1 || k < 6)) || (s === 1 && k < 4),
      progressPct: i === 3 ? undefined : s === 1 && k === 4 ? 46 : s === 1 && k === 3 ? 65 : undefined,
      sizeGB: 1.2,
    }))
  );
/** The fourth title and every fifth one have a season that is announced. */
const listComing = (i) =>
  i % 5 && i !== 3
    ? []
    : Array.from({ length: 12 }, (_, k) => ({
        season: 3,
        number: k + 1,
        title: `Episode ${k + 1}`,
        overview: '',
        durationMin: 24,
        airDate: iso(90 + k * 7).slice(0, 10),
        still: '',
        downloaded: false,
        watched: false,
      }));
const seasonsOf = (i) =>
  [0, 1, 2, 3].map((number) => ({
    number,
    poster: `/art/${i + number * 6}/p`,
    overview: number === 2 ? 'The island has been found, and now it wants its lamps back.' : '',
  }));
const SPECIALS = [
  ['The Lamp Festival', true],
  ['Lost Letters (1)', true],
  ['Lost Letters (2)', false],
  ['Lanterns of the Quiet Sea the Movie: The Last Lamp', false],
];
/** Some titles have specials, which are never part of the seasons, plus an in-season recap. */
const listSpecials = (i) =>
  i % 6
    ? []
    : [
        ...SPECIALS.map(([title, downloaded], k) => ({
          jellyfinEpisodeId: downloaded && i !== 6 ? `e${i}-0-${k + 1}` : undefined,
          season: 0,
          number: k + 1,
          title,
          overview: 'A quiet story from the harbour, between the two seasons.',
          durationMin: k === 3 ? 96 : 24,
          airDate: iso(-200 + k * 40).slice(0, 10),
          still: `/art/${i * 7 + 20 + k}/w`,
          downloaded: downloaded && i !== 6,
          watched: k === 0,
          sizeGB: 0.8,
        })),
        {
          jellyfinEpisodeId: i !== 6 ? `e${i}-0-5` : undefined,
          season: 0,
          number: 5,
          specialKind: 'recap',
          displaySeason: 1,
          afterEpisode: 5,
          title: 'The Tide So Far',
          overview: 'A recap of the first five episodes before the harbour lights go dark.',
          durationMin: 24,
          airDate: iso(-400 + 90 + 4.5 * 7).slice(0, 10),
          still: `/art/${i * 7 + 24}/w`,
          downloaded: i !== 6,
          watched: false,
          sizeGB: 0.6,
        },
      ];
// Free films, since only YouTube has something to play here
const TRAILERS = [
  { key: 'aqz-KE-bpKQ', name: 'Official Trailer', season: 1 },
  { key: 'eRsGyueVLvQ', name: 'Trailer 2: The Long Way Home Through the Northern Mountains', season: 1 },
  { key: 'R6MlUcmOul8', name: 'Teaser', season: 2 },
  { key: 'WhWc3b3KhnY', name: 'Announcement Teaser', season: 2 },
  { key: 'TLkA0RELQ1g', name: 'First Look' },
];

const items = T.map(([title, category, format], i) => {
  const movie = /movie/.test(format);
  return {
    id: 'jf-' + i,
    jellyfinId: 'j' + i,
    tmdbId: 9000 + i,
    category,
    listStatuses:
      category === 'anime' ? [['COMPLETED'], ['PLANNING'], ['CURRENT', 'COMPLETED']][i % 3] : undefined,
    format,
    title,
    originalTitle: title,
    year: String(2025 - (i % 9)),
    releaseDate: iso(-200 - i * 90).slice(0, 10),
    addedAt: iso(-i),
    ratingVotes: 739,
    installedEpisodes: movie ? undefined : 24,
    newSeason: i === 0 || i === 22 ? 3 : undefined,
    rating: +(8.9 - (i % 8) * 0.3).toFixed(1),
    poster: `/art/${i}/p`,
    backdrop: `/art/${i}/b`,
    overview:
      'When the lamps along the breakwater begin lighting themselves, a retired mapmaker and her reluctant apprentice follow them out past the last buoy, toward an island nobody has charted and everybody seems to remember.',
    genres: G[category].slice(i % 2, (i % 2) + 3),
    ...(category === 'anime' ? { genres: TAGS[i % 2], tmdbGenres: ['Drama', 'Mystery'] } : {}),
    runtimeMin: movie ? 118 : 24,
    episodesCount: movie ? undefined : 24,
    seasonsCount: movie ? undefined : seasonCount(i),
    hasSpecials: !movie && i % 6 === 0,
    releaseStatus: i === 13 ? 'Upcoming' : movie ? 'Released' : i % 3 ? 'Finished' : 'Releasing',
    language: category === 'anime' ? 'ja' : i % 4 ? 'en' : 'ko',
    studio: 'Studio Harbour',
    studios: ['Studio Harbour'],
    libraryStatus: i % 7 === 6 ? 'saved' : 'ready',
    inWatchlist: i === 13,
    sizeGB: movie ? 14.2 : 28.8,
    audioLabel: 'Japanese',
    subtitleLabel: 'English',
    ...(i === 3 ? { watched: true, nextMissing: { season: 2, episode: 7 } } : {}),
    ...(i % 5 === 0
      ? {
          // The sixth title goes on with its next episode
          resumeMinutes: movie ? 42 : i === 5 ? undefined : 11,
          resumeRuntimeMin: movie ? 118 : 24,
          resumeSeason: movie ? undefined : i === 5 ? 2 : 1,
          resumeEpisode: movie ? undefined : 5,
          lastPlayedAt: iso(-i / 3),
          rewatch: i === 5 ? { seasons: [1, 2] } : undefined,
        }
      : {}),
    cast: [
      'Mio Hanabusa',
      'Ren Aizawa',
      'Tomas Berg',
      'Ines Calder',
      'Hugo Lind',
      'Saya Mori',
      'Per Olsen',
    ].map((n, k) => ({
      name: n,
      character: ['Hana', 'Captain Rook', 'The Keeper', 'Ivy', 'Mr. Lind', 'Sora', 'Doctor'][k],
      profile: `/art/${40 + k + i}/p`,
    })),
  };
});
/** One series that is two AniList entries: a season with specials, and the second half of the next. */
const ENTRIES = [
  { id: 1, title: 'Lanterns of the Tide', joined: { 1: { from: 1, to: 12 } } },
  { id: 2, title: 'Lanterns of the Tide: The Long Way Home Part 2', joined: { 2: { from: -5, to: 6 } } },
  { id: 3, title: 'Lanterns of the Tide: Harbour Special', joined: { 0: { from: -40, to: 1, numbers: { 42: 1 } } } },
];
const cards = ENTRIES.map(({ id, title, joined }) => ({
  ...items[0],
  id: `al-${id}`,
  entryId: id,
  jellyfinId: 'j0',
  title,
  originalTitle: title,
  joined,
  poster: `/art/${id + 60}/p`,
  ratingVotes: undefined,
  seasonsCount: 1,
  newSeason: undefined,
  hasSpecials: id === 1,
  episodesCount: id === 1 ? 12 : id === 3 ? 2 : 6,
  installedEpisodes: id === 1 ? 14 : id === 3 ? 1 : 6,
  releaseStatus: id === 3 ? 'Finished' : items[0].releaseStatus,
  listStatuses: [id === 1 ? 'CURRENT' : 'PLANNING'],
  ...(id === 3
    ? {
        resumeSeason: 0,
        resumeEpisode: 42,
        resumeMinutes: 9,
        resumeRuntimeMin: 24,
        lastPlayedAt: iso(-0.1),
      }
    : id === 1
      ? {}
      : { resumeSeason: undefined, resumeEpisode: undefined, resumeMinutes: undefined, lastPlayedAt: undefined }),
}));
const listCardEpisodes = (id) =>
  id === 3
    ? [
        {
          jellyfinEpisodeId: 'e0-0-42',
          season: 0,
          number: 42,
          place: 1,
          title: 'Harbour Special Part 1',
          overview: 'The lantern keepers gather for the winter crossing.',
          durationMin: 24,
          airDate: iso(-2).slice(0, 10),
          still: '/art/63/w',
          downloaded: true,
          watched: false,
          progressPct: 38,
          sizeGB: 0.9,
        },
        {
          number: 2,
          place: 2,
          unlisted: true,
          title: 'Episode 2',
          overview: '',
          durationMin: 0,
          airDate: iso(-2).slice(0, 10),
          still: '',
          downloaded: false,
          watched: false,
        },
      ]
    : id === 1
      ? [...listSpecials(0).slice(0, 2), ...eps(0).filter((e) => e.season === 1)]
      : eps(0).filter((e) => e.season === 2 && e.number > 6);
const listLinks = (id) => {
  const other = (i, relation) => ({
    relation,
    item: { ...items[i], id: `al-${70 + i}`, entryId: 70 + i, jellyfinId: undefined, title: `Not Here ${i}`, ...FROM_DISCOVER },
  });
  return [{ relation: id === 1 ? 'SEQUEL' : 'PREQUEL', item: id === 1 ? cards[1] : cards[0] }, other(1, 'SIDE_STORY'), other(8, 'ALTERNATIVE')];
};
const user = (id, username, role, extra = {}) => ({
  id,
  username,
  displayName: username,
  role,
  accent: 'crimson',
  detailBackdrop: true,
  defaultPlayer: 'web',
  preferredSubs: 'on',
  subtitleSize: 'normal',
  subtitleHonorifics: true,
  subtitleSoundDescriptions: true,
  autoPlay: true,
  autoSkipSegments: true,
  skipRecaps: false,
  autoNext: true,
  seekThumbnails: true,
  syncplayEnabled: true,
  syncplayServer: 'syncplay.pl:8999',
  savedSyncplayRooms: [
    { name: 'Movie Night', server: 'sync.example.com:8999', needsPassword: true },
    { name: 'Friday Anime', server: 'syncplay.pl:8999' },
  ],
  syncplayAutoReady: true,
  chatPopupModes: { fullscreen: true, cinema: true, normal: false, maxMessages: 3 },
  chatSound: true,
  chatSoundVolume: 50,
  anilistConnected: true,
  anilistUsername: 'mika',
  anilistAutoSync: true,
  anilistHistory: true,
  ...extra,
});
const me = user('u1', 'Mika', 'admin');
const users = [me, user('u2', 'Haru', 'moderator'), user('u3', 'Nadia', 'member')];
const dl = (i, step, x = {}) => ({
  id: 'd' + i + step,
  startedBy: 'app',
  tmdbId: 9000 + i,
  format: T[i][2],
  title: T[i][0],
  poster: `/art/${i}/p`,
  season: /movie/.test(T[i][2]) ? null : 1,
  step,
  isStuck: false,
  release: {
    title: `[Harbour] ${T[i][0]} S01 1080p BluRay`,
    resolution: 1080,
    source: 'BluRay',
    group: 'Harbour',
  },
  releaseCount: 14,
  episodes: [],
  torrentHashes: ['x' + i],
  ...x,
});
const downloads = [
  dl(6, 'downloading', {
    sizeGB: 18.4,
    progressPct: 63,
    speedMBs: 21.4,
    etaSeconds: 412,
    seeders: 88,
    installedCount: 3,
    episodes: Array.from({ length: 12 }, (_, k) => ({
      number: k + 1,
      progressPct: Math.max(0, 100 - k * 9),
    })),
  }),
  dl(20, 'downloading', {
    sizeGB: 12.1,
    progressPct: 18,
    speedMBs: 6.2,
    etaSeconds: 1620,
    seeders: 23,
  }),
  dl(13, 'importing', { missing: [7], sizeGB: 9.8, progressPct: 100 }),
  dl(27, 'failed', {
    reason: 'No release has enough seeders',
    releaseCount: 0,
    release: undefined,
  }),
  dl(0, 'downloading', {
    id: 'dal3',
    entryId: 3,
    title: 'Lanterns of the Tide: Harbour Special',
    poster: '/art/63/p',
    season: 0,
    joined: { 0: { from: -40, to: 1, numbers: { 42: 1 } } },
    episodes: [{ number: 42, progressPct: 45 }],
    progressPct: 45,
    sizeGB: 0.9,
    speedMBs: 8.4,
    etaSeconds: 50,
    seeders: 31,
  }),
];
const sched = Array.from({ length: 14 }, (_, k) => ({
  id: 's' + k,
  mediaId: 'jf-' + (k % 14),
  title: T[k % 14][0],
  category: T[k % 14][1],
  subtitle: k % 5 === 0 ? `E${k + 1}-${k + 3}` : `S2 E${1 + (k % 8)} The Second Bell`,
  isInstalled: k < 2,
  source: k > 11 ? 'library' : 'sonarr',
  airDate: k > 11 ? iso(k * 9).slice(0, 10) : iso(k * 0.7 + 0.2),
  poster: `/art/${k % 14}/p`,
  monitored: true,
}));
const svc = [
  ['jellyfin', 'Jellyfin', '2 people are watching'],
  ['gluetun', 'Gluetun', 'Zurich, Switzerland (198.51.100.10)'],
  ['qbit', 'qBittorrent', 'Downloading at 27.6 MB/s'],
  ['sonarr', 'Sonarr', '21 shows'],
  ['radarr', 'Radarr', '8 movies'],
  ['prowlarr', 'Prowlarr', 'Searches Nyaa, AnimeTosho, TorrentLeech and 3 more'],
  ['bazarr', 'Bazarr', 'No subtitle site works right now'],
  ['seerr', 'Seerr', 'Connected'],
  ['syncplay', 'Syncplay', 'syncplay.pl:8999'],
].map(([id, name, detail]) => ({
  id,
  name,
  status: id === 'bazarr' ? 'warning' : 'healthy',
  detail,
  ...(id === 'bazarr' ? { url: 'http://localhost:6767', fixInService: true } : {}),
}));
const rel = Array.from({ length: 9 }, (_, k) => ({
  id: 'r' + k,
  title: `[${['Harbour', 'Tidal', 'Quill'][k % 3]}] ${T[6][0]} S01 ${k % 2 ? '1080p WEB-DL' : '1080p BluRay'} x265 10bit`,
  indexer: ['Nyaa', 'AnimeTosho', 'TorrentLeech'][k % 3],
  sizeGB: 18.4 - k,
  seeders: 120 - k * 13,
  uploadedAt: iso(-40 - k * 9),
  resolution: k > 6 ? 720 : 1080,
  source: k % 2 ? 'WEB-DL' : 'BluRay',
  group: 'Harbour',
  audio: k % 4 === 3 ? 'dual' : 'original',
  subtitles: k === 5 ? 'unknown' : 'wanted',
  seasons: [1],
  episodes: null,
  videoCount: 12,
  problems: k === 5 ? ['unknownSubtitles'] : k > 6 ? ['quality'] : [],
}));
// Packs with both seasons, one of them bigger than the free space
const packs = [
  [0, 41.2, 164],
  [1, 96.5, 58],
].map(([k, sizeGB, seeders]) => ({
  ...rel[k],
  id: 'pack' + k,
  title: `[Harbour] ${T[6][0]} S01-S02 ${k ? '1080p WEB-DL' : '1080p BluRay'} x265 10bit`,
  sizeGB,
  seeders,
  seasons: [1, 2],
  videoCount: 24,
}));
// A season that comes out one by one: a pack of its first half, and single episodes of two groups
const singles = [
  [[1, 2, 3, 4, 5, 6, 7, 8, 9], 'Tidal'],
  ...[9, 10, 12].map((n) => [[n], 'Harbour']),
  ...[10, 11, 12].map((n) => [[n], 'Tidal']),
].map(([episodes, group], k) => ({
  ...rel[0],
  id: `s2-${k}`,
  title: `[${group}] ${T[6][0]} S02E${episodes.map((n) => String(n).padStart(2, '0')).join('-')} 1080p WEB-DL x265 10bit`,
  sizeGB: 1.3 * episodes.length,
  seeders: 90 - k * 7,
  source: 'WEB-DL',
  group,
  seasons: [2],
  episodes,
  videoCount: episodes.length,
}));
/** Like the real search: "all" only lists packs, one season also lists what is in them. */
const findReleases = (season, episodesParam = '') => {
  const isSpecialCard = episodesParam === '42';
  if (season === '0') {
    return rel.slice(0, 6).map((r, k) => ({
      ...r,
      title: isSpecialCard
        ? '[Harbour] Lanterns of the Tide Harbour Special - 01 1080p WEB-DL'
        : `[Harbour] ${T[6][0]} ${k % 2 ? 'S00 Specials' : 'Lost Letters - 02'} 1080p BluRay`,
      sizeGB: isSpecialCard ? 0.9 : k % 2 ? 9.6 : 0.8,
      seasons: [0],
      episodes: isSpecialCard ? [42] : k % 2 ? [1, 2, 3, 4] : [2],
      videoCount: isSpecialCard ? 1 : k % 2 ? 12 : 1,
      problems: k === 5 ? ['unconfirmed'] : [],
    }));
  }
  if (season === 'all') return packs;
  return season ? [...packs, ...(season === '2' ? singles : rel)] : rel.map((r) => ({ ...r, seasons: [] }));
};
const parties = [
  {
    name: "Haru's room",
    server: 'syncplay.pl:8999',
    playing: { itemId: 'jf-0', season: 1, episode: 5, label: 'Lanterns of the Quiet Sea S1 Ep 5' },
    people: ['Haru', 'Nadia'],
    position: 300,
    paused: false,
  },
];
const P = [
  ['#1b2a49', '#e07a5f'],
  ['#2d1b3d', '#f2a65a'],
  ['#0f3b3a', '#e9c46a'],
  ['#3a1524', '#f28482'],
  ['#14213d', '#84a59d'],
  ['#2b2d42', '#ef8354'],
  ['#1d3557', '#a8dadc'],
  ['#3d2645', '#f0a6ca'],
  ['#22333b', '#eae0d5'],
  ['#432818', '#ffe6a7'],
];
const art = (n, k) => {
  const [a, b] = P[n % 10],
    [w, h] = k === 'p' ? [400, 600] : [1280, 720];
  const s = (q) => (((Math.sin((n + 1) * q * 12.9898) * 43758.5453) % 1) + 1) % 1;
  const hz = h * (0.55 + s(3) * 0.15);
  let m = '';
  for (let l = 0; l < 3; l++) {
    let d = `M0 ${h}`;
    for (let x = 0; x <= w; x += w / 8) d += `L${x} ${hz + l * h * 0.1 - s(x + l + 2) * h * 0.13}`;
    m += `<path d="${d}L${w} ${h}Z" fill="${a}" opacity="${0.45 + l * 0.25}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * (0.25 + s(1) * 0.5)}" cy="${h * (0.2 + s(2) * 0.2)}" r="${h * 0.09}" fill="${b}"/>${m}</svg>`;
};
const readJson = async (q) => {
  let body = '';
  for await (const chunk of q) body += chunk;
  return JSON.parse(body || '{}');
};
const anilistEntries = {
  1: { status: 'COMPLETED', progress: 12, repeat: 1, score: 8 },
  2: { status: 'CURRENT', progress: 4, repeat: 0, score: 0 },
};
const j = (r, o, status = 200) => {
  r.writeHead(status, { 'content-type': 'application/json' });
  r.end(JSON.stringify(o));
};
/** A room with one other person in it. */
function openRoom(socket) {
  const send = (message) => socket.send(JSON.stringify(message));
  socket.on('message', (data) => {
    const { type, room, username, fileName } = JSON.parse(data);
    if (type !== 'join') return;
    send({ type: 'connected', username, room });
    const inRoom = { isReady: true, inApp: true, fileName };
    send({
      type: 'peers',
      peers: [username, 'Robin'].map((name) => ({ username: name, ...inRoom })),
    });
    send({ type: 'chat', username: 'Robin', message: 'Ready when you are' });
    // Silence would mean the connection is dead
    const beat = setInterval(() => send({ type: 'pong' }), 2000);
    socket.on('close', () => clearInterval(beat));
  });
}

const collection = (id, name, icon, kinds) => ({
  id,
  name,
  icon,
  kinds,
  libraries: [],
  genres: [],
  languages: [],
  studios: [],
  fromYear: null,
  toYear: null,
  added: [],
  removed: [],
  movieFolder: '',
  seriesFolder: '',
  shownTo: null,
});
const USUAL_COLLECTIONS = [
  collection('anime', 'Anime', 'sparkles', ['anime-series', 'anime-movie']),
  collection('movies', 'Movies', 'film', ['movie']),
  collection('tv', 'TV Shows', 'tv', ['tv']),
];
/** What was changed since the start. */
let collections = null;

const listServices = (isNew) =>
  Object.entries({
    jellyfin: { address: 'http://192.0.2.20:8096', apiKey: 'found' },
    seerr: { address: 'http://192.0.2.20:5055', apiKey: 'found' },
    sonarr: { address: 'http://192.0.2.20:8989', apiKey: 'set' },
    radarr: { address: 'http://192.0.2.20:7878', apiKey: 'found' },
    prowlarr: { address: 'http://192.0.2.20:9696', apiKey: 'found' },
    bazarr: { address: 'http://192.0.2.20:6767', apiKey: 'found' },
    qbit: { address: 'http://192.0.2.20:8080', username: 'mika', password: 'set' },
    gluetun: { address: '', apiKey: '', container: '', secondContainer: '' },
    syncplay: { address: 'syncplay.pl:8999', insecure: '' },
    anilist: { username: '12345', password: 'set' },
    opensubtitles: { apiKey: '' },
    storage: { address: '/mnt/media' },
  }).map(([id, fields]) => {
    const isOff = isNew && id !== 'jellyfin';
    const shown = isOff ? Object.fromEntries(Object.keys(fields).map((k) => [k, ''])) : fields;
    if (id === 'gluetun' && !isNew) return { id, isOn: true, isFound: true, fields: shown };
    return { id, isOn: Object.values(shown).some(Boolean), fields: shown };
  });
/** What Discover does not know about a title before it is opened. */
const FROM_DISCOVER = {
  jellyfinId: undefined,
  libraryStatus: 'discover',
  inWatchlist: false,
  runtimeMin: 0,
  studio: '',
  studios: undefined,
  cast: undefined,
  seasonsCount: undefined,
  hasSpecials: undefined,
  episodesCount: undefined,
  sizeGB: undefined,
  resumeMinutes: undefined,
  resumeSeason: undefined,
  resumeEpisode: undefined,
};

/** Anime are entries of AniList: in the library alone or with other seasons, elsewhere, or unknown. */
const linkEntry = (items, k) => {
  const own = items[k];
  const type = /movie/.test(own.format) ? 'movie' : 'tv';
  const titleKey = [`${type}:${own.tmdbId}`, `${type}:${own.tmdbId}`, `tv:${7000 + k}`, undefined][k % 4];
  return { id: 900 + k, titleKey, isShared: k % 4 === 1 };
};
const listDiscover = (items, params) => {
  const tab = params.get('tab');
  const isAnime = tab === 'anime';
  return items
    .map((x, k) => ({
      ...x,
      ...FROM_DISCOVER,
      id: isAnime ? `anilist-${900 + k}` : `tmdb-${k}`,
      ...(isAnime ? { anilist: linkEntry(items, k) } : {}),
      tmdbId: 7000 + k,
      category: isAnime ? 'anime' : tab === 'movies' || (tab === 'titles' && k % 2) ? 'movies' : 'tv',
      format: isAnime ? x.format : tab === 'movies' || (tab === 'titles' && k % 2) ? 'movie' : 'tv',
      poster: `/art/${k + 30}/p`,
      backdrop: `/art/${k + 30}/b`,
      title: T[(k * 5) % 28][0] + (isAnime && k % 4 === 1 ? ' Season 2' : ''),
    }))
    .slice(params.get('list') ? 14 : 0);
};

export const startServer = ({ dist, video, port = 0 }) =>
  new Promise((done) => {
    const server = http
      .createServer(async (q, r) => {
        const u = new URL(q.url, 'http://x'),
          p = u.pathname;
        let m;
        // The cookie `lag=1` makes every answer slow, each one differently, so they arrive one by one
        if (/lag=1/.test(q.headers.cookie || '') && /^\/(api|art)\//.test(p)) {
          const spread = [...p].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 997, 7);
          await new Promise((next) => setTimeout(next, 250 + (spread % 5) * 150));
          // The page was left in the meantime
          if (q.socket.destroyed) return;
        }
        if ((m = p.match(/^\/art\/(\d+)\/(\w)/))) {
          r.writeHead(200, { 'content-type': 'image/svg+xml' });
          return r.end(art(+m[1], m[2]));
        }
        if (p.startsWith('/api/')) {
          const guest = /guest=1/.test(q.headers.cookie || '');
          const signsIn = /signin=1/.test(q.headers.cookie || '');
          const isNew = /setup=1/.test(q.headers.referer || '');
          const host = {
            services: isNew
              ? ['sonarr', 'radarr', 'prowlarr', 'bazarr', 'qbit', 'anilist']
              : ['seerr', 'sonarr', 'radarr', 'prowlarr', 'bazarr', 'qbit', 'syncplay', 'anilist'],
            categories: ['anime', 'movies', 'tv'],
            collections: (collections ?? USUAL_COLLECTIONS).filter((c) => c.shownTo?.length !== 0),
            subtitleLanguage: { code: 'en', name: 'English', codes: ['en', 'eng'] },
            setupDone: !isNew,
          };
          if (p === '/api/auth/me')
            return j(r, { user: guest ? null : { ...me, anilistConnected: !signsIn }, host });
          if (p === '/api/users/me/profile') {
            let body = '';
            for await (const chunk of q) body += chunk;
            return j(r, { user: Object.assign(me, body ? JSON.parse(body) : {}) });
          }
          if (p === '/api/users') return j(r, { users });
          if (p === '/api/library') return j(r, { items: [...items, ...cards] });
          if ((m = p.match(/^\/api\/library\/anime\/(\d+)$/))) {
            const { id: _id, jellyfinId: _file, libraryStatus: _status, ...card } =
              cards.find(({ entryId }) => entryId === +m[1]) ?? { ...cards[0], entryId: +m[1], title: 'Not Here' };
            return j(r, { ...card, episodes: listCardEpisodes(+m[1]), related: listLinks(+m[1]) });
          }
          if ((m = p.match(/^\/api\/anime\/(\d+)\/recommended$/)))
            return j(r, { titles: listLinks(+m[1]).slice(1).map(({ item }) => ({ key: `al:${item.entryId}`, item })) });
          if ((m = p.match(/^\/api\/library\/related\/\w+\/(\d+)/))) {
            const other = (i) => ({
              ...items[i],
              id: `tmdb-tv-${8000 + i}`,
              tmdbId: 8000 + i,
              title: `Not Here ${i}`,
              ...FROM_DISCOVER,
            });
            const key = (t) => `${/movie/.test(t.format) ? 'movie' : 'tv'}:${t.tmdbId}`;
            const near = [3, 5, 8].map((i) => ({ key: key(items[(+m[1] + i) % items.length]) }));
            const far = [1, 4, 6].map((i) => ({ key: `tv:${8000 + i}`, item: other(i) }));
            return j(r, { titles: near.flatMap((t, i) => [t, far[i]]) });
          }
          if ((m = p.match(/^\/api\/library\/trailers\/\w+\/(\d+)/))) {
            const i = +m[1] - 9000;
            return j(r, { trailers: TRAILERS.slice(0, i === 2 ? 0 : i === 15 ? 1 : 5) });
          }
          if ((m = p.match(/^\/api\/library\/j(\d+)\/detail/))) {
            const i = +m[1],
              mv = /movie/.test(T[i][2]);
            return j(r, {
              episodes: mv ? [] : [...listSpecials(i), ...eps(i)].filter((e) => e.downloaded),
              seasonsCount: mv ? undefined : seasonCount(i),
              episodesCount: mv ? undefined : 24,
              sizeGB: 28.8,
              watched: items[i].watched,
              nextMissing: items[i].nextMissing,
              ...(items[i].lastPlayedAt
                ? {
                    resumeMinutes: items[i].resumeMinutes,
                    resumeRuntimeMin: items[i].resumeRuntimeMin,
                    resumeSeason: items[i].resumeSeason,
                    resumeEpisode: items[i].resumeEpisode,
                    rewatch: items[i].rewatch,
                  }
                : {}),
            });
          }
          if ((m = p.match(/^\/api\/library\/tmdb\/(\w+)\/(\d+)$/))) {
            const it = items[+m[2] - 9000] || items[0];
            return j(r, {
              ...it,
              mediaType: m[1],
              seasons: seasonsOf(+m[2] - 9000),
              episodes: /movie/.test(it.format)
                ? []
                : [listSpecials, eps, listComing].flatMap((list) => list(+m[2] - 9000)),
            });
          }
          if (/artwork-search/.test(p))
            return j(r, {
              images: Array.from({ length: 12 }, (_, k) => ({
                url: `/art/${k + 70}/p`,
                thumbnailUrl: `/art/${k + 70}/p`,
                provider: k % 3 ? 'AniList' : 'TheMovieDb',
                width: 0,
                height: 0,
                rating: 0,
                caption: `Found Title ${k + 1} (20${k + 10})`,
              })),
              providers: ['TheMovieDb', 'AniList'],
            });
          if (/remote-images/.test(p))
            return j(r, {
              images: Array.from({ length: 12 }, (_, k) => ({
                url: `/art/${k + 50}/p`,
                thumbnailUrl: `/art/${k + 50}/p`,
                provider: 'TheMovieDb',
                width: 2000,
                height: 3000,
                language: 'en',
                rating: 7,
              })),
              providers: ['TheMovieDb'],
            });
          if (/^\/api\/discover\/anime\/\d+\/title$/.test(p)) return j(r, { titleKey: null });
          if (p === '/api/discover')
            return j(r, {
              items: listDiscover(items, u.searchParams),
              page: 1,
              totalPages: 9,
            });
          if (p === '/api/downloads/upcoming') return j(r, { ids: ['tmdb-tv-9002', 'tmdb-tv-9004'] });
          if (p === '/api/schedule') return j(r, { events: sched, isComplete: true });
          if (p === '/api/downloads')
            return j(r, { downloads, speedMBs: 27.6, freeGB: 412, unreachable: [] });
          if (p === '/api/downloads/recent')
            return j(r, {
              items: [0, 1, 2, 14, 22].map((i, k) => ({
                tmdbId: 9000 + i,
                format: T[i][2],
                title: T[i][0],
                season: /movie/.test(T[i][2]) ? null : 1,
                episodes: /movie/.test(T[i][2]) ? [] : [1, 2, 3],
                addedAt: iso(-k * 0.6),
              })),
            });
          if (p === '/api/downloads/releases/contents') {
            const { season, episodes = '', releaseId } = Object.fromEntries(new URL(q.url, 'http://x').searchParams);
            await new Promise((done) => setTimeout(done, 700));
            const found = findReleases(season, episodes).find((x) => x.id === releaseId);
            const numbers = found.episodes ?? Array.from({ length: 12 }, (_, k) => k + 1);
            return j(r, {
              files: numbers.map((n) => ({
                episodes: [n],
                sizeGB: found.sizeGB / found.videoCount + (n % 3) / 10,
              })),
              unknown: [{ name: 'The Making of the Lanterns.mkv', sizeGB: 0.6 }],
            });
          }
          if (p === '/api/downloads/releases') {
            r.writeHead(200, { 'content-type': 'application/x-ndjson' });
            const params = new URL(q.url, 'http://x').searchParams;
            const found = findReleases(params.get('season'), params.get('episodes') || '');
            const line = (states, releases) =>
              JSON.stringify({
                releases,
                needsSubtitles: true,
                sites: ['Nyaa', 'AnimeTosho', 'TorrentLeech'].map((name, k) => ({
                  name,
                  state: states[k],
                })),
                finished: !states.includes('searching'),
              }) + '\n';
            // slow=1 answers one site at a time, slow=2 never gets to the last one
            const slow = /slow=(\d)/.exec(q.headers.cookie || '')?.[1];
            if (slow) {
              r.write(line(['searching', 'searching', 'searching'], []));
              await new Promise((done) => setTimeout(done, 700));
              r.write(line(['done', 'searching', 'searching'], found.slice(-3)));
              await new Promise((done) => setTimeout(done, 700));
              r.write(line(['done', 'done', 'searching'], found.slice(-6)));
              if (slow === '2') return;
              await new Promise((done) => setTimeout(done, 700));
            }
            return r.end(line(['done', 'done', 'failed'], found));
          }
          if (p === '/api/system/status')
            return j(r, {
              services: svc,
              vpnNode: 'Zurich',
              canSwitchVpn: true,
              freeSpaceGB: 412,
              totalSpaceGB: 3600,
              seasonsMatch: true,
            });
          if (p === '/api/settings/general') {
            let body = '';
            for await (const chunk of q) body += chunk;
            const patch = body ? JSON.parse(body) : {};
            if ('collections' in patch) collections = patch.collections;
            return j(r, {
              bannerRotationSec: 0,
              keepSeeding: true,
              subtitleLanguage: 'en',
              quality: 1080,
              checkSubtitles: true,
              libraries: {},
              collections,
              animeSeries: 'tmdb',
              animeMovies: 'anilist',
              anilistSignIn: signsIn,
              appAddress: signsIn ? 'https://yotsuba.example.com' : '',
              setupDone: true,
            });
          }
          if (p === '/api/anime/report')
            return j(r, {
              series: items.slice(0, 9).map(({ title }, i) => ({
                title,
                entries: i === 4 ? [] : Array.from({ length: (i % 3) + 1 }, (_, k) => k + 1),
                unplaced: i === 2 ? [{ season: 0, number: 3 }, { season: 2, number: 13 }] : [],
                doubled: i === 5 ? [{ season: 1, number: 12 }] : [],
              })),
              movies: [],
            });
          if (p === '/api/anime/titles')
            return j(r, {
              titles: items.slice(0, 8).map(({ title, year, poster, tmdbId }, i) => ({
                key: `tv:${tmdbId}`, isMovie: i % 3 === 1, title, year, poster,
              })),
            });
          if (/^\/api\/anime\/\d+\/link$/.test(p)) return j(r, { link: { key: 'tv:1', source: 'admin' } });
          if (p === '/api/settings/collections')
            return j(r, {
              boxSets: ['Harbour Stories', 'Winter Films'].map((name, i) => ({ id: `b${i}`, name })),
              movieFolders: ['/media/movies', '/media/anime-movies'],
              seriesFolders: ['/media/tv', '/media/anime'],
            });
          if (p.startsWith('/api/settings/collections/'))
            return j(r, { titles: items.slice(0, 4).map((t) => `tv:${t.tmdbId}`) });
          if (p === '/api/settings/libraries/folders') {
            const shown = new URL(q.url, 'http://x').searchParams.get('path') || '/media';
            return j(r, {
              path: shown,
              parent: shown === '/media' ? null : '/media',
              folders:
                shown === '/media'
                  ? ['anime', 'anime-movies', 'cartoons', 'concerts', 'movies', 'tv'].map((name) => ({
                      name,
                      path: `/media/${name}`,
                    }))
                  : [],
            });
          }
          if (p.startsWith('/api/settings/libraries')) return j(r, { id: 'a' });
          if (p === '/api/settings/choices')
            return j(r, {
              languages: [
                ['zh', 'Chinese'],
                ['nl', 'Dutch'],
                ['en', 'English'],
                ['fr', 'French'],
                ['de', 'German'],
                ['it', 'Italian'],
                ['ja', 'Japanese'],
                ['ko', 'Korean'],
                ['pl', 'Polish'],
                ['pt', 'Portuguese'],
                ['es', 'Spanish'],
              ].map(([code, name]) => ({ code, name })),
              libraries: [
                { id: 'a', name: 'Anime', type: 'tv', use: 'anime', folders: ['/media/anime', '/media/anime-movies'] },
                { id: 'b', name: 'Movies', type: 'movies', use: 'normal', folders: ['/media/movies'] },
                { id: 'c', name: 'Shows', type: 'tv', use: 'normal', folders: ['/media/tv'] },
                { id: 'd', name: 'Home Videos and Family', type: 'mixed', use: 'hidden', folders: ['/media/home'] },
              ],
            });
          if (p === '/api/auth/setup')
            return j(r, {
              isNew: /new=1/.test(q.headers.cookie || ''),
              needsJellyfin: /new=1/.test(q.headers.cookie || ''),
              found: 'http://192.0.2.20:8096',
            });
          if (p === '/api/settings/services/found')
            return j(
              r,
              isNew
                ? [
                    { id: 'sonarr', address: 'http://192.0.2.20:8989', needsMore: false },
                    { id: 'radarr', address: 'http://192.0.2.20:7878', needsMore: false },
                    { id: 'qbit', address: 'http://192.0.2.20:8080', needsMore: true },
                  ]
                : []
            );
          if (p === '/api/settings/services') return j(r, listServices(isNew));
          if (p.startsWith('/api/settings/services/')) {
            if (q.method === 'DELETE') return j(r, listServices(isNew));
            let body = '';
            for await (const chunk of q) body += chunk;
            if (p.endsWith('/storage') && !body.includes('wrong'))
              return j(r, listServices(isNew));
            r.writeHead(400, { 'content-type': 'application/json' });
            const error = p.endsWith('/storage')
              ? 'Yotsuba cannot find this folder'
              : 'The API key is wrong';
            return r.end(JSON.stringify({ error }));
          }
          if (p === '/api/settings/subtitles')
            return j(r, { username: 'mika', status: 'on', checksLogin: true });
          if (p === '/api/anilist/config')
            return j(r, { username: null, signsIn, authorizeUrl: 'https://anilist.co/' });
          if (p === '/api/anilist/waiting')
            return j(r, { anilistName: 'mika', username: 'Mika' });
          if (/^\/api\/playback\/[^/]+\/native-source$/.test(p))
            return j(r, { streamPath: '/api/playback/native-stream/mock' });
          if (/^\/api\/playback\/native-stream\/[^/]+\/sub\//.test(p)) {
            r.writeHead(200, { 'content-type': 'text/vtt' });
            return r.end('WEBVTT\n\n00:00.000 --> 01:20.000\nThe lamps are lit again tonight.\n');
          }
          if (/^\/api\/playback\/native-stream\/[^/]+$/.test(p)) {
            const z = fs.statSync(video).size,
              g = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
            const a = g ? +g[1] : 0,
              b = g && g[2] ? +g[2] : z - 1;
            r.writeHead(g ? 206 : 200, {
              'content-type': 'video/mp4',
              'accept-ranges': 'bytes',
              'content-length': b - a + 1,
              ...(g ? { 'content-range': `bytes ${a}-${b}/${z}` } : {}),
            });
            return fs.createReadStream(video, { start: a, end: b }).pipe(r);
          }
          if (/^\/api\/playback\/[^/]+$/.test(p) || /^\/api\/playback\/[^/]+\/info$/.test(p))
            return j(r, {
              itemId: p.split('/')[3],
              mediaSourceId: 'm',
              title: 'x',
              videoCodec: 'h264',
              container: 'mp4',
              durationSec: 90,
              resumeSec: 12,
              directUrl: '/v.mp4',
              hlsBaseUrl: '/none.m3u8',
              qualities: [
                { id: 'original', label: '1080p Original', detail: '8 Mbps' },
                { id: '720', label: '720p', detail: '4 Mbps' },
                { id: '480', label: '480p', detail: '1.5 Mbps' },
              ],
              audioTracks: [
                { index: 1, language: 'jpn', codec: 'aac', label: 'Japanese', isDefault: true },
                { index: 2, language: 'eng', codec: 'aac', label: 'English', isDefault: false },
              ],
              subtitleTracks: [
                {
                  index: 3,
                  language: 'eng',
                  codec: 'ass',
                  label: 'English',
                  isDefault: true,
                  vttUrl: '/s.vtt',
                },
              ],
              // The cookie `segments=1` adds a recap, an opening and an ending
              ...(/segments=1/.test(q.headers.cookie || '')
                ? {
                    recap: { startSec: 0, endSec: 5 },
                    intro: { startSec: 5, endSec: 20 },
                    outro: { startSec: 60, endSec: 75 },
                  }
                : { recap: null, intro: null, outro: null }),
              trickplay: null,
            });
          if (p === '/api/anilist/history')
            return j(r, {
              isOn: true,
              marked: 312,
              waiting: { episodes: 0, titles: 0 },
              unsure: [2, 3].map((season) => ({
                key: `tmdb-tv-9001:${season}`,
                title: T[1][0],
                isMovie: false,
                season,
                episode: 1,
              })),
            });
          if (p === '/api/anilist/match') {
            const { season = 1, isMovie } = await readJson(q);
            const id = season === 2 ? 2 : 1;
            return j(r, {
              state: 'auto',
              partKey: `tmdb-tv-9000:${season}`,
              media: {
                id,
                format: isMovie ? 'MOVIE' : 'TV',
                episodes: isMovie ? 1 : 12,
                year: 2023 + id,
                title: { english: `Lanterns of the Quiet Sea${['', ' II'][id - 1]}` },
                cover: `/art/${id - 1}/p`,
              },
              entry: anilistEntries[id] ?? null,
              plan: { progress: 5, status: 'CURRENT' },
              scoreFormat: 'POINT_10',
            });
          }
          if (p.startsWith('/api/anilist/entries/')) {
            await new Promise((done) => setTimeout(done, 300));
            const id = p.split('/').pop();
            // The cookie `down=1` makes AniList refuse every change
            if (/down=1/.test(q.headers.cookie || '')) {
              return j(r, { error: 'AniList is unavailable' }, 502);
            }
            const { itemId: _, ...entry } = q.method === 'PUT' ? await readJson(q) : {};
            anilistEntries[id] = q.method === 'PUT' ? entry : null;
            return j(r, { entry: anilistEntries[id] });
          }
          if (p === '/api/anilist/search')
            return j(r, {
              results: Array.from({ length: 8 }, (_, k) => ({
                id: k + 1,
                format: 'TV',
                episodes: 12,
                year: 2020 + (k % 5),
                title: { english: T[k][0] },
                cover: `/art/${k}/p`,
              })),
            });
          if (p === '/api/watch-parties') return j(r, { parties });
          const prov = [
            { name: 'OpenSubtitles.com', status: 'Good', retry: '', healthy: true },
            { name: 'Jimaku', status: 'Good', retry: '', healthy: true },
          ];
          if (p === '/api/subtitles/state')
            return j(r, {
              providers: prov,
              tracks: [
                {
                  index: 2,
                  trackKey: 'a',
                  label: 'English',
                  language: 'eng',
                  codec: 'ass',
                  isExternal: false,
                  hidden: false,
                  forced: false,
                  hi: false,
                  path: null,
                },
                {
                  index: 3,
                  trackKey: 'b',
                  label: 'English (Signs)',
                  language: 'eng',
                  codec: 'ass',
                  isExternal: false,
                  hidden: true,
                  forced: true,
                  hi: false,
                  path: null,
                },
                ...[
                  ['c', 'English', 'fits'],
                  ['d', 'English SDH', 'fixed'],
                  ['e', 'English Foreign Lines Only', 'partial'],
                  ['f', 'English', 'wrong'],
                ].map(([trackKey, label, fit], k) => ({
                  index: 4 + k,
                  trackKey,
                  label,
                  fit,
                  language: 'eng',
                  codec: 'subrip',
                  isExternal: true,
                  hidden: false,
                  forced: false,
                  hi: k === 1,
                  path: `/media/${trackKey}.srt`,
                })),
              ],
            });
          if (p === '/api/subtitles/series-state')
            return j(r, {
              totalEpisodes: 20,
              tracks: [
                {
                  signature: 'a',
                  label: 'English',
                  language: 'eng',
                  codec: 'ass',
                  isExternal: false,
                  forced: false,
                  hi: false,
                  episodeCount: 20,
                  hiddenCount: 0,
                  variantLabels: ['English'],
                },
              ],
            });
          if (p === '/api/subtitles/search') return;
          return j(r, {
            providers: prov,
            results: [98, 91, 100].map((score, k) => ({
              id: `r${k}`,
              provider: 'opensubtitlescom',
              subtitle: `s${k}`,
              releaseInfo: `Lanterns.of.the.Quiet.Sea.S01.1080p.${['BluRay', 'WEB-DL', 'HDTV'][k]}`,
              score,
              language: 'en',
              hi: k === 1,
              forced: false,
              uploader: 'Mika',
              wrong: k === 2,
            })),
          });
        }
        if (p === '/s.vtt') {
          r.writeHead(200, { 'content-type': 'text/vtt' });
          return r.end('WEBVTT\n\n00:00.000 --> 01:20.000\nThe lamps are lit again tonight.\n');
        }
        if (p === '/v.mp4') {
          const z = fs.statSync(video).size,
            g = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
          if (/stall=1/.test(q.headers.cookie || '')) return;
          const a = g ? +g[1] : 0,
            b = g && g[2] ? +g[2] : z - 1;
          r.writeHead(g ? 206 : 200, {
            'content-type': 'video/mp4',
            'accept-ranges': 'bytes',
            'content-length': b - a + 1,
            ...(g ? { 'content-range': `bytes ${a}-${b}/${z}` } : {}),
          });
          return fs.createReadStream(video, { start: a, end: b }).pipe(r);
        }
        let f = path.join(dist, p);
        if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html');
        r.writeHead(200, {
          'content-type':
            {
              '.js': 'text/javascript',
              '.css': 'text/css',
              '.html': 'text/html',
              '.svg': 'image/svg+xml',
              '.woff2': 'font/woff2',
              '.png': 'image/png',
            }[path.extname(f)] || 'application/octet-stream',
        });
        fs.createReadStream(f).pipe(r);
      })
      .listen(port, '127.0.0.1', () => {
        new WebSocketServer({ server, path: '/api/ws/syncplay' }).on('connection', openRoom);
        done({
          url: `http://127.0.0.1:${server.address().port}`,
          close: () => {
            server.closeAllConnections();
            server.close();
          },
        });
      });
  });
