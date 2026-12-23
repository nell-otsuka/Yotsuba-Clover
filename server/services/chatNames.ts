/**
 * Remembers which signed-in user is chatting under which Syncplay name, so
 * their messages can show their avatar. People who joined the room from
 * another Syncplay program are not known here.
 */
export class ChatNames {
  private readonly byName = new Map<string, string>();

  constructor(private readonly getColor?: (userId: string) => string | undefined) {}

  private static key(name: string, room = ''): string {
    return `${room}\0${name.trim().toLowerCase()}`;
  }

  claim(name: string, userId: string, room = '') {
    this.byName.set(ChatNames.key(name, room), userId);
  }

  /** Lets a name go, unless another user has claimed it since. */
  release(name: string, userId: string, room = '') {
    const key = ChatNames.key(name, room);
    if (this.byName.get(key) === userId) this.byName.delete(key);
  }

  avatarFor(name: string, room = ''): string | undefined {
    const userId = this.byName.get(ChatNames.key(name, room));
    return userId ? `/api/users/avatar/${encodeURIComponent(userId)}` : undefined;
  }

  colorFor(name: string, room = ''): string | undefined {
    const userId = this.byName.get(ChatNames.key(name, room));
    return userId ? this.getColor?.(userId) : undefined;
  }
}
