export type ArrSource = 'sonarr' | 'radarr';

interface ArrRequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

export async function arrRequest<T>(
  url: string,
  apiKey: string,
  opts: ArrRequestOptions = {}
): Promise<T> {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: {
      'X-Api-Key': apiKey,
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Arr ${opts.method || 'GET'} failed (${res.status}): ${txt.slice(0, 140)}`);
  }
  const ct = res.headers.get('content-type') || '';
  return (ct.includes('application/json') ? res.json() : {}) as Promise<T>;
}

export function isMovieFormat(format: string): boolean {
  return format === 'movie' || format === 'anime-movie';
}
