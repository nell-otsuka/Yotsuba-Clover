import { JellyfinClient, JellyfinItemDto } from '../../services/jellyfinClient.js';
import { SeerrClient } from '../../services/seerrClient.js';
import { ServiceKeyLoader } from '../../services/serviceKeyLoader.js';

export const session = { userId: 'u1', jellyfinToken: 'tok', isAdmin: false };

const MINUTE = 600_000_000;

export function createEpisode(
  season: number,
  number: number,
  name: string,
  change: Partial<JellyfinItemDto> = {}
): JellyfinItemDto {
  return {
    Id: `ep-${season}-${number}`,
    SeriesId: 'series',
    Name: name,
    Type: 'Episode',
    ParentIndexNumber: season,
    IndexNumber: number,
    RunTimeTicks: 45 * MINUTE,
    MediaSources: [{ Id: 'src', Size: 1024 ** 3 }],
    ...change,
  } as JellyfinItemDto;
}

export const series = {
  Id: 'series',
  Name: 'Harbour Lights',
  Type: 'Series',
  ProviderIds: { Tmdb: '50' },
} as unknown as JellyfinItemDto;

/** The real clients, for a `fetch` that is replaced by `answerWith`. */
export function createClients() {
  const keyLoader = {
    getKeys: () => ({ jellyfin: 'key', seerr: 'key' }),
  } as unknown as ServiceKeyLoader;
  return {
    keyLoader,
    jellyfin: new JellyfinClient('http://jellyfin'),
    seerr: new SeerrClient('http://seerr', keyLoader),
  };
}

/** Answers with the first route that is part of the address, and 404 for everything else. */
export function answerWith(routes: Record<string, unknown>) {
  return async (input: unknown): Promise<Response> => {
    const url = decodeURIComponent(String(input));
    const route = Object.keys(routes).find((part) => url.includes(part));
    if (route === undefined) return new Response(null, { status: 404 });
    const body = routes[route];
    return Response.json(typeof body === 'function' ? await body(url) : body);
  };
}
