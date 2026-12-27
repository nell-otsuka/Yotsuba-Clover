export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

/** What the user reads when the app's own server is away. */
export const NO_ANSWER = 'Yotsuba does not answer';

/** The server does not know who this is anymore. */
export const SESSION_ENDED_EVENT = 'yotsuba:session-ended';
const SESSION_ENDED = 'Not authenticated';

export async function readError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (res.status === 401 && data.error === SESSION_ENDED) {
      window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
    }
    if (data.error) return data.error;
  } catch {
    // ignore non-JSON errors
  }
  // Only something in front of Yotsuba, such as a proxy, gives no reason
  return res.status >= 500
    ? `${NO_ANSWER} (${res.status})`
    : `Yotsuba did not accept this (${res.status})`;
}

/** The answer as it is, for what comes in pieces. */
export async function apiRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  }).catch((err: unknown) => {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    throw new Error(NO_ANSWER);
  });

  if (!res.ok) throw new ApiError(await readError(res), res.status);
  return res;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiRequest(path, init);
  return (await res.json()) as T;
}
