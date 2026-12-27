import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SessionRecord } from '../types.js';
import { normalizeUserId } from '../utils/userId.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function isExpired(session: SessionRecord, now = Date.now()): boolean {
  const createdMs = Date.parse(session.createdAt);
  return !Number.isFinite(createdMs) || now - createdMs >= SESSION_TTL_MS;
}

export class SessionStore {
  private readonly filePath: string;
  // A Map, because names such as __proto__ exist on every plain object and would pass as a session
  private readonly sessions = new Map<string, SessionRecord>();

  /** Whether anyone has ever signed in here. */
  wasUsed: boolean;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'sessions.json');
    this.wasUsed = fs.existsSync(this.filePath);
    this.load();
  }

  private load() {
    const saved = readJsonFile(this.filePath);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
    const now = Date.now();
    let pruned = false;
    for (const [id, session] of Object.entries(saved as Record<string, unknown>)) {
      if (
        !session ||
        typeof session !== 'object' ||
        Array.isArray(session) ||
        typeof (session as SessionRecord).userId !== 'string' ||
        typeof (session as SessionRecord).createdAt !== 'string'
      ) {
        pruned = true;
        continue;
      }
      const record = session as SessionRecord;
      if (isExpired(record, now)) {
        pruned = true;
        continue;
      }
      const normalized = normalizeUserId(record.userId);
      if (normalized !== record.userId) {
        record.userId = normalized;
        pruned = true;
      }
      this.sessions.set(id, record);
    }
    if (pruned) this.save();
  }

  private pruneExpired(now = Date.now()): boolean {
    let changed = false;
    for (const [id, session] of this.sessions) {
      if (isExpired(session, now)) {
        this.sessions.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  private save() {
    this.wasUsed = true;
    writeJsonFile(this.filePath, Object.fromEntries(this.sessions));
  }

  create(params: Omit<SessionRecord, 'sessionId' | 'createdAt'>): SessionRecord {
    const now = Date.now();
    this.pruneExpired(now);
    const sessionId = crypto.randomBytes(32).toString('hex');
    const record: SessionRecord = {
      ...params,
      userId: normalizeUserId(params.userId),
      sessionId,
      createdAt: new Date(now).toISOString(),
    };
    this.sessions.set(sessionId, record);
    this.save();
    return record;
  }

  get(sessionId?: string): SessionRecord | null {
    if (!sessionId) return null;
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (isExpired(session)) {
      this.sessions.delete(sessionId);
      this.save();
      return null;
    }
    return session;
  }

  updateUserAdminFlag(userId: string, isAdmin: boolean) {
    const target = normalizeUserId(userId);
    let changed = false;
    for (const session of this.sessions.values()) {
      if (normalizeUserId(session.userId) !== target || session.isAdmin === isAdmin) continue;
      session.isAdmin = isAdmin;
      changed = true;
    }
    if (changed) this.save();
  }

  revokeUser(userId?: string) {
    if (!userId) return;
    const target = normalizeUserId(userId);
    let changed = false;
    for (const [id, session] of this.sessions) {
      if (normalizeUserId(session.userId) === target) {
        this.sessions.delete(id);
        changed = true;
      }
    }
    if (changed) this.save();
  }

  revoke(sessionId?: string) {
    if (!sessionId || !this.sessions.delete(sessionId)) return;
    this.save();
  }
}
