import { sleep } from '../utils/sleep.js';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const RETRY_AFTER_MS = 600;
/** When AniList does not say how long it wants to be left alone. */
const BREAK_MS = 60_000;

export class AniListApiError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = 'AniListApiError';
  }
}

interface AniListRequest {
  query: string;
  variables?: Record<string, unknown>;
  timeoutMs: number;
  /** For what only the user can see or change. */
  token?: string;
  /** For what the user saves: it waits until AniList allows it, instead of failing. */
  isPatient?: boolean;
  /** For looking around: it leaves a part of the limit for everything else. */
  isBrowsing?: boolean;
}

const MINUTE_MS = 60_000;
/** AniList allows at least 30 in a minute. */
const MAX_WHILE_BROWSING = 20;
let sentAt: number[] = [];

function isBrowsingFull(): boolean {
  sentAt = sentAt.filter((at) => Date.now() - at < MINUTE_MS);
  return sentAt.length >= MAX_WHILE_BROWSING;
}

/** After a break, others who waited can use it up again. */
const MAX_BREAKS = 3;

/** The limit is for the whole server, so nobody asks until it is over. */
let busyUntil = 0;

/**
 * Every question to AniList goes through here. It allows 30 to 90 in a minute from one address,
 * which is all users of this server together, and fewer when many come at once. A short failure
 * is tried once more when nothing is changed by it.
 */
export async function fetchAniList(request: AniListRequest, breaks = 0): Promise<Response> {
  if (Date.now() < busyUntil) {
    if (!request.isPatient || breaks === MAX_BREAKS) throw busy();
    await sleep(busyUntil - Date.now());
    return fetchAniList(request, breaks + 1);
  }
  if (request.isBrowsing && isBrowsingFull()) throw busy();
  const isRead = !request.query.trimStart().startsWith('mutation');
  let answer = await send(request);
  if (isRead && canRetry(answer)) {
    await sleep(RETRY_AFTER_MS);
    answer = await send(request);
  }
  if (answer === 'busy') return fetchAniList(request, breaks);
  if (answer instanceof Error) {
    console.warn('[anilist] no answer:', answer.message, answer.cause ?? '');
    throw new AniListApiError('AniList does not answer', 504);
  }
  if (!answer.ok) console.warn(`[anilist] answered with ${answer.status}`);
  return answer.status === 429 ? fetchAniList(request, breaks) : answer;
}

const busy = () => new AniListApiError('AniList is busy. Try again in a minute', 429);

const canRetry = (answer: Response | Error | 'busy') =>
  answer !== 'busy' &&
  (answer instanceof Error ? answer.name !== 'TimeoutError' : answer.status >= 500);

/** A long list takes one place for some seconds, so a second one is left for what is short. */
const MAX_AT_ONCE = 2;
let running = 0;
const waiting: (() => void)[] = [];
const saves: (() => void)[] = [];

async function send({
  query,
  variables,
  timeoutMs,
  token,
  isPatient,
}: AniListRequest): Promise<Response | Error | 'busy'> {
  if (running >= MAX_AT_ONCE) {
    // What is saved goes before everything that is only read
    await new Promise<void>((start) => (isPatient ? saves : waiting).push(start));
  } else running += 1;
  try {
    // The break may have started while this one was waiting
    if (Date.now() < busyUntil) return 'busy';
    sentAt.push(Date.now());
    const answer = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (answer.status === 429) {
      const seconds = Number(answer.headers.get('retry-after'));
      busyUntil = Date.now() + (seconds > 0 ? seconds * 1000 : BREAK_MS);
    }
    return answer;
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  } finally {
    // The place goes to the next one
    const next = saves.shift() ?? waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

/** Only for tests, since the break counts for the whole server. */
export function endAniListBreak(): void {
  busyUntil = 0;
  sentAt = [];
}
