import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RoomJoinForm } from '../../../components/watchParty/RoomJoinForm';
import { SyncMessage, UserAccount } from '../../../types';
import { ChatPopups } from '../ChatPopups';
import { SyncplayChat } from '../SyncplayChat';
import { SyncplayPeople } from '../SyncplayPeople';

const noop = () => {};

const baseUser: UserAccount = {
  id: 'u1',
  username: 'nelly',
  displayName: 'Nelly',
  role: 'admin',
  avatarUrl: '',
  accent: 'white',
  chatColor: '#f472b6',
  detailBackdrop: true,
  defaultPlayer: 'web',
  preferredSubs: 'always-en',
  subtitleSize: 'normal',
  subtitleHonorifics: false,
  subtitleSoundDescriptions: false,
  autoPlay: false,
  autoSkipSegments: false,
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
};

const renamedMessages: SyncMessage[] = [
  { id: 1, sender: 'Nelly_2', text: 'my message', at: 1700000000000, chatColor: '#38bdf8' },
  { id: 2, sender: 'Nelly', text: 'other user', at: 1700000001000, chatColor: '#34d399' },
];

describe('Syncplay components assignedUsername and autofill hygiene', () => {
  it('SyncplayPeople displays assignedUsername when provided and falls back to displayName', () => {
    const renamedHtml = renderToStaticMarkup(
      <SyncplayPeople
        currentUser={baseUser}
        assignedUsername="Nelly_2"
        isReady={true}
        others={[]}
        currentFileName="Movie"
      />
    );
    expect(renamedHtml).toContain('Nelly_2');

    const fallbackHtml = renderToStaticMarkup(
      <SyncplayPeople
        currentUser={baseUser}
        isReady={false}
        others={[]}
        currentFileName="Movie"
      />
    );
    expect(fallbackHtml).toContain('Nelly');
  });

  it('SyncplayChat hydrates live color using assignedUsername and disables password manager autofill', () => {
    const html = renderToStaticMarkup(
      <SyncplayChat
        messages={renamedMessages}
        currentUser={baseUser}
        assignedUsername="Nelly_2"
        onSendMessage={noop}
      />
    );
    expect(html).toContain('style="color:#f472b6">Nelly_2');
    expect(html).toContain('style="color:#34d399">Nelly');
    expect(html).toContain('data-lpignore="true"');
    expect(html).toContain('data-1p-ignore="true"');
  });

  it('ChatPopups hydrates live color using assignedUsername', () => {
    const html = renderToStaticMarkup(
      <ChatPopups
        messages={renamedMessages}
        currentUser={baseUser}
        assignedUsername="Nelly_2"
      />
    );
    expect(html).toContain('style="color:#f472b6">Nelly_2');
    expect(html).toContain('style="color:#34d399">Nelly');
  });

  it('RoomJoinForm disables autofill on all inputs and uses new-password on room password', () => {
    const html = renderToStaticMarkup(
      <RoomJoinForm
        defaultServer="syncplay.pl:8999"
        defaultRoomName="Nelly's room"
        onSubmit={noop}
      />
    );
    expect(html.match(/data-lpignore="true"/g)?.length).toBe(3);
    expect(html.match(/data-1p-ignore="true"/g)?.length).toBe(3);
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="new-password"');
  });
});
