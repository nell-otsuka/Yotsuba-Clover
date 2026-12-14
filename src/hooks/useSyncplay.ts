import { useCallback, useEffect, useRef, useState } from 'react';
import { SyncMessage, UserAccount } from '../types';
import { NotifyFn } from './useToasts';

export interface SyncplayPeerInfo {
  username: string;
  isReady: boolean;
  fileName?: string;
  avatarUrl?: string;
}

export interface RemoteSyncState {
  position: number;
  paused: boolean;
  doSeek: boolean;
  setBy: string;
}

interface UseSyncplayOptions {
  currentUser: UserAccount;
  fileName: string;
  durationSec: number;
  notify: NotifyFn;
  onRemoteState?: (state: RemoteSyncState) => void;
}

export function useSyncplay({
  currentUser,
  fileName,
  durationSec,
  notify,
  onRemoteState,
}: UseSyncplayOptions) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(currentUser.syncplayAutoReady);
  const [peers, setPeers] = useState<SyncplayPeerInfo[]>([]);
  const [messages, setMessages] = useState<SyncMessage[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const intentionalCloseRef = useRef(false);
  const hadConnectedRef = useRef(false);
  const onRemoteStateRef = useRef(onRemoteState);
  onRemoteStateRef.current = onRemoteState;

  const pushSystem = useCallback((text: string) => {
    setMessages((prev) => [
      ...prev.slice(-60),
      { id: Date.now() + Math.random(), sender: 'System', text, at: Date.now(), system: true },
    ]);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const disconnect = useCallback(() => {
    intentionalCloseRef.current = true;
    hadConnectedRef.current = false;
    if (wsRef.current) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'leave' }));
      } catch {
        // Ignore
      }
      wsRef.current.close();
      wsRef.current = null;
    }
    setConnected(false);
    setConnecting(false);
    setConnectionError(null);
    setPeers([]);
  }, []);

  // Cleanup WebSocket on unmount
  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, []);

  // Announce file change while connected
  useEffect(() => {
    if (connected && fileName) {
      sendWs({ type: 'file', fileName, durationSec });
    }
  }, [connected, fileName, durationSec, sendWs]);

  const toggleConnect = useCallback(() => {
    if (connected || connecting) {
      disconnect();
      return;
    }

    intentionalCloseRef.current = false;
    hadConnectedRef.current = false;
    setConnectionError(null);
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws/syncplay`);
    wsRef.current = ws;
    setConnecting(true);

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'join',
          server: currentUser.syncplayServer,
          room: currentUser.syncplayRoom,
          username: currentUser.displayName,
          fileName,
          durationSec,
          isReady: currentUser.syncplayAutoReady,
        })
      );
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as {
          type: string;
          username?: string;
          room?: string;
          peers?: SyncplayPeerInfo[];
          message?: string;
          avatarUrl?: string;
          text?: string;
          position?: number;
          paused?: boolean;
          doSeek?: boolean;
          setBy?: string;
        };

        if (msg.type === 'connected') {
          hadConnectedRef.current = true;
          setConnecting(false);
          setConnected(true);
          setConnectionError(null);
          setIsReady(currentUser.syncplayAutoReady);
          setMessages([]);
          pushSystem(`Joined "${msg.room || currentUser.syncplayRoom || 'Watch Party'}"`);
        } else if (msg.type === 'peers' && msg.peers) {
          setPeers(msg.peers);
        } else if (msg.type === 'chat' && msg.message) {
          setMessages((prev) => [
            ...prev.slice(-60),
            {
              id: Date.now() + Math.random(),
              sender: msg.username || 'Guest',
              text: msg.message!,
              at: Date.now(),
              avatarUrl: msg.avatarUrl,
            },
          ]);
        } else if (msg.type === 'system' && msg.text) {
          pushSystem(msg.text);
        } else if (msg.type === 'state' && msg.setBy) {
          onRemoteStateRef.current?.({
            position: Number(msg.position || 0),
            paused: Boolean(msg.paused),
            doSeek: Boolean(msg.doSeek),
            setBy: msg.setBy,
          });
        } else if (msg.type === 'error') {
          setConnecting(false);
          setConnected(false);
          setConnectionError('Could not join the room. Try again.');
          notify('Could not join room', 'Check your Syncplay settings and try again.', 'warning');
        } else if (msg.type === 'disconnected') {
          setConnected(false);
          setConnecting(false);
          setPeers([]);
          if (!intentionalCloseRef.current && hadConnectedRef.current) {
            setConnectionError('Connection to the room was lost.');
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      setConnecting(false);
      setConnected(false);
      if (!intentionalCloseRef.current) {
        setConnectionError('Could not connect to the room.');
        notify('Syncplay disconnected', 'Could not connect to the room.', 'warning');
      }
    };

    ws.onclose = () => {
      setConnecting(false);
      setConnected(false);
      setPeers([]);
      if (!intentionalCloseRef.current && hadConnectedRef.current) {
        setConnectionError('Connection to the room was lost.');
      }
    };
  }, [
    connected,
    connecting,
    currentUser.displayName,
    currentUser.syncplayAutoReady,
    currentUser.syncplayRoom,
    currentUser.syncplayServer,
    disconnect,
    durationSec,
    fileName,
    notify,
    pushSystem,
  ]);

  const sendState = useCallback(
    (position: number, paused: boolean, doSeek = false) => {
      if (!connected) return;
      sendWs({ type: 'state', position, paused, doSeek });
    },
    [connected, sendWs]
  );

  const toggleReady = useCallback(() => {
    setIsReady((prev) => {
      const next = !prev;
      if (connected) sendWs({ type: 'ready', isReady: next });
      return next;
    });
  }, [connected, sendWs]);

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !connected) return;
      sendWs({ type: 'chat', message: trimmed });
    },
    [connected, sendWs]
  );

  return {
    connected,
    connecting,
    connectionError,
    isReady,
    peers,
    messages,
    toggleConnect,
    toggleReady,
    sendState,
    sendMessage,
    pushSystem,
  };
}
