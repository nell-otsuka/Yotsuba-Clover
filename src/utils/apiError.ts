export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** AniList does not accept the account anymore, so it has to be connected again. */
    public readonly tokenExpired = false
  ) {
    super(message);
  }
}

/** What the user reads when the app's own server is away. */
export const NO_ANSWER = 'Yotsuba does not answer';

/** The server does not know who this is anymore. */
export const SESSION_ENDED_EVENT = 'yotsuba:session-ended';

/** What went wrong, in words the user can read. */
export function errorText(err: unknown, fallback = 'Something went wrong'): string {
  return err instanceof Error ? err.message : fallback;
}
