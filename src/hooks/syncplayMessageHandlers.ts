import type { ExternalRoomRequest } from '../types';
import { playChatNotificationSound } from '../utils/chatSound';
import { resolveSyncUsername } from '../utils/syncplayUnread';
import type {
  RoomPick,
  SyncCommand,
  SyncplayPeerInfo,
  SyncplayRefs,
  SyncplaySetters,
} from './syncplayTypes';
import { fileKeyOf, resolveSelfPeerReady } from './syncplayTypes';
import type { NotifyFn } from './useToasts';

interface SyncplayServerMessage {
  type: string;
  username?: string;
  room?: string;
  peers?: SyncplayPeerInfo[];
  message?: string;
  avatarUrl?: string;
  chatColor?: string;
  text?: string;
  seq?: number;
  seek?: number;
  paused?: boolean;
  rate?: number;
  t?: number;
  itemId?: string;
  season?: number;
  episode?: number;
  label?: string;
  chosen?: boolean;
  syncToRoom?: boolean;
}

export interface SyncplayMessageContext {
  ws: WebSocket;
  room: ExternalRoomRequest;
  isReturn: boolean;
  refs: SyncplayRefs;
  setters: SyncplaySetters;
  setReturnTimer: (run: (() => void) | null, delay?: number) => void;
  pushSystem: (text: string) => void;
  loseRoom: () => void;
  notify: NotifyFn;
}

function handleConnectedMessage(msg: SyncplayServerMessage, ctx: SyncplayMessageContext) {
  const { refs, setters, ws, room, isReturn, setReturnTimer, pushSystem } = ctx;
  refs.hadConnectedRef.current = true;
  refs.lostAtRef.current = null;
  setReturnTimer(null);
  refs.connectedAtRef.current = Date.now();
  setters.setConnecting(false);
  setters.setConnected(true);
  setters.setConnectionError(null);
  const assigned = resolveSyncUsername(msg.username, refs.userRef.current);
  refs.assignedUsernameRef.current = assigned;
  setters.setAssignedUsername(assigned);
  if (msg.room) setters.setRoomName(msg.room);
  if (!isReturn) {
    const initialReady = Boolean(refs.userRef.current?.syncplayAutoReady);
    refs.isReadyRef.current = initialReady;
    setters.setIsReady(initialReady);
    setters.setMessages([]);
    pushSystem(`Joined ${msg.room || room.name}`);
  }
  const active = refs.bindingRef.current;
  if (active) {
    // The player may have opened or changed since we asked to join
    if (active.fileName && refs.lastAnnouncedFileRef.current !== fileKeyOf(active)) {
      refs.lastAnnouncedFileRef.current = fileKeyOf(active);
      ws.send(JSON.stringify({ type: 'file', fileName: active.fileName, durationSec: active.durationSec }));
    }
    refs.lastAnnouncedPickRef.current = `${active.watching.itemId}|${active.watching.season ?? ''}|${active.watching.episode ?? ''}`;
    ws.send(JSON.stringify({ type: 'pick', ...active.watching, chosen: false }));
  }
}

function handlePeersMessage(peers: SyncplayPeerInfo[], ctx: SyncplayMessageContext) {
  ctx.setters.setPeers(peers);
  const selfReady = resolveSelfPeerReady(peers, ctx.refs.assignedUsernameRef.current);
  if (selfReady !== null && selfReady !== ctx.refs.isReadyRef.current) {
    ctx.refs.isReadyRef.current = selfReady;
    ctx.setters.setIsReady(selfReady);
  }
}

function handleChatMessage(msg: SyncplayServerMessage, ctx: SyncplayMessageContext) {
  const text = msg.message;
  if (!text) return;
  const sender = msg.username || 'Guest';
  const user = ctx.refs.userRef.current;
  const me = resolveSyncUsername(ctx.refs.assignedUsernameRef.current, user).toLowerCase();
  if (sender.trim().toLowerCase() !== me && user?.chatSound !== false) {
    void playChatNotificationSound(user?.chatSoundVolume);
  }
  ctx.setters.setMessages((prev) => [
    ...prev.slice(-60),
    {
      id: ++ctx.refs.nextMessageIdRef.current,
      sender,
      text,
      at: Date.now(),
      avatarUrl: msg.avatarUrl,
      chatColor: msg.chatColor,
    },
  ]);
}

function handleCommandMessage(msg: SyncplayServerMessage, ctx: SyncplayMessageContext) {
  if (typeof msg.seq !== 'number') return;
  ctx.refs.commandSeqRef.current = msg.seq;
  if (typeof msg.seek === 'number') ctx.refs.pendingSeekRef.current = null;
  if (typeof msg.rate === 'number') ctx.refs.roomRateRef.current = msg.rate;
  const cmd: SyncCommand = { seek: msg.seek, paused: msg.paused, rate: msg.rate };
  if (ctx.refs.bindingRef.current) {
    ctx.refs.bindingRef.current.onCommand(cmd);
    return;
  }
  ctx.refs.pendingCommandRef.current = {
    ...ctx.refs.pendingCommandRef.current,
    ...(cmd.seek !== undefined ? { seek: cmd.seek } : {}),
    ...(cmd.paused !== undefined ? { paused: cmd.paused } : {}),
    ...(cmd.rate !== undefined ? { rate: cmd.rate } : {}),
  };
}

function handlePickedMessage(msg: SyncplayServerMessage, ctx: SyncplayMessageContext) {
  if (!msg.itemId || !msg.label || !msg.username) return;
  const pick: RoomPick = {
    itemId: msg.itemId,
    label: msg.label,
    username: msg.username,
    chosen: Boolean(msg.chosen),
    ...(typeof msg.season === 'number' ? { season: msg.season } : {}),
    ...(typeof msg.episode === 'number' ? { episode: msg.episode } : {}),
    ...(typeof msg.syncToRoom === 'boolean' ? { syncToRoom: msg.syncToRoom } : {}),
  };
  if (ctx.refs.bindingRef.current) ctx.refs.bindingRef.current.onPicked(pick);
  else ctx.refs.pendingPickRef.current = pick;
}

type MessageHandler = (msg: SyncplayServerMessage, ctx: SyncplayMessageContext) => void;

const MESSAGE_HANDLERS: Record<string, MessageHandler> = {
  connected: handleConnectedMessage,
  peers: (msg, ctx) => {
    if (msg.peers) handlePeersMessage(msg.peers, ctx);
  },
  chat: (msg, ctx) => {
    if (msg.message) handleChatMessage(msg, ctx);
  },
  system: (msg, ctx) => {
    if (msg.text) ctx.pushSystem(msg.text);
  },
  command: handleCommandMessage,
  picked: handlePickedMessage,
  ping: (msg, ctx) => {
    ctx.ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
  },
};

export function dispatchSyncplayMessage(rawData: unknown, ctx: SyncplayMessageContext) {
  let msg: SyncplayServerMessage;
  try {
    msg = JSON.parse(String(rawData)) as SyncplayServerMessage;
  } catch {
    return;
  }

  const handler = MESSAGE_HANDLERS[msg.type];
  if (handler) {
    handler(msg, ctx);
  } else if (ctx.refs.hadConnectedRef.current && (msg.type === 'error' || msg.type === 'disconnected')) {
    ctx.loseRoom();
  } else if (msg.type === 'error') {
    ctx.refs.intentionalCloseRef.current = true;
    ctx.setters.setConnecting(false);
    ctx.setters.setConnected(false);
    ctx.notify('Could Not Join Room', msg.message || 'Try again in a moment', 'warning');
  }
}
