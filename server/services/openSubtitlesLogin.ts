import { fetchFrom } from './arrRequest.js';

const API = 'https://api.opensubtitles.com/api/v1';
const USER_AGENT = 'YotsubaClover v1';

export type LoginResult = 'ok' | 'wrong';

function resolveLogoutUrl(api: string, baseUrl?: string): string {
  if (api === API && baseUrl) {
    const host = baseUrl.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (/^(?:[a-z0-9-]+\.)?opensubtitles\.com$/i.test(host)) {
      return `https://${host}/api/v1/logout`;
    }
  }
  return `${api}/logout`;
}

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
  if (res.status === 401) {
    await res.body?.cancel().catch(() => undefined);
    return 'wrong';
  }
  if (res.status === 403) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error('OpenSubtitles.com refused the app key');
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`OpenSubtitles.com refused the request (${res.status})`);
  }

  const { token, base_url: baseUrl } = (await res.json().catch(() => ({}))) as {
    token?: string;
    base_url?: string;
  };
  if (token) {
    // Frees the session at once without letting redirects leak the bearer token to another host
    const logoutUrl = resolveLogoutUrl(api, baseUrl);
    await fetch(logoutUrl, {
      method: 'DELETE',
      headers: { ...headers, Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
      .then((logoutRes) => logoutRes.body?.cancel().catch(() => undefined))
      .catch(() => undefined);
  }
  return 'ok';
}
