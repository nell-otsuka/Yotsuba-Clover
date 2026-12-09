import { JellyfinUserDto } from '../types.js';

const CLIENT_HEADER_BASE =
  'MediaBrowser Client="Mieru Stream", Device="Web", DeviceId="mieru-stream-server", Version="0.2.0"';

export interface JellyfinAuthResult {
  AccessToken: string;
  User: JellyfinUserDto;
}

export class JellyfinClient {
  constructor(private readonly baseUrl: string) {}

  private authHeader(token?: string): string {
    return token ? `${CLIENT_HEADER_BASE}, Token="${token}"` : CLIENT_HEADER_BASE;
  }

  async getPublicUsers(): Promise<JellyfinUserDto[]> {
    const res = await fetch(`${this.baseUrl}/Users/Public`, {
      headers: { Authorization: this.authHeader() },
    });
    if (!res.ok) return [];
    return (await res.json()) as JellyfinUserDto[];
  }

  async authenticateByName(username: string, password: string): Promise<JellyfinAuthResult> {
    const res = await fetch(`${this.baseUrl}/Users/AuthenticateByName`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: this.authHeader(),
      },
      body: JSON.stringify({ Username: username, Pw: password }),
    });
    if (!res.ok) {
      const msg = res.status === 401 ? 'Invalid username or password' : `Jellyfin auth error (${res.status})`;
      throw new Error(msg);
    }
    return (await res.json()) as JellyfinAuthResult;
  }

  async getUser(userId: string, token: string): Promise<JellyfinUserDto> {
    const res = await fetch(`${this.baseUrl}/Users/${encodeURIComponent(userId)}`, {
      headers: { Authorization: this.authHeader(token) },
    });
    if (!res.ok) throw new Error(`Failed to fetch user (${res.status})`);
    return (await res.json()) as JellyfinUserDto;
  }

  async listUsers(adminToken: string): Promise<JellyfinUserDto[]> {
    const res = await fetch(`${this.baseUrl}/Users`, {
      headers: { Authorization: this.authHeader(adminToken) },
    });
    if (!res.ok) throw new Error(`Failed to list users (${res.status})`);
    return (await res.json()) as JellyfinUserDto[];
  }

  async createUser(
    adminToken: string,
    name: string,
    password: string
  ): Promise<JellyfinUserDto> {
    const res = await fetch(`${this.baseUrl}/Users/New`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: this.authHeader(adminToken),
      },
      body: JSON.stringify({ Name: name, Password: password }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(text || `Failed to create user (${res.status})`);
    }
    return (await res.json()) as JellyfinUserDto;
  }

  async deleteUser(adminToken: string, userId: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/Users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: { Authorization: this.authHeader(adminToken) },
    });
    if (!res.ok) throw new Error(`Failed to delete user (${res.status})`);
  }

  async uploadAvatar(
    userId: string,
    token: string,
    base64Data: string,
    contentType: string
  ): Promise<void> {
    const res = await fetch(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Images/Primary`,
      {
        method: 'POST',
        headers: {
          'Content-Type': contentType,
          Authorization: this.authHeader(token),
        },
        body: base64Data,
      }
    );
    if (!res.ok) throw new Error(`Failed to upload avatar (${res.status})`);
  }

  async deleteAvatar(userId: string, token: string): Promise<void> {
    const res = await fetch(
      `${this.baseUrl}/Users/${encodeURIComponent(userId)}/Images/Primary`,
      {
        method: 'DELETE',
        headers: { Authorization: this.authHeader(token) },
      }
    );
    if (!res.ok && res.status !== 404) {
      throw new Error(`Failed to remove avatar (${res.status})`);
    }
  }

  async fetchAvatarStream(userId: string): Promise<Response> {
    return fetch(`${this.baseUrl}/Users/${encodeURIComponent(userId)}/Images/Primary?maxWidth=256&quality=90`);
  }

  async ping(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/System/Ping`);
      return res.ok;
    } catch {
      return false;
    }
  }
}
