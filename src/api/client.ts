export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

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
  return `Request failed (${res.status})`;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  if (!res.ok) throw new ApiError(await readError(res), res.status);

  return (await res.json()) as T;
}
