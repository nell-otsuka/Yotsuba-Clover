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

/** Details needed to join an external Syncplay room. */
export interface ExternalRoomRequest {
  name: string;
  server: string;
  password?: string;
}

/** A Syncplay room someone saved. The password itself is never kept. */
export interface SavedRoom {
  name: string;
  server: string;
  needsPassword?: boolean;
}

/** A room to join, and optionally the title it plays. */
export interface RoomToJoin extends ExternalRoomRequest {
  itemId?: string;
}
