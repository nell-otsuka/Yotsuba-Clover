const AUDIO_IDLE_CLOSE_MS = 30_000;

export const DEFAULT_CHAT_SOUND_VOLUME = 60;

let audioCtx: AudioContext | null = null;
let idleCloseTimer: ReturnType<typeof setTimeout> | null = null;

function clearIdleCloseTimer(): void {
  if (idleCloseTimer !== null) {
    clearTimeout(idleCloseTimer);
    idleCloseTimer = null;
  }
}

function scheduleIdleClose(ctx: AudioContext): void {
  clearIdleCloseTimer();
  idleCloseTimer = setTimeout(() => {
    idleCloseTimer = null;
    if (audioCtx !== ctx || ctx.state === 'closed') return;
    audioCtx = null;
    void (typeof ctx.close === 'function' ? ctx.close() : ctx.suspend()).catch(() => undefined);
  }, AUDIO_IDLE_CLOSE_MS);
}

export function clampChatSoundVolume(value: unknown): number {
  const n = typeof value === 'number' ? Math.round(value) : Number.NaN;
  if (!Number.isFinite(n)) return DEFAULT_CHAT_SOUND_VOLUME;
  return Math.min(100, Math.max(0, n));
}

/** Plays a soft two-note notification chime using the Web Audio API. */
export async function playChatNotificationSound(
  volume = DEFAULT_CHAT_SOUND_VOLUME
): Promise<void> {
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
    const ctx = audioCtx;
    scheduleIdleClose(ctx);
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (audioCtx !== ctx || ctx.state === 'closed' || ctx.state === 'suspended') return;
    scheduleIdleClose(ctx);
    const peakGain = Math.max(0.001, (pct / 100) * 0.22);
    const now = ctx.currentTime;
    const notes = [
      { freq: 659.25, start: 0, duration: 0.09 },
      { freq: 880, start: 0.08, duration: 0.14 },
    ];
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  } catch {
    // Audio playback can be blocked before user interaction
  }
}
