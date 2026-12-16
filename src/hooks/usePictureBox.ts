import { RefObject, useEffect, useState } from 'react';
import { fitPicture, PictureBox } from '../utils/subtitles';

/** Size and position of the picture a video shows, kept current while the player resizes. */
export function usePictureBox(
  videoRef: RefObject<HTMLVideoElement | null>,
  active: boolean,
): PictureBox {
  const [box, setBox] = useState<PictureBox>({
    width: 0,
    height: 0,
    bottomBar: 0,
    viewportWidth: 0,
    viewportHeight: 0,
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!active || !video) return;
    const measure = () => {
      const next = fitPicture(
        video.clientWidth,
        video.clientHeight,
        video.videoWidth,
        video.videoHeight,
      );
      setBox((prev) =>
        prev.width === next.width &&
        prev.height === next.height &&
        prev.bottomBar === next.bottomBar &&
        prev.viewportWidth === next.viewportWidth &&
        prev.viewportHeight === next.viewportHeight
          ? prev
          : next,
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(video);
    video.addEventListener('loadedmetadata', measure);
    video.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      video.removeEventListener('loadedmetadata', measure);
      video.removeEventListener('resize', measure);
    };
  }, [videoRef, active]);

  return box;
}
