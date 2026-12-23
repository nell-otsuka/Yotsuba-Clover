export function nextSliderPct(currentPct: number, key: string, shiftKey = false): number | null {
  const step = shiftKey ? 1 : 5;
  const clamped = Math.max(0, Math.min(100, currentPct));
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return Math.min(100, clamped + step);
    case 'ArrowLeft':
    case 'ArrowDown':
      return Math.max(0, clamped - step);
    case 'Home':
      return 0;
    case 'End':
      return 100;
    default:
      return null;
  }
}
