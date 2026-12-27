import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RoomJoinForm } from '../../../components/watchParty/RoomJoinForm';
import { SyncplayChat } from '../../../components/watchParty/SyncplayChat';
import { SyncplayPeople } from '../../../components/watchParty/SyncplayPeople';
import type { SyncMessage, UserAccount } from '../../../types';
import { ChatPopups } from '../ChatPopups';

const noop = () => {};

const baseUser: UserAccount = {
  id: 'u1',
  username: 'mika',
  displayName: 'Mika',
  role: 'admin',
  avatarUrl: '',
  accent: 'white',
  chatColor: '#f472b6',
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
  syncplayEnabled: true,
  syncplayServer: 'syncplay.pl:8999',
  syncplayAutoReady: false,
  chatPopupModes: { fullscreen: false, cinema: false, normal: false, maxMessages: 3 },
  chatSound: false,
  chatSoundVolume: 0.5,
  lastSyncplayRoom: '',
  anilistConnected: false,
  anilistAutoSync: false,
  anilistHistory: false,
};

const renamedMessages: SyncMessage[] = [
  { id: 1, sender: 'Mika_2', text: 'my message', at: 1700000000000, chatColor: '#38bdf8' },
  { id: 2, sender: 'Mika', text: 'other user', at: 1700000001000, chatColor: '#34d399' },
];

describe('Syncplay components assignedUsername and autofill hygiene', () => {
  it('SyncplayPeople displays assignedUsername when provided and falls back to displayName', () => {
    const renamedHtml = renderToStaticMarkup(
      <SyncplayPeople
        currentUser={baseUser}
        assignedUsername="Mika_2"
        isReady={true}
        others={[]}
        currentFileName="Movie"
      />
    );
    expect(renamedHtml).toContain('Mika_2');

    const fallbackHtml = renderToStaticMarkup(
      <SyncplayPeople
        currentUser={baseUser}
        isReady={false}
        others={[]}
        currentFileName="Movie"
      />
    );
    expect(fallbackHtml).toContain('Mika');
  });

  it('SyncplayChat hydrates live color using assignedUsername and disables password manager autofill', () => {
    const html = renderToStaticMarkup(
      <SyncplayChat
        messages={renamedMessages}
        currentUser={baseUser}
        assignedUsername="Mika_2"
        onSendMessage={noop}
      />
    );
    expect(html).toContain('style="color:#f472b6">Mika_2');
    expect(html).toContain('style="color:#34d399">Mika');
    expect(html).toContain('data-lpignore="true"');
    expect(html).toContain('data-1p-ignore="true"');
  });

  it('ChatPopups hydrates live color using assignedUsername', () => {
    const html = renderToStaticMarkup(
      <ChatPopups
        messages={renamedMessages}
        currentUser={baseUser}
        assignedUsername="Mika_2"
      />
    );
    expect(html).toContain('style="color:#f472b6">Mika_2');
    expect(html).toContain('style="color:#34d399">Mika');
  });

  it('RoomJoinForm disables autofill on all inputs and uses new-password on room password', () => {
    const html = renderToStaticMarkup(
      <RoomJoinForm
        defaultServer="syncplay.pl:8999"
        defaultRoomName="Mika's room"
        onSubmit={noop}
      />
    );
    expect(html.match(/data-lpignore="true"/g)?.length).toBe(3);
    expect(html.match(/data-1p-ignore="true"/g)?.length).toBe(3);
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="new-password"');
  });
});
