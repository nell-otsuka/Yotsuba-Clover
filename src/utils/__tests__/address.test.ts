import { describe, expect, it } from 'vitest';
import { cleanAddress } from '../address';

describe('cleanAddress', () => {
  it('keeps only what people need to open the app', () => {
    expect(cleanAddress(' yotsuba.example.com/ ')).toBe('https://yotsuba.example.com');
    expect(cleanAddress('http://192.0.2.4:5175/settings')).toBe('http://192.0.2.4:5175');
    expect(cleanAddress('')).toBe('');
    expect(cleanAddress('not an address')).toBe('not an address');
  });
});
