import { describe, expect, it } from 'vitest';
import { parseSyncplayAddress } from '../services/syncplayBridge.js';

describe('Syncplay helpers', () => {
  it('parses Syncplay server host and port cleanly', () => {
    expect(parseSyncplayAddress('sync.example.com:8999')).toEqual({
      host: 'sync.example.com',
      port: 8999,
    });
    expect(parseSyncplayAddress('syncplay.pl')).toEqual({
      host: 'syncplay.pl',
      port: 8999,
    });
  });
});
