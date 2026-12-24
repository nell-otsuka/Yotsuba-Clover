/** Loudness values per second. */
export const SPEECH_HZ = 10;
export const SPEECH_SAMPLE_RATE = 8000;

const SAMPLES = SPEECH_SAMPLE_RATE / SPEECH_HZ;
/** Lets voices through and holds back rumble and most music below 250 Hz. */
const HIGH_PASS = 0.836;

/** Turns a mono 16-bit WAV stream into how loud each tenth of a second is. */
export async function readSpeechLevels(wav: AsyncIterable<Uint8Array>): Promise<Float32Array> {
  const levels: number[] = [];
  let pending = Buffer.alloc(0);
  let inData = false;
  let sum = 0;
  let count = 0;
  let last = 0;
  let filtered = 0;

  for await (const chunk of wav) {
    pending = pending.length > 0 ? Buffer.concat([pending, chunk]) : Buffer.from(chunk);
    if (!inData) {
      const at = pending.indexOf('data');
      if (at < 0 || pending.length < at + 8) {
        if (pending.length > 65_536) throw new Error('The audio is not a WAV file');
        continue;
      }
      pending = pending.subarray(at + 8);
      inData = true;
    }
    const usable = pending.length - (pending.length % 2);
    for (let i = 0; i < usable; i += 2) {
      const sample = pending.readInt16LE(i);
      filtered = HIGH_PASS * (filtered + sample - last);
      last = sample;
      sum += filtered * filtered;
      if (++count === SAMPLES) {
        levels.push(Math.log10(1 + Math.sqrt(sum / SAMPLES)));
        sum = 0;
        count = 0;
      }
    }
    pending = pending.subarray(usable);
  }
  return Float32Array.from(levels);
}
