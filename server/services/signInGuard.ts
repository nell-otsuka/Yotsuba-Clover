const MAX_WRONG_TRIES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_NAMES = 1000;

/**
 * Stops someone from guessing passwords: after 10 wrong tries for a name, signing in to it is
 * paused until 15 minutes after the first one. People who are already signed in stay signed in.
 */
export class SignInGuard {
  private readonly tries = new Map<string, { count: number; endsAt: number }>();

  /** Counts the try before the password is checked, so many tries at once cannot slip through. */
  begin(username: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    for (const [name, entry] of this.tries) {
      if (entry.endsAt <= now) this.tries.delete(name);
    }

    const name = username.toLowerCase();
    const entry = this.tries.get(name) ?? { count: 0, endsAt: now + WINDOW_MS };
    if (entry.count >= MAX_WRONG_TRIES) {
      return { allowed: false, retryAfterSeconds: Math.ceil((entry.endsAt - now) / 1000) };
    }

    if (!this.tries.has(name) && this.tries.size >= MAX_NAMES) {
      const leastTried = [...this.tries].reduce((a, b) => (b[1].count < a[1].count ? b : a));
      this.tries.delete(leastTried[0]);
    }
    this.tries.set(name, { ...entry, count: entry.count + 1 });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** The password was right. */
  succeed(username: string): void {
    this.tries.delete(username.toLowerCase());
  }

  /** The password could not be checked, so the try does not count. */
  cancel(username: string): void {
    const entry = this.tries.get(username.toLowerCase());
    if (entry && entry.count > 0) entry.count -= 1;
  }
}
