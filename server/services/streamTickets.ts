import crypto from 'node:crypto';

export interface StreamTicket {
  sessionId: string;
  itemId: string;
  mediaSourceId: string;
}

const TICKET_TTL_MS = 12 * 60 * 60 * 1000;
const DEFAULT_MAX_TICKETS = 1000;
const DEFAULT_MAX_TICKETS_PER_SESSION = 20;

export interface StreamTicketStoreOptions {
  maxTickets?: number;
  maxTicketsPerSession?: number;
  ttlMs?: number;
}

/**
 * External players cannot send the session cookie, so each launch gets a random link
 * that opens one video. Links stop working after 12 hours or when the user signs out.
 */
export class StreamTicketStore {
  private readonly tickets = new Map<string, StreamTicket & { expiresAt: number }>();
  private readonly maxTickets: number;
  private readonly maxTicketsPerSession: number;
  private readonly ttlMs: number;

  constructor(options: StreamTicketStoreOptions = {}) {
    this.maxTickets = Math.max(1, options.maxTickets ?? DEFAULT_MAX_TICKETS);
    this.maxTicketsPerSession = Math.max(
      1,
      options.maxTicketsPerSession ?? DEFAULT_MAX_TICKETS_PER_SESSION
    );
    this.ttlMs = Math.max(1, options.ttlMs ?? TICKET_TTL_MS);
  }

  private prune(now: number): void {
    for (const [id, existing] of this.tickets) {
      if (existing.expiresAt <= now) this.tickets.delete(id);
    }
  }

  create(ticket: StreamTicket): string {
    const now = Date.now();
    this.prune(now);

    const sessionTicketIds: string[] = [];
    for (const [id, existing] of this.tickets) {
      if (existing.sessionId === ticket.sessionId) sessionTicketIds.push(id);
    }
    while (sessionTicketIds.length >= this.maxTicketsPerSession) {
      const oldestForSession = sessionTicketIds.shift();
      if (oldestForSession) this.tickets.delete(oldestForSession);
    }

    while (this.tickets.size >= this.maxTickets) {
      const oldest = this.tickets.keys().next().value;
      if (oldest === undefined) break;
      this.tickets.delete(oldest);
    }

    const id = crypto.randomBytes(32).toString('hex');
    this.tickets.set(id, { ...ticket, expiresAt: now + this.ttlMs });
    return id;
  }

  get(id: string): StreamTicket | null {
    this.prune(Date.now());
    const ticket = this.tickets.get(id);
    if (!ticket) return null;
    return {
      sessionId: ticket.sessionId,
      itemId: ticket.itemId,
      mediaSourceId: ticket.mediaSourceId,
    };
  }
}
