import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { captureVideoFrame } from '../utils/screenshot';
import { isTauriRuntime, saveScreenshotToFolder } from '../utils/tauriDesktop';

const NOTE_MS = 2600;

export interface ScreenshotNote {
  text: string;
  error: boolean;
}

async function copyToClipboard(png: Blob): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Takes a picture of the current video frame. The browser copies it to the clipboard; the
 * desktop app also saves it to its screenshot folder. A short note shows the result in the player.
 */
export function useScreenshot(playerRef: RefObject<HTMLElement | null>) {
  const [note, setNote] = useState<ScreenshotNote | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const show = useCallback((text: string, error = false) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setNote({ text, error });
    timerRef.current = window.setTimeout(() => setNote(null), NOTE_MS);
  }, []);

  const takeScreenshot = useCallback(
    async (fileName: string) => {
      const video = playerRef.current?.querySelector('video');
      if (!video) return;
      let png: Blob;
      try {
        png = await captureVideoFrame(video);
      } catch (err) {
        show(err instanceof Error ? err.message : 'Could not take the screenshot', true);
        return;
      }

      const [copied, saved] = await Promise.all([
        copyToClipboard(png),
        isTauriRuntime()
          ? saveScreenshotToFolder(png, fileName).catch((err: unknown) =>
              err instanceof Error ? err : new Error(String(err))
            )
          : Promise.resolve(null),
      ]);

      if (saved instanceof Error) {
        show(copied ? 'Copied, but not saved to the folder' : 'Could not save the screenshot', true);
      } else if (saved) {
        const folder = saved.split(/[\\/]/).slice(-2, -1)[0] || saved;
        show(copied ? `Copied and saved in ${folder}` : `Saved in ${folder}, not copied`);
      } else {
        show(copied ? 'Screenshot copied' : 'The browser did not allow copying', !copied);
      }
    },
    [playerRef, show]
  );

  return { takeScreenshot, note };
}
