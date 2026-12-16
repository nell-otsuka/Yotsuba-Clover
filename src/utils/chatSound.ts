const SOUND_STORAGE_KEY = 'yotsuba_chat_sound';
const VOLUME_STORAGE_KEY = 'yotsuba_chat_sound_volume';

export const DEFAULT_CHAT_SOUND_VOLUME = 60;

let audioCtx: AudioContext | null = null;

export function clampChatSoundVolume(value: unknown): number {
  const n = typeof value === 'number' ? Math.round(value) : Number.NaN;
  if (!Number.isFinite(n)) return DEFAULT_CHAT_SOUND_VOLUME;
  return Math.min(100, Math.max(0, n));
}

export function loadChatSoundEnabled(
  storage: Pick<Storage, 'getItem'> = window.localStorage
): boolean {
  try {
    const raw = storage.getItem(SOUND_STORAGE_KEY);
    if (raw === 'off' || raw === 'false') return false;
    if (raw === 'on' || raw === 'true') return true;
  } catch {
    // Ignore storage errors
  }
  return true;
}

export function saveChatSoundEnabled(
  enabled: boolean,
  storage: Pick<Storage, 'setItem'> = window.localStorage
): void {
  try {
    storage.setItem(SOUND_STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Ignore storage errors in private mode
  }
}

export function loadChatSoundVolume(
  storage: Pick<Storage, 'getItem'> = window.localStorage
): number {
  try {
    const raw = storage.getItem(VOLUME_STORAGE_KEY);
    if (raw !== null) return clampChatSoundVolume(Number(raw));
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_CHAT_SOUND_VOLUME;
}

export function saveChatSoundVolume(
  volume: number,
  storage: Pick<Storage, 'setItem'> = window.localStorage
): void {
  try {
    storage.setItem(VOLUME_STORAGE_KEY, String(clampChatSoundVolume(volume)));
  } catch {
    // Ignore storage errors in private mode
  }
}

/** Plays a soft two-note notification chime using the Web Audio API. */
export function playChatNotificationSound(volume = loadChatSoundVolume()): void {
  const pct = clampChatSoundVolume(volume);
  if (pct <= 0) return;
  try {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new AudioContextCtor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => undefined);
    }
    const peakGain = Math.max(0.001, (pct / 100) * 0.22);
    const now = audioCtx.currentTime;
    const notes = [
      { freq: 659.25, start: 0, duration: 0.09 },
      { freq: 880, start: 0.08, duration: 0.14 },
    ];
    for (const note of notes) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  } catch {
    // Audio playback can be blocked before user interaction
  }
}
