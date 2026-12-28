import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SyncplayController } from '../../hooks/useSyncplay';
import { UserAccount } from '../../types';
import { Sidebar } from '../layout/Sidebar';
import { TopBar } from '../layout/TopBar';

const noop = () => {};

const baseUser: UserAccount = {
  id: 'u1',
  username: 'admin',
  displayName: 'Admin',
  role: 'admin',
  avatarUrl: '',
  accent: 'white',
  detailBackdrop: true,
  defaultPlayer: 'web',
  preferredSubs: 'on',
  subtitleSize: 'normal',
  subtitleHonorifics: false,
  subtitleSoundDescriptions: false,
  autoPlay: false,
  autoSkipSegments: false,
  skipRecaps: false,
  autoNext: false,
  seekThumbnails: false,
  syncplayEnabled: false,
  syncplayServer: '',
  syncplayAutoReady: false,
  chatPopupModes: { fullscreen: false, cinema: false, normal: false, maxMessages: 3 },
  chatSound: false,
  chatSoundVolume: 0.5,
  lastSyncplayRoom: '',
  anilistConnected: false,
  anilistAutoSync: false,
  anilistHistory: false,
};

const fakeSync = {
  connected: false,
  connecting: false,
  roomName: '',
  serverAddress: '',
  assignedUsername: '',
  isReady: false,
  peers: [],
  messages: [],
  currentFileName: null,
  lastSeenMessageId: 0,
  hasUnreadMessages: false,
  connectionError: null,
  canReconnect: false,
  toggleReady: noop,
  leave: noop,
  reconnect: noop,
  sendMessage: noop,
  markMessagesSeen: noop,
} as unknown as SyncplayController;

describe('Layout accessibility and layering', () => {
  it('Sidebar provides a Main navigation landmark, aria-current, and keyboard focus expansion', () => {
    const html = renderToStaticMarkup(
      <Sidebar
        activeTab="movies"
        onSelect={noop}
        hasNewSeasons={false}
        activeDownloadsCount={0}
        stuckDownloadsCount={0}
        health="healthy"
        currentUser={baseUser}
      />
    );
    expect(html).toContain('<nav aria-label="Main navigation"');
    expect(html.match(/aria-current="page"/g)?.length).toBe(1);
    expect(html).toContain('has-[:focus-visible]:w-52');
    expect(html).not.toContain('focus-within:w-52');
    expect(html).toContain('group-has-[:focus-visible]:opacity-100');
    expect(html).not.toContain('group-focus-within:opacity-100');
    expect(html).toContain('transition-[width]');
    expect(html).not.toContain('transition-all');
  });

  it('TopBar labels the Shuffle button and sits above the Sidebar z-index', () => {
    const html = renderToStaticMarkup(
      <TopBar
        activeTab="anime"
        currentUser={baseUser}
        onOpenSearch={noop}
        onShuffle={noop}
        onOpenProfileSettings={noop}
        onSignOut={noop}
        watchParty={{
          parties: [],
          arePartiesLoaded: true,
          sync: fakeSync,
          onJoinParty: noop,
          onOpenParty: noop,
          onJoinExternalRoom: noop,
          onSaveRooms: noop,
        }}
      />
    );
    expect(html).toContain('aria-label="Open a Random Title"');
    expect(html).toContain('z-[45]');
    expect(html).not.toContain('z-[38]');
  });
});
