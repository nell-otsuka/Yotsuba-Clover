/** Weight of the old value in the round trip average, as in Syncplay. */
const MOVING_AVERAGE_WEIGHT = 0.85;

/**
 * Round trip and one way delay to the Syncplay server, ported from Syncplay's PingService.
 * Times are in seconds.
 */
export class PingService {
  private rtt = 0;
  private averageRtt = 0;
  private forwardDelay = 0;

  constructor(private readonly now: () => number = () => performance.now() / 1000) {}

  newTimestamp(): number {
    return this.now();
  }

  /** `timestamp` is one of ours echoed back; `senderRtt` is the server's own round trip. */
  receiveMessage(timestamp: number | undefined, senderRtt: number) {
    if (timestamp === undefined || !Number.isFinite(timestamp) || !Number.isFinite(senderRtt)) return;
    const sampleRtt = this.now() - timestamp;
    if (sampleRtt < 0 || senderRtt < 0) return;
    this.rtt = sampleRtt;
    if (!this.averageRtt) this.averageRtt = this.rtt;
    this.averageRtt =
      this.averageRtt * MOVING_AVERAGE_WEIGHT + this.rtt * (1 - MOVING_AVERAGE_WEIGHT);
    this.forwardDelay =
      senderRtt < this.rtt ? this.averageRtt / 2 + (this.rtt - senderRtt) : this.averageRtt / 2;
  }

  /** How old a message from the server is when it arrives. */
  getLastForwardDelay(): number {
    return this.forwardDelay;
  }

  getRtt(): number {
    return this.rtt;
  }
}
