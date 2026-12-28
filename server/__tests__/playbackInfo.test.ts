import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JellyfinClient, type JellyfinItemDto } from '../services/jellyfinClient.js';
import { buildPlaybackInfo } from '../services/playbackInfo.js';
import { SubtitleFitStore } from '../store/subtitleFitStore.js';
import { SubtitleVisibilityStore } from '../store/subtitleVisibilityStore.js';

const SEC = 10_000_000;
const session = { userId: 'u1', jellyfinToken: 'tok' };
const itemPath = (id: string) => `/Users/${session.userId}/Items/${id}`;

const video = {
  Id: 'v1',
  Name: 'Night Train',
  Type: 'Movie',
  RunTimeTicks: 6000 * SEC,
  UserData: { PlaybackPositionTicks: 1200 * SEC },
  MediaSources: [
    {
      Id: 'm1',
      Container: 'MKV',
      MediaStreams: [
        { Index: 0, Type: 'Video', Codec: 'HEVC', BitDepth: 10, Width: 1920, Height: 1080, BitRate: 9_000_000 },
        { Index: 1, Type: 'Audio', Codec: 'aac', Language: 'jpn', Channels: 2 },
        { Index: 2, Type: 'Audio', Codec: 'ac3', Language: 'eng', Channels: 6, IsDefault: true },
        { Index: 3, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', Title: 'Signs & Songs' },
        { Index: 4, Type: 'Subtitle', Codec: 'subrip', Language: 'ger' },
        { Index: 5, Type: 'Subtitle', Codec: 'pgssub', Language: 'eng' },
        { Index: 6, Type: 'Subtitle', Codec: 'ass', Language: 'eng' },
        { Index: 7, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', IsExternal: true, Path: '/media/x.en.srt' },
      ],
    },
  ],
  Trickplay: {
    m1: { 320: { Width: 320, Height: 180, TileWidth: 10, TileHeight: 10, ThumbnailCount: 600, Interval: 10_000 } },
  },
} as unknown as JellyfinItemDto;

describe('what the player is told about a video', () => {
  let dir: string;
  let answers: Record<string, unknown>;
  let fits: SubtitleFitStore;
  let visibility: SubtitleVisibilityStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yotsuba-info-'));
    fits = new SubtitleFitStore(dir);
    visibility = new SubtitleVisibilityStore(dir);
    answers = {
      '/System/Configuration': { MinResumePct: 5, MaxResumePct: 90, MinResumeDurationSeconds: 300 },
      [itemPath('v1')]: video,
      '/MediaSegments/v1': {
        Items: [{ Type: 'Intro', StartTicks: 60 * SEC, EndTicks: 150 * SEC }],
      },
    };
    vi.stubGlobal('fetch', async (url: string) => {
      const answer = answers[new URL(url).pathname];
      return answer ? Response.json(answer) : new Response(null, { status: 404 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const read = (itemId = 'v1') =>
    buildPlaybackInfo(
      {
        jellyfin: new JellyfinClient('http://jellyfin.test'),
        subtitleFits: fits,
        subtitleVisibility: visibility,
        getSubtitleLanguage: () => 'en',
      },
      session,
      itemId,
      AbortSignal.timeout(5000)
    );

  it('says where it starts, what is in it and what can be skipped', async () => {
    const info = await read();
    expect(info).toMatchObject({
      itemId: 'v1',
      mediaSourceId: 'm1',
      videoCodec: 'hevc',
      videoBitDepth: 10,
      container: 'mkv',
      durationSec: 6000,
      resumeSec: 1200,
      intro: { startSec: 60, endSec: 150 },
      subtitlesInFile: 4,
      trickplay: { width: 320, tileBaseUrl: '/api/playback/proxy/trickplay/v1/320' },
    });
    expect(info.audioTracks.map(({ index, isDefault }) => [index, isDefault])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(info.hlsBaseUrl).toContain('audioStreamIndex=2');
    expect(JSON.stringify(info)).not.toContain('tok');
  });

  it('lists full subtitles in the chosen language first, and pictures without a text file', async () => {
    const { subtitleTracks } = await read();
    expect(subtitleTracks.map(({ index }) => index)).toEqual([6, 7, 5, 3, 4]);
    expect(subtitleTracks.find(({ index }) => index === 5)).toMatchObject({ isPicture: true, vttUrl: null });
  });

  it('leaves out subtitles of another video and marks hidden ones', async () => {
    const entry = { language: 'en', path: '/media/x.en.srt', size: 1 };
    fits.set('v1', 'ext:x.en.srt', { ...entry, status: 'wrong' });
    visibility.setHidden('v1', 'emb:6', true);
    const { subtitleTracks } = await read();
    expect(subtitleTracks.map(({ index }) => index)).not.toContain(7);
    expect(subtitleTracks.find(({ index }) => index === 6)?.hidden).toBe(true);
  });

  it('starts at the beginning after it was seen, and without the skip marks Jellyfin does not have', async () => {
    answers[itemPath('v1')] = { ...video, UserData: { ...video.UserData, Played: true } };
    delete answers['/MediaSegments/v1'];
    const info = await read();
    expect(info.resumeSec).toBe(0);
    expect(info.intro).toBeFalsy();
  });

  it('opens the next episode of a series', async () => {
    const episode = (id: string, season: number, Played: boolean) => ({
      Id: id, Name: id, Type: 'Episode', SeriesId: 'show', ParentIndexNumber: season, IndexNumber: 1, UserData: { Played },
    });
    const list = [episode('sp', 0, false), episode('e1', 1, true), episode('e2', 2, false)];
    answers[itemPath('show')] = { Id: 'show', Name: 'Paper Fox', Type: 'Series' };
    answers['/Shows/show/Episodes'] = { Items: list };
    answers[itemPath('e2')] = list[2];
    expect((await read('show')).itemId).toBe('e2');
  });
});
