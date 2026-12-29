import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeptAnswers, normalizeSearch } from '../utils/keptAnswers.js';

describe('KeptAnswers', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('asks once for several at the same time, and again when the answer is old', async () => {
    const kept = new KeptAnswers<number>();
    const ask = vi.fn(async () => ask.mock.calls.length);
    expect(await Promise.all([kept.get('a', 1000, ask), kept.get('a', 1000, ask)])).toEqual([1, 1]);
    expect(await kept.get('a', 1000, ask)).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(await kept.get('a', 1000, ask)).toBe(2);
  });

  it('gives the last answer when there is no new one, and keeps no error', async () => {
    const kept = new KeptAnswers<string>();
    const fail = () => Promise.reject(new Error('No answer'));
    await expect(kept.get('a', 1000, fail)).rejects.toThrow('No answer');
    expect(await kept.get('a', 1000, async () => 'first')).toBe('first');
    vi.advanceTimersByTime(5000);
    expect(await kept.get('a', 1000, fail)).toBe('first');
  });

  it('forgets the oldest answers', async () => {
    const kept = new KeptAnswers<string>(2);
    for (const key of ['a', 'b', 'c']) await kept.get(key, 1000, async () => key);
    expect(await kept.get('c', 1000, async () => 'new')).toBe('c');
    expect(await kept.get('a', 1000, async () => 'new')).toBe('new');
  });
});

it('takes the same words for the same search', () => {
  expect(normalizeSearch('  Ｐａｐｅｒ   FOX ')).toBe('paper fox');
});
