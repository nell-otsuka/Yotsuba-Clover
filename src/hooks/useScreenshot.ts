import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { decodeBase64Png, getNativePlayer } from '../utils/nativePlayer';
import { readFileAsDataUrl } from '../utils/readFile';
import { captureVideoFrame, downloadPicture } from '../utils/screenshot';
import { isTauriRuntime, saveScreenshotToFolder } from '../utils/tauriDesktop';

const NOTE_MS = 2600;

export interface ScreenshotNote {
  text: string;
  error: boolean;
  /** Address of the picture that was taken. */
  preview?: string;
}

async function copyToClipboard(pngPromise: Promise<Blob>): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    // Pass the pending promise synchronously to preserve Safari user-gesture activation
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })]);
    return true;
  } catch {
    try {
      const png = await pngPromise;
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      return true;
    } catch {
      return false;
    }
  }
}

async function captureCurrentFrame(
  playerRef: RefObject<HTMLElement | null>
): Promise<Blob | null> {
  const video = playerRef.current?.querySelector('video');
  if (video) return captureVideoFrame(video);
  const nativeCapture = getNativePlayer()?.captureFrame;
  if (!nativeCapture) return null;
  const raw = await nativeCapture();
  if (!raw) throw new Error('Could Not Take the Screenshot');
  return decodeBase64Png(raw);
}

async function persistScreenshot(
  png: Blob,
  fileName: string,
  copyPromise: Promise<boolean>,
  show: (text: string, error?: boolean, preview?: string) => void
): Promise<void> {
  const [copied, saved] = await Promise.all([
    copyPromise,
    isTauriRuntime()
      ? saveScreenshotToFolder(png, fileName).catch((err: unknown) =>
          err instanceof Error ? err : new Error(String(err))
        )
      : Promise.resolve(null),
  ]);
  const preview = await readFileAsDataUrl(png).catch(() => undefined);
  if (saved instanceof Error) {
    show(copied ? 'Copied, Not Saved to the Folder' : 'Could Not Save the Screenshot', true);
  } else if (saved) {
    const folder = saved.split(/[\\/]/).slice(-2, -1)[0] || saved;
    show(copied ? `Copied and Saved in ${folder}` : `Saved in ${folder}`, false, preview);
  } else {
    if (!copied) downloadPicture(png, fileName);
    show(copied ? 'Screenshot Copied' : 'Screenshot Saved', false, preview);
  }
}

/**
 * Takes a picture of the current video frame. The browser copies it to the clipboard; the
 * desktop app also saves it to its screenshot folder. Phones save it like any other download, and
 * so do browsers that do not allow copying, such as on a page without https. A short note shows
 * the result in the player.
 */
export function useScreenshot(playerRef: RefObject<HTMLElement | null>, touch = false) {
  const [note, setNote] = useState<ScreenshotNote | null>(null);
  const timerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const show = useCallback((text: string, error = false, preview?: string) => {
    if (unmountedRef.current) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setNote({ text, error, preview });
    timerRef.current = window.setTimeout(() => {
      if (!unmountedRef.current) setNote(null);
    }, NOTE_MS);
  }, []);

  const takeScreenshot = useCallback(
    async (fileName: string) => {
      const hasVideo = Boolean(playerRef.current?.querySelector('video') || getNativePlayer()?.captureFrame);
      if (!hasVideo) {
        show('No Video Is Loaded', true);
        return;
      }
      const pngPromise = captureCurrentFrame(playerRef).then((blob) => {
        if (!blob) throw new Error('No Video Is Loaded');
        return blob;
      });
      const copyPromise = touch ? Promise.resolve(false) : copyToClipboard(pngPromise);

      let png: Blob;
      try {
        png = await pngPromise;
      } catch (err) {
        await copyPromise;
        show(err instanceof Error ? err.message : 'Could Not Take the Screenshot', true);
        return;
      }

      await persistScreenshot(png, fileName, copyPromise, show);
    },
    [playerRef, show, touch]
  );

  return { takeScreenshot, note, show };
}
