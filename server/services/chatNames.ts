/**
 * Remembers which signed-in user is chatting under which Syncplay name, so
 * their messages can show their avatar. People who joined the room from
 * another Syncplay program are not known here.
 */
export class ChatNames {
  private readonly byName = new Map<string, string>();

  constructor(private readonly getColor?: (userId: string) => string | undefined) {}

  private static key(name: string): string {
    return name.trim().toLowerCase();
  }

  claim(name: string, userId: string) {
    this.byName.set(ChatNames.key(name), userId);
  }

  /** Lets a name go, unless another user has claimed it since. */
  release(name: string, userId: string) {
    const key = ChatNames.key(name);
    if (this.byName.get(key) === userId) this.byName.delete(key);
  }

  avatarFor(name: string): string | undefined {
    const userId = this.byName.get(ChatNames.key(name));
    return userId ? `/api/users/avatar/${encodeURIComponent(userId)}` : undefined;
  }

  colorFor(name: string): string | undefined {
    const userId = this.byName.get(ChatNames.key(name));
    return userId ? this.getColor?.(userId) : undefined;
  }
}
