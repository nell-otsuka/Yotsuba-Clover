import { describe, expect, it } from 'vitest';
import { resolveServiceHref } from '../serviceLink';

describe('resolveServiceHref', () => {
  it.each([
    ['http://127.0.0.1:8989', 'http://192.168.1.20:8989/'],
    ['http://localhost:8989', 'http://192.168.1.20:8989/'],
    ['http://sonarr:8989', 'http://192.168.1.20:8989/'],
    ['http://192.168.1.50:8989', 'http://192.168.1.50:8989/'],
    ['https://sonarr.example.com', 'https://sonarr.example.com/'],
  ])('opens %s as %s', (raw, expected) => {
    expect(resolveServiceHref(raw, '192.168.1.20')).toBe(expected);
  });

  it('has no link without a usable address', () => {
    expect(resolveServiceHref(undefined, 'host')).toBeNull();
    expect(resolveServiceHref('not a url', 'host')).toBeNull();
  });
});
