import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReleaseSearchState } from '../../types';
import { createItem } from '../../utils/__tests__/fixtures';
import { downloadsApi } from '../downloadsApi';

const line = (finished: boolean) => `${JSON.stringify({ releases: [], sites: [], finished })}\n`;

function answerWith(chunks: string[]) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      chunks.forEach((c) => controller.enqueue(encoder.encode(c)));
      controller.close();
    },
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
}

async function search(): Promise<boolean[]> {
  const updates: ReleaseSearchState[] = [];
  await downloadsApi.searchReleases(createItem(), 1, {
    fresh: false,
    signal: new AbortController().signal,
    onUpdate: (u) => updates.push(u),
  });
  return updates.map((u) => u.finished);
}

describe('searchReleases', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads updates that arrive in odd pieces', async () => {
    const text = line(false) + line(false) + line(true);
    answerWith([text.slice(0, 10), text.slice(10, 70), text.slice(70)]);
    expect(await search()).toEqual([false, false, true]);
  });

  it('fails when the server reports an error', async () => {
    answerWith([line(false), '{"error":"Prowlarr does not answer"}\n']);
    await expect(search()).rejects.toThrow('Prowlarr does not answer');
  });

  it('fails when the connection ends too early', async () => {
    answerWith([line(false)]);
    await expect(search()).rejects.toThrow('connection was lost');
  });
});
