import { randomBytes } from 'node:crypto';
import type { SessionRecord } from '../types.js';

const ANILIST_OAUTH = 'https://anilist.co/api/v2/oauth';
const RETURN_PATH = '/api/anilist/return';
/** Long enough to find a password or to make an account. */
const REQUEST_AGE_MS = 15 * 60_000;

interface SignInRequest {
  sessionId: string;
  userId: string;
  startedAt: number;
}

/** An approved account that waits for a yes in a browser that did not start the request. */
export interface WaitingAccount {
  sessionId: string;
  userId: string;
  token: string;
  anilistName: string;
  startedAt: number;
}

interface AniListSignInDeps {
  getClient: () => { anilistClientId: string; anilistClientSecret: string };
  /** Whether the host chose this way, and the address people open the app at. */
  getChoice: () => { anilistSignIn: boolean; appAddress: string };
  /** Only tests change these. */
  api?: string;
  now?: () => number;
}

/**
 * Signs people in on AniList. The browser only carries a code that works once, and the server
 * trades it for the token, since a browser keeps every address it visits in its history.
 */
export class AniListSignIn {
  private readonly requests = new Map<string, SignInRequest>();
  private readonly waiting = new Map<string, WaitingAccount>();
  private readonly api: string;
  private readonly now: () => number;

  constructor(private readonly deps: AniListSignInDeps) {
    this.api = deps.api ?? ANILIST_OAUTH;
    this.now = deps.now ?? Date.now;
  }

  isOn(): boolean {
    const { anilistSignIn, appAddress } = this.deps.getChoice();
    const { anilistClientId, anilistClientSecret } = this.deps.getClient();
    return Boolean(anilistSignIn && appAddress && anilistClientId && anilistClientSecret);
  }

  /** The AniList page for this one request, and the address it comes back to. */
  start({ sessionId, userId }: SessionRecord): { url: string; appAddress: string } {
    this.forgetOld();
    const state = randomBytes(32).toString('base64url');
    this.requests.set(state, { sessionId, userId, startedAt: this.now() });
    const query = new URLSearchParams({
      client_id: this.deps.getClient().anilistClientId,
      redirect_uri: this.redirectUri(),
      response_type: 'code',
      state,
    });
    return { url: `${this.api}/authorize?${query}`, appAddress: this.deps.getChoice().appAddress };
  }

  /** The request an answer belongs to. Each one is answered once. */
  take(state: unknown): SignInRequest | null {
    this.forgetOld();
    if (typeof state !== 'string') return null;
    const request = this.requests.get(state) ?? null;
    this.requests.delete(state);
    return request;
  }

  async getToken(code: string): Promise<string> {
    const { anilistClientId, anilistClientSecret } = this.deps.getClient();
    const res = await fetch(`${this.api}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: anilistClientId,
        client_secret: anilistClientSecret,
        redirect_uri: this.redirectUri(),
        code,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
    if (!res.ok || typeof body?.access_token !== 'string') {
      throw new Error(`AniList refused the sign-in (${res.status})`);
    }
    return body.access_token;
  }

  /** Keeps an approved account until someone says yes. Returns the ticket for it. */
  wait(account: Omit<WaitingAccount, 'startedAt'>): string {
    const ticket = randomBytes(32).toString('base64url');
    this.waiting.set(ticket, { ...account, startedAt: this.now() });
    return ticket;
  }

  getWaiting(ticket: unknown): WaitingAccount | null {
    this.forgetOld();
    return typeof ticket === 'string' ? (this.waiting.get(ticket) ?? null) : null;
  }

  stopWaiting(ticket: string): void {
    this.waiting.delete(ticket);
  }

  private redirectUri(): string {
    return `${this.deps.getChoice().appAddress}${RETURN_PATH}`;
  }

  private forgetOld(): void {
    const oldest = this.now() - REQUEST_AGE_MS;
    for (const list of [this.requests, this.waiting]) {
      for (const [key, { startedAt }] of list) if (startedAt < oldest) list.delete(key);
    }
  }
}
