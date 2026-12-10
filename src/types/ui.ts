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
  time: string;
  system?: boolean;
}
