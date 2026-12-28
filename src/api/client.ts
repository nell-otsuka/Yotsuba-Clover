import { ApiError, NO_ANSWER, SESSION_ENDED_EVENT } from '../utils/apiError';

export { ApiError, NO_ANSWER, SESSION_ENDED_EVENT };

const SESSION_ENDED = 'Not authenticated';

async function readError(res: Response): Promise<ApiError> {
  try {
    const data = (await res.json()) as { error?: string; tokenExpired?: boolean };
    if (res.status === 401 && data.error === SESSION_ENDED) {
      window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
    }
    if (data.error) return new ApiError(data.error, res.status, data.tokenExpired === true);
  } catch {
    // ignore non-JSON errors
  }
  // Only something in front of Yotsuba, such as a proxy, gives no reason
  const reason = res.status >= 500 ? NO_ANSWER : 'Yotsuba did not accept this';
  return new ApiError(`${reason} (${res.status})`, res.status);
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

  if (!res.ok) throw await readError(res);
  return res;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiRequest(path, init);
  return (await res.json()) as T;
}
