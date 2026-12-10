import crypto from 'node:crypto';
import path from 'node:path';
import { SessionRecord } from '../types.js';
import { readJsonFile, writeJsonFile } from './jsonFile.js';

export class SessionStore {
  private readonly filePath: string;
  // A Map, because names such as __proto__ exist on every plain object and would pass as a session
  private readonly sessions = new Map<string, SessionRecord>();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'sessions.json');
    this.load();
  }

  private load() {
    const saved = readJsonFile(this.filePath);
    if (!saved || typeof saved !== 'object') return;
    for (const [id, session] of Object.entries(saved as Record<string, SessionRecord>)) {
      this.sessions.set(id, session);
    }
  }

  private save() {
    writeJsonFile(this.filePath, Object.fromEntries(this.sessions));
  }

  create(params: Omit<SessionRecord, 'sessionId' | 'createdAt'>): SessionRecord {
    const sessionId = crypto.randomBytes(32).toString('hex');
    const record: SessionRecord = {
      ...params,
      sessionId,
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(sessionId, record);
    this.save();
    return record;
  }

  get(sessionId?: string): SessionRecord | null {
    if (!sessionId) return null;
    return this.sessions.get(sessionId) ?? null;
  }

  updateUserAdminFlag(userId: string, isAdmin: boolean) {
    let changed = false;
    for (const session of this.sessions.values()) {
      if (session.userId !== userId || session.isAdmin === isAdmin) continue;
      session.isAdmin = isAdmin;
      changed = true;
    }
    if (changed) this.save();
  }

  revoke(sessionId?: string) {
    if (!sessionId || !this.sessions.delete(sessionId)) return;
    this.save();
  }
}
