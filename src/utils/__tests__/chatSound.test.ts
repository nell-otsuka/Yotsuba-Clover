import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampChatSoundVolume,
  DEFAULT_CHAT_SOUND_VOLUME,
  loadChatSoundEnabled,
  loadChatSoundVolume,
  playChatNotificationSound,
  saveChatSoundEnabled,
  saveChatSoundVolume,
} from '../chatSound';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('chatSound settings', () => {
  it('defaults to enabled and 60% volume', () => {
    const storage = memoryStorage();
    expect(loadChatSoundEnabled(storage)).toBe(true);
    expect(loadChatSoundVolume(storage)).toBe(DEFAULT_CHAT_SOUND_VOLUME);
  });

  it('persists enabled state and clamped volume', () => {
    const storage = memoryStorage();
    saveChatSoundEnabled(false, storage);
    saveChatSoundVolume(85, storage);
    expect(loadChatSoundEnabled(storage)).toBe(false);
    expect(loadChatSoundVolume(storage)).toBe(85);
    expect(clampChatSoundVolume(150)).toBe(100);
    expect(clampChatSoundVolume(-10)).toBe(0);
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
