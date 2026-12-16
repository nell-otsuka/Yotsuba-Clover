export interface ToastNotice {
  id: number;
  title: string;
  detail?: string;
  tone?: 'neutral' | 'success' | 'warning';
  exiting?: boolean;
}

export interface WatchingTarget {
  itemId: string;
  epNumber?: number;
  seasonNumber?: number;
}

export interface SyncMessage {
  id: number;
  sender: string;
  text: string;
  /** When it arrived, in milliseconds. */
  at: number;
  avatarUrl?: string;
  chatColor?: string;
  system?: boolean;
}
