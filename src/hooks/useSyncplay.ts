import { useState } from 'react';
import { SyncMessage, UserAccount } from '../types';
import { NotifyFn } from './useToasts';

export function useSyncplay(currentUser: UserAccount, notify: NotifyFn) {
  const [connected, setConnected] = useState(false);
  const [isReady, setIsReady] = useState(currentUser.syncplayAutoReady);
  const [messages, setMessages] = useState<SyncMessage[]>([
    {
      id: 1,
      sender: 'System',
      text: `Native Syncplay bridge ready (${currentUser.syncplayServer})`,
      time: 'Now',
      system: true,
    },
  ]);

  const pushSystem = (text: string) => {
    setMessages((prev) => [...prev, { id: Date.now(), sender: 'System', text, time: 'Now', system: true }]);
  };

  const toggleConnect = () => {
    if (!connected) {
      setConnected(true);
      setIsReady(currentUser.syncplayAutoReady);
      pushSystem(`Joined "${currentUser.syncplayRoom}" · Synced with 1 peer (mpv.exe)`);
      notify(
        'Joined Syncplay Room',
        `${currentUser.syncplayServer} · Play/Pause/Seek synced`,
        'success'
      );
    } else {
      setConnected(false);
      notify('Left Syncplay Room', 'Playback is now solo');
    }
  };

  const sendMessage = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setMessages((prev) => [
      ...prev,
      { id: Date.now(), sender: currentUser.displayName, text: trimmed, time: 'Now' },
    ]);
  };

  return {
    connected,
    isReady,
    setIsReady,
    messages,
    toggleConnect,
    sendMessage,
    pushSystem,
  };
}
