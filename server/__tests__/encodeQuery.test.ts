import { describe, expect, it } from 'vitest';
import { encodeQuery } from '../utils/keptAnswers.js';

describe('encodeQuery', () => {
  it('leaves no sign that Seerr refuses', () => {
    expect(encodeQuery("Bob's Haikyuu!! (2026) *")).toBe('Bob%27s%20Haikyuu%21%21%20%282026%29%20%2A');
    expect(decodeURIComponent(encodeQuery("Bob's !()*"))).toBe("Bob's !()*");
  });
});
