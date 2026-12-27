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

/** The service answered, but not with what was asked for. */
export class RefusedError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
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
      throw new TimeoutError(`${service} does not answer`);
    }
    throw new UnreachableError(`${service} does not answer`);
  }
}

/** What the service itself says is wrong. */
function readErrorMessage(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as { message?: string } | { errorMessage?: string }[];
    return Array.isArray(parsed) ? parsed[0]?.errorMessage : parsed.message;
  } catch {
    return undefined;
  }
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
    const reason = readErrorMessage(await res.text().catch(() => ''));
    throw new RefusedError(
      `${service} did not accept this${reason ? `: ${reason}` : ` (${res.status})`}`,
      res.status
    );
  }
  // Some answers are empty, such as Radarr's after deleting a movie
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = ct.includes('application/json') || ct.includes('+json');
  const text = await res.text();
  if (!text.trim()) {
    return {} as T;
  }
  if (!isJson) {
    throw new Error(`This address does not answer like ${service}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`This address does not answer like ${service}`);
  }
}

export function isMovieFormat(format: string): boolean {
  return format === 'movie' || format === 'anime-movie';
}
