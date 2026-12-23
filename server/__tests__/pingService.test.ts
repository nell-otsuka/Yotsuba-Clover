import { describe, expect, it } from 'vitest';
import { PingService } from '../services/syncplay/pingService.js';

describe('PingService', () => {
  it('defaults to a monotonic clock when no clock is supplied', () => {
    const ping = new PingService();
    const t1 = ping.newTimestamp();
    const t2 = ping.newTimestamp();
    expect(Number.isFinite(t1)).toBe(true);
    expect(t2).toBeGreaterThanOrEqual(t1);
  });

  it('rejects negative RTT samples without mutating the stored RTT', () => {
    let now = 10;
    const ping = new PingService(() => now);
    const sent = ping.newTimestamp();
    now = 10.2;
    ping.receiveMessage(sent, 0.05);
    expect(ping.getRtt()).toBeCloseTo(0.2);

    // Clock skew / spoofed future timestamp producing negative RTT must not overwrite rtt
    ping.receiveMessage(999, 0.05);
    expect(ping.getRtt()).toBeCloseTo(0.2);

    // Negative senderRtt must also be rejected before mutating rtt
    now = 11;
    ping.receiveMessage(10.5, -1);
    expect(ping.getRtt()).toBeCloseTo(0.2);
  });

  it('accepts timestamp 0 when using a monotonic clock starting at 0', () => {
    let now = 0;
    const ping = new PingService(() => now);
    const sent = ping.newTimestamp();
    expect(sent).toBe(0);
    now = 0.1;
    ping.receiveMessage(sent, 0.04);
    expect(ping.getRtt()).toBeCloseTo(0.1);
    expect(ping.getLastForwardDelay()).toBeGreaterThan(0);
  });
});
