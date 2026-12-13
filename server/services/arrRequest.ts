export type ArrSource = 'sonarr' | 'radarr';

interface ArrRequestOptions {
  /** Shown to the user when something goes wrong. */
  service?: string;
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

/** The service itself is out of reach, which says nothing about what was asked. */
export class UnreachableError extends Error {}

/** Names the service when it does not answer, instead of a technical network error. */
export async function fetchFrom(
  service: string,
  url: string | URL,
  init: RequestInit
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    const isAborted = err instanceof Error && err.name === 'AbortError';
    if (isAborted) throw err;
    throw new UnreachableError(`${service} does not answer`);
  }
}

function readErrorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { message?: string } | { errorMessage?: string }[];
    const message = Array.isArray(parsed) ? parsed[0]?.errorMessage : parsed.message;
    if (message) return message;
  } catch {
    // Not every answer is JSON
  }
  return body.slice(0, 140);
}

export async function arrRequest<T>(
  url: string,
  apiKey: string,
  opts: ArrRequestOptions = {}
): Promise<T> {
  const service = opts.service ?? 'The service';
  const res = await fetchFrom(service, url, {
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
    throw new Error(`${service} refused the request (${res.status}): ${readErrorMessage(txt)}`);
  }
  // Some answers are marked as JSON but empty, such as Bazarr's 204 after starting a search
  const ct = res.headers.get('content-type') || '';
  const text = ct.includes('application/json') ? await res.text() : '';
  return (text.trim() ? JSON.parse(text) : {}) as T;
}

export function isMovieFormat(format: string): boolean {
  return format === 'movie' || format === 'anime-movie';
}
