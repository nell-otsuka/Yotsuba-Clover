import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampChatSoundVolume,
  DEFAULT_CHAT_SOUND_VOLUME,
  playChatNotificationSound,
} from '../chatSound';

describe('chatSound settings', () => {
  it('clamps volume values safely and defaults invalid inputs to 60', () => {
    expect(DEFAULT_CHAT_SOUND_VOLUME).toBe(60);
    expect(clampChatSoundVolume(85)).toBe(85);
    expect(clampChatSoundVolume(150)).toBe(100);
    expect(clampChatSoundVolume(-10)).toBe(0);
    expect(clampChatSoundVolume(Number.NaN)).toBe(DEFAULT_CHAT_SOUND_VOLUME);
  });
});

describe('playChatNotificationSound', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('awaits AudioContext.resume() before scheduling oscillators and closes on idle', async () => {
    vi.useFakeTimers();
    const events: string[] = [];
    let resolveResume!: () => void;

    class MockAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 1.5;
      destination = {};
      close = vi.fn(async () => {
        this.state = 'closed';
        events.push('close');
      });
      suspend = vi.fn(async () => {
        this.state = 'suspended';
      });
      resume = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            events.push('resume-start');
            resolveResume = () => {
              this.state = 'running';
              events.push('resume-done');
              resolve();
            };
          })
      );
      createOscillator = vi.fn(() => {
        events.push('create-osc');
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      });
      createGain = vi.fn(() => ({
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      }));
    }

    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const promise = playChatNotificationSound(50);
    expect(events).toEqual(['resume-start']);

    resolveResume();
    await promise;
    expect(events).toEqual(['resume-start', 'resume-done', 'create-osc', 'create-osc']);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(events).toContain('close');
  });
});
