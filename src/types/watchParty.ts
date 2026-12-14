/** An open watch party room on this server. */
export interface WatchParty {
  name: string;
  /** The Syncplay server the room is on, as `host:port`. */
  server: string;
  playing: { itemId: string; season?: number; episode?: number; label: string } | null;
  people: string[];
  position: number;
  paused: boolean;
}

/** A room to join, and the title it plays. */
export interface RoomToJoin {
  name: string;
  server: string;
  itemId: string;
}
