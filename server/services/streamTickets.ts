import crypto from 'node:crypto';

export interface StreamTicket {
  sessionId: string;
  itemId: string;
  mediaSourceId: string;
}

const TICKET_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * External players cannot send the session cookie, so each launch gets a random link
 * that opens one video. Links stop working after 12 hours or when the user signs out.
 */
export class StreamTicketStore {
  private readonly tickets = new Map<string, StreamTicket & { expiresAt: number }>();

  create(ticket: StreamTicket): string {
    const now = Date.now();
    for (const [id, existing] of this.tickets) {
      if (existing.expiresAt <= now) this.tickets.delete(id);
    }
    const id = crypto.randomBytes(32).toString('hex');
    this.tickets.set(id, { ...ticket, expiresAt: now + TICKET_TTL_MS });
    return id;
  }

  get(id: string): StreamTicket | null {
    const ticket = this.tickets.get(id);
    return ticket && ticket.expiresAt > Date.now() ? ticket : null;
  }
}
