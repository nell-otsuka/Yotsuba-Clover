import type { KeyboardEvent } from 'react';

/** Where a key leads in a row or a column of things, around its ends. Null for any other key. */
export function stepThroughList(
  key: string,
  current: number,
  count: number,
  [back, forward]: [string, string]
): number | null {
  if (key === forward) return (current + 1) % count;
  if (key === back) return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/** Arrow keys, Home and End move between the tabs of a list. Enter or Space opens one. */
export function moveBetweenTabs(e: KeyboardEvent<HTMLElement>): void {
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const current = tabs.findIndex((tab) => tab === document.activeElement);
  if (current < 0) return;
  const next = stepThroughList(e.key, current, tabs.length, ['ArrowLeft', 'ArrowRight']);
  if (next === null) return;
  e.preventDefault();
  e.stopPropagation();
  tabs[next].focus();
}
