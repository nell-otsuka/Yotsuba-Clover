export type ArrSource = 'sonarr' | 'radarr';

const DEFAULT_TIMEOUT_MS = 30_000;

interface ArrRequestOptions {
  /** Shown to the user when something goes wrong. */
  service?: string;
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** The service itself is out of reach, which says nothing about what was asked. */
export class UnreachableError extends Error {}

/** The request exceeded its timeout before the service answered. */
export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

/** Names the service when it does not answer, instead of a technical network error. */
export async function fetchFrom(
  service: string,
  url: string | URL,
  init: RequestInit
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new TimeoutError(`${service} timed out`);
    }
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
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  const res = await fetchFrom(service, url, {
    method: opts.method || 'GET',
    headers: {
      'X-Api-Key': apiKey,
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`${service} refused the request (${res.status}): ${readErrorMessage(txt)}`);
  }
  // Some answers are marked as JSON but empty, such as Bazarr's 204 after starting a search
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = ct.includes('application/json') || ct.includes('+json');
  const text = await res.text();
  if (res.status === 204 || (isJson && !text.trim())) {
    return {} as T;
  }
  if (!isJson) {
    throw new Error(`${service} returned a non-JSON response (${res.status})`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${service} returned invalid JSON (${res.status})`);
  }
}

export function isMovieFormat(format: string): boolean {
  return format === 'movie' || format === 'anime-movie';
}
