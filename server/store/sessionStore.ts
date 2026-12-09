import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SessionRecord } from '../types.js';

export class SessionStore {
  private readonly filePath: string;
  private sessions: Record<string, SessionRecord> = {};

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'sessions.json');
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          this.sessions = parsed as Record<string, SessionRecord>;
        }
      }
    } catch {
      this.sessions = {};
    }
  }

  private save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.sessions, null, 2), 'utf8');
  }

  create(params: Omit<SessionRecord, 'sessionId' | 'createdAt'>): SessionRecord {
    const sessionId = crypto.randomBytes(32).toString('hex');
    const record: SessionRecord = {
      ...params,
      sessionId,
      createdAt: new Date().toISOString(),
    };
    this.sessions[sessionId] = record;
    this.save();
    return record;
  }

  get(sessionId?: string): SessionRecord | null {
    if (!sessionId) return null;
    return this.sessions[sessionId] || null;
  }

  revoke(sessionId?: string) {
    if (!sessionId || !(sessionId in this.sessions)) return;
    delete this.sessions[sessionId];
    this.save();
  }
}
