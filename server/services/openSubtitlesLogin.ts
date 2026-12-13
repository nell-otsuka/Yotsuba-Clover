import { fetchFrom } from './arrRequest.js';

const API = 'https://api.opensubtitles.com/api/v1';
const USER_AGENT = 'YotsubaClover v1';

export type LoginResult = 'ok' | 'wrong';

/**
 * Signs in to OpenSubtitles.com once to see if the account works, then signs
 * out again. Needs the server's own app key from OpenSubtitles.com.
 */
export async function checkOpenSubtitlesLogin(
  apiKey: string,
  username: string,
  password: string,
  api = API,
): Promise<LoginResult> {
  const headers = { 'Api-Key': apiKey, 'User-Agent': USER_AGENT };
  const res = await fetchFrom('OpenSubtitles.com', `${api}/login`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ username, password }),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) return 'wrong';
  if (res.status === 403) throw new Error('OpenSubtitles.com refused the app key');
  if (!res.ok) throw new Error(`OpenSubtitles.com refused the request (${res.status})`);

  const { token } = (await res.json().catch(() => ({}))) as { token?: string };
  if (token) {
    // Frees the session at once; a failure here changes nothing
    await fetch(`${api}/logout`, {
      method: 'DELETE',
      headers: { ...headers, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  }
  return 'ok';
}
